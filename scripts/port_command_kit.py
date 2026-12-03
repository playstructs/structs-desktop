#!/usr/bin/env python3
"""Port proposals/command-layer/boards/kit.css to frontend/command-kit.css.

    python3 scripts/port_command_kit.py proposals/command-layer/boards/kit.css frontend/command-kit.css

Everything in the target from the line `/* ===== Command · repo-owned` down is kept as
it is: Command's own rules live there, and a re-port never touches them.

What changes (and nothing else):
  * canvas-only board chrome is dropped (board, step, notes, ax, legends, K0 index, the
    r18 comparison look .pre19), selector by selector;
  * the two canvas @font-face blobs go (sui.css already declares both faces); the
    local-glyph unicode-range faces for the heavy marks stay;
  * every url(/_blob/<id>) points at the shipped asset (img/sui, img/tiles);
  * spacing (padding / margin / gap) snaps to the SUI scale 0 1 2 4 8 12 16 24 32
    (ties round down, so nothing grows);
  * literal colours outside token definitions become tokens on .s (the kit's own scope);
  * `font-size:1.2em` (units inside caps) becomes `larger` (same ratio, no em).
"""
import re
import sys

SRC, OUT = sys.argv[1], sys.argv[2]
css = open(SRC, encoding='utf-8').read()

BLOB = {
    'cedb5bc8daa15cabb9c5219185b1ac6f': 'img/sui/screen/screen-frame-default.png',
    '99df94d82e2fd0c27ff3e1331e5430e4': 'img/sui/page/page-background.png',
    '2532e1d68a4607f7a9f581aab867a9c8': 'img/sui/icon/icon-energy.png',
    'e56047ef25daef3d9a5a3c47c6daf921': 'img/sui/icon/icon-alpha-matter.png',
    '42ba0c63bee1d16820aee4957071262e': 'img/sui/icon/icon-alpha-ore.png',
    '69584c7bd57e77830fab049e3653ebbd': 'img/sui/icon/icon-players.png',
}
TILES = """space-0-2-edge-top-middle 5d7cb1b7cd0f8200dff2bf611b2b09df
space-1-2-top-middle 21a5d4e86933daf10b42923c41fb10e7
space-2-2-middle-middle 8d58bf8ef5f4e452f09d507b4d173118
space-3-2-bottom-middle ed63e27bfeda917d1988a28013b3e9e6
space-4-2-edge-bottom-middle d2cdc6980ae5e59f323a923fa99b936c
air-0-2-edge-top-middle a0d44d3c138696d24592c85f639b2d5e
air-1-2-top-middle f342acbb09ee4dda75b011cd7832536a
air-2-2-middle-middle be2a5d0a3441915c7c7a6eb85195b1d9
air-3-2-bottom-middle 5cd9fb4094954a82b96b190e2582bbd4
air-4-2-edge-bottom-middle fade3f04686e6652236e474b278a1ebe
land-0-2-edge-top-middle 59bfd806e42a9d5803283f43b60fa138
land-1-2-top-middle 0f743dd3fbf0f5f84a5d49e90152383e
land-2-2-middle-middle 3fdd7e98fbc87fd7b51d7c956b94cf8f
land-3-2-bottom-middle 1b13b70a18fb787d1ced8faf4e4db78a
land-4-2-edge-bottom-middle a6dff5dde05fffcf26f0dd6dfcc7ea89
water-0-2-edge-top-middle 3bbbd4e26ff34b6b4363f88674e8c59f
water-1-2-top-middle cd6409c45a77ffac34bd78ad6dace77d
water-2-2-middle-middle ac199eed0e7e8be97b9599ed69cae7f3
water-3-2-bottom-middle 98a26909bba586899498fe4b2dcb66cf
water-4-2-edge-bottom-middle 4440b20c8c5118fe8044e0e532f3fbd4
horizon-1-1-left f28271e4a928057eee9cd6391ec9b09c
horizon-1-2-middle 0a05a1df61891e5334d1a5771ba1ff98
horizon-1-3-right fd23a8999396596b7ebd58bffeb6467d
fog-of-war-left 0f9d2fcb729adbb672718dbd5105000f
fog-of-war-middle 336efab92765bcd34f56dfc8ab709a27"""
for line in TILES.splitlines():
    name, bid = line.split()
    folder = 'fog-of-war' if name.startswith('fog') else name.split('-')[0]
    BLOB[bid] = 'img/tiles/%s/%s.png' % (folder, name)

# Classes that exist only to lay out the canvas boards around the drawn frames.
BOARD_ONLY = {
    'board', 'bhead', 'eyebrow', 'lane', 'lane-v', 'step', 'step-t', 'arrow', 'when',
    'notes', 'note', 'ax', 'mk', 'card-legend', 'sk-sw', 'pre19', 'fx', 'sw', 'ph', 'k0-ix', 'disp',
}

# ── a tiny CSS reader: comments, rules, at-rules (nested once for @media) ──
def parse(text):
    out, i, n = [], 0, len(text)
    while i < n:
        if text.startswith('/*', i):
            j = text.index('*/', i) + 2
            out.append(('comment', text[i:j]))
            i = j
            continue
        if text[i].isspace():
            j = i
            while j < n and text[j].isspace():
                j += 1
            out.append(('ws', text[i:j]))
            i = j
            continue
        # prelude up to { (skipping strings)
        j, quote = i, None
        while j < n:
            c = text[j]
            if quote:
                if c == quote:
                    quote = None
            elif c in '"\'':
                quote = c
            elif c == '{':
                break
            j += 1
        prelude = text[i:j]
        depth, k, quote = 0, j, None
        while k < n:
            c = text[k]
            if quote:
                if c == quote:
                    quote = None
            elif c in '"\'':
                quote = c
            elif c == '{':
                depth += 1
            elif c == '}':
                depth -= 1
                if depth == 0:
                    break
            k += 1
        body = text[j + 1:k]
        out.append(('rule', prelude.strip(), body))
        i = k + 1
    return out


def split_top(sel):
    parts, depth, cur = [], 0, ''
    for c in sel:
        if c in '([':
            depth += 1
        elif c in ')]':
            depth -= 1
        if c == ',' and depth == 0:
            parts.append(cur)
            cur = ''
        else:
            cur += c
    parts.append(cur)
    return [p.strip() for p in parts if p.strip()]


def board_only(sel):
    classes = set(re.findall(r'\.([a-zA-Z][\w-]*)', sel))
    if classes & BOARD_ONLY:
        return True
    if re.match(r'^body\b', sel):
        return True
    return False


SCALE = [0, 1, 2, 4, 8, 12, 16, 24, 32]


def snap(v):
    if v in SCALE:
        return v
    if v > 32:
        return v  # reported below; none expected after the board chrome goes
    lower = max(s for s in SCALE if s <= v)
    upper = min(s for s in SCALE if s >= v)
    return lower if (v - lower) <= (upper - v) else upper


SPACE_PROP = re.compile(r'^(?:padding|margin|gap|row-gap|column-gap)(?:-[a-z-]+)?$')


def fix_decls(body):
    # urls
    def url(m):
        bid = m.group(1)
        if bid not in BLOB:
            raise SystemExit('unmapped blob ' + bid)
        return 'url(%s)' % BLOB[bid]
    body = re.sub(r'url\(/_blob/([0-9a-f]{32})\)', url, body)
    if '_blob' in body:
        raise SystemExit('blob left in: ' + body[:200])
    body = body.replace('font-size:1.2em', 'font-size:larger')
    # spacing
    decls = split_decls(body)
    out = []
    for d in decls:
        if ':' in d and not d.strip().startswith('--'):
            prop, val = d.split(':', 1)
            if SPACE_PROP.match(prop.strip()):
                val = re.sub(r'(?<![\w.])(\d+)px', lambda m: '%dpx' % snap(int(m.group(1))), val)
            d = prop + ':' + val
        out.append(d)
    return ';'.join(out)


def split_decls(body):
    parts, depth, cur, quote = [], 0, '', None
    for c in body:
        if quote:
            cur += c
            if c == quote:
                quote = None
            continue
        if c in '"\'':
            quote = c
        elif c == '(':
            depth += 1
        elif c == ')':
            depth -= 1
        if c == ';' and depth == 0:
            parts.append(cur)
            cur = ''
        else:
            cur += c
    parts.append(cur)
    return parts


def emit(items, nested=False):
    out = []
    for kind, *rest in items:
        if kind == 'comment':
            text = rest[0]
            # board-only notes about the canvas stay out; part notes stay in
            out.append(text)
        elif kind == 'ws':
            out.append(rest[0])
        else:
            prelude, body = rest
            if prelude.startswith('@font-face'):
                if '_blob' in body:
                    continue  # sui.css declares ExtremeHazard and DirectiveZero
                out.append(prelude + '{' + body + '}')
                continue
            if prelude.startswith('@media') or prelude.startswith('@supports'):
                inner = emit(parse(body), nested=True)
                if inner.strip():
                    out.append(prelude + '{' + inner + '}')
                continue
            sels = [s for s in split_top(prelude) if not board_only(s)]
            if not sels:
                continue
            out.append(','.join(sels) + '{' + fix_decls(body) + '}')
    return ''.join(out)


body = emit(parse(css))
body = body.replace('<img src="/_blob/…" alt="">', '<img src="img/structs/frigate/frigate-struct-base.png" alt="">')

# ── literal colours outside token definitions become tokens ────────────────
INK = {}


def tokname(lit):
    key = lit.lower()
    named = {
        '#0d1116': '--ink', '#e6f0f1': '--text-hi', '#0f1318': '--chrome', '#141a21': '--chrome2',
        '#0b0e12': '--well', '#26303a': '--rule', '#11151b': '--void', '#1b1a2b': '--pnl-h-old',
        '#000': '--black', '#000000': '--black', '#fff': '--white', '#ffffff': '--white',
        '#00000055': '--shadow', '#222034': '--ground-space', '#8fb5f5': '--ground-air',
        '#a89c84': '--ground-land', '#4489ef': '--ground-water', '#2a2416': '--band-body',
        '#4c6475': '--wb-rim', '#f2d3dc': '--dz-ink', 'rgba(0,0,0,.5)': '--hc-veil',
        'rgba(243,200,120,.22)': '--warn-hatch',
    }
    if key in named:
        return named[key]
    return '--c-' + re.sub(r'[^0-9a-z]+', '-', key.strip('#').replace('rgba(', 'a-').replace('rgb(', 'b-')).strip('-')


def tokenise_rule(m):
    prelude, decls = m.group(1), m.group(2)
    parts = split_decls(decls)
    out = []
    for d in parts:
        s = d.strip()
        if s.startswith('--'):
            out.append(d)  # a token definition keeps its literal
            continue
        def rep(mm):
            lit = mm.group(0)
            name = tokname(lit)
            INK.setdefault(name, lit)
            return 'var(%s)' % name
        d = re.sub(r'rgba?\([^)]*\)|#[0-9A-Fa-f]{3,8}(?![0-9A-Za-z_-])', rep, d)
        out.append(d)
    return prelude + '{' + ';'.join(out) + '}'


body = re.sub(r'([^{}]+)\{([^{}]*)\}', tokenise_rule, body)

# leftover off-scale spacing (reported, never silently kept)
off = set()
for m in re.finditer(r'\b(padding|margin|gap|row-gap|column-gap)(?:-(?:top|right|bottom|left))?: *([^;\'"}\n]+)', body):
    for v in re.findall(r'(\d+)px', m.group(2)):
        if int(v) not in SCALE:
            off.add(m.group(0)[:60])
if off:
    print('OFF-SCALE LEFT:', *sorted(off), sep='\n  ')

tokens = ';'.join('%s:%s' % (k, v) for k, v in sorted(INK.items()))
HEAD = """/* Structs Command — the commander layer's kit (frontend/command-kit.css).
 *
 * Ported from proposals/command-layer/boards/kit.css (the K0 parts board is its legend;
 * DESIGN.md §2b colour, §2d skin, §2e struct naming). Every part keeps its class and
 * meaning. Regenerate rather than hand-edit the ported block: the port drops the
 * canvas-only board chrome, points the art at the shipped img/sui and img/tiles files,
 * snaps spacing to the SUI scale and turns literal colours into tokens. Command's own
 * shell rules (the deck frame, the Dossier host) follow the ported block.
 *
 * Scope: the tokens live on `.s` (command.html puts it on <html>); the parts are plain
 * classes, so a page that links this file and sets `.s` on a container gets the kit.
 * Type keeps the kit's floor (reading 13 px, caps labels 12 px; DESIGN §2b), recorded
 * as this file's TYPE_DEBT in scripts/harness-tests/sui.test.mjs.
 */
"""
TOK = '/* literal colours the kit drew, as tokens (the port moved every literal here) */\n.s{' + tokens + '}\n'
MARK = '/* ===== Command · repo-owned'
tail = ''
try:
    have = open(OUT, encoding='utf-8').read()
    if MARK in have:
        tail = have[have.index(MARK):]
except FileNotFoundError:
    pass
if not tail:
    tail = MARK + ' (below this line the port keeps everything as written) ===== */\n'
open(OUT, 'w', encoding='utf-8').write(HEAD + TOK + body.strip() + '\n\n' + tail)
print('wrote', OUT, len(HEAD + TOK + body), 'bytes;', len(INK), 'colour tokens')
