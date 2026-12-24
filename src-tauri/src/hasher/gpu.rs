use std::sync::{Arc, OnceLock};

use crate::hasher::grind::{Grind, REPORT_MS};
use crate::hasher::types::{now_millis, TaskHandle};
use crate::hasher::work;

/// Nonces per dispatch: the first batch is small, so cheap work comes back at
/// once, and each one that returns quickly doubles the next. The largest is
/// what one dispatch can address (65,535 groups of 256).
const FIRST_BATCH: u32 = 1 << 20;
const LARGEST_BATCH: u32 = 65_535 * 256;
/// A batch is long enough at this. Longer ones make the desktop stutter and
/// leave cancels and moved shields waiting.
const BATCH_TARGET_MS: f64 = 60.0;
/// A healthy batch reads back in well under a second; a batch that hasn't
/// mapped after this long is lost (observed live as tasks frozen at exactly
/// one batch of iterations). Generous so slow-device false positives are
/// impossible, but bounded so a pool worker can never wedge forever.
const GPU_READBACK_TIMEOUT_MS: u64 = 60_000;

/// Matches the WGSL `Params`.
#[repr(C)]
#[derive(Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable)]
struct GpuParams {
    base_low: u32,
    base_high: u32,
    goal_high: u32,
    goal_low: u32,
    challenge: [u32; 8],
    mid: [u32; 8],
}

impl GpuParams {
    fn new(challenge: &[u8; 32], base: u64, goal: u64) -> Self {
        let mut words = [0u32; 8];
        for (w, b) in words.iter_mut().zip(challenge.chunks_exact(4)) {
            *w = u32::from_be_bytes(b.try_into().expect("four bytes"));
        }
        GpuParams {
            base_low: base as u32,
            base_high: (base >> 32) as u32,
            goal_high: (goal >> 32) as u32,
            goal_low: goal as u32,
            challenge: words,
            mid: first_eight_rounds(&words),
        }
    }
}

/// SHA-256's state after the eight rounds that read only the challenge.
fn first_eight_rounds(w: &[u32; 8]) -> [u32; 8] {
    const K: [u32; 8] = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5];
    let mut s: [u32; 8] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    for i in 0..8 {
        let [a, b, c, d, e, f, g, h] = s;
        let t1 = h
            .wrapping_add(e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25))
            .wrapping_add((e & f) ^ (!e & g))
            .wrapping_add(K[i])
            .wrapping_add(w[i]);
        let t2 = (a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22)).wrapping_add((a & b) ^ (a & c) ^ (b & c));
        s = [t1.wrapping_add(t2), a, b, c, d.wrapping_add(t1), e, f, g];
    }
    s
}

/// Adapter info captured at init time, surfaced via the debug panel.
#[derive(Debug, Clone)]
pub struct GpuInfo {
    pub name: String,
    pub backend: String,
    pub device_type: String,
}

/// Try to initialize the GPU. Returns None if no suitable adapter.
pub fn try_init_gpu() -> Option<(wgpu::Device, wgpu::Queue, GpuInfo)> {
    let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
        backends: wgpu::Backends::all(),
        ..Default::default()
    });

    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        compatible_surface: None,
        force_fallback_adapter: false,
    }))?;

    let info = adapter.get_info();
    let gpu_info = GpuInfo {
        name: info.name.clone(),
        backend: format!("{:?}", info.backend),
        device_type: format!("{:?}", info.device_type),
    };

    eprintln!(
        "[Structs Hasher GPU] Found adapter: {} ({}, {})",
        gpu_info.name, gpu_info.backend, gpu_info.device_type
    );

    let (device, queue) = pollster::block_on(adapter.request_device(
        &wgpu::DeviceDescriptor {
            label: Some("structs-hasher"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::default(),
            memory_hints: wgpu::MemoryHints::Performance,
        },
        None,
    ))
    .ok()?;

    Some((device, queue, gpu_info))
}

/// The compiled kernel, once per device. It used to be rebuilt for every task.
fn pipeline(device: &wgpu::Device) -> &'static wgpu::ComputePipeline {
    static PIPELINE: OnceLock<wgpu::ComputePipeline> = OnceLock::new();
    PIPELINE.get_or_init(|| build_pipeline(device))
}

fn build_pipeline(device: &wgpu::Device) -> wgpu::ComputePipeline {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("sha256-compute"),
        source: wgpu::ShaderSource::Wgsl(include_str!("sha256.wgsl").into()),
    });
    device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("hasher-pipeline"),
        layout: None,
        module: &shader,
        entry_point: Some("main"),
        compilation_options: Default::default(),
        cache: None,
    })
}

/// One task's buffers on the device.
struct Kernel<'a> {
    device: &'a wgpu::Device,
    queue: &'a wgpu::Queue,
    pipeline: &'a wgpu::ComputePipeline,
    params: wgpu::Buffer,
    result: wgpu::Buffer,
    staging: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
}

const RESULT_BYTES: u64 = 3 * 4;

/// What became of a batch.
#[derive(Debug, PartialEq)]
enum Batch {
    Hit(u64),
    Miss,
    /// It never came back: say why and give the task up. The loops start it again.
    Lost(String),
}

impl<'a> Kernel<'a> {
    fn new(device: &'a wgpu::Device, queue: &'a wgpu::Queue, pipeline: &'a wgpu::ComputePipeline) -> Self {
        use wgpu::BufferUsages as U;
        let buffer = |label, size, usage| device.create_buffer(&wgpu::BufferDescriptor { label: Some(label), size, usage, mapped_at_creation: false });
        let params = buffer("params", std::mem::size_of::<GpuParams>() as u64, U::UNIFORM | U::COPY_DST);
        let result = buffer("result", RESULT_BYTES, U::STORAGE | U::COPY_SRC | U::COPY_DST);
        let staging = buffer("result-staging", RESULT_BYTES, U::MAP_READ | U::COPY_DST);
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("hasher-bind-group"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: params.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: result.as_entire_binding() },
            ],
        });
        Kernel { device, queue, pipeline, params, result, staging, bind_group }
    }

    /// Try `count` nonces from `base` (rounded up to whole groups of 256).
    fn run(&self, challenge: &[u8; 32], base: u64, count: u32, goal: u64, cancelled: &dyn Fn() -> bool) -> Batch {
        self.queue.write_buffer(&self.params, 0, bytemuck::bytes_of(&GpuParams::new(challenge, base, goal)));
        self.queue.write_buffer(&self.result, 0, bytemuck::cast_slice(&[0u32; 3]));
        let mut encoder = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("hasher-encoder") });
        {
            let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor { label: Some("hasher-pass"), timestamp_writes: None });
            pass.set_pipeline(self.pipeline);
            pass.set_bind_group(0, &self.bind_group, &[]);
            pass.dispatch_workgroups(count.div_ceil(256), 1, 1);
        }
        encoder.copy_buffer_to_buffer(&self.result, 0, &self.staging, 0, RESULT_BYTES);
        self.queue.submit(std::iter::once(encoder.finish()));

        // Read back result. BOUNDED wait, never Maintain::Wait + recv():
        // a lost batch (seen live ~40×/hr, iterations frozen at exactly one
        // batch) used to block this thread forever — tolerable when every task
        // had its own thread, fatal now that a bounded pool runs the grinds
        // (each wedge would permanently eat a worker).
        let slice = self.staging.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(GPU_READBACK_TIMEOUT_MS);
        loop {
            self.device.poll(wgpu::Maintain::Poll);
            match rx.try_recv() {
                Ok(Ok(())) => break,
                Ok(Err(e)) => return Batch::Lost(format!("result buffer unreadable: {e}")),
                Err(std::sync::mpsc::TryRecvError::Disconnected) => return Batch::Lost("result buffer dropped".into()),
                Err(std::sync::mpsc::TryRecvError::Empty) => {}
            }
            if cancelled() {
                return Batch::Lost("cancelled".into());
            }
            if std::time::Instant::now() >= deadline {
                return Batch::Lost(format!("readback timed out after {GPU_READBACK_TIMEOUT_MS} ms"));
            }
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        let out = {
            let data = slice.get_mapped_range();
            let words: &[u32] = bytemuck::cast_slice(&data);
            if words[0] != 0 { Batch::Hit((words[2] as u64) << 32 | words[1] as u64) } else { Batch::Miss }
        };
        self.staging.unmap();
        out
    }
}

/// The next batch's size, from how long this one took.
fn next_batch(size: u32, took_ms: f64) -> u32 {
    if took_ms < BATCH_TARGET_MS / 2.0 {
        size.saturating_mul(2).min(LARGEST_BATCH)
    } else if took_ms > BATCH_TARGET_MS * 2.0 {
        (size / 2).max(FIRST_BATCH / 16)
    } else {
        size
    }
}

/// Run the GPU hasher.
pub fn run_gpu_hash(
    handle: Arc<TaskHandle>,
    device: Arc<wgpu::Device>,
    queue: Arc<wgpu::Queue>,
    app_handle: tauri::AppHandle,
) {
    let Some(grind) = Grind::begin(handle, app_handle, "gpu") else { return };
    let Some(mut goal) = grind.goal() else { return };
    let kernel = Kernel::new(&device, &queue, pipeline(&device));
    let mut nonce = grind.first_nonce();
    let mut hashes: u64 = 0;
    let mut size = FIRST_BATCH;
    let mut reported = now_millis();
    loop {
        crate::hasher::pause::stand(&grind.handle);
        let began = now_millis();
        match kernel.run(&grind.handle.challenge, nonce, size, goal, &|| grind.handle.is_cancelled()) {
            Batch::Hit(found) => {
                hashes += size as u64;
                if grind.found(found, goal, hashes) {
                    return;
                }
            }
            Batch::Miss => hashes += size as u64,
            Batch::Lost(why) => {
                if !grind.handle.is_cancelled() {
                    eprintln!("[Structs Hasher GPU] {} gave up a batch: {why}", grind.handle.params.object_id);
                }
                return;
            }
        }
        nonce = nonce.wrapping_add(size as u64);
        size = next_batch(size, now_millis() - began);
        if now_millis() - reported >= REPORT_MS || hashes == FIRST_BATCH as u64 {
            reported = now_millis();
            grind.progress(nonce, hashes);
        }
        // Cheap, and it is how a cancel, the end of the day and a moved shield
        // are seen.
        match grind.goal() {
            Some(g) => goal = g,
            None => return,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eight_rounds_done_here_are_the_first_eight_of_sha256() {
        // Finish the block by hand from the midstate and compare digests.
        let c = work::parse_challenge("de356aaeba5a939d6c166370a32bd22d8fe14e87ad821f71e896947eb0f7e2c4").unwrap();
        for nonce in [0u64, 24_258, u64::MAX] {
            let p = GpuParams::new(&c, nonce, 0);
            assert_eq!(finish(&p), work::proof_score(&work::work_digest(&c, nonce)), "nonce {nonce}");
        }
    }

    /// The kernel's own arithmetic, in Rust.
    fn finish(p: &GpuParams) -> u64 {
        const K: [u32; 64] = [
            0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be,
            0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa,
            0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85,
            0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
            0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f,
            0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
        ];
        let mut w = [0u32; 16];
        w[..8].copy_from_slice(&p.challenge);
        w[8] = p.base_high;
        w[9] = p.base_low;
        w[10] = 0x8000_0000;
        w[15] = 320;
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = p.mid;
        for i in 8..64 {
            if i >= 16 {
                let (x, y) = (w[(i + 1) & 15], w[(i + 14) & 15]);
                w[i & 15] = w[i & 15]
                    .wrapping_add(w[(i + 9) & 15])
                    .wrapping_add(x.rotate_right(7) ^ x.rotate_right(18) ^ (x >> 3))
                    .wrapping_add(y.rotate_right(17) ^ y.rotate_right(19) ^ (y >> 10));
            }
            let t1 = h
                .wrapping_add(e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25))
                .wrapping_add(g ^ (e & (f ^ g)))
                .wrapping_add(K[i])
                .wrapping_add(w[i & 15]);
            let t2 = (a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22)).wrapping_add((a & b) | (c & (a | b)));
            (h, g, f, e, d, c, b, a) = (g, f, e, d.wrapping_add(t1), c, b, a, t1.wrapping_add(t2));
        }
        (a.wrapping_add(0x6a09_e667) as u64) << 32 | b.wrapping_add(0xbb67_ae85) as u64
    }

    #[test]
    fn batches_grow_to_the_target_and_no_further() {
        assert_eq!(next_batch(FIRST_BATCH, 3.0), FIRST_BATCH * 2);
        assert_eq!(next_batch(LARGEST_BATCH, 3.0), LARGEST_BATCH, "one dispatch addresses no more");
        assert_eq!(next_batch(FIRST_BATCH * 8, BATCH_TARGET_MS), FIRST_BATCH * 8);
        assert_eq!(next_batch(FIRST_BATCH * 8, 500.0), FIRST_BATCH * 4);
        assert!(next_batch(FIRST_BATCH / 16, 9_000.0) >= 256);
    }

    /// The kernel against the processor, on whatever GPU this machine has.
    /// Skipped where there is none.
    #[test]
    fn the_kernel_finds_exactly_what_the_processor_finds() {
        let Some((device, queue, _)) = try_init_gpu() else { return };
        let pipeline = build_pipeline(&device);
        let k = Kernel::new(&device, &queue, &pipeline);
        let c = work::parse_challenge("879ca5f58008ccc782e6622f45e9209601d09c65c20319b021a678460c77f005").unwrap();
        let score = |n: u64| work::proof_score(&work::work_digest(&c, n));
        let no = || false;
        // One nonce passes at its own score and fails one below it: every bit
        // of both score words, and the inclusive limit.
        for base in [0u64, 24_258 - 100, (1 << 32) - 128, 1 << 52, u64::MAX - 255] {
            let best = (base..=base + 255).min_by_key(|n| score(*n)).unwrap();
            assert_eq!(k.run(&c, base, 256, score(best), &no), Batch::Hit(best), "base {base}");
            assert_eq!(k.run(&c, base, 256, score(best) - 1, &no), Batch::Miss, "base {base}");
        }
    }

    /// Not a test of correctness: how fast this machine is.
    /// `cargo test --bin structs-app gpu_rate -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn gpu_rate() {
        let Some((device, queue, info)) = try_init_gpu() else { return };
        let pipeline = build_pipeline(&device);
        let k = Kernel::new(&device, &queue, &pipeline);
        let c = [7u8; 32];
        let (mut size, mut nonce, mut hashes) = (FIRST_BATCH, 0u64, 0u64);
        let began = std::time::Instant::now();
        while began.elapsed().as_secs() < 5 {
            let t = now_millis();
            assert_eq!(k.run(&c, nonce, size, 0, &|| false), Batch::Miss);
            nonce += size as u64;
            hashes += size as u64;
            size = next_batch(size, now_millis() - t);
        }
        println!("{}: {:.0} MH/s, batch {size}", info.name, hashes as f64 / began.elapsed().as_secs_f64() / 1e6);
    }
}
