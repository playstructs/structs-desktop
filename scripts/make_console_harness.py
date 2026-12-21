#!/usr/bin/env python3
"""Writes frontend/_harness_console.html: the Console with sample data in place of the desktop app
(and frontend/_harness_console_menu.html: the menu alone, as the window over the game loads it).

The page is console/index.html with its paths re-based to the frontend root and one
fixtures script per room (scripts/console-fixtures/*.js) loaded before anything else.
Serve frontend/ (the `harness` launch config) and open /_harness_console.html#armada.
Both outputs match .gitignore's frontend/_harness* and frontend/_fixtures* and are
removed by scripts/build-frontend.sh, so they never ship.
"""
import glob, os, re, shutil, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FE = os.path.join(ROOT, "frontend")
html = open(os.path.join(FE, "console", "index.html")).read()
STAMP = int(time.time())
def rebase(m):
    attr, path = m.group(1), m.group(2)
    if path.startswith("../"):
        return f'{attr}="{path[3:]}"'
    # (Stamped, so a page rebuilt after an edit never runs the browser's kept copy of the old file.)
    return f'{attr}="console/{path}?h={STAMP}"'
html = re.sub(r'(src|href)="([^"#:]+)"', rebase, html)
fixtures = sorted(os.path.basename(f) for f in glob.glob(os.path.join(ROOT, "scripts", "console-fixtures", "*.js")) if not os.path.basename(f).startswith("_"))
for src in ["_base.js", "_merge.js"] + fixtures:
    shutil.copy(os.path.join(ROOT, "scripts", "console-fixtures", src), os.path.join(FE, "_fixtures_console_" + src.lstrip("_")))
def tag(src):
    return f'<script src="_fixtures_console_{src.lstrip("_")}"></script>'
def page(name, use, merged=False):
    # The merged page keeps each file's answers apart (_merge.js) and names each file as it loads.
    tags = tag("_base.js") + (tag("_merge.js") if merged else "")
    tags += "".join((f'<script>__FIXTURE__("{s[:-3]}")</script>' if merged else "") + tag(s) for s in use)
    tags += '<script>__FIXTURE__("")</script>' if merged else ""
    open(os.path.join(FE, name), "w").write(html.replace('<script src="board-shim.js">', tags + '<script src="board-shim.js">', 1))
# Rooms answer some of the same commands with their own sample data. The plain page loads every file and lets
# the room on screen answer (scripts/console-fixtures/_merge.js); each room also gets a page with only its own
# fixtures (plus the shared ones first): /_harness_console_energy.html#energy.
page("_harness_console.html", fixtures, merged=True)
for f in fixtures:
    page("_harness_console_" + f[:-3] + ".html", [x for x in ["shared.js"] if x in fixtures and x != f] + [f])
# The menu alone (console/menu.html), as the window over the game loads it: /_harness_console_menu.html
menu = re.sub(r'(src|href)="([^"#:]+)"', rebase, open(os.path.join(FE, "console", "menu.html")).read())
open(os.path.join(FE, "_harness_console_menu.html"), "w").write(menu.replace('<script src="console/services.js">', tag("_base.js") + tag("menu.js") + '<script src="console/services.js">', 1))
# The map window alone (console/map-window.html), as a `raid-*` window loads it:
# /_harness_map_window.html?planet=2-223 (yours, quiet) · 2-224 (a raid on you) · 2-225 (vulnerable) · 2-226 (a raid lost) ·
# 2-8812 (a raid watched, messages) · 2-8840 (another's, quiet; add &web=1 for the move ticket) · 2-8841 (your replicant's raid) ·
# 2-8842 (a raid won) · 2-8851 (mined out) · ?fleet=9-271
for src in ["_mapwindow.js"]:
    shutil.copy(os.path.join(ROOT, "scripts", "console-fixtures", src), os.path.join(FE, "_fixtures_console_" + src.lstrip("_")))
win = re.sub(r'(src|href)="([^"#:]+)"', rebase, open(os.path.join(FE, "console", "map-window.html")).read())
open(os.path.join(FE, "_harness_map_window.html"), "w").write(win.replace('<script src="board-shim.js">', tag("_base.js") + tag("_mapwindow.js") + '<script src="board-shim.js">', 1))
print("wrote frontend/_harness_map_window.html (the map window alone)")
# The Messages window (console/messages.html) with the shared and messages sample data:
# /_harness_messages.html#comms, and /_harness_messages_cards.html#comms with every kind of chip in one room.
mw = re.sub(r'(src|href)="([^"#:]+)"', rebase, open(os.path.join(FE, "console", "messages.html")).read())
mw_tags = tag("_base.js") + "".join(tag(x) for x in ["shared.js", "messages.js"] if x in fixtures)
open(os.path.join(FE, "_harness_messages.html"), "w").write(mw.replace('<script src="pfp.js">', mw_tags + '<script src="pfp.js">', 1))
open(os.path.join(FE, "_harness_messages_cards.html"), "w").write(mw.replace('<script src="pfp.js">', tag("_base.js") + '<script>window.__FIX__.cards_scene = true;</script>' + "".join(tag(x) for x in ["shared.js", "messages.js"] if x in fixtures) + '<script src="pfp.js">', 1))
print("wrote frontend/_harness_messages.html and _harness_messages_cards.html (the Messages window)")
print("wrote frontend/_harness_console.html and one page per fixture:", ", ".join(f[:-3] for f in fixtures))
print("wrote frontend/_harness_console_menu.html (the menu alone)")
