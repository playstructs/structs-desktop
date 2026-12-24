use reqwest::Client;
use serde_json::Value;
use std::sync::{Arc, OnceLock, RwLock};

use crate::guild_config;
use crate::mcp::guild_api::GuildApiClient;

static HTTP_CLIENT: OnceLock<Client> = OnceLock::new();

// ── Request accounting ──────────────────────────────────────────────────────
// Our own pressure on the shared public LCD, same shape as the Guild API
// counters: total since launch plus this/last minute, so "are we hammering
// the public node" is a lookup (structs_system status → lcd_requests).
static LCD_REQ_TOTAL: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static LCD_REQ_WINDOW: std::sync::Mutex<(u64, u64, u64)> = std::sync::Mutex::new((0, 0, 0)); // (minute, current, previous)

/// Per-route counts (ids replaced by `{id}`), so "who is hammering the LCD"
/// names the caller's path rather than a total. Kept small: this minute and
/// the previous one.
type PathCounts = std::collections::HashMap<String, u64>;

/// Requests per route over this minute and the previous one. Shared by the
/// LCD and Guild API clients so both answer "which route" the same way.
pub(crate) struct PathTally(std::sync::Mutex<(u64, PathCounts, PathCounts)>);

impl PathTally {
    pub(crate) fn new() -> Self {
        Self(std::sync::Mutex::new((0, PathCounts::new(), PathCounts::new())))
    }

    pub(crate) fn note(&self, url: &str) {
        let minute = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() / 60)
            .unwrap_or(0);
        let key = lcd_path_key(url);
        let mut g = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if g.0 != minute {
            let cur = std::mem::take(&mut g.1);
            g.2 = if g.0 + 1 == minute { cur } else { PathCounts::new() };
            g.0 = minute;
        }
        *g.1.entry(key).or_insert(0) += 1;
    }

    /// The route ranking retains the most recent complete bucket, or the
    /// latest observed bucket when there was no traffic the minute before.
    /// A quiet client can therefore report routes older than its rate counters.
    pub(crate) fn report(&self, n: usize, counts: (u64, u64, u64)) -> Value {
        let g = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let (minute, src) = if g.2.is_empty() { (g.0, &g.1) } else { (g.0.saturating_sub(1), &g.2) };
        let mut paths: Vec<_> = src.iter().collect();
        paths.sort_by(|a, b| b.1.cmp(a.1).then_with(|| a.0.cmp(b.0)));
        let paths: Vec<_> = paths.into_iter().take(n)
            .map(|(path, count)| serde_json::json!({ "path": path, "count": count })).collect();
        serde_json::json!({
            "total": counts.0,
            "this_minute": counts.1,
            "last_minute": counts.2,
            "top_paths_at_ms": (!src.is_empty()).then(|| minute * 60_000),
            "top_paths": paths,
        })
    }
}

static LCD_PATHS: std::sync::LazyLock<PathTally> = std::sync::LazyLock::new(PathTally::new);

fn lcd_path_key(url: &str) -> String {
    let path = url.split('?').next().unwrap_or(url);
    let path = path.splitn(4, '/').nth(3).unwrap_or(path); // strip scheme+host
    path.split('/')
        .map(|seg| if seg.chars().any(|c| c.is_ascii_digit()) && seg.contains('-') || seg.chars().all(|c| c.is_ascii_digit()) && !seg.is_empty() { "{id}" } else { seg })
        .collect::<Vec<_>>()
        .join("/")
}

fn note_lcd_path(url: &str) {
    LCD_PATHS.note(url);
}

pub fn lcd_request_report() -> Value {
    LCD_PATHS.report(8, lcd_request_stats())
}

// ── Who reads players from the chain? ───────────────────────────────────
// `structs/player/{id}` has been the last LCD route left standing (~44/min
// steady, ~6,000 in the first minute after launch) with no caller in sight
// — every suspect ruled out by reading code. So ask the stack instead: the
// first few reads after launch and then one in fifty capture a backtrace and
// keep the chain of app frames above the client, exposed in `structs_system
// status` as `lcd_player_callers`. Cost: a symbolized backtrace every ~50
// reads, well under a millisecond each at these rates.
static PLAYER_READ_SAMPLES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static PLAYER_CALLERS: std::sync::LazyLock<std::sync::Mutex<PathCounts>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(PathCounts::new()));

fn sample_player_caller() {
    let n = PLAYER_READ_SAMPLES.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    if n >= 6 && n % 50 != 0 {
        return;
    }
    let bt = std::backtrace::Backtrace::force_capture().to_string();
    let frames: Vec<String> = bt
        .lines()
        .filter(|l| l.contains("structs_app::"))
        .filter_map(|l| l.split_once(": ").map(|(_, sym)| sym.trim().to_string()))
        .filter(|sym| !sym.contains("cosmos_client") && !sym.contains("{{closure}}::{{closure}}"))
        .map(|sym| sym.trim_end_matches("::{{closure}}").to_string())
        .take(4)
        .collect();
    let chain = if frames.is_empty() { "(no app frames — symbols stripped?)".to_string() } else { frames.join(" < ") };
    *PLAYER_CALLERS.lock().unwrap_or_else(|e| e.into_inner()).entry(chain.clone()).or_insert(0) += 1;
    if n < 6 {
        crate::mcp::telemetry::tlog("lcd", crate::mcp::telemetry::Sev::Info, format!("player read sample #{n}: {chain}"));
    }
}

/// Sampled caller chains for `structs/player/{id}` reads since launch.
pub fn lcd_player_callers(n: usize) -> Value {
    let g = PLAYER_CALLERS.lock().unwrap_or_else(|e| e.into_inner());
    let mut v: Vec<(&String, &u64)> = g.iter().collect();
    v.sort_by(|a, b| b.1.cmp(a.1));
    Value::Array(v.into_iter().take(n).map(|(k, c)| serde_json::json!({ "caller": k, "samples": c })).collect())
}

fn note_lcd_request_for(url: &str) {
    note_lcd_path(url);
    note_lcd_request();
    if lcd_path_key(url) == "structs/player/{id}" {
        sample_player_caller();
    }
}

fn note_lcd_request() {
    LCD_REQ_TOTAL.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let minute = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() / 60)
        .unwrap_or(0);
    let mut w = LCD_REQ_WINDOW.lock().unwrap_or_else(|e| e.into_inner());
    if w.0 != minute {
        w.2 = if w.0 + 1 == minute { w.1 } else { 0 };
        w.0 = minute;
        w.1 = 0;
    }
    w.1 += 1;
}

/// (total, this_minute, last_minute) LCD requests from this client.
pub fn lcd_request_stats() -> (u64, u64, u64) {
    let minute = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() / 60)
        .unwrap_or(0);
    let w = LCD_REQ_WINDOW.lock().unwrap_or_else(|e| e.into_inner());
    let (cur, prev) = if w.0 == minute {
        (w.1, w.2)
    } else if w.0 + 1 == minute {
        (0, w.1)
    } else {
        (0, 0)
    };
    (LCD_REQ_TOTAL.load(std::sync::atomic::Ordering::Relaxed), cur, prev)
}

pub(crate) fn client() -> &'static Client {
    HTTP_CLIENT.get_or_init(|| {
        Client::builder()
            // Bounded so a dead/unroutable LCD fails a scan in seconds instead
            // of hanging a loop body for the OS socket timeout (or forever).
            .connect_timeout(std::time::Duration::from_secs(5))
            .timeout(std::time::Duration::from_secs(15))
            // Bound the idle-connection pool. Fleet-wide scans open many short
            // requests to one host; without a cap the pool retains idle sockets
            // (memory + fds) and churns more buffers than needed. Cap idle
            // sockets per host and reap them after 30s idle so resources are
            // released promptly once a scan wave finishes.
            .pool_max_idle_per_host(8)
            .pool_idle_timeout(std::time::Duration::from_secs(30))
            .build()
            .expect("failed to build HTTP client")
    })
}

/// A Cosmos `next_key` is base64, which contains '+', '/' and '=' — all of
/// which change meaning inside a query string. Percent-encode them or page 2
/// silently returns page 1 (or an error).
pub(crate) fn encode_pagination_key(key: &str) -> String {
    key.chars()
        .map(|c| match c {
            '+' => "%2B".to_string(),
            '/' => "%2F".to_string(),
            '=' => "%3D".to_string(),
            other => other.to_string(),
        })
        .collect()
}

/// Pull the `(object_id, mask)` pairs granting `player_id` out of one page of
/// permission records. Pure — unit-tested.
///
/// A permission id is `{objectId}@{playerId}`. The id is split on `@` and the
/// grantee compared as a WHOLE token, never by substring: `1-19` is a prefix of
/// `1-194`, so a `contains` test here would silently credit one player with
/// another's grants.
fn parse_permission_page(v: &Value, player_id: &str) -> Vec<(String, u64)> {
    let Some(recs) = v.get("permissionRecords").and_then(|r| r.as_array()) else {
        return Vec::new();
    };
    recs.iter()
        .filter_map(|rec| {
            let (object_id, grantee) = rec
                .get("permissionId")
                .and_then(|x| x.as_str())?
                .split_once('@')?;
            if grantee != player_id {
                return None;
            }
            let value = rec
                .get("value")
                .and_then(|x| x.as_str().and_then(|s| s.parse().ok()).or_else(|| x.as_u64()))
                .unwrap_or(0);
            Some((object_id.to_string(), value))
        })
        .collect()
}

/// Is this LCD answer the chain's definite "no such object"? The chain answers
/// a missing (destroyed, pruned, never-created) object with HTTP **500** and
/// gRPC code 2 / "codespace structs code 1050: object not found", so the status
/// alone cannot tell it from a node that is struggling. Works on a raw body
/// and on the `API returned …` error string built from one.
///
/// Deliberately narrow: a gateway's "404 page not found" or "upstream not
/// found" is an endpoint failing to answer, not the chain answering no.
pub(crate) fn is_absent_object(body: &str) -> bool {
    body.contains("object not found") || body.contains("structs code 1050")
}

/// Should this HTTP answer be retried and, if it persists, counted as endpoint
/// pressure? An absent object is an ANSWER: asking again cannot change it, and
/// counting it halved the loops' read fan-out for a day on 2026-11-24 while the
/// node was answering in 50 ms.
fn is_pressure(status: u16, body: &str) -> bool {
    (status == 429 || status >= 500) && !is_absent_object(body)
}

/// One shared GET with a single jittered retry on transport errors, timeouts,
/// 429s, and 5xx — safe because these are idempotent reads. Retried-and-still-
/// failing pressure errors feed the AIMD loop-concurrency controller. An
/// absent object ([`is_absent_object`]) is returned at once and never counted.
pub(crate) async fn get_json(url: &str) -> Result<Value, String> {
    note_lcd_request_for(url);
    let mut last_err = String::new();
    for attempt in 0..2 {
        if attempt > 0 {
            // 300–800ms jitter, from the sub-ms clock bits (no rand dep).
            let frac = (crate::hasher::types::now_millis().fract() * 1000.0) as u64 % 500;
            tokio::time::sleep(std::time::Duration::from_millis(300 + frac)).await;
        }
        match client().get(url).send().await {
            Ok(resp) => {
                let status = resp.status();
                let body = match resp.text().await {
                    Ok(b) => b,
                    Err(e) => {
                        last_err = format!("Read error: {}", e);
                        continue;
                    }
                };
                if status.is_success() {
                    return serde_json::from_str(&body)
                        .map_err(|e| format!("JSON parse error: {}", e));
                }
                last_err = format!("API returned {}: {}", status, body);
                if !is_pressure(status.as_u16(), &body) {
                    return Err(last_err);
                }
            }
            Err(e) => {
                last_err = format!("HTTP error: {}", e);
            }
        }
    }
    // Both attempts failed on a retryable class → endpoint pressure.
    crate::mcp::loop_util::report_failure();
    Err(last_err)
}

/// Process-global URL cells shared by every CosmosClient (and the
/// GuildApiClient, which clones the guild_api Arc). A guild switch calls
/// `reload_all()` once and every client — including the long-lived MCP
/// handler instance — sees the new URLs immediately.
static REACTOR_API_CELL: OnceLock<Arc<RwLock<String>>> = OnceLock::new();
static GUILD_API_CELL: OnceLock<Arc<RwLock<String>>> = OnceLock::new();

fn reactor_api_cell() -> &'static Arc<RwLock<String>> {
    REACTOR_API_CELL.get_or_init(|| {
        let url = guild_config::get_active_guild_config()
            .map(|c| c.reactor_api)
            .unwrap_or_else(|| "http://localhost:1317".to_string());
        Arc::new(RwLock::new(url))
    })
}

/// The active guild's LCD base (no trailing slash) — what every read and,
/// in native sign mode, every broadcast goes to.
pub(crate) fn reactor_api_base() -> String {
    reactor_api_cell().read().unwrap().trim_end_matches('/').to_string()
}

fn guild_api_cell() -> &'static Arc<RwLock<String>> {
    GUILD_API_CELL.get_or_init(|| {
        let url = guild_config::get_active_guild_config()
            .map(|c| c.guild_api)
            .unwrap_or_else(|| "http://localhost/api".to_string());
        Arc::new(RwLock::new(url))
    })
}

// Serializes endpoint snapshots with reloads; never held across a network read.
static CONNECTION_REVISION: std::sync::Mutex<u64> = std::sync::Mutex::new(0);

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) struct ConnectionContext {
    pub revision: u64,
    pub reactor: String,
    pub guild: String,
}

pub(crate) fn connection_context() -> ConnectionContext {
    let revision = CONNECTION_REVISION.lock().unwrap();
    ConnectionContext {
        revision: *revision,
        reactor: reactor_api_base(),
        guild: guild_api_cell().read().unwrap().clone(),
    }
}

/// Re-read the active guild config into the global URL cells.
/// Call after any change to the active guild.
pub fn reload_all() {
    let mut revision = CONNECTION_REVISION.lock().unwrap();
    if let Some(c) = guild_config::get_active_guild_config() {
        *reactor_api_cell().write().unwrap() = c.reactor_api;
        *guild_api_cell().write().unwrap() = c.guild_api;
    }
    *revision = revision.wrapping_add(1);
}

/// Typed Cosmos REST API client for querying game state.
/// URLs come from the active guild config.
///
/// `reactor_api` is the Cosmos LCD (canonical chain reads).
/// `guild` is the Symfony backend exposing extended catalog/stat/work endpoints.
#[derive(Clone)]
pub struct CosmosClient {
    reactor_api: Arc<RwLock<String>>,
    guild_api: Arc<RwLock<String>>,
    pub guild: GuildApiClient,
}

impl CosmosClient {
    pub fn new() -> Self {
        let reactor_api = Arc::clone(reactor_api_cell());
        let guild_api = Arc::clone(guild_api_cell());
        let guild = GuildApiClient::new(Arc::clone(&guild_api));

        Self {
            reactor_api,
            guild_api,
            guild,
        }
    }

    /// Reload URLs from the active guild config (e.g., after switching guilds)
    pub fn reload_config(&self) {
        reload_all();
    }

    /// Map entity type name to Cosmos REST API path segment
    fn entity_path(entity_type: &str) -> Result<&str, String> {
        match entity_type {
            "player" => Ok("player"),
            "planet" => Ok("planet"),
            "struct" => Ok("struct"),
            "struct_type" => Ok("struct_type"),
            "fleet" => Ok("fleet"),
            "guild" => Ok("guild"),
            "reactor" => Ok("reactor"),
            "substation" => Ok("substation"),
            "provider" => Ok("provider"),
            "agreement" => Ok("agreement"),
            "allocation" => Ok("allocation"),
            // Keyed `{destinationId}/{address}`, not by a single id — so a
            // by-id read passes both segments as one `id` string. The LIST
            // endpoint is a full scan, but the whole galaxy holds a few dozen
            // infusions, so one page covers it.
            "infusion" => Ok("infusion"),
            // One player's daily steps (v0.24), by player id.
            "production" => Ok("production/player"),
            other => Err(format!("Unknown entity type: {}", other)),
        }
    }

    /// Every coin an address holds, straight from the bank module.
    ///
    /// `playerInventory.rocks` is a single `Coin` and is always `ualpha`, so it
    /// structurally cannot show a player's guild tokens (`uguild.<id>`). This
    /// bypasses `entity_path` — it is a Cosmos SDK endpoint, not a Structs one.
    /// Returns the raw `balances` array: `[{denom, amount}, …]`.
    pub async fn bank_balances(&self, address: &str) -> Result<Vec<Value>, String> {
        let base = self.reactor_api.read().unwrap().clone();
        let url = format!(
            "{}/cosmos/bank/v1beta1/balances/{}",
            base.trim_end_matches('/'),
            address
        );
        let v = get_json(&url).await?;
        Ok(v.get("balances")
            .and_then(|b| b.as_array())
            .cloned()
            .unwrap_or_default())
    }

    /// The protocol vault of an owner (`1-N` player or `0-N` guild), v0.22+:
    /// `(address, provisioned)`. The address is deterministic and returned
    /// before provisioning; liquid Alpha and guild tokens live here, not at
    /// any signing address.
    pub async fn vault(&self, owner_id: &str) -> Result<(String, bool), String> {
        let base = self.reactor_api.read().unwrap().clone();
        let v = get_json(&format!("{}/structs/vault/{}", base.trim_end_matches('/'), owner_id)).await?;
        let addr = v.get("address").and_then(|a| a.as_str()).unwrap_or("").to_string();
        if addr.is_empty() {
            return Err(format!("vault query for {owner_id} returned no address"));
        }
        Ok((addr, v.get("provisioned").and_then(|p| p.as_bool()).unwrap_or(false)))
    }

    /// The player a REGISTERED signing address belongs to, or `None` for any
    /// other address (a vault, a module, an external account).
    pub async fn address_player(&self, address: &str) -> Result<Option<String>, String> {
        Ok(self.address_record(address).await?.0)
    }

    /// `(player, permission bits)` of a signing address. Since v0.22 the
    /// SIGNING KEY must hold each operation's bit itself (token transfer,
    /// infuse, defuse, migrate…); a grant on the player object does not
    /// supply a missing key bit.
    pub async fn address_record(&self, address: &str) -> Result<(Option<String>, u64), String> {
        let base = self.reactor_api.read().unwrap().clone();
        let v = get_json(&format!("{}/structs/address/{}", base.trim_end_matches('/'), address)).await?;
        let player = v.get("playerId").and_then(|p| p.as_str()).filter(|s| !s.is_empty()).map(String::from);
        let perms = v
            .get("permissions")
            .and_then(|p| p.as_str().and_then(|s| s.parse().ok()).or_else(|| p.as_u64()))
            .unwrap_or(0);
        Ok((player, perms))
    }

    /// Raw LCD GET for endpoints that are NOT Structs entities — the Cosmos SDK
    /// modules the game abstracts over. Reactor infusion IS staking delegation,
    /// so the in-flight state of a defusion (unbonding) or a migration
    /// (redelegation) exists only in `/cosmos/staking/...`: the Infusion record
    /// carries a `defusing` total but neither the creation height that
    /// `MsgReactorCancelDefusion` requires nor the completion time.
    ///
    /// `path` is absolute-from-root, e.g. "/cosmos/staking/v1beta1/params".
    pub async fn lcd_get(&self, path: &str) -> Result<Value, String> {
        let base = self.reactor_api.read().unwrap().clone();
        get_json(&format!("{}{}", base.trim_end_matches('/'), path)).await
    }

    /// Read a paginated LCD collection without treating a missing or repeated page as empty.
    pub async fn lcd_rows(&self, path: &str, field: &str) -> Result<Vec<Value>, String> {
        let first = format!("{path}?pagination.limit=200");
        let mut url = first.clone();
        let mut rows = Vec::new();
        let mut seen = std::collections::HashSet::new();
        loop {
            let page = self.lcd_get(&url).await?;
            let records = page.get(field).and_then(Value::as_array)
                .ok_or_else(|| format!("{field} list missing from chain response"))?;
            rows.extend(records.iter().cloned());
            match page.pointer("/pagination/next_key") {
                None | Some(Value::Null) => return Ok(rows),
                Some(Value::String(key)) if key.is_empty() => return Ok(rows),
                Some(Value::String(key)) if seen.insert(key.clone()) => {
                    url = format!("{first}&pagination.key={}", encode_pagination_key(key));
                }
                _ => return Err(format!("Invalid or repeated {field} page cursor")),
            }
        }
    }

    /// Bulk LCD GET for whole-store page walks (`mcp::perception`). Returns
    /// the body plus the chain height and server wall-clock the page was
    /// served at (`grpc-metadata-x-cosmos-block-height`, `x-server-time`), so
    /// a snapshot can be ordered against GRASS frames.
    ///
    /// Uses its own HTTP client: the shared one is tuned for thousands of
    /// tiny entity reads (15 s timeout), while a 60k-row page is ~2.5 MB and
    /// takes 1–6 s on a quiet node — a loaded node would trip the small
    /// timeout and turn one big read into a retry storm. Not retried here:
    /// the caller decides whether a failed snapshot matters.
    pub async fn lcd_get_bulk(&self, path: &str) -> Result<(Value, u64, f64), String> {
        self.lcd_get_bulk_at(path, None).await
    }

    /// [`lcd_get_bulk`](Self::lcd_get_bulk) answered AT `height`: the
    /// `x-cosmos-block-height` request header makes the node serve that
    /// block's state (within its pruning window). A pinned read whose answer
    /// comes back at any other height is refused, never mixed in.
    pub async fn lcd_get_bulk_at(&self, path: &str, height: Option<u64>) -> Result<(Value, u64, f64), String> {
        note_lcd_request_for(path);
        static BULK_CLIENT: OnceLock<Client> = OnceLock::new();
        let c = BULK_CLIENT.get_or_init(|| {
            Client::builder()
                .connect_timeout(std::time::Duration::from_secs(5))
                .timeout(std::time::Duration::from_secs(90))
                .pool_max_idle_per_host(4)
                .build()
                .expect("failed to build bulk HTTP client")
        });
        let base = self.reactor_api.read().unwrap().clone();
        let url = format!("{}{}", base.trim_end_matches('/'), path);
        let mut req = c.get(&url);
        if let Some(h) = height {
            req = req.header("x-cosmos-block-height", h.to_string());
        }
        let resp = req.send().await.map_err(|e| format!("HTTP error: {}", e))?;
        let status = resp.status();
        let served_at = resp
            .headers()
            .get("grpc-metadata-x-cosmos-block-height")
            .and_then(|h| h.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);
        if let Some(h) = height {
            if status.is_success() && served_at != h {
                return Err(format!("pinned read at {h} was served at {served_at} — refusing a mixed-height page"));
            }
        }
        let height = served_at;
        let server_time = resp
            .headers()
            .get("x-server-time")
            .and_then(|h| h.to_str().ok())
            .and_then(|s| s.parse::<f64>().ok())
            .unwrap_or(0.0);
        let body = resp.text().await.map_err(|e| format!("Read error: {}", e))?;
        if !status.is_success() {
            if is_pressure(status.as_u16(), &body) {
                crate::mcp::loop_util::report_failure();
            }
            return Err(format!("API returned {}: {}", status, body.chars().take(300).collect::<String>()));
        }
        let v: Value = serde_json::from_str(&body).map_err(|e| format!("JSON parse error: {}", e))?;
        Ok((v, height, server_time))
    }

    /// The permission bitmask player `player_id` holds on object `object_id`.
    ///
    /// Permission records are keyed `{objectId}@{playerId}`, so this is a plain
    /// by-id read — and a MISSING record answers `0` rather than 404, which is
    /// exactly the "holds nothing" answer callers want. Bypasses `entity_path`:
    /// the id carries an `@`, which is percent-encoded so it can never be read
    /// as a userinfo separator.
    pub async fn permission_value(&self, object_id: &str, player_id: &str) -> Result<u64, String> {
        let base = self.reactor_api.read().unwrap().clone();
        let url = format!(
            "{}/structs/permission/{}%40{}",
            base.trim_end_matches('/'),
            object_id,
            player_id
        );
        let v = get_json(&url).await?;
        Ok(v.get("permissionRecord")
            .and_then(|r| r.get("value"))
            .and_then(|x| x.as_str().and_then(|s| s.parse().ok()).or_else(|| x.as_u64()))
            .unwrap_or(0))
    }

    /// Every address holding `denom`, as `(address, base_units)` pairs,
    /// straight from the bank module — the only denom-scoped bulk balance
    /// read anywhere in the stack. The Guild API's roster/search "alpha"
    /// columns sum EVERY denom (no `denom=` filter in their SQL), so guild
    /// tokens masquerade as alpha there; this is the honest source.
    pub async fn denom_owners(
        &self,
        denom: &str,
        max_pages: usize,
    ) -> Result<(Vec<(String, f64)>, bool), String> {
        let base = self.reactor_api.read().unwrap().clone();
        let base = base.trim_end_matches('/').to_string();
        let mut out: Vec<(String, f64)> = Vec::new();
        let mut next_key: Option<String> = None;
        for page in 0..max_pages {
            let mut url = format!(
                "{}/cosmos/bank/v1beta1/denom_owners/{}?pagination.limit=1000",
                base, denom
            );
            if let Some(k) = &next_key {
                url.push_str(&format!("&pagination.key={}", encode_pagination_key(k)));
            }
            let v = get_json(&url).await?;
            for row in v
                .get("denom_owners")
                .and_then(|d| d.as_array())
                .map(|a| a.as_slice())
                .unwrap_or(&[])
            {
                let addr = row.get("address").and_then(|a| a.as_str()).unwrap_or("");
                let amount = row
                    .get("balance")
                    .and_then(|b| b.get("amount"))
                    .and_then(|x| {
                        x.as_f64()
                            .or_else(|| x.as_str().and_then(|s| s.parse().ok()))
                    })
                    .unwrap_or(0.0);
                if !addr.is_empty() && amount > 0.0 {
                    out.push((addr.to_string(), amount));
                }
            }
            next_key = v
                .get("pagination")
                .and_then(|p| p.get("next_key"))
                .and_then(|k| k.as_str())
                .filter(|s| !s.is_empty())
                .map(String::from);
            if next_key.is_none() {
                return Ok((out, false));
            }
            if page + 1 == max_pages {
                return Ok((out, true));
            }
        }
        Ok((out, false))
    }

    /// Every permission record naming `player_id` as the GRANTEE, as
    /// `(object_id, value)` pairs, plus whether the scan hit `max_pages`.
    ///
    /// The LCD filter is applied AFTER pagination: each page is a slice of the
    /// whole permission store that happens to be filtered down to the matches
    /// inside it. An empty page therefore means "no matches in this slice", NOT
    /// "no more matches" — the scan must follow `next_key` to exhaustion or it
    /// silently reports far fewer grants than exist. `max_pages` bounds a
    /// runaway store; hitting it is reported so the caller can say so.
    pub async fn permissions_by_player(
        &self,
        player_id: &str,
        max_pages: usize,
    ) -> Result<(Vec<(String, u64)>, bool), String> {
        let base = self.reactor_api.read().unwrap().clone();
        let base = base.trim_end_matches('/').to_string();
        let mut out: Vec<(String, u64)> = Vec::new();
        let mut next_key: Option<String> = None;
        for page in 0..max_pages {
            let mut url = format!(
                "{}/structs/permission/player/{}?pagination.limit=1000",
                base, player_id
            );
            if let Some(k) = &next_key {
                url.push_str(&format!("&pagination.key={}", encode_pagination_key(k)));
            }
            let v = get_json(&url).await?;
            out.extend(parse_permission_page(&v, player_id));
            next_key = v
                .get("pagination")
                .and_then(|p| p.get("next_key"))
                .and_then(|k| k.as_str())
                .filter(|s| !s.is_empty())
                .map(String::from);
            if next_key.is_none() {
                return Ok((out, false));
            }
            if page + 1 == max_pages {
                return Ok((out, true));
            }
        }
        Ok((out, true))
    }

    /// Query a single entity by type and ID
    /// Snapshot-first entity read — THE way to read a struct / planet /
    /// player / fleet. Answers from the perception snapshot (LCD entity
    /// shape, GRASS-fresh) and only reaches an API on a miss, folding the
    /// result in. Other kinds go to the chain as `query_entity` does.
    pub async fn entity(&self, entity_type: &str, id: &str) -> Result<Value, String> {
        crate::mcp::perception::entity(self, entity_type, id).await
    }

    /// A guild / substation / allocation / provider / agreement / reactor /
    /// struct-type record through the shared infra cache (`mcp::infra`):
    /// memory while fresh, dropped when our own act changes these stores.
    /// THE way to read one for a window or a plan; a read that decides a
    /// signature uses `query_entity`.
    pub async fn infra_entity(&self, entity_type: &str, id: &str) -> Result<Value, String> {
        crate::mcp::infra::entity(self, entity_type, id).await
    }

    /// Every row of one of those stores through the shared infra cache.
    pub async fn infra_list(&self, entity_type: &str, list_key: &str) -> Result<Vec<Value>, String> {
        crate::mcp::infra::list(self, entity_type, list_key).await
    }

    /// [`Self::infra_list`] read from the network now (a "create it if it is
    /// not there" decision), refreshing the cache.
    pub async fn infra_list_live(&self, entity_type: &str, list_key: &str) -> Result<Vec<Value>, String> {
        crate::mcp::infra::list_live(self, entity_type, list_key).await
    }

    /// The chain's own answer, always a network read. Prefer `entity` unless
    /// the chain must be the authority (a send guard, a pre-sign failover).
    pub async fn query_entity(&self, entity_type: &str, id: &str) -> Result<Value, String> {
        let path = Self::entity_path(entity_type)?;
        let base = self.reactor_api.read().unwrap().clone();
        let url = format!("{}/structs/{}/{}", base, path, id);
        get_json(&url).await
    }

    /// List entities of a given type with optional pagination
    pub async fn list_entities(
        &self,
        entity_type: &str,
        pagination_key: Option<&str>,
        limit: Option<u32>,
    ) -> Result<Value, String> {
        let path = Self::entity_path(entity_type)?;
        let base = self.reactor_api.read().unwrap().clone();
        let mut url = format!("{}/structs/{}", base, path);

        let mut params = vec![];
        if let Some(key) = pagination_key {
            params.push(format!("pagination.key={}", encode_pagination_key(key)));
        }
        if let Some(limit) = limit {
            params.push(format!("pagination.limit={}", limit));
        }
        if !params.is_empty() {
            url = format!("{}?{}", url, params.join("&"));
        }
        get_json(&url).await
    }

    /// Every row of a Structs store, following `next_key`. Since v0.22.0 the
    /// chain clamps every Structs-module page to [`LCD_MAX_PAGE`] rows and
    /// always answers `pagination.total = 0`, so a single `limit=2000` read
    /// silently returns only the first 1000 rows in key order.
    pub async fn list_all_entities(&self, entity_type: &str, list_key: &str) -> Result<Vec<Value>, String> {
        let mut rows = Vec::new();
        let mut key: Option<String> = None;
        for _ in 0..LCD_MAX_PAGES_PER_WALK {
            let page = self.list_entities(entity_type, key.as_deref(), Some(LCD_MAX_PAGE)).await?;
            if let Some(Value::Array(a)) = page.get(list_key) {
                rows.extend(a.iter().cloned());
            }
            key = page
                .get("pagination")
                .and_then(|p| p.get("next_key"))
                .and_then(|k| k.as_str())
                .filter(|k| !k.is_empty())
                .map(String::from);
            if key.is_none() {
                return Ok(rows);
            }
        }
        Err(format!("{entity_type} store longer than {LCD_MAX_PAGES_PER_WALK} pages"))
    }

}

/// The v0.22.0 chain's hard cap on a Structs-module query page.
pub const LCD_MAX_PAGE: u32 = 1000;
/// Safety bound for [`CosmosClient::list_all_entities`].
const LCD_MAX_PAGES_PER_WALK: usize = 200;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn lcd_rows_reads_each_page_and_rejects_a_missing_collection() {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        use tokio::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            for (suffix, page) in [
                ("", json!({"Agreement":[{"id":"11-1"}],"pagination":{"next_key":"+/="}})),
                ("&pagination.key=%2B%2F%3D", json!({"Agreement":[{"id":"11-2"}],"pagination":{"next_key":null}})),
                ("", json!({"pagination":{"next_key":null}})),
            ] {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut reader = BufReader::new(&mut stream);
                let mut line = String::new();
                reader.read_line(&mut line).await.unwrap();
                assert_eq!(line.trim(), format!("GET /structs/agreement_by_provider/10-1?pagination.limit=200{suffix} HTTP/1.1"));
                loop {
                    line.clear();
                    if reader.read_line(&mut line).await.unwrap() == 0 || line.trim().is_empty() { break; }
                }
                let body = page.to_string();
                let response = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                stream.write_all(response.as_bytes()).await.unwrap();
            }
        });
        let mut client = CosmosClient::new();
        client.reactor_api = Arc::new(RwLock::new(base));
        let path = "/structs/agreement_by_provider/10-1";
        assert_eq!(client.lcd_rows(path, "Agreement").await.unwrap(), vec![json!({"id":"11-1"}),json!({"id":"11-2"})]);
        assert!(client.lcd_rows(path, "Agreement").await.unwrap_err().contains("list missing"));
        server.await.unwrap();
    }

    /// The chain's "no such object" is a 500. It is an answer, not a fault.
    #[test]
    fn an_absent_object_is_not_endpoint_pressure() {
        let gone = r#"{"code":2, "message":"codespace structs code 1050: object not found", "details":[]}"#;
        assert!(is_absent_object(gone));
        assert!(is_absent_object(&format!("API returned 500 Internal Server Error: {gone}")));
        assert!(!is_pressure(500, gone));
        // Everything that IS the endpoint struggling still counts.
        assert!(is_pressure(500, r#"{"code":13,"message":"runtime error"}"#));
        assert!(is_pressure(502, "<html>Bad Gateway</html>"));
        assert!(is_pressure(503, "upstream host not found"));
        assert!(is_pressure(429, "slow down"));
        // And a plain refusal still does not.
        assert!(!is_pressure(404, r#"{"code":5,"message":"player (1-9) not found"}"#));
        assert!(!is_pressure(400, "bad request"));
    }

    #[test]
    fn a_tally_counts_routes_with_ids_folded() {
        let t = PathTally::new();
        t.note("http://crew.oh.energy/api/struct-defender/protected/5-123?page=1");
        t.note("http://crew.oh.energy/api/struct-defender/protected/5-9");
        t.note("http://crew.oh.energy/api/planet-activity/planet/2-7/event/41");
        let report = t.report(8, (3, 3, 0));
        let top = &report["top_paths"];
        assert_eq!(top[0]["path"], "api/struct-defender/protected/{id}");
        assert_eq!(top[0]["count"], 2);
        assert_eq!(top[1]["path"], "api/planet-activity/planet/{id}/event/{id}");
    }

    #[test]
    fn path_report_dates_the_ranked_minute_even_when_idle() {
        let t = PathTally::new();
        assert!(t.report(8, (0, 0, 0))["top_paths_at_ms"].is_null());
        let mut buckets = t.0.lock().unwrap();
        buckets.0 = 100;
        buckets.1.insert("current".into(), 4);
        drop(buckets);
        assert_eq!(t.report(8, (4, 4, 0))["top_paths_at_ms"], 6_000_000);
        t.0.lock().unwrap().2.insert("previous".into(), 3);
        let report = t.report(8, (7, 0, 0));
        assert_eq!(report["top_paths_at_ms"], 5_940_000);
        assert_eq!(report["top_paths"][0]["path"], "previous");
        assert_eq!(report["last_minute"], 0);
    }

    /// Shape mirrors a live LCD page: `value` is a STRING, and the page is a
    /// slice of the whole permission store, so it carries other players' rows.
    fn page() -> Value {
        json!({
            "permissionRecords": [
                { "permissionId": "1-2562@1-194", "value": "33554431" },
                { "permissionId": "6-53@1-194", "value": "2062" },
                { "permissionId": "1-300@1-1940", "value": "33554431" },
                { "permissionId": "1-301@1-19", "value": "33554431" },
                { "permissionId": "1-302@1-1", "value": "1" },
                { "malformed": true }
            ],
            "pagination": { "next_key": "abc", "total": "0" }
        })
    }

    #[test]
    fn keeps_only_whole_token_grantee_matches() {
        let got = parse_permission_page(&page(), "1-194");
        assert_eq!(
            got,
            vec![("1-2562".to_string(), 33_554_431), ("6-53".to_string(), 2062)],
            "1-1940 and 1-19 share a prefix with 1-194 and must not match"
        );
    }

    #[test]
    fn a_page_with_no_matches_is_empty_not_an_error() {
        assert!(parse_permission_page(&page(), "1-99999").is_empty());
        assert!(parse_permission_page(&json!({}), "1-194").is_empty());
    }

    #[test]
    fn pagination_key_is_query_safe() {
        // A raw base64 next_key would break the query string at '+', '/', '='.
        assert_eq!(encode_pagination_key("MS0xOTY0QDEtM+/="), "MS0xOTY0QDEtM%2B%2F%3D");
    }
}
