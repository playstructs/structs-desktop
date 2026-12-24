// One SHA-256 block per nonce: challenge (32 bytes) || nonce (u64, big-endian),
// and a score taken from the first eight digest bytes. See hasher/work.rs.
//
// The message is always 40 bytes, so only words 8 and 9 change. The first
// eight rounds use the challenge alone and are done once, on the processor.

struct Params {
    base_low: u32,
    base_high: u32,
    goal_high: u32,   // a proof's first eight digest bytes must be <= goal
    goal_low: u32,
    challenge: array<vec4<u32>, 2>,
    // The state after round 7.
    mid: array<vec4<u32>, 2>,
}

@group(0) @binding(0) var<uniform> params: Params;
// [found, nonce_low, nonce_high]
@group(0) @binding(1) var<storage, read_write> result: array<atomic<u32>, 3>;

const K: array<u32, 64> = array<u32, 64>(
    0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu, 0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u,
    0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u, 0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u,
    0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu, 0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
    0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u, 0x06ca6351u, 0x14292967u,
    0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u, 0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
    0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u, 0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
    0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu, 0x682e6ff3u,
    0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u, 0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u
);

fn rotr(x: u32, n: u32) -> u32 {
    return (x >> n) | (x << (32u - n));
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let low = params.base_low + gid.x;
    let high = params.base_high + select(0u, 1u, low < params.base_low);

    var w: array<u32, 16>;
    for (var i = 0u; i < 4u; i++) {
        w[i] = params.challenge[0][i];
        w[i + 4u] = params.challenge[1][i];
    }
    w[8] = high;
    w[9] = low;
    w[10] = 0x80000000u;
    w[11] = 0u;
    w[12] = 0u;
    w[13] = 0u;
    w[14] = 0u;
    w[15] = 320u;

    var a = params.mid[0].x; var b = params.mid[0].y; var c = params.mid[0].z; var d = params.mid[0].w;
    var e = params.mid[1].x; var f = params.mid[1].y; var g = params.mid[1].z; var h = params.mid[1].w;

    for (var i = 8u; i < 64u; i++) {
        let s = i & 15u;
        if (i >= 16u) {
            let x = w[(i + 1u) & 15u];
            let y = w[(i + 14u) & 15u];
            w[s] = w[s] + w[(i + 9u) & 15u]
                + (rotr(x, 7u) ^ rotr(x, 18u) ^ (x >> 3u))
                + (rotr(y, 17u) ^ rotr(y, 19u) ^ (y >> 10u));
        }
        let t1 = h + (rotr(e, 6u) ^ rotr(e, 11u) ^ rotr(e, 25u)) + (g ^ (e & (f ^ g))) + K[i] + w[s];
        let t2 = (rotr(a, 2u) ^ rotr(a, 13u) ^ rotr(a, 22u)) + ((a & b) | (c & (a | b)));
        h = g; g = f; f = e; e = d + t1;
        d = c; c = b; b = a; a = t1 + t2;
    }

    let score_high = a + 0x6a09e667u;
    let score_low = b + 0xbb67ae85u;
    if (score_high < params.goal_high || (score_high == params.goal_high && score_low <= params.goal_low)) {
        if (atomicExchange(&result[0], 1u) == 0u) {
            atomicStore(&result[1], low);
            atomicStore(&result[2], high);
        }
    }
}
