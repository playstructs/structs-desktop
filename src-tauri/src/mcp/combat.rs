//! Pure combat math for the `simulate` intel arm and the autonomous combat
//! loops — lets a player (or a loop) preview an attack before committing,
//! instead of losing structs to learn the rules.
//!
//! Models `knowledge/mechanics/combat.md`:
//!   1. **Evasion** is rolled ONCE PER TARGET, not per shot. On a successful
//!      evade the entire volley misses (counters still fire). The chance is
//!      keyed on the INCOMING weapon's control: a Battleship's `signalJamming`
//!      is guided 2/3 (66% miss) and unguided 0/0 (no effect).
//!   2. `damage = Σ(successful shots) − attackReduction`, floored at 1 if any
//!      shot lands, capped at target health. The first `guaranteed_shots`
//!      always hit; the rest roll `numerator/denominator`.
//!   3. **Armour-piercing** weapons skip the reduction entirely.
//!   4. **Counters** are gated on the defender's weapon reaching the
//!      ATTACKER's ambit (a local weapon reaching its own) — CounterAttackSameAmbit
//!      when both stand in one ambit, CounterAttack otherwise, never halved —
//!      and defenders take no counter-damage themselves.

/// Ambit reach bits (Water=2, Land=4, Air=8, Space=16). Note this is the
/// BITMASK encoding, not the message enum (water=1, land=2, air=3, space=4).
pub const AMBIT_BITS: [u64; 4] = [2, 4, 8, 16];

/// Which control a weapon uses — decides WHICH of the target's two evasion
/// rates applies. `signalJamming` counters guided, `defensiveManeuver`
/// counters unguided.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum WeaponControl {
    #[default]
    Unknown,
    Guided,
    Unguided,
}

impl WeaponControl {
    /// Parse the chain's `primaryWeaponControl` / `secondaryWeaponControl`
    /// string (`"guided"`, `"unguided"`, `"noWeaponControl"`).
    pub fn parse(s: Option<&str>) -> Self {
        match s.map(|v| v.trim().to_ascii_lowercase()) {
            Some(v) if v == "guided" => Self::Guided,
            Some(v) if v == "unguided" => Self::Unguided,
            _ => Self::Unknown,
        }
    }
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Guided => "guided",
            Self::Unguided => "unguided",
            Self::Unknown => "?",
        }
    }
}

/// A single weapon's stats (primary or secondary), pulled from StructTypeInfo.
#[derive(Debug, Clone, Default)]
pub struct WeaponStats {
    pub shots: u64,
    pub guaranteed: u64,
    pub success_num: u64,
    pub success_den: u64,
    pub damage: u64,
    pub recoil: u64,
    pub ambits: u64, // bitmask of ambits this weapon can hit
    pub blockable: bool,
    pub counterable: bool,
    /// Decides which of the target's evasion rates applies.
    pub control: WeaponControl,
    /// Armour-piercing weapons ignore the target's `attack_reduction`.
    pub armour_piercing: bool,
    /// Charge this weapon costs to fire. Charge regenerates ~1 per block and a
    /// player may act once per block, so cost sets the RATE OF FIRE: a 3-charge
    /// hull shoots roughly every 3 blocks, a 5-charge one every 5.
    pub charge: u64,
}

/// The `local` bit in a weapon's ambit mask: "wherever this struct stands".
pub const LOCAL_AMBIT: u64 = 32;

/// What one shot at a target draws back, by when it lands.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct ShotCost {
    /// Every shot: the target's registered defenders counter BEFORE the volley
    /// lands, and the planet's cannons answer after it.
    pub every: u64,
    /// Every shot but the killing one: the target counters last, and a
    /// destroyed target cannot.
    pub unless_killed: u64,
}

/// Can a ship with `hp` shoot a target until it is dead, and live?
/// `per_shot` is the damage each of its shots does, `incoming` what the enemy
/// lands on it each round besides.
pub fn survives_exchange(hp: f64, cost: ShotCost, incoming: f64, target_hp: f64, per_shot: f64) -> bool {
    if per_shot <= 0.0 || target_hp <= 0.0 {
        return false;
    }
    let shots = (target_hp / per_shot).ceil();
    hp > cost.every as f64 * shots + cost.unless_killed as f64 * (shots - 1.0) + incoming * shots
}

impl WeaponStats {
    /// Build the primary (or secondary) weapon's stats from a synced struct
    /// type. Single source of truth — `simulate`, `plan_strike` and both combat
    /// loops all read weapons through here so a new chain field only has to be
    /// wired once.
    /// This weapon fired from `ambit_bit`. A LOCAL weapon — the Command Ship's —
    /// reaches whatever ambit its struct is standing in (`CanTargetAmbit` adds
    /// the shooter's own ambit to the mask). Read without this, mask 32 matches
    /// no ambit at all, and no Command Ship could ever be planned to fire.
    pub fn standing_in(mut self, ambit_bit: u64) -> Self {
        if self.ambits & LOCAL_AMBIT != 0 {
            self.ambits |= ambit_bit;
        }
        self
    }

    pub fn from_type(t: &crate::game_state::StructTypeInfo, secondary: bool) -> Self {
        if secondary {
            Self {
                shots: t.secondary_weapon_shots.unwrap_or(0),
                guaranteed: t.secondary_weapon_guaranteed_shots.unwrap_or(0),
                success_num: t.secondary_weapon_shot_success_numerator.unwrap_or(0),
                success_den: t.secondary_weapon_shot_success_denominator.unwrap_or(1),
                damage: t.secondary_weapon_damage.unwrap_or(0),
                recoil: t.secondary_weapon_recoil_damage.unwrap_or(0),
                ambits: t.secondary_weapon_ambits.unwrap_or(0),
                blockable: t.secondary_weapon_blockable.unwrap_or(false),
                // Struct-level immunity overrides the weapon flag — see
                // `StructTypeInfo::attack_counterable`.
                counterable: t.secondary_weapon_counterable.unwrap_or(false)
                    && t.attack_counterable.unwrap_or(true),
                control: WeaponControl::parse(t.secondary_weapon_control.as_deref()),
                armour_piercing: t.secondary_weapon_armour_piercing.unwrap_or(false),
                charge: t.secondary_weapon_charge.unwrap_or(0),
            }
        } else {
            Self {
                shots: t.primary_weapon_shots.unwrap_or(0),
                guaranteed: t.primary_weapon_guaranteed_shots.unwrap_or(0),
                success_num: t.primary_weapon_shot_success_numerator.unwrap_or(0),
                success_den: t.primary_weapon_shot_success_denominator.unwrap_or(1),
                damage: t.primary_weapon_damage.unwrap_or(0),
                recoil: t.primary_weapon_recoil_damage.unwrap_or(0),
                ambits: t.primary_weapon_ambits.unwrap_or(0),
                blockable: t.primary_weapon_blockable.unwrap_or(false),
                counterable: t.primary_weapon_counterable.unwrap_or(false)
                    && t.attack_counterable.unwrap_or(true),
                control: WeaponControl::parse(t.primary_weapon_control.as_deref()),
                armour_piercing: t.primary_weapon_armour_piercing.unwrap_or(false),
                charge: t.primary_weapon_charge.unwrap_or(0),
            }
        }
    }
}

/// Everything about the TARGET that changes the outcome. Built from the
/// target's `StructTypeInfo` — see `DefenseProfile::from_type`.
#[derive(Debug, Clone, Default)]
pub struct DefenseProfile {
    /// `attackReduction` — armour, subtracted from total damage.
    pub reduction: u64,
    /// Chance the whole volley misses when the incoming weapon is GUIDED.
    pub evade_guided_num: u64,
    pub evade_guided_den: u64,
    /// Chance the whole volley misses when the incoming weapon is UNGUIDED.
    pub evade_unguided_num: u64,
    pub evade_unguided_den: u64,
    /// Counter damage this target deals back: full same-ambit, halved cross.
    pub counter_same: u64,
    pub counter_cross: u64,
}

impl DefenseProfile {
    pub fn from_type(t: &crate::game_state::StructTypeInfo) -> Self {
        Self {
            reduction: t.attack_reduction.unwrap_or(0),
            evade_guided_num: t.guided_defensive_success_rate_numerator.unwrap_or(0),
            evade_guided_den: t.guided_defensive_success_rate_denominator.unwrap_or(0),
            evade_unguided_num: t.unguided_defensive_success_rate_numerator.unwrap_or(0),
            evade_unguided_den: t.unguided_defensive_success_rate_denominator.unwrap_or(0),
            counter_same: t.counter_attack_same_ambit.unwrap_or(0),
            counter_cross: t.counter_attack.unwrap_or(0),
        }
    }

    /// Shorthand for a target whose only defences are armour and counters —
    /// no evasion. Production code builds profiles from a real struct type via
    /// [`DefenseProfile::from_type`]; this exists for tests that want to isolate
    /// one mechanic at a time.
    #[cfg(test)]
    pub fn basic(reduction: u64, counter_same: u64, counter_cross: u64) -> Self {
        Self { reduction, counter_same, counter_cross, ..Default::default() }
    }

    /// Probability the entire volley is evaded, given the incoming control.
    /// An unknown control is treated as the WORST case for the attacker (the
    /// higher of the two rates) so planning never over-promises damage.
    pub fn evade_chance(&self, control: WeaponControl) -> f64 {
        let g = ratio(self.evade_guided_num, self.evade_guided_den);
        let u = ratio(self.evade_unguided_num, self.evade_unguided_den);
        match control {
            WeaponControl::Guided => g,
            WeaponControl::Unguided => u,
            WeaponControl::Unknown => g.max(u),
        }
    }
}

fn ratio(num: u64, den: u64) -> f64 {
    if den == 0 {
        0.0
    } else {
        (num as f64 / den as f64).clamp(0.0, 1.0)
    }
}

#[derive(Debug, Clone)]
pub struct SimResult {
    pub reachable: bool,
    pub target_hp: f64,
    pub reduction: u64,
    /// Damage when the volley is NOT evaded and only the guaranteed shots land.
    pub min_damage: f64,
    /// Expected damage including the per-target evasion roll — this is the
    /// number to rank shooters by.
    pub expected_damage: f64,
    /// Damage when the volley is not evaded and every shot lands.
    pub max_damage: f64,
    pub kills_min: bool,
    pub kills_expected: bool,
    pub recoil_to_attacker: u64,
    /// Counter damage the attacker risks if the target/defenders counter
    /// (advisory; conditional on the defender being online & able to reach).
    pub counter_estimate: u64,
    /// Probability the whole volley is evaded (0.0 when the target has no
    /// defense against this weapon's control).
    pub evade_chance: f64,
}

/// Apply armour: total reduced by `reduction`, floored at 1 if any shot landed.
pub(crate) fn after_reduction(hits: f64, damage: u64, reduction: u64) -> f64 {
    if hits <= 0.0 {
        return 0.0;
    }
    let raw = hits * damage as f64;
    let reduced = raw - reduction as f64;
    reduced.max(1.0)
}

/// Simulate one `weapon` firing at a target.
/// - `target_ambit_bit`: the target's current ambit bit (0 if unknown → reachability assumed).
/// - `same_ambit_as_attacker`: whether the target sits in the attacker's ambit
///   (a same-ambit counter does full `counter_estimate`; cross-ambit halves it).
pub fn simulate(
    weapon: &WeaponStats,
    target_ambit_bit: u64,
    target_hp: f64,
    defense: &DefenseProfile,
    same_ambit_as_attacker: bool,
) -> SimResult {
    let reachable = target_ambit_bit == 0 || weapon.ambits == 0 || (weapon.ambits & target_ambit_bit) != 0;

    let shots = weapon.shots;
    let guaranteed = weapon.guaranteed.min(shots);
    let rolled = shots.saturating_sub(guaranteed);
    let p = ratio(weapon.success_num, weapon.success_den);
    let expected_hits = guaranteed as f64 + rolled as f64 * p;

    // Armour-piercing skips the target's damage reduction entirely.
    let reduction = if weapon.armour_piercing { 0 } else { defense.reduction };
    let evade = defense.evade_chance(weapon.control);

    let min_damage = after_reduction(guaranteed as f64, weapon.damage, reduction).min(target_hp);
    // Evasion is rolled once per target: on a hit the volley resolves normally,
    // on an evade it deals nothing. So expectation scales linearly by (1−p).
    let landed = after_reduction(expected_hits, weapon.damage, reduction).min(target_hp);
    let expected_damage = landed * (1.0 - evade);
    let max_damage = after_reduction(shots as f64, weapon.damage, reduction).min(target_hp);

    // Counter: `GetCounterAttackDamage(sameAmbit)` — CounterAttackSameAmbit
    // when both stand in one ambit, CounterAttack otherwise. Nothing is halved
    // (keeper struct_type.go, v0.23.0). Advisory: reach is not checked here.
    let counter_estimate = if same_ambit_as_attacker { defense.counter_same } else { defense.counter_cross };

    SimResult {
        reachable,
        target_hp,
        reduction,
        min_damage,
        expected_damage,
        max_damage,
        // A kill claim must not assume the volley connects — an evadable volley
        // can never be called a guaranteed kill.
        kills_min: reachable && evade == 0.0 && min_damage >= target_hp && target_hp > 0.0,
        kills_expected: reachable && landed >= target_hp && target_hp > 0.0,
        recoil_to_attacker: weapon.recoil,
        counter_estimate: if weapon.counterable { counter_estimate } else { 0 },
        evade_chance: evade,
    }
}

// ─────────────────────────── counter-free ambits ────────────────────────────

/// Given the weapon-reach masks of every live defender registered on a target
/// (plus the target's own weapon reach), return the bitmask of ambits an
/// attacker can fire FROM while taking zero counter damage.
///
/// Counters are gated on the defender's weapon reaching the *attacker's* ambit
/// (`CanCounterTargetAmbit`), independently of the defended struct's ambit —
/// so this is purely "which ambits nobody covers". Attacking from one of these
/// is, per the docs, "the single biggest combat lever".
///
/// Covered = some counter-er's primary or secondary weapon reaches the ambit
/// (a LOCAL weapon reaching its own ambit), with a counter value for it —
/// `CanCounterTargetAmbit` (keeper struct_type.go, v0.23.0). The beezhan
/// counter of 2026-08-18 (a space shot at a land Command Ship took 1 from
/// space-standing Battleships) is this rule: the Battleship's SECONDARY
/// reaches space (genesis ambits 16), so it counters there by reach. A hull
/// standing in an ambit none of its weapons reach (a land SAM Launcher, an
/// air Stealth Bomber) does not counter it.
pub fn counter_free_ambits(threats: &[DefenderThreat]) -> u64 {
    AMBIT_BITS
        .iter()
        .filter(|b| !threats.iter().any(|t| t.covers(**b)))
        .fold(0u64, |acc, b| acc | b)
}

/// How exposed an attacker sitting in `attacker_ambit_bit` is: the number of
/// defenders that would counter them there. 0 means a free shot.
pub fn counter_exposure(threats: &[DefenderThreat], attacker_ambit_bit: u64) -> usize {
    if attacker_ambit_bit == 0 {
        return threats.len();
    }
    threats.iter().filter(|t| t.covers(attacker_ambit_bit)).count()
}

/// One registered defender (or the target itself) as a counter threat.
#[derive(Debug, Clone, Copy, Default)]
pub struct DefenderThreat {
    /// Weapon reach (primary|secondary union).
    pub mask: u64,
    /// The defender's own operating-ambit bit (decides same- vs cross-ambit
    /// counter value against a given attacker).
    pub ambit_bit: u64,
    /// Cross-ambit counter damage.
    pub counter: u64,
    /// Same-ambit counter damage (Destroyer is the only hull where this
    /// EXCEEDS the base — advancedCounterAttack 1 → 2).
    pub counter_same: u64,
}

impl DefenderThreat {
    /// Would this defender counter an attacker standing in `ambit_bit`? Its
    /// weapons reach that ambit (a local weapon reaching where it stands — the
    /// Command Ship's mask 32 reaches its own ambit) and it has a counter
    /// value for it (`CanCounterAttack` → `CanCounterTargetAmbit`).
    pub fn covers(&self, ambit_bit: u64) -> bool {
        self.reaches(ambit_bit) && self.counter_for(ambit_bit) > 0
    }

    /// `StructType.CanCounterTargetAmbit(counterAmbit, targetAmbit)` (keeper
    /// struct_type.go, v0.23.0): the primary and secondary reach, a LOCAL
    /// weapon (bit 32) adding the counter-er's own ambit. Nothing else: a hull
    /// standing in an ambit its weapons do not reach does not counter there.
    pub fn reaches(&self, attacker_ambit_bit: u64) -> bool {
        let mut m = self.mask;
        if m & LOCAL_AMBIT != 0 {
            m |= self.ambit_bit;
        }
        attacker_ambit_bit == 0 || m & attacker_ambit_bit != 0
    }

    /// `GetCounterAttackDamage(sameAmbit)`: CounterAttackSameAmbit when the
    /// attacker stands in this defender's ambit, CounterAttack otherwise.
    pub fn counter_for(&self, attacker_ambit_bit: u64) -> u64 {
        if self.ambit_bit != 0 && self.ambit_bit == attacker_ambit_bit { self.counter_same } else { self.counter }
    }
}

/// Total counter damage an attacker in `attacker_ambit_bit` eats per landed
/// shot: the SUM over the target and every armed defender.
///
/// Each counter-er is gated on its weapon REACH alone (`CanCounterTargetAmbit`:
/// primary | secondary ambits, a local weapon adding its own ambit) and deals
/// `GetCounterAttackDamage(sameAmbit)`: CounterAttackSameAmbit when it stands
/// in the attacker's ambit, CounterAttack otherwise (v0.23.0). The Command
/// Ship's local gun reaches its own ambit, so it counters a same-ambit
/// attacker for 2; a space Starfighter (reach space) defending a land target
/// does nothing to a land attacker.
///
/// Counter damage stacks across the target and every armed defender (measured:
/// 2+1 killed a 3 HP Tank, 0+1+1 killed a 2 HP Battleship). The old model
/// multiplied the TARGET's counter value by the defender COUNT, which both
/// misprices mixed defender sets (a Command Ship counters 2, an escort Tank 1)
/// and priced the CMD's same-ambit counter at zero.
pub fn counter_risk(threats: &[DefenderThreat], attacker_ambit_bit: u64) -> u64 {
    threats.iter().filter(|t| t.reaches(attacker_ambit_bit)).map(|t| t.counter_for(attacker_ambit_bit)).sum()
}

// ───────────────────────── planetary interceptor layer ──────────────────────

/// The planet's low-orbit ballistic interceptor network — a second evasion layer
/// that only ever fires at GUIDED ordnance aimed at a struct sitting on that
/// planet. Unlike unit defenses, its rate lives on the PLANET entity
/// (`planetAttributes.lowOrbitBallisticsInterceptorNetworkSuccessRate*`), and
/// each additional interceptor compounds the chance.
#[derive(Debug, Clone, Copy, Default)]
pub struct InterceptorNet {
    pub quantity: u32,
    pub success_num: u64,
    pub success_den: u64,
}

impl InterceptorNet {
    /// Read from a planet entity's `planetAttributes`.
    pub fn from_planet_attributes(pa: Option<&serde_json::Value>) -> Self {
        let n = |k: &str| -> u64 {
            pa.and_then(|x| x.get(k))
                .and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
                .unwrap_or(0)
        };
        Self {
            quantity: n("lowOrbitBallisticsInterceptorNetworkQuantity") as u32,
            success_num: n("lowOrbitBallisticsInterceptorNetworkSuccessRateNumerator"),
            success_den: n("lowOrbitBallisticsInterceptorNetworkSuccessRateDenominator"),
        }
    }

    /// Fraction of guided volleys that still get through. Unguided ordnance
    /// "carries no guidance to jam and passes through untouched".
    ///
    /// ONE roll at the planet's stored rate (attack_context.go resolveEvasion).
    /// The rate already compounds every interceptor the planet holds
    /// (planet_cache.go LowOrbitBallisticsInterceptorNetworkRecalculate:
    /// 1 − (2/3)^n), so it is never raised to the quantity again here.
    pub fn hit_factor(&self, control: WeaponControl, target_is_planetary: bool) -> f64 {
        if !target_is_planetary || self.quantity == 0 || control != WeaponControl::Guided {
            return 1.0;
        }
        1.0 - ratio(self.success_num, self.success_den)
    }
}

/// Rank score for choosing a shooter: expected damage after both evasion layers,
/// penalised by the counter damage the shooter would eat. Used by the combat
/// loops for ordering only — `SimResult::expected_damage` remains the honest,
/// chain-derived number shown to the player.
pub fn shooter_score(
    sim: &SimResult,
    control: WeaponControl,
    interceptors: InterceptorNet,
    target_is_planetary: bool,
    counter_risk: u64,
    charge: u64,
) -> f64 {
    if !sim.reachable {
        return f64::MIN;
    }
    let dmg = sim.expected_damage * interceptors.hit_factor(control, target_is_planetary);
    // `counter_risk` is the SUMMED per-defender counter damage for this
    // shooter's ambit (0 when the attack is counter-immune — the caller zeroes
    // it, since struct-level attackCounterable overrides everything).
    let risk = counter_risk as f64 + sim.recoil_to_attacker as f64;
    let per_shot = dmg - 0.35 * risk;
    // ── Rate of fire ────────────────────────────────────────────────────────
    // Every fleet weapon in the game does the same 2 damage in one shot, so
    // per-shot value barely separates hulls. What separates them is how OFTEN
    // they can shoot: charge regenerates about 1 per block and a player may act
    // once per block, so a 3-charge hull fires roughly every 3 blocks and a
    // 5-charge one every 5. Across a four-minute raid that is ~12 shots against
    // ~7 — a 1.7× difference in delivered damage.
    //
    // Scoring per-shot therefore picked expensive hulls for sustained pressure.
    // Damage per unit of charge is the honest metric, and it changes the answer:
    // against an armoured target a Battleship's piercing 2 (2/5 = 0.40) beats a
    // Tank's 1 (1/3 = 0.33), while against an unarmoured one the Tank's 2 in 3
    // blocks (0.67) beats it comfortably.
    per_shot / charge.max(1) as f64
}

#[cfg(test)]
mod tests {
    use super::*;

    fn w(shots: u64, guaranteed: u64, num: u64, den: u64, damage: u64) -> WeaponStats {
        WeaponStats {
            shots,
            guaranteed,
            success_num: num,
            success_den: den,
            damage,
            recoil: 0,
            ambits: 16, // space
            blockable: false,
            counterable: true,
            control: WeaponControl::Unguided,
            armour_piercing: false,
            charge: 3,
        }
    }
    fn no_def() -> DefenseProfile {
        DefenseProfile::default()
    }

    /// The Command Ship's mask is 32 and nothing else. It shoots what shares
    /// its ambit, and only that.
    #[test]
    fn a_local_weapon_reaches_where_its_struct_stands() {
        let mut w = w(1, 1, 1, 1, 2);
        w.ambits = LOCAL_AMBIT;
        let d = DefenseProfile::basic(0, 1, 1);
        assert!(!simulate(&w, 4, 3.0, &d, true).reachable, "the bare mask matches nothing");
        let on_land = w.clone().standing_in(4);
        assert!(simulate(&on_land, 4, 3.0, &d, true).reachable);
        assert!(!simulate(&on_land, 16, 3.0, &d, false).reachable, "it has to go there");
        // A weapon that is not local gains nothing from where it stands.
        w.ambits = 16;
        assert!(!simulate(&w.standing_in(4), 4, 3.0, &d, true).reachable);
    }

    #[test]
    fn an_exchange_is_judged_to_the_end() {
        // 6 HP against a 3 HP blocker countering 1: two shots, two damage.
        let cost = |every, unless_killed| ShotCost { every, unless_killed };
        assert!(survives_exchange(6.0, cost(0, 1), 0.0, 3.0, 2.0));
        // Armour takes one: three shots at 1, defended for 2 a shot: 6 + 2.
        assert!(!survives_exchange(6.0, cost(2, 1), 0.0, 3.0, 1.0));
        // Command Ship against a lone Command Ship: three shots, countered
        // twice, 2 HP to spare — and still won after a blocker cost it one.
        assert!(survives_exchange(6.0, cost(0, 2), 0.0, 6.0, 2.0));
        assert!(survives_exchange(5.0, cost(0, 2), 0.0, 6.0, 2.0));
        assert!(!survives_exchange(4.0, cost(0, 2), 0.0, 6.0, 2.0));
        // With one defender still countering: 3 + 4.
        assert!(!survives_exchange(6.0, cost(1, 2), 0.0, 6.0, 2.0));
        // The killing shot is not countered by what it kills.
        assert!(survives_exchange(1.0, cost(0, 2), 0.0, 2.0, 2.0));
        assert!(!survives_exchange(6.0, cost(0, 0), 0.0, 3.0, 0.0), "a shot that does nothing is not one");
    }

    #[test]
    fn guaranteed_shots_set_the_floor() {
        // 3 shots, 1 guaranteed, 1/3 success, 1 dmg each, no armour.
        let r = simulate(&w(3, 1, 1, 3, 1), 16, 3.0, &no_def(), true);
        assert_eq!(r.min_damage, 1.0); // only the guaranteed shot
        // expected = 1 + 2*(1/3) = 1.667 → after_reduction floor doesn't apply (>1)
        assert!((r.expected_damage - 1.6667).abs() < 0.01);
        assert_eq!(r.max_damage, 3.0); // all 3 land
    }

    #[test]
    fn armour_reduces_but_floors_at_one() {
        // 2 hits @ 2 dmg = 4 raw, armour 3 → 1 (floored), not -1 or 0.
        let r = simulate(&w(2, 2, 1, 1, 2), 16, 10.0, &DefenseProfile::basic(3, 0, 0), true);
        assert_eq!(r.min_damage, 1.0);
    }

    #[test]
    fn armour_piercing_ignores_reduction() {
        let mut ap = w(2, 2, 1, 1, 2);
        ap.armour_piercing = true;
        let r = simulate(&ap, 16, 10.0, &DefenseProfile::basic(3, 0, 0), true);
        assert_eq!(r.min_damage, 4.0); // full 2×2, armour skipped
    }

    #[test]
    fn out_of_ambit_is_unreachable_and_no_kill() {
        // weapon hits space(16); target in land(4).
        let r = simulate(&w(5, 5, 1, 1, 5), 4, 3.0, &no_def(), false);
        assert!(!r.reachable);
        assert!(!r.kills_expected);
    }

    /// `GetCounterAttackDamage(sameAmbit)`: the same-ambit value or the
    /// cross-ambit one, as the type says — nothing is halved (v0.23.0).
    #[test]
    fn counter_value_is_same_or_cross_never_halved() {
        let same = simulate(&w(1, 1, 1, 1, 1), 16, 5.0, &DefenseProfile::basic(0, 8, 4), true);
        assert_eq!(same.counter_estimate, 8);
        let cross = simulate(&w(1, 1, 1, 1, 1), 16, 5.0, &DefenseProfile::basic(0, 8, 4), false);
        assert_eq!(cross.counter_estimate, 4);
    }

    /// Rate of fire decides sustained damage, because every fleet weapon in the
    /// game does the same 2 per shot. Scoring per-shot made a 5-charge hull look
    /// equal to a 3-charge one when it delivers barely half as much over a raid.
    ///
    /// The interesting case is that this genuinely FLIPS with armour: against an
    /// armoured target a Battleship's piercing 2 beats a Tank's reduced 1, but
    /// against an unarmoured one the Tank's faster 2 wins.
    #[test]
    fn cheaper_weapons_win_on_sustained_throughput() {
        let n = InterceptorNet::default();
        let sim = |dmg: f64| SimResult {
            reachable: true,
            target_hp: 6.0,
            reduction: 0,
            min_damage: dmg,
            expected_damage: dmg,
            max_damage: dmg,
            kills_min: false,
            kills_expected: false,
            recoil_to_attacker: 0,
            counter_estimate: 0,
            evade_chance: 0.0,
        };
        // Unarmoured target: both land 2, so the 3-charge hull wins outright.
        let tank = shooter_score(&sim(2.0), WeaponControl::Unguided, n, false, 0, 3);
        let bship = shooter_score(&sim(2.0), WeaponControl::Unguided, n, false, 0, 5);
        assert!(tank > bship, "3-charge should out-throughput 5-charge at equal damage");

        // Armoured target: the Tank's 2 is reduced to 1, the Battleship pierces
        // for the full 2 — and now the expensive hull is the better choice.
        let tank_vs_armour = shooter_score(&sim(1.0), WeaponControl::Unguided, n, false, 0, 3);
        let bship_pierce = shooter_score(&sim(2.0), WeaponControl::Unguided, n, false, 0, 5);
        assert!(
            bship_pierce > tank_vs_armour,
            "armour-piercing should beat a cheaper hull whose damage armour halves"
        );
    }

    /// Mobile Artillery's `indirectCombatModule`: the struct-level
    /// `attackCounterable: false` overrides its weapon's
    /// `primaryWeaponCounterable: true`. Measured live — it shot a SURVIVING
    /// same-ambit Tank (which counters 1) and took no damage at all, where a
    /// Tank making the same attack took 1 back. Without this the planner prices
    /// counter risk into the one hull that has none, and under-ranks the best
    /// siege unit in the game.
    #[test]
    fn struct_level_counter_immunity_overrides_the_weapon_flag() {
        let mut t = crate::game_state::StructTypeInfo {
            primary_weapon_counterable: Some(true),
            primary_weapon_damage: Some(2),
            primary_weapon_shots: Some(1),
            primary_weapon_shot_success_numerator: Some(1),
            primary_weapon_shot_success_denominator: Some(1),
            ..Default::default()
        };
        // Ordinary hull: the weapon flag stands.
        t.attack_counterable = Some(true);
        assert!(WeaponStats::from_type(&t, false).counterable);
        // Mobile Artillery: immune despite the weapon saying otherwise.
        t.attack_counterable = Some(false);
        assert!(!WeaponStats::from_type(&t, false).counterable);
        // Absent (older sync payload): assume counterable, the safe default.
        t.attack_counterable = None;
        assert!(WeaponStats::from_type(&t, false).counterable);
    }

    /// The Battleship's signalJamming: guided 2/3, unguided 0/0. A guided volley
    /// into it should lose two thirds of its expected damage; an unguided volley
    /// should lose nothing. This is the meta the data confirmed (guided evaded
    /// 12.4% vs unguided 2.5%).
    #[test]
    fn signal_jamming_only_bites_guided() {
        let jammer = DefenseProfile {
            evade_guided_num: 2,
            evade_guided_den: 3,
            ..Default::default()
        };
        let mut guided = w(1, 1, 1, 1, 2);
        guided.control = WeaponControl::Guided;
        let unguided = w(1, 1, 1, 1, 2); // control defaults to Unguided in `w`

        let g = simulate(&guided, 16, 6.0, &jammer, true);
        let u = simulate(&unguided, 16, 6.0, &jammer, true);

        assert!((g.evade_chance - 0.6667).abs() < 0.01);
        assert_eq!(u.evade_chance, 0.0);
        assert!((g.expected_damage - 2.0 * (1.0 / 3.0)).abs() < 0.01);
        assert_eq!(u.expected_damage, 2.0);
        assert!(u.expected_damage > g.expected_damage);
    }

    /// The High Altitude Interceptor's defensiveManeuver is the mirror image —
    /// it evades UNGUIDED, so guided is the right answer into one.
    #[test]
    fn defensive_maneuver_only_bites_unguided() {
        let hai = DefenseProfile {
            evade_unguided_num: 2,
            evade_unguided_den: 3,
            ..Default::default()
        };
        let mut guided = w(1, 1, 1, 1, 2);
        guided.control = WeaponControl::Guided;
        let unguided = w(1, 1, 1, 1, 2);
        assert!(simulate(&guided, 16, 6.0, &hai, true).expected_damage
            > simulate(&unguided, 16, 6.0, &hai, true).expected_damage);
    }

    #[test]
    fn an_evadable_volley_is_never_a_guaranteed_kill() {
        let jammer = DefenseProfile { evade_guided_num: 2, evade_guided_den: 3, ..Default::default() };
        let mut guided = w(4, 4, 1, 1, 2); // 8 damage into 6 HP
        guided.control = WeaponControl::Guided;
        let r = simulate(&guided, 16, 6.0, &jammer, true);
        assert!(!r.kills_min, "evasion can always spare the target");
        assert!(r.kills_expected, "but it does kill when the volley connects");
    }

    #[test]
    fn unknown_control_assumes_the_worst_for_the_attacker() {
        let both = DefenseProfile {
            evade_guided_num: 2,
            evade_guided_den: 3,
            evade_unguided_num: 1,
            evade_unguided_den: 3,
            ..Default::default()
        };
        assert!((both.evade_chance(WeaponControl::Unknown) - 0.6667).abs() < 0.01);
    }

    /// A defender that reaches an ambit with its weapon.
    fn reacher(mask: u64) -> DefenderThreat {
        DefenderThreat { mask, ambit_bit: 0, counter: 1, counter_same: 1 }
    }

    #[test]
    fn counter_free_ambits_are_the_uncovered_ones() {
        // One land-only defender (mask 4) and one water/land (mask 6).
        let free = counter_free_ambits(&[reacher(4), reacher(6)]);
        assert_eq!(free & 4, 0, "land is covered");
        assert_eq!(free & 2, 0, "water is covered");
        assert_eq!(free & 8, 8, "air is free");
        assert_eq!(free & 16, 16, "space is free");
        assert_eq!(counter_exposure(&[reacher(4), reacher(6)], 4), 2);
        assert_eq!(counter_exposure(&[reacher(4), reacher(6)], 16), 0);
    }

    #[test]
    fn no_defenders_means_every_ambit_is_free() {
        assert_eq!(counter_free_ambits(&[]), 2 | 4 | 8 | 16);
    }

    /* ── Covered by REACH alone (CanCounterTargetAmbit, v0.23.0) ──────────
     *
     * Measured against beezhan (1-471) on 2026-08-18: a space shot at their
     * land Command Ship took 1 counter from Battleships standing in space. The
     * genesis Battleship reaches water|land with its primary and SPACE with its
     * secondary (ambits 6 | 16), so the chain's reach rule explains it; a hull
     * standing in an ambit its weapons do not reach covers nothing there.
     */
    #[test]
    fn an_ambit_is_covered_by_weapon_reach_only() {
        let land_reacher = DefenderThreat { mask: 2 | 4, ambit_bit: 4, counter: 1, counter_same: 1 };
        // A genesis Battleship standing in space: primary 6, secondary 16.
        let battleship = DefenderThreat { mask: 6 | 16, ambit_bit: 16, counter: 1, counter_same: 1 };
        // A land SAM Launcher (reach air|space): standing in land, it cannot counter there.
        let sam = DefenderThreat { mask: 8 | 16, ambit_bit: 4, counter: 1, counter_same: 1 };

        assert_eq!(counter_free_ambits(&[land_reacher]) & 16, 16, "nobody reaches space");
        let real = counter_free_ambits(&[land_reacher, battleship]);
        assert_eq!(real & 16, 0, "the Battleship's secondary reaches space");
        assert_eq!(real & 8, 8, "air is still free");
        assert_eq!(counter_exposure(&[land_reacher, battleship], 16), 1);
        assert!(!sam.covers(4), "standing in land without reaching it does not counter");
        assert_eq!(counter_risk(&[sam], 4), 0);
        assert_eq!(counter_risk(&[sam], 8), 1, "cross-ambit: CounterAttack");

        // The Command Ship's LOCAL gun reaches the ambit it stands in, and only that.
        let cmd = DefenderThreat { mask: 32, ambit_bit: 4, counter: 0, counter_same: 2 };
        assert_eq!(counter_free_ambits(&[cmd]) & 4, 0, "land, where it stands, is covered");
        assert_eq!(counter_free_ambits(&[cmd]) & 16, 16, "space, which it cannot touch, is not");

        // No counter value covers nothing, however far it reaches.
        let toothless = DefenderThreat { mask: 2 | 4 | 8 | 16, ambit_bit: 4, counter: 0, counter_same: 0 };
        assert_eq!(counter_free_ambits(&[toothless]), 2 | 4 | 8 | 16);
    }

    /// Live planet 2-855 carries one interceptor at 1/3 — so a guided volley at
    /// a struct on that planet gets through two thirds of the time, and an
    /// unguided one is untouched.
    #[test]
    fn interceptors_only_penalise_guided_at_planetary_targets() {
        let net = InterceptorNet { quantity: 1, success_num: 1, success_den: 3 };
        assert_eq!(net.hit_factor(WeaponControl::Unguided, true), 1.0);
        assert_eq!(net.hit_factor(WeaponControl::Guided, false), 1.0);
        assert!((net.hit_factor(WeaponControl::Guided, true) - 2.0 / 3.0).abs() < 1e-9);
        // Two interceptors: the chain stores the compounded rate (1 − (2/3)²
        // = 5/9) and rolls it ONCE; it is not raised to the quantity again.
        let two = InterceptorNet { quantity: 2, success_num: 5, success_den: 9 };
        assert!((two.hit_factor(WeaponControl::Guided, true) - 4.0 / 9.0).abs() < 1e-9);
        // No network, or a zero rate, changes nothing.
        assert_eq!(InterceptorNet::default().hit_factor(WeaponControl::Guided, true), 1.0);
    }

    #[test]
    fn interceptor_net_parses_planet_attributes() {
        let pa = serde_json::json!({
            "lowOrbitBallisticsInterceptorNetworkQuantity": "1",
            "lowOrbitBallisticsInterceptorNetworkSuccessRateNumerator": "1",
            "lowOrbitBallisticsInterceptorNetworkSuccessRateDenominator": "3",
        });
        let net = InterceptorNet::from_planet_attributes(Some(&pa));
        assert_eq!(net.quantity, 1);
        assert_eq!((net.success_num, net.success_den), (1, 3));
    }

    /// Counter damage STACKS across the target and every armed defender, each
    /// at its OWN same-/cross-ambit value (measured: 2+1 killed a 3 HP Tank).
    /// The old model multiplied the target's value by the defender count.
    #[test]
    fn counter_risk_sums_each_defender_at_its_own_value() {
        let land = 4u64;
        let threats = [
            // The target itself: a Command Ship on land (counters 2/2).
            DefenderThreat { mask: 32, ambit_bit: land, counter: 2, counter_same: 2 },
            // An escort Tank, land (1/1, reach land only).
            DefenderThreat { mask: 4, ambit_bit: land, counter: 1, counter_same: 1 },
            // A Destroyer in water — advancedCounterAttack: SAME-ambit 2 beats
            // its cross value 1. Reach water|air.
            DefenderThreat { mask: 10, ambit_bit: 2, counter: 1, counter_same: 2 },
        ];
        // Attacker on land: the CMD's local gun (32) reaches land where it
        // stands → same-ambit 2. Tank same-ambit 1. Destroyer can't reach
        // land. Total 3.
        assert_eq!(counter_risk(&threats, 4), 3);
        // Attacker in water: Destroyer SAME-ambit (advanced) 2; others no.
        assert_eq!(counter_risk(&threats, 2), 2);
        // Attacker in air: only the Destroyer's weapon reaches, CROSS value 1.
        assert_eq!(counter_risk(&threats, 8), 1);
        // Attacker in space: nothing same-ambit, no weapon reaches space → free
        // shot. (This is `prefer_counter_free_ambit` in one number.)
        assert_eq!(counter_risk(&threats, 16), 0);
    }

    #[test]
    fn shooter_score_prefers_the_counter_free_ambit() {
        let sim = simulate(&w(1, 1, 1, 1, 2), 16, 6.0, &DefenseProfile::basic(0, 2, 2), true);
        let n = InterceptorNet::default();
        let exposed = shooter_score(&sim, WeaponControl::Unguided, n, false, 3, 3);
        let free = shooter_score(&sim, WeaponControl::Unguided, n, false, 0, 3);
        assert!(free > exposed);
    }

    #[test]
    fn control_parses_the_chain_strings() {
        assert_eq!(WeaponControl::parse(Some("guided")), WeaponControl::Guided);
        assert_eq!(WeaponControl::parse(Some("unguided")), WeaponControl::Unguided);
        assert_eq!(WeaponControl::parse(Some("noWeaponControl")), WeaponControl::Unknown);
        assert_eq!(WeaponControl::parse(None), WeaponControl::Unknown);
    }
}
