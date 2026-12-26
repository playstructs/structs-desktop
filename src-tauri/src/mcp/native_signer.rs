//! Native virtual-player signer — signs and broadcasts in Rust, replacing the
//! `signAndBroadcastAs` round-trip through the game webview for every account
//! this app derives (HD index >= 1).
//!
//! WHY. Every virtual-player transaction used to be a Rust → JS → Rust
//! round-trip: emit `structs:vplayer-request`, wait for the webview's CosmJS
//! client to derive the key, connect, sign and broadcast, then resolve a
//! oneshot. The webview is a fine game client and a poor signing service: it
//! stopped answering while every health signal stayed green (2026-08-20,
//! 18 minutes of zero writes), saturated WebKit's per-host connection pool
//! until the WebContent process died, capped the whole system at ~0.66
//! signs/s behind a 60 s bound, and on a second-device install signed with an
//! address the chain did not consider the primary. None of that is
//! cryptography. This module keeps the same contract — the same
//! `{index, type_url, payload}` in, the same `{code, transactionHash, height,
//! rawLog}` out, the same error vocabulary (so `tx_retry::classify` and the
//! ledger see no difference) — and does the work in-process.
//!
//! CUSTODY. The mnemonic is handed over ONCE by the signed-in webview
//! (`native_signer_import`, called from structs-config.js), verified against
//! the device address the game is signed in as, and stored in the OS keychain
//! (service "Structs Desktop"). The webapp already keeps it in plaintext inside
//! the `gameState` localStorage entry, so this is strictly better custody, not
//! a new exposure. In memory only the BIP39 seed is held (zeroized on drop); a
//! signing key is derived per sign at `m/44'/118'/0'/0/N` and dropped before
//! the first await.
//!
//! SEQUENCE. One tracker per account, seeded from the LCD auth query, advanced
//! on mempool acceptance and reset from the chain's own "expected N" whenever
//! it disagrees. The per-account mutex is shared with the JS bridge so the two
//! paths can never race one account; a bounded gate caps the fan-out.
//!
//! TRANSPORT. Plain LCD REST on the base every read already uses:
//! `POST /cosmos/tx/v1beta1/txs` in BROADCAST_MODE_SYNC (the CheckTx result,
//! so ante errors such as "zero charge this block" surface immediately) and
//! `GET /cosmos/tx/v1beta1/txs/{hash}` for inclusion (async mode instead reads
//! each block's results once: `txs?query=tx.height=H`). Nothing touches :26657,
//! no websocket, no browser pool.
//!
//! OPT-IN. `sign_mode` "native" waits for inclusion; "native_async" returns
//! on acceptance and settles through `tx_settled` events like the JS async
//! path. Until the key has been imported both fall back to the JS bridge so
//! nothing stalls; the fallback is counted and logged, and `structs_system
//! status` shows the signer's state.

use base64::Engine;
use dashmap::DashMap;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex, RwLock};
use std::time::Duration;
use tokio::sync::Semaphore;
use zeroize::Zeroizing;

use cosmrs::crypto::secp256k1::SigningKey;
use cosmrs::tx::{Body, Fee, SignDoc, SignerInfo};
use cosmrs::{Any, Coin};

const KEYCHAIN_SERVICE: &str = "Structs Desktop";
const KEYCHAIN_USER: &str = "signing-mnemonic";
const BECH32_PREFIX: &str = "structs";
/// Same fee the webapp's queue uses (`constants/Fee.js`): zero ualpha, 500k gas.
const FEE_DENOM: &str = "ualpha";
const GAS_LIMIT: u64 = 500_000;
/// The chain's free gas meter for a pure-Structs tx (structsd v0.23.0
/// app/ante/gas_router.go `DefaultFreeGasCap`); the most a tx declares.
const FREE_GAS_CAP: u64 = 20_000_000;
/// The chain's message cap per tx (app/ante/msg_count.go `DefaultMaxMsgCount`).
pub const MAX_MSGS_PER_TX: usize = 40;
const BROADCAST_TIMEOUT_SECS: u64 = 20;
/// Inclusion wait in sync mode — stays under the 60 s bound every caller uses.
const INCLUSION_TIMEOUT_MS: u64 = 55_000;
const INCLUSION_POLL_MS: u64 = 1_500;
/// Async-mode settlement watch, mirroring `_vpWatchSettlement` in the patch.
const SETTLE_TIMEOUT_MS: u64 = 90_000;
/// Concurrent native signs. The chain's tx gate (`tx_gate`) already orders
/// admission; this only bounds the HTTP fan-out against one LCD.
static NATIVE_GATE: Semaphore = Semaphore::const_new(16);

static SEED: RwLock<Option<Zeroizing<[u8; 64]>>> = RwLock::new(None);
static DEVICE_ADDRESS: RwLock<Option<String>> = RwLock::new(None);
static KEY_SOURCE: RwLock<&'static str> = RwLock::new("none");
static LAST_ERROR: Mutex<Option<String>> = Mutex::new(None);
static SIGNS_OK: AtomicU64 = AtomicU64::new(0);
static SIGNS_FAILED: AtomicU64 = AtomicU64::new(0);
/// Broadcasts re-sent after the request itself failed. Telemetry.
static BROADCAST_RESENDS: AtomicU64 = AtomicU64::new(0);
static SEQ_RESETS: AtomicU64 = AtomicU64::new(0);
static FALLBACKS: AtomicU64 = AtomicU64::new(0);
static LAST_FALLBACK_LOG_MS: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Copy, Debug)]
struct AccountState {
    number: u64,
    sequence: u64,
}

/// address → (account_number, next sequence).
static ACCOUNTS: LazyLock<DashMap<String, AccountState>> = LazyLock::new(DashMap::new);
/// LCD base → chain id (a guild switch changes the base, never the id under it).
static CHAIN_IDS: LazyLock<DashMap<String, String>> = LazyLock::new(DashMap::new);

fn now_ms() -> f64 {
    crate::hasher::types::now_millis()
}

fn hd_path(index: u32) -> String {
    format!("m/44'/118'/0'/0/{index}")
}

fn seed_from_mnemonic(mnemonic: &str) -> Result<Zeroizing<[u8; 64]>, String> {
    // BIP39 wants single spaces and lowercase; the game's mnemonic is already
    // normalised but a pasted one may not be.
    let normalised: Zeroizing<String> =
        Zeroizing::new(mnemonic.split_whitespace().map(|w| w.to_lowercase()).collect::<Vec<_>>().join(" "));
    let m = bip39::Mnemonic::parse_in_normalized(bip39::Language::English, &normalised)
        .map_err(|e| format!("invalid mnemonic: {e}"))?;
    Ok(Zeroizing::new(m.to_seed("")))
}

fn derive(seed: &[u8], index: u32) -> Result<(SigningKey, String), String> {
    let path: cosmrs::bip32::DerivationPath =
        hd_path(index).parse().map_err(|e| format!("bad HD path for index {index}: {e}"))?;
    let key = SigningKey::derive_from_path(seed, &path).map_err(|e| format!("key derivation failed: {e}"))?;
    let address = key
        .public_key()
        .account_id(BECH32_PREFIX)
        .map_err(|e| format!("address derivation failed: {e}"))?
        .to_string();
    Ok((key, address))
}

/// Is a key loaded? (Not whether native mode is selected — see `sign_mode`.)
pub fn is_ready() -> bool {
    SEED.read().unwrap().is_some()
}

/// The bech32 address at HD index `index`.
/// The device key (HD index 0) and its bech32 address — the account the
/// game window signed in with, and the one the guild server's
/// `player_address` table knows. Refuses to answer if the derived address
/// is not the address the webview handed over at sign-in.
pub(crate) fn device_key() -> Result<(SigningKey, String), String> {
    let guard = SEED.read().unwrap();
    let seed = guard.as_ref().ok_or("native signer has no key (sign in to the game first)")?;
    let (key, addr) = derive(&seed[..], 0)?;
    if let Some(expected) = DEVICE_ADDRESS.read().unwrap().as_deref() {
        if expected != addr {
            return Err(format!("device key mismatch: derived {addr}, signed-in device is {expected}"));
        }
    }
    Ok((key, addr))
}

/// Sign `text` (UTF-8, secp256k1 over SHA-256) with the key at `index`:
/// (33-byte compressed public key, 64-byte r||s), hex. For proofs the chain or
/// another player's app checks, never for a transaction.
pub(crate) fn sign_text(index: u32, text: &str) -> Result<(String, String), String> {
    let key = if index == 0 {
        device_key()?.0
    } else {
        let guard = SEED.read().unwrap();
        let seed = guard.as_ref().ok_or("native signer has no key (sign in to the game first)")?;
        derive(&seed[..], index)?.0
    };
    let sig = key.sign(text.as_bytes()).map_err(|e| format!("signing failed: {e}"))?;
    Ok((hex::encode(key.public_key().to_bytes()), hex::encode(sig.to_bytes())))
}

pub fn address(index: u32) -> Result<String, String> {
    let guard = SEED.read().unwrap();
    let seed = guard.as_ref().ok_or("native signer has no key")?;
    derive(&seed[..], index).map(|(_, a)| a)
}

fn install_seed(seed: Zeroizing<[u8; 64]>, source: &'static str) -> Result<String, String> {
    let (_, addr0) = derive(&seed[..], 0)?;
    *SEED.write().unwrap() = Some(seed);
    *DEVICE_ADDRESS.write().unwrap() = Some(addr0.clone());
    *KEY_SOURCE.write().unwrap() = source;
    ACCOUNTS.clear();
    Ok(addr0)
}

// ── Keychain ─────────────────────────────────────────────────────────────────

fn keychain_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_USER).map_err(|e| e.to_string())
}

fn keychain_read() -> Result<Option<Zeroizing<String>>, String> {
    match keychain_entry()?.get_password() {
        Ok(p) => Ok(Some(Zeroizing::new(p))),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Load the key from the keychain at startup, off the main thread (the first
/// access can block on a keychain prompt for unsigned builds).
pub fn init() {
    std::thread::spawn(|| match keychain_read() {
        Ok(Some(m)) => match seed_from_mnemonic(&m).and_then(|s| install_seed(s, "keychain")) {
            Ok(a) => eprintln!("[Structs NativeSigner] key loaded from keychain (device address {a})"),
            Err(e) => eprintln!("[Structs NativeSigner] keychain entry unusable: {e}"),
        },
        Ok(None) => eprintln!(
            "[Structs NativeSigner] no key in keychain yet — native sign mode falls back to the webview until the game signs in"
        ),
        Err(e) => eprintln!("[Structs NativeSigner] keychain unavailable: {e}"),
    });
}

/// One-time handoff from the signed-in webview. `address` is the device
/// account the game is signed in as; the mnemonic must derive it at index 0
/// or it is refused — the wrong key stored here would sign as strangers.
#[tauri::command]
pub async fn native_signer_import(mnemonic: String, address: Option<String>) -> Result<Value, String> {
    let mnemonic = Zeroizing::new(mnemonic);
    let seed = seed_from_mnemonic(&mnemonic)?;
    let (_, addr0) = derive(&seed[..], 0)?;
    if let Some(expected) = address.as_deref() {
        if expected != addr0 {
            return Err(format!(
                "mnemonic does not derive the signed-in device address ({expected}); refusing to store it"
            ));
        }
    }
    // Keychain writes may prompt on unsigned builds, so write only on change.
    let stored = tauri::async_runtime::spawn_blocking(move || -> Result<bool, String> {
        let existing = keychain_read()?;
        if existing.as_ref().map(|e| e.as_str()) == Some(mnemonic.as_str()) {
            return Ok(false);
        }
        keychain_entry()?.set_password(&mnemonic).map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?;
    let (changed, keychain_error, source) = match stored {
        Ok(changed) => (changed, None, "keychain"),
        // No usable keychain (a Linux box without a secret service, say):
        // sign natively for this session anyway and say so.
        Err(e) => {
            eprintln!("[Structs NativeSigner] keychain write failed, holding the key in memory only: {e}");
            (false, Some(e), "memory")
        }
    };
    install_seed(seed, source)?;
    eprintln!("[Structs NativeSigner] key {} for device address {addr0}", if changed { "stored" } else { "confirmed" });
    Ok(json!({ "ok": true, "address": addr0, "changed": changed, "keychain_error": keychain_error }))
}

/// Remove the key from the keychain and memory. Native mode falls back to the
/// webview until the next import.
#[tauri::command]
pub async fn native_signer_forget() -> Result<Value, String> {
    *SEED.write().unwrap() = None;
    *DEVICE_ADDRESS.write().unwrap() = None;
    *KEY_SOURCE.write().unwrap() = "none";
    ACCOUNTS.clear();
    let deleted = tauri::async_runtime::spawn_blocking(|| match keychain_entry()?.delete_credential() {
        Ok(()) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(e) => Err(e.to_string()),
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(json!({ "ok": true, "deleted": deleted }))
}

#[tauri::command(async)]
pub fn native_signer_status() -> Value {
    health()
}

/// For `structs_system status` / the bridge health block.
pub fn health() -> Value {
    let mode = super::vplayer_bridge::sign_mode();
    let native_mode = mode.starts_with("native");
    json!({
        "key_loaded": is_ready(),
        "key_source": *KEY_SOURCE.read().unwrap(),
        "device_address": DEVICE_ADDRESS.read().unwrap().clone(),
        "mode": mode,
        "active": native_mode && is_ready(),
        "accounts_tracked": ACCOUNTS.len(),
        "signs_ok": SIGNS_OK.load(Ordering::Relaxed),
        "signs_failed": SIGNS_FAILED.load(Ordering::Relaxed),
        "sequence_resets": SEQ_RESETS.load(Ordering::Relaxed),
        "broadcast_resends": BROADCAST_RESENDS.load(Ordering::Relaxed),
        "fallbacks_to_webview": FALLBACKS.load(Ordering::Relaxed),
        "unsettled_async": unsettled_len(),
        "last_error": LAST_ERROR.lock().unwrap().clone(),
        "message_types": super::chain_codec::known_message_types(),
    })
}

/// Native mode is selected but no key is loaded: count it, log it (rate
/// limited), and let the caller take the JS path.
pub fn note_fallback() {
    FALLBACKS.fetch_add(1, Ordering::Relaxed);
    let now = now_ms() as u64;
    let last = LAST_FALLBACK_LOG_MS.load(Ordering::Relaxed);
    if now.saturating_sub(last) > 60_000 {
        LAST_FALLBACK_LOG_MS.store(now, Ordering::Relaxed);
        eprintln!(
            "[Structs NativeSigner] sign_mode is native but no key is loaded — signing through the webview instead (sign in to the game to hand the key over)"
        );
    }
}

// ── Chain reads ──────────────────────────────────────────────────────────────

pub(crate) async fn chain_id(base: &str) -> Result<String, String> {
    if let Some(id) = CHAIN_IDS.get(base) {
        return Ok(id.clone());
    }
    let v = super::cosmos_client::get_json(&format!("{base}/cosmos/base/tendermint/v1beta1/node_info")).await?;
    let id = v
        .pointer("/default_node_info/network")
        .and_then(|n| n.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "node_info did not report a chain id".to_string())?
        .to_string();
    CHAIN_IDS.insert(base.to_string(), id.clone());
    Ok(id)
}

fn parse_account(v: &Value) -> Option<AccountState> {
    let acct = v.get("account")?;
    // BaseAccount carries the fields directly; vesting/module accounts nest
    // them under base_account.
    let base = if acct.get("account_number").is_some() { acct } else { acct.get("base_account")? };
    let num = |k: &str| base.get(k).and_then(|x| x.as_str().and_then(|s| s.parse::<u64>().ok()).or_else(|| x.as_u64()));
    Some(AccountState { number: num("account_number")?, sequence: num("sequence")? })
}

async fn account_state(base: &str, address: &str) -> Result<AccountState, String> {
    if let Some(a) = ACCOUNTS.get(address) {
        return Ok(*a);
    }
    let v = super::cosmos_client::get_json(&format!("{base}/cosmos/auth/v1beta1/accounts/{address}"))
        .await
        .map_err(|e| format!("account lookup for {address} failed: {e}"))?;
    let state = parse_account(&v).ok_or_else(|| format!("account {address} has no account_number/sequence: {v}"))?;
    ACCOUNTS.insert(address.to_string(), state);
    Ok(state)
}

fn bump_sequence(address: &str) {
    if let Some(mut a) = ACCOUNTS.get_mut(address) {
        a.sequence += 1;
    }
}

/// "account sequence mismatch, expected 2239, got 2238: incorrect account sequence" → 2239
fn parse_expected_sequence(raw_log: &str) -> Option<u64> {
    if !raw_log.contains("account sequence") {
        return None;
    }
    let after = raw_log.split("expected ").nth(1)?;
    after.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse().ok()
}

/// A rejection tells us what the chain believes; fold it back into the tracker.
fn on_reject(address: &str, raw_log: &str) {
    if let Some(expected) = parse_expected_sequence(raw_log) {
        ACCOUNTS.entry(address.to_string()).and_modify(|a| a.sequence = expected);
        SEQ_RESETS.fetch_add(1, Ordering::Relaxed);
    } else if raw_log.contains("account") && raw_log.contains("not found") {
        ACCOUNTS.remove(address);
    }
}

// ── Build, sign, broadcast ───────────────────────────────────────────────────

/// Gas a tx of `n` messages declares: the webapp's 500k for one (unchanged),
/// 500k a message for several, never above the chain's free meter. The chain
/// meters a pure-Structs tx against that free meter whatever is declared
/// (gas_router.go), so this only keeps the declaration honest.
fn gas_for(n: usize) -> u64 {
    (GAS_LIMIT.saturating_mul(n.max(1) as u64)).min(FREE_GAS_CAP)
}

fn sign_tx_with(
    seed: &[u8],
    index: u32,
    chain_id: &str,
    acct: AccountState,
    type_url: &str,
    msg_bytes: Vec<u8>,
) -> Result<(Vec<u8>, String), String> {
    sign_tx_with_msgs(seed, index, chain_id, acct, vec![(type_url.to_string(), msg_bytes)])
}

/// One tx carrying `msgs` in order, one signature (every message names the
/// same signer as its creator).
fn sign_tx_with_msgs(
    seed: &[u8],
    index: u32,
    chain_id: &str,
    acct: AccountState,
    msgs: Vec<(String, Vec<u8>)>,
) -> Result<(Vec<u8>, String), String> {
    if msgs.is_empty() {
        return Err("a transaction needs at least one message".into());
    }
    if msgs.len() > MAX_MSGS_PER_TX {
        return Err(format!("{} messages in one transaction, the chain takes {MAX_MSGS_PER_TX}", msgs.len()));
    }
    let (key, address) = derive(seed, index)?;
    let n = msgs.len();
    let body = Body::new(msgs.into_iter().map(|(type_url, value)| Any { type_url, value }), "", 0u32);
    let fee = Fee::from_amount_and_gas(
        Coin { denom: FEE_DENOM.parse().map_err(|e| format!("bad fee denom: {e}"))?, amount: 0 },
        gas_for(n),
    );
    let auth_info = SignerInfo::single_direct(Some(key.public_key()), acct.sequence).auth_info(fee);
    let chain: cosmrs::tendermint::chain::Id = chain_id.parse().map_err(|e| format!("bad chain id {chain_id:?}: {e}"))?;
    let doc = SignDoc::new(&body, &auth_info, &chain, acct.number).map_err(|e| format!("sign doc: {e}"))?;
    let raw = doc.sign(&key).map_err(|e| format!("signing failed: {e}"))?;
    let bytes = raw.to_bytes().map_err(|e| format!("tx encoding failed: {e}"))?;
    Ok((bytes, address))
}

/// Derive, sign and encode with the loaded seed. Synchronous on purpose: the
/// key never lives across an await.
fn build_signed_tx(index: u32, chain_id: &str, acct: AccountState, type_url: &str, msg_bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    let guard = SEED.read().unwrap();
    let seed = guard.as_ref().ok_or("native signer has no key")?;
    sign_tx_with(&seed[..], index, chain_id, acct, type_url, msg_bytes).map(|(b, _)| b)
}

/// [`build_signed_tx`] for several messages in one tx, in order.
fn build_signed_tx_multi(index: u32, chain_id: &str, acct: AccountState, msgs: Vec<(String, Vec<u8>)>) -> Result<Vec<u8>, String> {
    let guard = SEED.read().unwrap();
    let seed = guard.as_ref().ok_or("native signer has no key")?;
    sign_tx_with_msgs(&seed[..], index, chain_id, acct, msgs).map(|(b, _)| b)
}

struct Broadcast {
    code: i64,
    hash: String,
    raw_log: String,
    codespace: String,
}

/// Times one signed tx is sent when the REQUEST itself fails, and the waits
/// between. On 2026-11-08 229 completions (5%) died in ~20 ms with "error
/// sending request" — a pooled connection the node had already closed —
/// first attempt, never retried, each one a solved proof thrown away.
/// Re-sending the same bytes is safe: the chain includes a tx at most once.
const BROADCAST_SEND_TRIES: usize = 3;
const BROADCAST_RETRY_MS: [u64; 2] = [250, 1_000];
/// The SDK's "tx already exists in cache": the mempool already holds these
/// exact bytes, i.e. an earlier send we never heard back from got through.
const CODE_TX_IN_MEMPOOL: i64 = 19;

enum SendError {
    /// The request never completed — safe to send the same bytes again.
    Send(String),
    /// The node answered; its answer stands.
    Answered(String),
}

async fn broadcast(base: &str, tx_bytes: &[u8]) -> Result<Broadcast, String> {
    let mut last = String::new();
    for attempt in 0..BROADCAST_SEND_TRIES {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_millis(BROADCAST_RETRY_MS[attempt - 1])).await;
            BROADCAST_RESENDS.fetch_add(1, Ordering::Relaxed);
        }
        match broadcast_once(base, tx_bytes).await {
            Ok(b) => return Ok(accept_resent(b, attempt > 0, tx_bytes)),
            Err(SendError::Answered(e)) => return Err(e),
            Err(SendError::Send(e)) => last = e,
        }
    }
    Err(last)
}

/// On a RE-send, "already in the mempool" means the first send landed in the
/// mempool after all: that is an acceptance, with the hash of these bytes.
fn accept_resent(b: Broadcast, resent: bool, tx_bytes: &[u8]) -> Broadcast {
    if resent && b.code == CODE_TX_IN_MEMPOOL {
        use sha2::Digest;
        return Broadcast {
            code: 0,
            hash: hex::encode_upper(sha2::Sha256::digest(tx_bytes)),
            raw_log: String::new(),
            codespace: String::new(),
        };
    }
    b
}

async fn broadcast_once(base: &str, tx_bytes: &[u8]) -> Result<Broadcast, SendError> {
    let body = json!({
        "tx_bytes": base64::engine::general_purpose::STANDARD.encode(tx_bytes),
        "mode": "BROADCAST_MODE_SYNC",
    });
    let resp = super::cosmos_client::client()
        .post(format!("{base}/cosmos/tx/v1beta1/txs"))
        .timeout(Duration::from_secs(BROADCAST_TIMEOUT_SECS))
        .json(&body)
        .send()
        .await
        .map_err(|e| SendError::Send(format!("broadcast HTTP error: {e}")))?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| SendError::Send(format!("broadcast read error: {e}")))?;
    let v: Value = serde_json::from_str(&text).map_err(|_| SendError::Answered(format!("broadcast returned {status}: {text}")))?;
    let r = v.get("tx_response").ok_or_else(|| {
        SendError::Answered(format!("broadcast returned {status}: {}", v.get("message").and_then(|m| m.as_str()).unwrap_or(&text)))
    })?;
    Ok(Broadcast {
        code: r.get("code").and_then(|c| c.as_i64()).unwrap_or(-1),
        hash: r.get("txhash").and_then(|h| h.as_str()).unwrap_or("").to_string(),
        raw_log: r.get("raw_log").and_then(|l| l.as_str()).unwrap_or("").to_string(),
        codespace: r.get("codespace").and_then(|c| c.as_str()).unwrap_or("").to_string(),
    })
}

/// The CosmJS `BroadcastTxError` wording — `tx_retry::classify` keys on it.
fn rejection_error(code: i64, codespace: &str, raw_log: &str) -> String {
    format!("Broadcasting transaction failed with code {code} (codespace: {codespace}). Log: {raw_log}")
}

/// What became of a transaction: its code if a block holds it, `None` if not.
/// `Err` is "could not look", which is neither.
pub async fn tx_outcome(hash: &str) -> Result<Option<i64>, String> {
    let base = super::cosmos_client::reactor_api_base();
    Ok(lookup_tx(&base, hash).await?.map(|(code, _, _)| code))
}

/// What the chain answered an accepted transaction with once a block holds it:
/// `Some(Ok)` landed, `Some(Err(why))` refused, `None` not seen within `secs`.
pub async fn tx_verdict(hash: &str, secs: u64) -> Option<Result<(), String>> {
    let base = super::cosmos_client::reactor_api_base();
    for _ in 0..secs.div_ceil(2).max(1) {
        if let Ok(Some((code, _, log))) = lookup_tx(&base, hash).await {
            return Some(if code == 0 { Ok(()) } else { Err(crate::mcp::error_translator::translate_error(&log)) });
        }
        tokio::time::sleep(std::time::Duration::from_secs(2)).await;
    }
    None
}

/// Included tx: (code, height, raw_log). `Ok(None)` = not in a block yet.
async fn lookup_tx(base: &str, hash: &str) -> Result<Option<(i64, u64, String)>, String> {
    let resp = super::cosmos_client::client()
        .get(format!("{base}/cosmos/tx/v1beta1/txs/{hash}"))
        .send()
        .await
        .map_err(|e| format!("tx lookup HTTP error: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| format!("tx lookup read error: {e}"))?;
    if status.as_u16() == 404 {
        return Ok(None);
    }
    let v: Value = serde_json::from_str(&text).map_err(|_| format!("tx lookup returned {status}: {text}"))?;
    match v.get("tx_response") {
        Some(r) => Ok(Some((
            r.get("code").and_then(|c| c.as_i64()).unwrap_or(-1),
            r.get("height").and_then(|h| h.as_str().and_then(|s| s.parse().ok()).or_else(|| h.as_u64())).unwrap_or(0),
            r.get("raw_log").and_then(|l| l.as_str()).unwrap_or("").to_string(),
        ))),
        // The gateway answers "tx not found" as a gRPC NotFound (code 5) too.
        None if v.get("code").and_then(|c| c.as_i64()) == Some(5) => Ok(None),
        None => Err(format!("tx lookup returned {status}: {text}")),
    }
}

pub(super) async fn wait_for_inclusion(base: &str, hash: &str) -> Result<(i64, u64, String), String> {
    let started = now_ms();
    loop {
        tokio::time::sleep(Duration::from_millis(INCLUSION_POLL_MS)).await;
        match lookup_tx(base, hash).await {
            Ok(Some(found)) => return Ok(found),
            Ok(None) => {}
            Err(e) => eprintln!("[Structs NativeSigner] inclusion poll for {hash}: {e}"),
        }
        if now_ms() - started > INCLUSION_TIMEOUT_MS as f64 {
            // CosmJS's TimeoutError wording, so the classifier treats it alike.
            return Err(format!(
                "Transaction with ID {hash} was submitted but was not yet found on the chain. You might want to check later."
            ));
        }
    }
}

/// Push ONE `tx_settled` event in the exact shape the JS watcher pushed, so
/// `note_failed_settlement` ledgers a failure and the board shows it.
async fn push_settled(app: &tauri::AppHandle, hash: &str, u: &Unsettled, status: &str, code: Option<i64>, height: Option<u64>, raw_log: Option<String>, error: Option<String>) {
    let ev = super::event_buffer::GameEvent {
        category: "tx_settled".to_string(),
        subject: format!("{} {}", u.type_url, u.signer),
        detail: json!({
            "action": u.type_url, "status": status, "code": code, "transactionHash": hash,
            "height": height, "error": error, "rawLog": raw_log, "signer": u.signer,
            "async": true, "native": true,
        }),
        timestamp: now_ms(),
    };
    let _ = super::event_buffer::push_game_event(app.clone(), ev).await;
}

/// An accepted async tx not yet seen in a block.
struct Unsettled {
    type_url: String,
    signer: String,
    submitted_ms: f64,
}

/// Async txs awaiting their block, by upper-case hash.
static UNSETTLED: LazyLock<Mutex<std::collections::HashMap<String, Unsettled>>> =
    LazyLock::new(|| Mutex::new(std::collections::HashMap::new()));
static SETTLER_RUNNING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// How often the settler looks for new blocks.
const SETTLE_TICK_MS: u64 = 2_000;
/// Most blocks one tick reads, so a long outage catches up in steps.
const SETTLE_MAX_BLOCKS_PER_TICK: u64 = 20;

/// One block's tx results from `GET /cosmos/tx/v1beta1/txs?query=tx.height=H`:
/// (upper-case hash, code, raw_log), plus the total the node reports. Pure.
fn parse_block_txs(v: &Value) -> (Vec<(String, i64, String)>, usize) {
    let rows: Vec<(String, i64, String)> = v
        .get("tx_responses")
        .and_then(|r| r.as_array())
        .into_iter()
        .flatten()
        .filter_map(|r| {
            let hash = r.get("txhash")?.as_str()?.to_ascii_uppercase();
            let code = r.get("code").and_then(|c| c.as_i64()).unwrap_or(0);
            Some((hash, code, r.get("raw_log").and_then(|l| l.as_str()).unwrap_or("").to_string()))
        })
        .collect();
    let total = crate::mcp::types::numeric_u64(v.get("total")).map(|t| t as usize).unwrap_or(rows.len());
    (rows, total)
}

/// How many txs block `height` carries, from the block itself.
async fn block_tx_count(base: &str, height: u64) -> Result<usize, String> {
    let v = super::cosmos_client::get_json(&format!("{base}/cosmos/base/tendermint/v1beta1/blocks/{height}")).await?;
    Ok(block_tx_count_of(&v))
}

/// The tx count of an LCD block response. Pure.
fn block_tx_count_of(v: &Value) -> usize {
    v.get("block").and_then(|b| b.get("data")).and_then(|d| d.get("txs")).and_then(|t| t.as_array()).map_or(0, |a| a.len())
}

/// Every tx in block `height`, all pages.
///
/// Pages with `page`/`limit`: this endpoint IGNORES `pagination.offset` and
/// answers page 1 every time, which read a 285-tx block as the same 100
/// three times over (2026-11-08). Rows are deduplicated by hash so a repeat
/// page can never pass for a complete block.
async fn block_txs(base: &str, height: u64) -> Result<Vec<(String, i64, String)>, String> {
    const LIMIT: usize = 100;
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for page in 1..=50usize {
        let url = format!("{base}/cosmos/tx/v1beta1/txs?query=tx.height%3D{height}&limit={LIMIT}&page={page}");
        let v = super::cosmos_client::get_json(&url).await?;
        let (rows, total) = parse_block_txs(&v);
        let got = rows.len();
        out.extend(rows.into_iter().filter(|r| seen.insert(r.0.clone())));
        if got < LIMIT || out.len() >= total {
            break;
        }
    }
    Ok(out)
}

/// Async mode: hand the accepted tx to the ONE settler. It reads each new
/// block's results once — a single LCD request per block however many txs
/// are in flight — where a poller per tx cost a request every 3 s each
/// (~50 a second at the throughput async exists for).
fn spawn_settlement_watch(app: tauri::AppHandle, base: String, hash: String, type_url: String, signer: String) {
    UNSETTLED.lock().unwrap().insert(hash.to_ascii_uppercase(), Unsettled { type_url, signer, submitted_ms: now_ms() });
    if SETTLER_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    tokio::spawn(async move {
        // The last block whose results were read; starts one before the
        // node's head when the first tx is handed over.
        let mut done: Option<u64> = None;
        loop {
            tokio::time::sleep(Duration::from_millis(SETTLE_TICK_MS)).await;
            if UNSETTLED.lock().unwrap().is_empty() {
                done = None;
                continue;
            }
            // The node we query answers only up to ITS head; past it an
            // empty list would read as "not in this block".
            let head = match super::chain_health::lcd_head() {
                Some((h, age)) if age < 30_000 => h,
                _ => match super::cosmos_client::get_json(&format!("{base}/cosmos/base/tendermint/v1beta1/blocks/latest")).await {
                    Ok(v) => match super::perception::latest_block_height(&v) {
                        Some(h) => h,
                        None => continue,
                    },
                    Err(_) => continue,
                },
            };
            // One block behind the head: the node indexes a block's txs in
            // the background AFTER it reports the height.
            let head = head.saturating_sub(1);
            let from = done.map_or(head.saturating_sub(1), |d| d + 1);
            let to = head.min(from + SETTLE_MAX_BLOCKS_PER_TICK - 1);
            for h in from..=to {
                // A block is settled only once its index is COMPLETE. On
                // 2026-11-08 the index answered a busy block (37 txs) before
                // it had all of them; the block was marked read, and 640 txs
                // that had landed with code 0 were reported "not in a block".
                let in_block = match block_tx_count(&base, h).await {
                    Ok(n) => n,
                    Err(_) => break,
                };
                let txs = match block_txs(&base, h).await {
                    Ok(t) if t.len() >= in_block => t,
                    _ => break, // index incomplete or unreachable: retry this block next tick
                };
                done = Some(h);
                for (hash, code, raw_log) in txs {
                    let Some(u) = UNSETTLED.lock().unwrap().remove(&hash) else { continue };
                    crate::mcp::loop_util::charged_tx_settled(&hash);
                    let ok = code == 0;
                    let err = (!ok).then(|| if raw_log.is_empty() { format!("code {code}") } else { raw_log.clone() });
                    push_settled(&app, &hash, &u, if ok { "succeeded" } else { "dropped" }, Some(code), Some(h), Some(raw_log), err).await;
                }
            }
            // Only once the settler has caught up can a missing tx be called
            // dropped.
            if done.is_some_and(|d| d >= head) {
                let now = now_ms();
                let expired: Vec<(String, Unsettled)> = {
                    let mut m = UNSETTLED.lock().unwrap();
                    let keys: Vec<String> = m.iter().filter(|(_, u)| now - u.submitted_ms > SETTLE_TIMEOUT_MS as f64).map(|(k, _)| k.clone()).collect();
                    keys.into_iter().filter_map(|k| m.remove(&k).map(|u| (k, u))).collect()
                };
                for (hash, u) in expired {
                    crate::mcp::loop_util::charged_tx_settled(&hash);
                    push_settled(&app, &hash, &u, "dropped", None, None, None, Some("not in a block after 90s".to_string())).await;
                }
            }
        }
    });
}

/// Async txs still waiting for their block. Telemetry.
pub fn unsettled_len() -> usize {
    UNSETTLED.lock().map(|m| m.len()).unwrap_or(0)
}

/// The native signer's half of `Pause signer`: `Some(words)` while paused.
pub fn pause_refusal(type_url: &str, payload: &Value) -> Option<String> {
    super::order_book::paused_refusal(type_url, payload)
}

/// Sign `payload` as HD index `index` and broadcast it. Same result shape and
/// error wording as the JS façade's `signAndBroadcastAs`.
pub async fn sign(
    app: &tauri::AppHandle,
    index: u32,
    type_url: &str,
    payload: Value,
    async_mode: bool,
) -> Result<Value, String> {
    sign_many(app, index, vec![(type_url.to_string(), payload)], async_mode).await
}

/// The `type_url` a settlement names for a tx of `msgs`: the one type when
/// they share it, else each in order joined by `+`.
fn settle_label(type_urls: &[String]) -> String {
    match type_urls.first() {
        Some(first) if type_urls.iter().all(|t| t == first) => first.clone(),
        _ => type_urls.join("+"),
    }
}

/// Sign several messages as HD index `index` in ONE transaction (one
/// signature, one sequence), in order, and broadcast it. The chain runs them
/// all or none. One message is exactly [`sign`]. Same result shape, error
/// wording, sequence tracking and settlement as one message.
pub async fn sign_many(
    app: &tauri::AppHandle,
    index: u32,
    msgs: Vec<(String, Value)>,
    async_mode: bool,
) -> Result<Value, String> {
    if msgs.is_empty() {
        return Err("a transaction needs at least one message".into());
    }
    if msgs.len() > MAX_MSGS_PER_TX {
        return Err(format!("{} messages in one transaction, the chain takes {MAX_MSGS_PER_TX}", msgs.len()));
    }
    // Paused: refused before the account lock, the gate or a key derivation.
    for (type_url, payload) in &msgs {
        if let Some(words) = pause_refusal(type_url, payload) {
            return Err(words);
        }
    }
    // Same per-account lock the JS bridge takes, so the two paths serialise.
    let _acct_guard = super::vplayer_bridge::account_lock(index as i64).lock_owned().await;
    let _permit = NATIVE_GATE.acquire().await.map_err(|_| "native signing gate closed".to_string())?;

    let base = super::cosmos_client::reactor_api_base();
    let chain = chain_id(&base).await?;
    let address = address(index)?;
    let acct = account_state(&base, &address).await?;
    let type_urls: Vec<String> = msgs.iter().map(|(t, _)| t.clone()).collect();
    let mut encoded: Vec<(String, Vec<u8>)> = Vec::with_capacity(msgs.len());
    for (type_url, payload) in &msgs {
        encoded.push((type_url.clone(), super::chain_codec::encode(type_url, payload, &address)?));
    }
    let tx_bytes = if encoded.len() == 1 {
        let (type_url, msg_bytes) = encoded.pop().unwrap();
        build_signed_tx(index, &chain, acct, &type_url, msg_bytes)?
    } else {
        build_signed_tx_multi(index, &chain, acct, encoded)?
    };

    let b = match broadcast(&base, &tx_bytes).await {
        Ok(b) => b,
        Err(e) => {
            SIGNS_FAILED.fetch_add(1, Ordering::Relaxed);
            *LAST_ERROR.lock().unwrap() = Some(e.clone());
            return Err(e);
        }
    };
    if b.code != 0 {
        on_reject(&address, &b.raw_log);
        SIGNS_FAILED.fetch_add(1, Ordering::Relaxed);
        let err = rejection_error(b.code, &b.codespace, &b.raw_log);
        *LAST_ERROR.lock().unwrap() = Some(err.clone());
        return Err(err);
    }
    // Accepted by the mempool: the account's next sequence is spent whether
    // or not this tx lands; a drop shows up as the chain's "expected N" later.
    // One tx is one sequence however many messages it carries.
    bump_sequence(&address);
    SIGNS_OK.fetch_add(1, Ordering::Relaxed);

    if async_mode {
        spawn_settlement_watch(app.clone(), base, b.hash.clone(), settle_label(&type_urls), address);
        return Ok(json!({
            "code": 0, "transactionHash": b.hash, "height": Value::Null, "rawLog": Value::Null,
            "async": true, "native": true,
        }));
    }
    let (code, height, raw_log) = wait_for_inclusion(&base, &b.hash).await?;
    Ok(json!({
        "code": code, "transactionHash": b.hash, "height": height,
        "rawLog": if raw_log.is_empty() { Value::Null } else { Value::String(raw_log) },
        "native": true,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A re-send the mempool already holds is the first send's acceptance,
    /// under the hash of the bytes; a first send's code 19 is not ours to
    /// reinterpret, and any other answer stands.
    #[test]
    fn a_resent_tx_already_in_the_mempool_was_accepted() {
        let b = |code: i64| Broadcast { code, hash: String::new(), raw_log: "tx already exists in cache".into(), codespace: "sdk".into() };
        let bytes = b"signed tx bytes";
        let ok = accept_resent(b(19), true, bytes);
        assert_eq!(ok.code, 0);
        use sha2::Digest;
        assert_eq!(ok.hash, hex::encode_upper(sha2::Sha256::digest(bytes)));
        assert_eq!(ok.hash.len(), 64);
        assert_eq!(accept_resent(b(19), false, bytes).code, 19, "first send: the node's answer stands");
        assert_eq!(accept_resent(b(2022), true, bytes).code, 2022, "a real rejection stands");
    }

    #[test]
    fn one_blocks_results_are_read_by_hash() {
        let v = json!({"tx_responses": [
            {"txhash": "ab12", "code": 0, "height": "7", "raw_log": ""},
            {"txhash": "CD34", "code": 2022, "raw_log": "already discharged"},
            {"code": 0}
        ], "total": "3"});
        let (rows, total) = parse_block_txs(&v);
        assert_eq!(total, 3);
        assert_eq!(rows, vec![("AB12".to_string(), 0, String::new()), ("CD34".to_string(), 2022, "already discharged".to_string())]);
        assert_eq!(parse_block_txs(&json!({})), (vec![], 0));
    }

    #[test]
    fn a_block_is_counted_from_its_own_txs() {
        assert_eq!(block_tx_count_of(&json!({"block": {"data": {"txs": ["a", "b", "c"]}}})), 3);
        assert_eq!(block_tx_count_of(&json!({"block": {"data": {"txs": null}}})), 0);
        assert_eq!(block_tx_count_of(&json!({})), 0);
    }

    /// Throwaway mnemonic; the expected values come from
    /// `structsd keys add --recover --hd-path "m/44'/118'/0'/0/N"`.
    const MNEMONIC: &str = "test test test test test test test test test test test junk";

    #[test]
    fn derives_the_same_addresses_as_structsd() {
        let seed = seed_from_mnemonic(MNEMONIC).unwrap();
        for (index, expected) in [
            (0u32, "structs15yk64u7zc9g9k2yr2wmzeva5qgwxps6yznqgfk"),
            (5, "structs18el2mdgsjwvzezu5cjsyuyx0uru4zrm2ax6xzv"),
            (1234, "structs1fpn38xn3smap4xqhcrrx2sl4vlkd7af3t5va9c"),
        ] {
            assert_eq!(derive(&seed[..], index).unwrap().1, expected, "index {index}");
        }
    }

    #[test]
    fn derives_the_same_public_key_as_structsd() {
        let seed = seed_from_mnemonic(MNEMONIC).unwrap();
        let (key, _) = derive(&seed[..], 5).unwrap();
        let pk = base64::engine::general_purpose::STANDARD.encode(key.public_key().to_bytes());
        assert_eq!(pk, "A3uqIMevMDIwliSqPGF4pMvsTnveRg6dFR86RZBISXIu");
    }

    #[test]
    fn mnemonic_whitespace_and_case_are_normalised() {
        let a = seed_from_mnemonic(MNEMONIC).unwrap();
        let b = seed_from_mnemonic("  Test test\ttest test test test test test test test test JUNK\n").unwrap();
        assert_eq!(&a[..], &b[..]);
        assert!(seed_from_mnemonic("not a mnemonic at all").is_err());
    }

    #[test]
    fn signed_tx_round_trips_through_cosmrs() {
        let seed = seed_from_mnemonic(MNEMONIC).unwrap();
        let acct = AccountState { number: 368, sequence: 2238 };
        let msg = super::super::chain_codec::encode(
            "/structs.structs.MsgStructActivate",
            &json!({ "structId": "1-5" }),
            "structs18el2mdgsjwvzezu5cjsyuyx0uru4zrm2ax6xzv",
        )
        .unwrap();
        let (bytes, address) =
            sign_tx_with(&seed[..], 5, "structstestnet-111", acct, "/structs.structs.MsgStructActivate", msg.clone()).unwrap();
        assert_eq!(address, "structs18el2mdgsjwvzezu5cjsyuyx0uru4zrm2ax6xzv");
        let tx = cosmrs::tx::Tx::from_bytes(&bytes).unwrap();
        assert_eq!(tx.signatures.len(), 1);
        assert_eq!(tx.signatures[0].len(), 64, "secp256k1 signatures are 64 raw bytes");
        assert_eq!(tx.body.messages.len(), 1);
        assert_eq!(tx.body.messages[0].type_url, "/structs.structs.MsgStructActivate");
        assert_eq!(tx.body.messages[0].value, msg);
        assert_eq!(tx.auth_info.signer_infos[0].sequence, 2238);
        assert_eq!(tx.auth_info.fee.gas_limit, GAS_LIMIT);
        assert_eq!(tx.auth_info.fee.amount[0].amount, 0);
    }

    /// Send to three: one tx, one signature, three vault sends in order.
    #[test]
    fn a_three_message_tx_round_trips_through_cosmrs_in_order() {
        let seed = seed_from_mnemonic(MNEMONIC).unwrap();
        let acct = AccountState { number: 368, sequence: 2238 };
        let creator = "structs18el2mdgsjwvzezu5cjsyuyx0uru4zrm2ax6xzv";
        let msgs: Vec<(String, Vec<u8>)> = [("1-11", "1000000"), ("1-12", "2000000"), ("0-3", "3000000")]
            .iter()
            .map(|(to, amt)| {
                let payload = json!({ "ownerId": "1-5", "recipientOwnerId": to, "amount": [{ "denom": "ualpha", "amount": amt }] });
                let bytes = super::super::chain_codec::encode("/structs.structs.MsgVaultSend", &payload, creator).unwrap();
                ("/structs.structs.MsgVaultSend".to_string(), bytes)
            })
            .collect();
        let (bytes, address) = sign_tx_with_msgs(&seed[..], 5, "structstestnet-111", acct, msgs.clone()).unwrap();
        assert_eq!(address, creator);
        let tx = cosmrs::tx::Tx::from_bytes(&bytes).unwrap();
        assert_eq!(tx.signatures.len(), 1, "one signer, one signature");
        assert_eq!(tx.auth_info.signer_infos.len(), 1);
        assert_eq!(tx.auth_info.signer_infos[0].sequence, 2238, "one sequence for the whole tx");
        assert_eq!(tx.body.messages.len(), 3);
        for (i, (type_url, value)) in msgs.iter().enumerate() {
            assert_eq!(&tx.body.messages[i].type_url, type_url);
            assert_eq!(&tx.body.messages[i].value, value, "message {i} kept its place");
        }
        assert_ne!(tx.body.messages[0].value, tx.body.messages[1].value);
        assert_eq!(tx.auth_info.fee.gas_limit, 3 * GAS_LIMIT);
        assert_eq!(tx.auth_info.fee.amount[0].amount, 0);
        // The signature covers all three: re-signing the decoded body (RFC 6979,
        // deterministic) reproduces it byte for byte.
        let (key, _) = derive(&seed[..], 5).unwrap();
        let chain: cosmrs::tendermint::chain::Id = "structstestnet-111".parse().unwrap();
        let doc = SignDoc::new(&tx.body, &tx.auth_info, &chain, 368).unwrap();
        assert_eq!(doc.sign(&key).unwrap().to_bytes().unwrap(), bytes);
    }

    #[test]
    fn gas_is_the_webapps_for_one_and_capped_at_the_free_meter() {
        assert_eq!(gas_for(1), GAS_LIMIT);
        assert_eq!(gas_for(3), 1_500_000);
        assert_eq!(gas_for(40), FREE_GAS_CAP);
        assert_eq!(gas_for(0), GAS_LIMIT);
        let seed = seed_from_mnemonic(MNEMONIC).unwrap();
        let acct = AccountState { number: 1, sequence: 0 };
        let too_many: Vec<(String, Vec<u8>)> = (0..=MAX_MSGS_PER_TX).map(|_| ("/structs.structs.MsgVaultSend".to_string(), vec![])).collect();
        assert!(sign_tx_with_msgs(&seed[..], 5, "structstestnet-111", acct, too_many).is_err());
        assert!(sign_tx_with_msgs(&seed[..], 5, "structstestnet-111", acct, vec![]).is_err());
    }

    #[test]
    fn a_settlement_names_the_shared_type_or_each_in_order() {
        let one = vec!["/structs.structs.MsgVaultSend".to_string(); 3];
        assert_eq!(settle_label(&one), "/structs.structs.MsgVaultSend");
        let mixed = vec!["/structs.structs.MsgVaultSend".to_string(), "/structs.structs.MsgPlayerSend".to_string()];
        assert_eq!(settle_label(&mixed), "/structs.structs.MsgVaultSend+/structs.structs.MsgPlayerSend");
    }

    #[test]
    fn expected_sequence_is_read_from_the_chain_message() {
        assert_eq!(
            parse_expected_sequence("account sequence mismatch, expected 2239, got 2238: incorrect account sequence"),
            Some(2239)
        );
        assert_eq!(parse_expected_sequence("failed to execute message; insufficient charge"), None);
        assert_eq!(parse_expected_sequence("expected 7 things"), None, "only account-sequence messages count");
    }

    #[test]
    fn rejection_keeps_the_cosmjs_vocabulary_the_classifier_expects() {
        let e = rejection_error(32, "sdk", "account sequence mismatch, expected 5, got 4");
        assert!(e.starts_with("Broadcasting transaction failed with code 32 (codespace: sdk). Log: "), "{e}");
        assert!(e.contains("account sequence"));
    }

    /// Network: `cargo test native_signer -- --ignored`. Exercises the two
    /// LCD reads the signer depends on against the public testnet.
    #[test]
    #[ignore]
    fn live_chain_id_and_account_lookup() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let base = "https://public.testnet.structs.network";
            let id = chain_id(base).await.unwrap();
            assert!(id.starts_with("structs"), "chain id {id}");
            let a = account_state(base, "structs12qzl4ndjyuhgzggugmg46c3dtqycy7gcjjgqc6").await.unwrap();
            assert!(a.number > 0 && a.sequence > 0, "{a:?}");
            // An address that has never been seen is a clean error, not a panic.
            let e = account_state(base, "structs15yk64u7zc9g9k2yr2wmzeva5qgwxps6yznqgfk").await.unwrap_err();
            assert!(e.contains("account lookup"), "{e}");
        });
    }

    #[test]
    fn account_parsing_handles_base_and_nested_accounts() {
        let base = json!({"account": {"@type": "/cosmos.auth.v1beta1.BaseAccount", "account_number": "368", "sequence": "2238"}});
        let a = parse_account(&base).unwrap();
        assert_eq!((a.number, a.sequence), (368, 2238));
        let nested = json!({"account": {"base_account": {"account_number": "9", "sequence": 3}}});
        let b = parse_account(&nested).unwrap();
        assert_eq!((b.number, b.sequence), (9, 3));
        assert!(parse_account(&json!({"code": 5})).is_none());
    }
}
