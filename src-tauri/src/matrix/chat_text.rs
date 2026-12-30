//! The few marks a chat message may carry: `**bold**`, `*italic*` or `_italic_`,
//! `` `code` ``, a line that starts `- ` (a bullet) and a fenced code section.
//!
//! The windows read them in `frontend/chat-text.js`; this is the same reading
//! for the two places that are not a window of ours: a system notification,
//! which shows a message with its marks taken off, and other chat apps, which
//! show `formatted_body` rather than the stars. What a player typed stays the
//! message's `body`, untouched. `scripts/chat-text-vectors.json` holds the two
//! readings together.

const DEEP: usize = 4;

#[derive(Debug, Clone, PartialEq)]
pub enum Run {
    Text(String),
    Bold(Vec<Run>),
    Italic(Vec<Run>),
    Code(String),
}

#[derive(Debug, Clone, PartialEq)]
pub enum Block {
    Words(Vec<Vec<Run>>),
    /// Each bullet, and how far in it stands (0 to 2, counted from the first).
    Bullets(Vec<(usize, Vec<Run>)>, usize),
    Code(String),
}

fn word(c: Option<&char>) -> bool {
    c.is_some_and(|c| c.is_alphanumeric() || *c == '_')
}
fn space(c: Option<&char>) -> bool {
    c.map_or(true, |c| c.is_whitespace())
}

/// Where the mark opened just before `from` closes. A mark once not found is
/// not looked for again on the line, so a line of nothing but stars costs one
/// pass rather than one for each star.
fn close(s: &[char], mark: usize, c: char, from: usize, none: &mut [bool; 4]) -> Option<usize> {
    if none[mark] {
        return None;
    }
    for j in from..s.len() {
        if s[j] != c {
            continue;
        }
        if c == '`' {
            return Some(j);
        }
        let before = j.checked_sub(1).and_then(|k| s.get(k));
        if space(before) || before == Some(&'\\') {
            continue;
        }
        let (next, after) = (s.get(j + 1), s.get(j + 2));
        let hit = if mark == 1 {
            next == Some(&c) && after != Some(&c)
        } else {
            before != Some(&c) && next != Some(&c) && !word(next)
        };
        if hit {
            return Some(j);
        }
    }
    none[mark] = true;
    None
}

fn inline(s: &[char], deep: usize) -> Vec<Run> {
    let (mut out, mut text, mut none, mut i) = (Vec::new(), String::new(), [false; 4], 0);
    let push = |out: &mut Vec<Run>, text: &mut String, run: Run| {
        if !text.is_empty() {
            out.push(Run::Text(std::mem::take(text)));
        }
        out.push(run);
    };
    while i < s.len() {
        let c = s[i];
        let before = i.checked_sub(1).and_then(|k| s.get(k));
        let next = s.get(i + 1);
        if c == '`' {
            if let Some(j) = close(s, 0, '`', i + 1, &mut none) {
                if s[i + 1..j].iter().any(|x| !x.is_whitespace()) {
                    push(&mut out, &mut text, Run::Code(s[i + 1..j].iter().collect()));
                    i = j + 1;
                    continue;
                }
            }
        } else if deep > 0 && before != Some(&'\\') && before != Some(&c) {
            if c == '*' && next == Some(&'*') && !space(s.get(i + 2)) {
                if let Some(j) = close(s, 1, '*', i + 3, &mut none) {
                    push(&mut out, &mut text, Run::Bold(inline(&s[i + 2..j], deep - 1)));
                    i = j + 2;
                    continue;
                }
            } else if (c == '*' || c == '_') && next != Some(&c) && !space(next) && !word(before) {
                if let Some(j) = close(s, if c == '*' { 2 } else { 3 }, c, i + 2, &mut none) {
                    push(&mut out, &mut text, Run::Italic(inline(&s[i + 1..j], deep - 1)));
                    i = j + 1;
                    continue;
                }
            }
        }
        text.push(c);
        i += 1;
    }
    if !text.is_empty() {
        out.push(Run::Text(text));
    }
    out
}

/// What a bullet line says without its mark, and how many steps in it stands
/// (two spaces or a tab each).
fn bullet(line: &str) -> Option<(usize, &str)> {
    let bare = line.trim_start_matches([' ', '\t']);
    let pad: usize = line[..line.len() - bare.len()].chars().map(|c| if c == '\t' { 2 } else { 1 }).sum();
    let rest = bare.strip_prefix(['-', '*', '•'])?;
    let said = rest.trim_start_matches([' ', '\t']);
    (said.len() < rest.len() && !said.trim().is_empty()).then_some((pad / 2, said))
}

fn lines(text: &str, out: &mut Vec<Block>) {
    let first = out.len();
    for line in text.split('\n') {
        let mark = bullet(line);
        let read = inline(&mark.map_or(line, |m| m.1).chars().collect::<Vec<_>>(), DEEP);
        let last = if out.len() > first { out.last_mut() } else { None };
        match (last, mark.map(|m| m.0)) {
            (Some(Block::Bullets(items, from)), Some(at)) => items.push((at.saturating_sub(*from).min(2), read)),
            (Some(Block::Words(said)), None) => said.push(read),
            (_, Some(at)) => out.push(Block::Bullets(vec![(0, read)], at)),
            (_, None) => out.push(Block::Words(vec![read])),
        }
    }
}

pub fn parse(body: &str) -> Vec<Block> {
    let body = body.replace("\r\n", "\n").replace('\r', "\n");
    let parts: Vec<&str> = body.split("```").collect();
    let mut out = Vec::new();
    let mut words = parts[0].to_string();
    let mut n = 1;
    while n + 1 < parts.len() {
        let whole = parts[n];
        // The word after the opening fence names a language, not code.
        let code = match whole.split_once('\n') {
            Some((head, rest)) => {
                let head = head.trim();
                let lang = head.chars().count() <= 16
                    && head.chars().all(|c| c.is_ascii_alphanumeric() || "+#._-".contains(c));
                (if lang { rest } else { whole }).trim_end()
            }
            None => whole.trim(),
        };
        if code.trim().is_empty() {
            words.push_str(&format!("```{}```{}", whole, parts[n + 1]));
        } else {
            if !words.trim().is_empty() {
                lines(words.trim_end(), &mut out);
            }
            out.push(Block::Code(code.to_string()));
            let after = parts[n + 1].trim_start_matches([' ', '\t']);
            words = after.strip_prefix('\n').unwrap_or(after).to_string();
        }
        n += 2;
    }
    if n < parts.len() {
        words.push_str("```");
        words.push_str(parts[n]);
    }
    if !words.trim().is_empty() {
        lines(&words, &mut out);
    }
    // The empty lines around a list or a code section are its own spacing.
    let blank = |l: &Vec<Run>| l.iter().all(|r| matches!(r, Run::Text(t) if t.trim().is_empty()));
    let end = out.len();
    let mut kept = Vec::with_capacity(end);
    for (k, mut b) in out.into_iter().enumerate() {
        if let Block::Words(l) = &mut b {
            if k > 0 {
                let lead = l.iter().take_while(|x| blank(x)).count();
                l.drain(..lead);
            }
            if k + 1 < end {
                while l.last().is_some_and(blank) {
                    l.pop();
                }
            }
            if l.is_empty() {
                continue;
            }
        }
        kept.push(b);
    }
    kept
}

fn plain(runs: &[Run], out: &mut String) {
    for r in runs {
        match r {
            Run::Text(t) | Run::Code(t) => out.push_str(t),
            Run::Bold(k) | Run::Italic(k) => plain(k, out),
        }
    }
}

/// The message with its marks taken off.
pub fn flat(body: &str) -> String {
    let mut out = Vec::new();
    for b in parse(body) {
        let mut say = |mut line: String, r: &[Run]| {
            plain(r, &mut line);
            out.push(line);
        };
        match &b {
            Block::Code(t) => out.push(t.clone()),
            Block::Words(l) => l.iter().for_each(|r| say(String::new(), r)),
            Block::Bullets(l, _) => l.iter().for_each(|(at, r)| say("  ".repeat(*at) + "• ", r)),
        }
    }
    out.join("\n")
}

/// Does it carry any mark at all?
pub fn marked(body: &str) -> bool {
    parse(body).iter().any(|b| match b {
        Block::Words(l) => l.iter().flatten().any(|r| !matches!(r, Run::Text(_))),
        _ => true,
    })
}

/// Its HTML, for other chat apps. `words` writes a run of plain words (escaped,
/// with whoever it names linked); nothing else here lets a typed `<` through.
pub fn html(body: &str, words: &mut dyn FnMut(&str) -> String) -> String {
    fn runs(kids: &[Run], words: &mut dyn FnMut(&str) -> String) -> String {
        kids.iter()
            .map(|r| match r {
                Run::Text(t) => words(t),
                Run::Code(t) => format!("<code>{}</code>", super::client::html_escape(t)),
                Run::Bold(k) => format!("<strong>{}</strong>", runs(k, words)),
                Run::Italic(k) => format!("<em>{}</em>", runs(k, words)),
            })
            .collect()
    }
    // A bullet further in is a list inside the one above it.
    fn list(l: &[(usize, Vec<Run>)], n: &mut usize, words: &mut dyn FnMut(&str) -> String, out: &mut String) {
        let deep = l[*n].0;
        out.push_str("<ul>");
        while *n < l.len() && l[*n].0 >= deep {
            out.push_str("<li>");
            out.push_str(&runs(&l[*n].1, words));
            *n += 1;
            while *n < l.len() && l[*n].0 > deep {
                list(l, n, words, out);
            }
            out.push_str("</li>");
        }
        out.push_str("</ul>");
    }
    parse(body)
        .iter()
        .map(|b| match b {
            Block::Code(t) => format!("<pre><code>{}</code></pre>", super::client::html_escape(t)),
            Block::Bullets(l, _) => {
                let (mut n, mut all) = (0, String::new());
                while n < l.len() {
                    list(l, &mut n, words, &mut all);
                }
                all
            }
            Block::Words(l) => l.iter().map(|x| runs(x, words)).collect::<Vec<_>>().join("<br>"),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_engine_reads_the_same_marks_the_windows_draw() {
        let all: Vec<serde_json::Value> =
            serde_json::from_str(include_str!("../../../scripts/chat-text-vectors.json")).unwrap();
        assert!(all.len() > 15);
        for v in &all {
            let say = v["say"].as_str().unwrap();
            // (The browser writes a quote in text as it is; escaping it is harmless here.)
            let mut words = |t: &str| super::super::client::html_escape(t);
            assert_eq!(html(say, &mut words), v["html"].as_str().unwrap(), "{say:?}");
            assert_eq!(flat(say), v["flat"].as_str().unwrap(), "{say:?}");
        }
    }

    #[test]
    fn a_plain_message_is_not_marked() {
        assert!(!marked("5 * 3 * 2, snake_case\nand a line"));
        for s in ["**a**", "- a", "`a`", "```a```", "_a_"] {
            assert!(marked(s), "{s}");
        }
    }

    #[test]
    fn a_hostile_message_costs_one_pass() {
        let t = std::time::Instant::now();
        for s in ["**a ".repeat(16_000), "*_".repeat(16_000) + "x" + &"_*".repeat(16_000), "`".repeat(64_000), "```a".repeat(16_000)] {
            flat(&s);
        }
        assert!(t.elapsed().as_secs() < 10);
    }
}
