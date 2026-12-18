/// Shared formatting utilities for human-readable MCP output.
/// Used by dashboard, intel, action, and query tools.

/// Decode struct status bitflags to human-readable string.
/// Flags: 1=Building, 2=Offline, 4=Online, 8=Stored, 16=Hidden, 32=Destroyed, 64=Locked.
/// Single source of truth — dashboard/intel/query all route through this.
pub fn decode_status(status: u64) -> String {
    if status & 32 != 0 {
        return "Destroyed".to_string();
    }
    let mut flags = vec![];
    if status & 4 != 0 {
        flags.push("Online");
    } else if status & 2 != 0 {
        flags.push("Offline");
    } else if status & 1 != 0 {
        flags.push("Building");
    } else {
        flags.push("Inactive");
    }
    if status & 8 != 0 {
        flags.push("Stored");
    }
    if status & 16 != 0 {
        flags.push("Hidden");
    }
    if status & 64 != 0 {
        flags.push("Locked");
    }
    flags.join(", ")
}

/// Decode a 25-bit Structs permission bitmask into named flags (chain v0.17.0).
/// Bits 20-23 are the hash/PoW permissions; bit 24 is guild UGC moderation.
pub fn decode_permissions(mask: u64) -> String {
    const NAMES: [&str; 25] = [
        "Play",                  // 0
        "Admin",                 // 1
        "Update",                // 2
        "Delete",                // 3
        "TokenTransfer",         // 4
        "TokenInfuse",           // 5
        "TokenMigrate",          // 6
        "TokenDefuse",           // 7
        "SourceAllocation",      // 8
        "GuildMembership",       // 9
        "SubstationConnection",  // 10
        "AllocationConnection",  // 11
        "GuildTokenBurn",        // 12
        "GuildTokenMint",        // 13
        "GuildEndpointUpdate",   // 14
        "GuildJoinConstraints",  // 15
        "GuildSubstationUpdate", // 16
        "ProviderWithdraw",      // 17
        "ProviderOpen",          // 18
        "ReactorGuildCreate",    // 19
        "HashBuild",             // 20
        "HashMine",              // 21
        "HashRefine",            // 22
        "HashRaid",              // 23
        "GuildUGCUpdate",        // 24
    ];
    if mask == 0 {
        return "none".to_string();
    }
    if mask == crate::mcp::delegation::PERM_ALL {
        return "ALL".to_string();
    }
    let set: Vec<&str> = NAMES
        .iter()
        .enumerate()
        .filter(|(i, _)| mask & (1u64 << i) != 0)
        .map(|(_, name)| *name)
        .collect();
    if set.is_empty() {
        format!("unknown ({})", mask)
    } else {
        set.join(", ")
    }
}

/// Ambit name → bitmask value (Water=2, Land=4, Air=8, Space=16).
/// Returns 0 for an unrecognized/empty ambit.
pub fn ambit_bit(name: &str) -> u64 {
    match name.trim().to_ascii_lowercase().as_str() {
        "water" => 2,
        "land" => 4,
        "air" => 8,
        "space" => 16,
        _ => 0,
    }
}

/// Decode an ambit bitmask into a human-readable list (e.g. 24 → "air, space").
pub fn decode_ambits(mask: u64) -> String {
    let mut out = vec![];
    if mask & 2 != 0 {
        out.push("water");
    }
    if mask & 4 != 0 {
        out.push("land");
    }
    if mask & 8 != 0 {
        out.push("air");
    }
    if mask & 16 != 0 {
        out.push("space");
    }
    if out.is_empty() {
        "none".to_string()
    } else {
        out.join(", ")
    }
}

/// ── The game's unit ladders ────────────────────────────────────────────────
///
/// One transcription of the server's `UNIT_DISPLAY_FORMAT`, matching the
/// webapp's own `formatUnit` and the board's JS copy character for character:
/// the unit is chosen by the INTEGER DIGIT-LENGTH of the raw value, the result
/// is trimmed to at most two decimals, and the postfix is written the way the
/// game writes it (`KW`, no space). Alpha and ore have their own gram ladder below.
///
/// These previously used magnitude thresholds, `{:.1}`/`{:.2}` and a lower-case
/// `kW`, so an MCP answer and the same figure in the HUD disagreed on both the
/// precision and the spelling.
///
/// An exact zero prints on the PLAIN rung (`0W`, `0g`), never the bottom
/// one (`0mW`): the webapp's JS copy does the same. Only exact 0 moves;
/// 50 mW keeps its rung.
fn ladder(raw: f64, steps: &[(usize, f64, &str)], plain: &str) -> String {
    if raw == 0.0 {
        return format!("0{plain}");
    }
    let len = format!("{}", raw.abs().trunc() as i128).len();
    let step = steps
        .iter()
        .find(|(min_digits, _, _)| len >= *min_digits)
        .unwrap_or(&steps[steps.len() - 1]);
    let v = raw / step.1;
    let mut txt = format!("{:.2}", v);
    if txt.ends_with(".00") {
        txt.truncate(txt.len() - 3);
    } else if txt.ends_with('0') {
        txt.truncate(txt.len() - 1);
    }
    format!("{}{}", txt, step.2)
}

/// The power rungs: mW/W/KW/MW/TW (≤2 mW, 3–5 W, 6–9 KW, 10–15 MW, ≥16 TW).
/// The top rung divides by 1e18 and there is no GW: that is the game's own
/// table (the database does the same), kept on purpose.
const POWER_STEPS: [(usize, f64, &str); 5] = [
    (16, 1e18, "TW"), (10, 1e9, "MW"), (6, 1e6, "KW"), (3, 1e3, "W"), (0, 1.0, "mW"),
];

/// ── Alpha in grams ──────────────────────────────────────────────────────
///
/// The game counts Alpha in grams (webapp `NumberFormatter.MASS_UNITS`,
/// `formatGrams`): 1 Alpha = 1 g, so the chain's base unit, 1 ualpha, is 1 µg.
/// The pixel faces have no α, which drew from a fallback font and read as "a";
/// every Alpha figure the Rust side writes for the UI or for an agent goes
/// through [`grams`] (a reading) or [`grams_exact`] (every digit).
///
/// The unit ladder, by powers of 1000, extends the game's `g … Pg` below the
/// gram. Its case is part of the unit: `Mg` (megagram) is never `mg`.
pub const MASS_UNITS: [&str; 8] = ["\u{b5}g", "mg", "g", "kg", "Mg", "Gg", "Tg", "Pg"];

/// ualpha (µg) from an f64 that already counts them, to the nearest whole µg
/// (there is no smaller amount). Non-finite reads as 0.
pub fn ualpha_of(ualpha: f64) -> i128 {
    if ualpha.is_finite() { ualpha.round() as i128 } else { 0 }
}

/// ualpha (µg) from WHOLE Alpha (grams), to the nearest µg: `1.15` is
/// 1,150,000 µg, not the 1,149,999 a bare `* 1e6` truncates to.
pub fn ualpha_of_whole(alpha: f64) -> i128 {
    ualpha_of(alpha * 1e6)
}

/// An Alpha READING, from ualpha (µg): the game's `scaled()` over the µg
/// ladder — whole µg below 1000, otherwise two decimals TRUNCATED (never more
/// than there is) in the largest unit that fits, and a `.00` fraction dropped
/// so a whole amount reads whole: `12µg`, `5.46mg`, `309mg`, `1g`, `1.50g`,
/// `999g`, `1kg`, `1.20kg`, `240.43kg`. An exact zero is `0g`.
pub fn grams(ualpha: i128) -> String {
    scaled_grams(ualpha, false)
}

/// [`grams`] with a `+` on zero and above (a change, as the game signs one).
pub fn grams_signed(ualpha: i128) -> String {
    scaled_grams(ualpha, true)
}

/// The ladder rung a magnitude (µg) sits on: 0 = µg … 7 = Pg.
fn mass_rung(m: u128) -> usize {
    let mut i = 0usize;
    while i < MASS_UNITS.len() - 1 && m >= 1000u128.pow(i as u32 + 1) {
        i += 1;
    }
    i
}

/// A magnitude (µg) on a given rung: two decimals truncated, `.00` dropped.
fn on_rung(m: u128, rung: usize) -> String {
    if rung == 0 {
        return m.to_string();
    }
    let hundredths = m / 10u128.pow(3 * rung as u32 - 2);
    let (whole, frac) = (hundredths / 100, hundredths % 100);
    if frac == 0 { whole.to_string() } else { format!("{whole}.{frac:02}") }
}

fn scaled_grams(ualpha: i128, signed: bool) -> String {
    let m = ualpha.unsigned_abs();
    let sign = if ualpha < 0 { "-" } else if signed { "+" } else { "" };
    if m == 0 {
        return format!("{sign}0g");
    }
    let rung = mass_rung(m);
    format!("{sign}{}{}", on_rung(m, rung), MASS_UNITS[rung])
}

/// Thousands separators on a whole number: `2418` → `2,418`.
pub fn grouped(n: u128) -> String {
    let d = n.to_string();
    let mut out = String::with_capacity(d.len() + d.len() / 3);
    for (i, c) in d.chars().enumerate() {
        if i > 0 && (d.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}

/// An EXACT Alpha amount, from ualpha (µg), for a ticket, a refusal or a
/// balance spelled out: every digit, grouped whole grams plus only the
/// decimals that exist (`2,418.25g`, `1,200g`); below one gram it is said in
/// mg or µg, still exactly (`250mg`, `1.5mg`, `1µg`). Never rounds.
pub fn grams_exact(ualpha: i128) -> String {
    let m = ualpha.unsigned_abs();
    let sign = if ualpha < 0 { "-" } else { "" };
    let (unit, base) = if m >= 1_000_000 {
        ("g", 1_000_000u128)
    } else if m >= 1000 {
        ("mg", 1000)
    } else if m == 0 {
        return "0g".into();
    } else {
        return format!("{sign}{m}{}", MASS_UNITS[0]);
    };
    let (whole, frac) = (m / base, m % base);
    let mut s = format!("{sign}{}", grouped(whole));
    if frac > 0 {
        let width = base.to_string().len() - 1;
        let digits = format!("{frac:0width$}");
        s.push('.');
        s.push_str(digits.trim_end_matches('0'));
    }
    s.push_str(unit);
    s
}

/// `before → after` in exact grams, the unit written once when both share
/// it: `("4,820", "4,720g")`, `("0", "100g")`; on different units each keeps
/// its own: `("1g", "800mg")`.
pub fn alpha_pair_exact(before: i128, after: i128) -> (String, String) {
    let (b, a) = (grams_exact(before), grams_exact(after));
    let unit = |t: &str| t.trim_start_matches(|c: char| c == '-' || c == '.' || c == ',' || c.is_ascii_digit()).to_string();
    let (ub, ua) = (unit(&b), unit(&a));
    if ub == ua || before == 0 {
        (b[..b.len() - ub.len()].to_string(), a)
    } else {
        (b, a)
    }
}

/// Format Alpha Matter amount from ualpha as an f64 — the f64 face of
/// [`grams`]. The unit carries the Alpha: text must not append another.
pub fn format_alpha(ualpha: f64) -> String {
    grams(ualpha_of(ualpha))
}

/// Format an Alpha amount that arrived in WHOLE Alpha (grams) rather than
/// ualpha.
///
/// The webapp's `player.alpha` (and therefore `GameState.alpha`) counts whole
/// Alpha — the same unit `AlphaManager.convertAlphaToUAlpha` multiplies by 10^6
/// before signing. Feeding it to [`format_alpha`], which expects ualpha, under-
/// reported every holding by a factor of a million: 7,546 Alpha printed as
/// 7.54mg when the player was actually holding 7.54kg of the stuff.
pub fn format_alpha_whole(alpha: f64) -> String {
    grams(ualpha_of_whole(alpha))
}

/// Format an Alpha Ore amount. The game counts ore in the same grams as
/// Alpha Matter (webapp `MASS_UNITS`: "Alpha Ore and Alpha Matter, counted in
/// grams"), and ore arrives in WHOLE grams, so it reads on the same ladder as
/// [`grams`]: `999g`, `1kg`, `1.50kg`, `2.34kg`, `1Mg` (lower-case k).
pub fn format_ore(grams_of_ore: f64) -> String {
    grams(ualpha_of_whole(grams_of_ore))
}

/// Format power (milliwatts → mW/W/KW/MW/TW)
pub fn format_power(milliwatts: f64) -> String {
    ladder(milliwatts, &POWER_STEPS, "W")
}

/// Format a SET of power figures on one shared unit — the unit the largest of
/// them would pick on its own.
///
/// The per-value ladder is right for a single reading (it is what the server
/// and the HUD do), and wrong for a COLUMN meant to be compared: the struct-type
/// table rendered as `50mW / 0.11W / 0.14W / 0.5W / 0.1KW`, five units and three
/// leading zeros down one column of the same quantity. Returns a closure that
/// formats every member against the shared step.
pub fn power_column(values: &[f64]) -> impl Fn(f64) -> String {
    column(values, &POWER_STEPS, "W")
}

/// A "from → to" power pair on one shared unit, the unit written once:
/// `("1.5", "1.54KW")`, so the text reads `1.5 → 1.54KW`.
pub fn power_pair(before: f64, after: f64) -> (String, String) {
    pair(before, after, &POWER_STEPS, "W")
}

/// [`power_pair`] for Alpha (ualpha): both on the larger one's gram rung,
/// the unit written once on the right: `("4.82", "4.72kg")`.
pub fn alpha_pair(before: f64, after: f64) -> (String, String) {
    let (b, a) = (ualpha_of(before), ualpha_of(after));
    let max = b.unsigned_abs().max(a.unsigned_abs());
    let rung = if max == 0 { 2 } else { mass_rung(max) };
    let one = |v: i128| {
        let txt = on_rung(v.unsigned_abs(), rung);
        if v < 0 && txt != "0" { format!("-{txt}") } else { txt }
    };
    (one(b), format!("{}{}", one(a), MASS_UNITS[rung]))
}

fn pair(before: f64, after: f64, steps: &'static [(usize, f64, &'static str); 5], plain: &'static str) -> (String, String) {
    let f = column(&[before, after], steps, plain);
    let a = f(after);
    let unit = unit_of(&a, steps);
    let b = f(before);
    (b.strip_suffix(unit).unwrap_or(&b).to_string(), a)
}

fn unit_of(txt: &str, steps: &[(usize, f64, &'static str)]) -> &'static str {
    // Longest label first, so "KW" is not read as "W".
    let mut labels: Vec<&'static str> = steps.iter().map(|s| s.2).collect();
    labels.sort_by_key(|l| std::cmp::Reverse(l.len()));
    labels.into_iter().find(|l| txt.ends_with(l)).unwrap_or("")
}

/// A set that is ALL exact zeros (or empty) shares the plain rung, as a lone
/// zero does in [`ladder`].
fn column(values: &[f64], steps: &'static [(usize, f64, &'static str); 5], plain: &'static str) -> impl Fn(f64) -> String {
    let max = values.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    let len = format!("{}", max.trunc() as i128).len();
    let step = if max == 0.0 {
        steps.iter().find(|s| s.2 == plain).copied().unwrap_or(steps[steps.len() - 1])
    } else {
        steps
            .iter()
            .find(|(min_digits, _, _)| len >= *min_digits)
            .copied()
            .unwrap_or(steps[steps.len() - 1])
    };
    move |raw: f64| {
        let v = raw / step.1;
        let mut txt = format!("{:.2}", v);
        if txt.ends_with(".00") {
            txt.truncate(txt.len() - 3);
        } else if txt.ends_with('0') {
            txt.truncate(txt.len() - 1);
        }
        format!("{}{}", txt, step.2)
    }
}

/// Format duration in milliseconds to human-readable string
pub fn format_duration(ms: f64) -> String {
    let seconds = ms / 1000.0;
    if seconds < 60.0 {
        format!("{:.0}s", seconds)
    } else if seconds < 3600.0 {
        format!("{:.0}m", seconds / 60.0)
    } else if seconds < 86400.0 {
        let hours = (seconds / 3600.0).floor();
        let mins = ((seconds % 3600.0) / 60.0).floor();
        if mins > 0.0 {
            format!("{:.0}h {:.0}m", hours, mins)
        } else {
            format!("{:.0}h", hours)
        }
    } else {
        format!("{:.1}d", seconds / 86400.0)
    }
}

/// Resolve an entity ID prefix to its type name
pub fn entity_type_from_id(id: &str) -> &'static str {
    crate::mcp::types::ObjectId::parse(id).map(|o| o.kind.name()).unwrap_or("Unknown")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Pinned against the webapp's own `formatUnit` (structs-config.js), which
    /// is the transcription of the server's UNIT_DISPLAY_FORMAT. If these drift
    /// the MCP and the HUD start disagreeing about the same number.
    #[test]
    fn ladders_match_the_games_display_format() {
        // digit-length boundaries, not magnitude thresholds
        assert_eq!(format_power(99.0), "99mW");
        assert_eq!(format_power(100.0), "0.1W");
        // 99,999 mW is 99.999 W, which rounds to 100 W — still a 5-digit raw
        // value, so it stays on the W rung rather than jumping to KW.
        assert_eq!(format_power(99_999.0), "100W");
        assert_eq!(format_power(100_000.0), "0.1KW");
        assert_eq!(format_power(15_467_472.0), "15.47KW");
        assert_eq!(format_power(15_515_700_000.0), "15.52MW");
        // 10–15 digits stay on MW; the top rung starts at 16 digits and
        // divides by 1e18 (the game's table: no GW, a "TW" of 1e18 mW).
        assert_eq!(format_power(999_999_999_999_999.0), "1000000MW");
        assert_eq!(format_power(1e16), "0.01TW");
        assert_eq!(format_power(1e18), "1TW");
        assert_eq!(format_power(2.5e18), "2.5TW");
        assert_eq!(format_power(-14_697_700_000.0), "-14.7MW");
        // Alpha is in grams now (1 ualpha = 1 µg); see `alpha_reads_in_grams`.
        assert_eq!(format_alpha(1.0), "1\u{b5}g");
        assert_eq!(format_alpha(1_500_000.0), "1.50g");
        assert_eq!(format_alpha(17_012_000_000.0), "17.01kg");
        // 7,546 whole Alpha is 7.54kg (truncated), not 7.54mg.
        assert_eq!(format_alpha(7546.0), "7.54mg");
        assert_eq!(format_alpha_whole(7546.0), "7.54kg");
        // Ore is whole grams on Alpha's gram ladder (lower-case k).
        assert_eq!(format_ore(999.0), "999g");
        assert_eq!(format_ore(1000.0), "1kg");
        assert_eq!(format_ore(1500.0), "1.50kg");
        assert_eq!(format_ore(2_349.0), "2.34kg", "truncated, never rounded up");
        assert_eq!(format_ore(1e6), "1Mg");
        assert_eq!(format_ore(1e12), "1Tg");
    }

    /// A comparison column shares the LARGEST member's unit, so the figures can
    /// be read against each other instead of each picking its own rung.
    #[test]
    fn power_column_shares_one_unit() {
        // The struct-type draw column: 50 mW … 100 W. Per-value laddering gave
        // "50mW / 0.11W / 0.14W / 0.1KW"; one shared unit gives one column.
        let f = power_column(&[50_000.0, 110_000.0, 135_000.0, 100_000_000.0]);
        assert_eq!(f(50_000.0), "0.05KW");
        assert_eq!(f(135_000.0), "0.14KW");
        assert_eq!(f(100_000_000.0), "100KW");
        // Capacity vs load: a zero load must not drop to mW beside an MW cap.
        let g = power_column(&[15_515_700_000.0, 0.0]);
        assert_eq!(g(15_515_700_000.0), "15.52MW");
        assert_eq!(g(0.0), "0MW");
        // An empty set must not panic; all zeros share the plain rung.
        assert_eq!(power_column(&[])(0.0), "0W");
        assert_eq!(power_column(&[0.0, 0.0])(0.0), "0W");
    }

    /// An exact zero sits on the plain rung, matching the JS copy; anything
    /// above zero keeps its own rung.
    #[test]
    fn an_exact_zero_prints_on_the_plain_rung() {
        assert_eq!(format_alpha(0.0), "0g");
        assert_eq!(format_power(0.0), "0W");
        assert_eq!(format_ore(0.0), "0g");
        assert_eq!(format_alpha_whole(0.0), "0g");
        assert_eq!(format_alpha(-0.0), "0g");
        assert_eq!(format_alpha(1.0), "1\u{b5}g");
        assert_eq!(format_power(50.0), "50mW");
        assert_eq!(power_pair(0.0, 0.0), ("0".to_string(), "0W".to_string()));
        assert_eq!(alpha_pair(0.0, 0.0), ("0".to_string(), "0g".to_string()));
    }

    /// A "from → to" pair writes the shared unit once, on the right.
    #[test]
    fn pairs_share_one_unit_written_once() {
        assert_eq!(power_pair(1.5e6, 1.5e6 + 0.9e6 / 24.0), ("1.5".to_string(), "1.54KW".to_string()));
        assert_eq!(power_pair(16_330_800_000.0, 40_767_000_000.0), ("16.33".to_string(), "40.77MW".to_string()));
        // A small "from" beside a large "to" stays on the larger rung.
        assert_eq!(power_pair(0.0, 2.5e9), ("0".to_string(), "2.5MW".to_string()));
        assert_eq!(alpha_pair(4_820e6, 4_720e6), ("4.82".to_string(), "4.72kg".to_string()));
        assert_eq!(alpha_pair(0.0, 100e6), ("0".to_string(), "100g".to_string()));
        assert_eq!(alpha_pair(40e6, 60e9), ("0.04".to_string(), "60kg".to_string()));
    }

    /// The gram ladder (owner 2026-12-18): 1 Alpha = 1 g, 1 ualpha = 1 µg;
    /// the game's `scaled()` over µg, two decimals truncated, `.00` dropped.
    #[test]
    fn alpha_reads_in_grams() {
        const U: &str = "\u{b5}g";
        // µg / mg boundary
        assert_eq!(grams(1), format!("1{U}"));
        assert_eq!(grams(12), format!("12{U}"));
        assert_eq!(grams(999), format!("999{U}"));
        assert_eq!(grams(1000), "1mg");
        assert_eq!(grams(5_460), "5.46mg");
        assert_eq!(grams(5_469), "5.46mg", "truncated, never rounded up");
        assert_eq!(grams(309_000), "309mg");
        assert_eq!(grams(999_999), "999.99mg");
        // mg / g boundary
        assert_eq!(grams(1_000_000), "1g");
        assert_eq!(grams(1_500_000), "1.50g");
        assert_eq!(grams(999_000_000), "999g");
        assert_eq!(grams(999_999_999), "999.99g");
        // g / kg boundary; two decimals kept as the game keeps them
        assert_eq!(grams(1_000_000_000), "1kg");
        assert_eq!(grams(1_200_000_000), "1.20kg");
        assert_eq!(grams(1_250_000_000), "1.25kg");
        assert_eq!(grams(4_778_500_000), "4.77kg");
        assert_eq!(grams(240_439_999_999), "240.43kg");
        // kg / Mg boundary: megagram keeps its capital, never the milligram
        assert_eq!(grams(999_999_999_999), "999.99kg");
        assert_eq!(grams(1_000_000_000_000), "1Mg");
        assert_eq!(grams(2_500_000_000_000_000), "2.50Gg");
        assert_eq!(grams(1_000_000_000_000_000_000_000), "1Pg");
        assert_eq!(grams(1_000_000_000_000_000_000_000_000), "1000Pg", "the top rung holds");
        // zero, negative, signed
        assert_eq!(grams(0), "0g");
        assert_eq!(grams(-2_250_000), "-2.25g");
        assert_eq!(grams_signed(0), "+0g");
        assert_eq!(grams_signed(140_000_000), "+140g");
        assert_eq!(grams_signed(-480_000_000), "-480g");
        // f64 faces round to the nearest µg before truncating the reading
        assert_eq!(format_alpha_whole(1.15), "1.15g");
        assert_eq!(format_alpha(f64::NAN), "0g");
        assert_eq!(ualpha_of_whole(2_418.25), 2_418_250_000);
    }

    /// Exact amounts spell every digit and never round.
    #[test]
    fn exact_grams_keep_every_digit() {
        assert_eq!(grams_exact(0), "0g");
        assert_eq!(grams_exact(1), "1\u{b5}g");
        assert_eq!(grams_exact(999), "999\u{b5}g");
        assert_eq!(grams_exact(1_500), "1.5mg");
        assert_eq!(grams_exact(250_000), "250mg");
        assert_eq!(grams_exact(250_001), "250.001mg");
        assert_eq!(grams_exact(1_000_000), "1g");
        assert_eq!(grams_exact(500_000_000), "500g");
        assert_eq!(grams_exact(2_418_250_000), "2,418.25g");
        assert_eq!(grams_exact(1_200_000_000), "1,200g");
        assert_eq!(grams_exact(1_234_567_000_001), "1,234,567.000001g");
        assert_eq!(grams_exact(-86_000_000), "-86g");
        assert_eq!(alpha_pair_exact(4_820_000_000, 4_720_000_000), ("4,820".into(), "4,720g".into()));
        assert_eq!(alpha_pair_exact(0, 100_000_000), ("0".into(), "100g".into()));
        assert_eq!(alpha_pair_exact(1_000_000, 800_000), ("1g".into(), "800mg".into()));
        assert_eq!(grouped(1_234_567), "1,234,567");
        assert_eq!(grouped(999), "999");
    }

    #[test]
    fn ambit_bits_match_chain_values() {
        assert_eq!(ambit_bit("water"), 2);
        assert_eq!(ambit_bit("Land"), 4);
        assert_eq!(ambit_bit(" AIR "), 8);
        assert_eq!(ambit_bit("space"), 16);
        assert_eq!(ambit_bit("orbit"), 0);
    }

    #[test]
    fn ambit_reachability_semantics() {
        // Tank: land-only weapon (mask 4) hits land, misses space.
        assert_ne!(4u64 & ambit_bit("land"), 0);
        assert_eq!(4u64 & ambit_bit("space"), 0);
        // Starfighter: space-only weapon (mask 16) hits space, misses air.
        assert_ne!(16u64 & ambit_bit("space"), 0);
        assert_eq!(16u64 & ambit_bit("air"), 0);
    }

    #[test]
    fn decode_ambits_lists_set_bits() {
        assert_eq!(decode_ambits(0), "none");
        assert_eq!(decode_ambits(24), "air, space"); // 8 | 16
        assert_eq!(decode_ambits(30), "water, land, air, space"); // command ship
    }

    #[test]
    fn decode_permissions_25bit() {
        assert_eq!(decode_permissions(0), "none");
        assert_eq!(decode_permissions(33_554_431), "ALL"); // 2^25 - 1
        assert_eq!(decode_permissions(1), "Play");
        // Hash bits 20-23 = 1<<20 .. 1<<23 = 15728640
        assert_eq!(
            decode_permissions(15_728_640),
            "HashBuild, HashMine, HashRefine, HashRaid"
        );
        // Bit 24 is the v0.16.0 UGC moderation bit.
        assert_eq!(decode_permissions(1 << 24), "GuildUGCUpdate");
    }

    #[test]
    fn decode_status_known_values() {
        assert_eq!(decode_status(32), "Destroyed");
        assert_eq!(decode_status(4), "Online");
        assert_eq!(decode_status(2), "Offline");
        assert_eq!(decode_status(1), "Building");
        assert_eq!(decode_status(4 | 8), "Online, Stored");
    }

    #[test]
    fn entity_prefixes_include_infusion_and_address() {
        assert_eq!(entity_type_from_id("7-1"), "Infusion");
        assert_eq!(entity_type_from_id("8-3"), "Address");
        assert_eq!(entity_type_from_id("99-1"), "Unknown");
    }
}
