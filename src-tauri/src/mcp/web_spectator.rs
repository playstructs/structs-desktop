//! Expiring browser subscriptions over the existing spectator engine.
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex, Once};
use std::time::{Duration, Instant};
use serde_json::{json, Value};
use super::raid_view::Target;

const TTL: Duration = Duration::from_secs(60);
const LIMIT: usize = 128;
struct Lease { target: Target, expires: Instant }
static LEASES: LazyLock<Mutex<HashMap<String, Lease>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static SWEEPER: Once = Once::new();

fn label_valid(label: &str) -> bool {
    label.strip_prefix("board:web-").is_some_and(|id| !id.is_empty() && id.len() <= 32 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'))
}

fn prune(leases: &mut HashMap<String, Lease>, now: Instant, enabled: bool, mut detach: impl FnMut(&Target, &str)) {
    leases.retain(|label, lease| {
        let keep = enabled && lease.expires > now;
        if !keep { detach(&lease.target, label); }
        keep
    });
}

pub fn watch(app: &tauri::AppHandle, planet: Option<String>, fleet: Option<String>, label: String, active: bool) -> Result<Value, String> {
    if !label_valid(&label) { return Err("browser watch label must start with board:web- and use a plain id".into()); }
    let target = super::raid_view::parse_target(planet.as_deref(), fleet.as_deref())?;
    let mut leases = LEASES.lock().map_err(|_| "Browser watches unavailable")?;
    if let Some(previous) = leases.get(&label) {
        if previous.target != target { return Err("Watch target changed; stop the previous watch first".into()); }
    }
    if !active {
        if let Some(lease) = leases.remove(&label) { super::spectator::detach(&lease.target, &label); }
        return Ok(json!({"ok":true}));
    }
    if !leases.contains_key(&label) && leases.len() >= LIMIT { return Err("Too many browser watches; stop an existing watch first".into()); }
    super::spectator::attach(app, &target, &label);
    leases.insert(label.clone(), Lease { target, expires: Instant::now() + TTL });
    SWEEPER.call_once(|| { tauri::async_runtime::spawn(async {
        loop {
            tokio::time::sleep(Duration::from_secs(15)).await;
            if let Ok(mut leases) = LEASES.lock() {
                prune(&mut leases, Instant::now(), super::web_board::is_enabled(), super::spectator::detach);
            }
        }
    }); });
    Ok(json!({"ok":true,"label":label,"lease_ms":TTL.as_millis()}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn expiry_keeps_renewed_subscribers_and_disable_releases_all() {
        let now = Instant::now();
        let target = Target::Planet { planet_id: "2-1".into() };
        let mut leases = HashMap::from([
            ("board:web-old".into(), Lease { target: target.clone(), expires: now }),
            ("board:web-renewed".into(), Lease { target, expires: now + TTL }),
        ]);
        let mut detached = Vec::new();
        prune(&mut leases, now, true, |_, label| detached.push(label.to_string()));
        assert_eq!(detached, vec!["board:web-old"]);
        assert!(leases.contains_key("board:web-renewed"));
        prune(&mut leases, now, false, |_, label| detached.push(label.to_string()));
        assert!(leases.is_empty());
        assert_eq!(detached.len(), 2);
        prune(&mut leases, now, false, |_, _| panic!("already detached"));
    }
    #[test]
    fn browser_labels_cannot_detach_native_subscribers() {
        assert!(label_valid("board:web-a_12-3"));
        for label in ["board:console-abc", "raid-2-1", "board:web-", "board:web-x::y", "board:web-../../x"] { assert!(!label_valid(label)); }
        assert!(!label_valid(&format!("board:web-{}", "a".repeat(33))));
    }
}
