//! A name for a newly explored planet, made the way the game's web client makes
//! one (`structs-webapp/src/js/util/PlanetNameUtil.js`, called from
//! `PlanetManager.findNewPlanet`): a five-letter pronounceable base ("Oymop"),
//! sometimes with an apostrophe or hyphen, a common prefix, a Greek letter, a
//! common suffix or a Roman numeral ("Nega Thola Beta IV").
//!
//! The web client names a planet only when a person explores through it. An
//! explore this app signs (a replicant's launch, a harvest move to a fresh
//! planet, an explore from the Console or an agent) sent no name, so almost
//! every planet on chain was nameless. Every explore signed here now carries
//! one of these.
//!
//! The rules are the web client's, ported line for line: the same letter
//! banks, the same probabilities, the same validity test (structsd
//! `ValidatePlanetName`: 3-25 characters of letters, digits, `-`, `_`, `'` and
//! single inner spaces, never shaped like an object id), the same banned-word
//! test. The banned list is the chain's seeded `structs.banned_word` table,
//! frozen here; the web client reads the live one from the guild.

use rand::Rng;

const VOWELS: &[&str] = &["a", "e", "i", "o", "u", "y"];
const CONSONANTS: &[&str] = &[
    "b", "c", "d", "f", "g", "h", "j", "k", "l", "m", "n", "p", "q", "r", "s", "t", "v", "w", "x", "y", "z",
];
const STARTING_CONSONANT_BIGRAMS: &[&str] = &[
    "br", "ch", "cl", "cr", "fr", "gr", "kn", "ll", "ly", "pl", "pr", "st", "th", "tr", "ts", "wh",
];
const ENDING_CONSONANT_BIGRAMS: &[&str] = &[
    "ch", "ck", "ct", "ld", "ll", "ly", "nc", "nd", "ng", "ns", "nt", "rd", "rs", "rt", "ss", "st", "th", "ts", "wn",
];
const GREEK_LETTERS: &[&str] = &[
    "Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta", "Iota", "Kappa", "Lambda", "Mu", "Nu",
    "Xi", "Omicron", "Pi", "Rho", "Sigma", "Tau", "Upsilon", "Phi", "Chi", "Psi", "Omega",
];
const ROMAN_NUMERALS: &[&str] = &["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
const COMMON_PREFIXES: &[&str] = &["Nega", "New", "Proxima"];
const COMMON_SUFFIXES: &[&str] = &["Major", "Minor", "Prime"];

const PUNCTUATION_MARK_PROB: f64 = 0.25;
const COMMON_PREFIX_PROB: f64 = 0.0625;
const COMMON_SUFFIX_PROB: f64 = 0.0625;
const ROMAN_NUMERAL_PROB: f64 = 0.125;
const GREEK_LETTER_PROB: f64 = 0.25;

/// The web client's target base length.
const BASE_LEN: usize = 5;

/// The chain's seeded `structs.banned_word` list (the same frozen copy the
/// callsign banks are tested against). Re-pull if the table grows.
pub const BANNED_WORDS: &[&str] = &[
    "nigger", "nigga", "faggot", "fag", "cunt", "nazi", "hitler", "isis", "kkk", "pedo",
];

fn pick<'a, R: Rng + ?Sized>(rng: &mut R, bank: &[&'a str]) -> &'a str {
    bank[rng.gen_range(0..bank.len())]
}

fn any_bigram<'a, R: Rng + ?Sized>(rng: &mut R) -> &'a str {
    let n = STARTING_CONSONANT_BIGRAMS.len() + ENDING_CONSONANT_BIGRAMS.len();
    let i = rng.gen_range(0..n);
    if i < STARTING_CONSONANT_BIGRAMS.len() {
        STARTING_CONSONANT_BIGRAMS[i]
    } else {
        ENDING_CONSONANT_BIGRAMS[i - STARTING_CONSONANT_BIGRAMS.len()]
    }
}

fn is_object_id(name: &str) -> bool {
    match name.split_once('-') {
        Some((a, b)) => {
            !a.is_empty() && !b.is_empty() && a.bytes().all(|c| c.is_ascii_digit()) && b.bytes().all(|c| c.is_ascii_digit())
        }
        None => false,
    }
}

/// structsd `ValidatePlanetName`, as the web client pre-checks it.
pub fn is_valid(name: &str) -> bool {
    let n = name.chars().count();
    if !(3..=25).contains(&n) {
        return false;
    }
    if !name.chars().all(|c| c.is_alphabetic() || c.is_ascii_digit() || matches!(c, '-' | '_' | '\'' | ' ')) {
        return false;
    }
    if is_object_id(name) {
        return false;
    }
    !(name.starts_with(' ') || name.ends_with(' ') || name.contains("  "))
}

/// The web client's `isBanned`: the word anywhere in the name, with or without
/// its punctuation, whole or per part.
pub fn is_banned(name: &str, banned: &[&str]) -> bool {
    let lower = name.to_lowercase();
    let letters = |s: &str| s.chars().filter(|c| c.is_ascii_alphabetic()).collect::<String>();
    let stripped = letters(&lower);
    banned.iter().any(|word| {
        let bad = word.to_lowercase();
        if bad.is_empty() {
            return false;
        }
        lower.contains(&bad)
            || stripped.contains(&bad)
            || lower.split(' ').any(|p| p.contains(&bad) || letters(p).contains(&bad))
            || lower.split('-').any(|p| p.contains(&bad) || letters(p).contains(&bad))
    })
}

/// One name from `rng`. Loops until a name is valid and clean, as the web
/// client does; a draw is refused only by the banned list, so it ends at once
/// in practice.
pub fn generate_with<R: Rng + ?Sized>(rng: &mut R, banned: &[&str]) -> String {
    #[derive(PartialEq, Clone, Copy)]
    enum Last {
        None,
        Vowel,
        Consonant,
    }
    loop {
        let mut name = String::new();
        let mut last = Last::None;
        let mut remaining = BASE_LEN;
        while remaining > 0 {
            let first = remaining == BASE_LEN;
            let mut options: Vec<String> = Vec::with_capacity(6);
            if first || last == Last::Consonant {
                options.push(pick(rng, VOWELS).to_string());
            }
            if first || last == Last::Vowel {
                options.push(pick(rng, CONSONANTS).to_string());
            }
            if remaining > 2 && first {
                options.push(pick(rng, STARTING_CONSONANT_BIGRAMS).to_string());
            }
            if remaining > 2 && !first && last == Last::Vowel {
                options.push(any_bigram(rng).to_string());
            }
            if remaining == 2 && last == Last::Vowel {
                options.push(any_bigram(rng).to_string());
            }
            if remaining > 1 && (first || last == Last::Consonant) {
                // Every vowel but the trailing "y", then a consonant.
                options.push(format!("{}{}", pick(rng, &VOWELS[..VOWELS.len() - 1]), pick(rng, CONSONANTS)));
            }
            if remaining > 1 && (first || last == Last::Vowel) {
                options.push(format!("{}{}", pick(rng, CONSONANTS), pick(rng, VOWELS)));
            }
            if options.is_empty() {
                continue;
            }
            let chosen = options.swap_remove(rng.gen_range(0..options.len()));
            if first {
                let mut c = chosen.chars();
                if let Some(head) = c.next() {
                    name.extend(head.to_uppercase());
                    name.push_str(c.as_str());
                }
            } else {
                name.push_str(&chosen);
            }
            let tail = name.chars().last().map(|c| c.to_ascii_lowercase().to_string()).unwrap_or_default();
            last = if VOWELS.contains(&tail.as_str()) { Last::Vowel } else { Last::Consonant };
            remaining = BASE_LEN.saturating_sub(name.len());
        }

        if BASE_LEN >= 5 && rng.gen::<f64>() < PUNCTUATION_MARK_PROB {
            if rng.gen::<f64>() < 0.5 {
                let at = 1 + rng.gen_range(0..2);
                name.insert(at, '\'');
            } else {
                let range = std::cmp::max(1, (name.len() / 2).saturating_sub(1));
                let at = 2 + rng.gen_range(0..range);
                name.insert(at, '-');
            }
        }
        if rng.gen::<f64>() < COMMON_PREFIX_PROB {
            name = format!("{} {}", pick(rng, COMMON_PREFIXES), name);
        }
        if rng.gen::<f64>() < GREEK_LETTER_PROB {
            name = format!("{} {}", name, pick(rng, GREEK_LETTERS));
        }
        if rng.gen::<f64>() < COMMON_SUFFIX_PROB {
            name = format!("{} {}", name, pick(rng, COMMON_SUFFIXES));
        }
        if rng.gen::<f64>() < ROMAN_NUMERAL_PROB {
            name = format!("{} {}", name, pick(rng, ROMAN_NUMERALS));
        }

        if !is_banned(&name, banned) && is_valid(&name) {
            return name;
        }
    }
}

/// A fresh name for an explore about to be signed.
pub fn generate() -> String {
    generate_with(&mut rand::thread_rng(), BANNED_WORDS)
}

/// The name an explore carries: the caller's own when it gave a usable one,
/// else a generated one. A caller's name the chain would refuse is not sent
/// (the explore would fail on it); it is replaced.
pub fn name_or_generate(given: Option<&str>) -> String {
    match given.map(str::trim) {
        Some(n) if !n.is_empty() && is_valid(n) && !is_banned(n, BANNED_WORDS) => n.to_string(),
        _ => generate(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::SeedableRng;

    #[test]
    fn every_generated_name_passes_the_chains_planet_name_rule() {
        let mut rng = rand::rngs::StdRng::seed_from_u64(7);
        for _ in 0..20_000 {
            let n = generate_with(&mut rng, BANNED_WORDS);
            assert!(is_valid(&n), "'{n}' would be refused by the chain");
            assert!(!is_banned(&n, BANNED_WORDS), "'{n}' holds a banned word");
            assert!(n.is_ascii(), "'{n}' left the web client's letter banks");
            assert!(n.chars().next().unwrap().is_ascii_uppercase(), "'{n}' does not open with a capital");
        }
    }

    #[test]
    fn the_base_is_five_letters_like_the_web_clients() {
        let mut rng = rand::rngs::StdRng::seed_from_u64(11);
        let mut plain = 0;
        for _ in 0..5_000 {
            let n = generate_with(&mut rng, &[]);
            // The base is the one word that is not a prefix, Greek letter, suffix or numeral.
            let base: Vec<&str> = n
                .split(' ')
                .filter(|w| {
                    !COMMON_PREFIXES.contains(w) && !GREEK_LETTERS.contains(w) && !COMMON_SUFFIXES.contains(w) && !ROMAN_NUMERALS.contains(w)
                })
                .collect();
            if base.len() != 1 {
                // A base that happens to spell a decoration ("Theta") is the only way here.
                continue;
            }
            let letters = base[0].chars().filter(|c| c.is_ascii_alphabetic()).count();
            assert_eq!(letters, 5, "base of '{n}' is not five letters");
            let marks = base[0].len() - letters;
            assert!(marks <= 1, "'{n}' carries more than one mark");
            if marks == 0 && n == base[0] {
                plain += 1;
            }
        }
        assert!(plain > 1_000, "most names are a bare base; got {plain} of 5000");
    }

    #[test]
    fn decorations_turn_up_about_as_often_as_the_web_client_draws_them() {
        let mut rng = rand::rngs::StdRng::seed_from_u64(3);
        let total = 40_000;
        let (mut greek, mut roman, mut mark) = (0, 0, 0);
        for _ in 0..total {
            let n = generate_with(&mut rng, &[]);
            let words: Vec<&str> = n.split(' ').collect();
            if words.len() > 1 && words[1..].iter().any(|w| GREEK_LETTERS.contains(w)) {
                greek += 1;
            }
            if words.len() > 1 && ROMAN_NUMERALS.contains(words.last().unwrap()) {
                roman += 1;
            }
            if n.contains('\'') || n.contains('-') {
                mark += 1;
            }
        }
        let share = |n: i32| n as f64 / total as f64;
        assert!((share(greek) - GREEK_LETTER_PROB).abs() < 0.02, "greek {}", share(greek));
        assert!((share(roman) - ROMAN_NUMERAL_PROB).abs() < 0.02, "roman {}", share(roman));
        assert!((share(mark) - PUNCTUATION_MARK_PROB).abs() < 0.02, "marks {}", share(mark));
    }

    #[test]
    fn validity_matches_the_chain_rule() {
        for ok in ["Oymop", "Oymop Major", "Th'ola Beta IV", "Ny-lox", "New Kedra Prime X", "abc"] {
            assert!(is_valid(ok), "'{ok}' should pass");
        }
        for bad in ["", "ab", " Oymop", "Oymop ", "Oy  mop", "2-1234", "Oymop!", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"] {
            assert!(!is_valid(bad), "'{bad}' should be refused");
        }
    }

    #[test]
    fn banned_words_are_caught_through_punctuation_and_parts() {
        let banned = ["nazi"];
        for bad in ["Nazix", "Na'zi", "Na-zi Beta", "New Nazi"] {
            assert!(is_banned(bad, &banned), "'{bad}' should be caught");
        }
        assert!(!is_banned("Nizar Alpha", &banned));
    }

    #[test]
    fn a_callers_own_usable_name_is_kept_and_an_unusable_one_replaced() {
        assert_eq!(name_or_generate(Some("  Harbour Reach ")), "Harbour Reach");
        for given in [None, Some(""), Some("2-99"), Some("x"), Some("Na'zi")] {
            let n = name_or_generate(given);
            assert!(is_valid(&n) && !is_banned(&n, BANNED_WORDS), "{given:?} gave '{n}'");
            assert_ne!(Some(n.as_str()), given);
        }
    }
}
