#!/usr/bin/env python3
"""Keep the SUI design system in step with structs-webapp.

The design system (a published artifact) carries a copy of the webapp's SUI:
structicons.css + sui/sui.css as one bundle, plus tokens read from sui.css.
structs-webapp is the source of truth. This script never edits the webapp.

  check   Compare the webapp with the pinned manifest and report drift
          (exit 1 if anything changed). Run after every webapp sync.
  build   Write components/bundle.css, and update token values in an existing
          tokens.json, from the webapp as it is now.
  pin     Record the webapp's current state as the new manifest. Run after the
          rebuilt files have been published to the design system.

Assets in the bundle are referenced by the artifact's blob ids, kept in
asset-map.json (webapp path -> blob id). A url() with no entry there is a new
asset: upload it to the artifact, add its id to asset-map.json, build again.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
WEBAPP = os.path.join(REPO, "structs-webapp")
PUBLIC = os.path.join(WEBAPP, "src", "public")
MANIFEST = os.path.join(HERE, "manifest.json")
ASSET_MAP = os.path.join(HERE, "asset-map.json")

# Stylesheets the bundle is made of, in order, and the one that documented
# components also depend on but which is not part of SUI.
BUNDLE_SOURCES = ["css/structicons.css", "css/sui/sui.css"]
WATCHED_ONLY = ["css/main.css"]
SCRIPT_DIR = "js/sui"  # under structs-webapp/src
# Font formats the artifact does not serve; build() leaves them out of the bundle.
DROPPED_ASSETS = {"fonts/Structicons.eot", "fonts/Structicons.svg"}

URL = re.compile(r"url\(\s*(['\"]?)([^)'\"]+)\1\s*\)")
STRUCTICONS_FONT_FACE = re.compile(r"@font-face\s*\{[^}]*Structicons[^}]*\}", re.S)


def read(rel):
    with open(os.path.join(PUBLIC, rel), encoding="utf-8") as f:
        return f.read()


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def webapp_commit():
    try:
        out = subprocess.run(["git", "-C", WEBAPP, "describe", "--tags", "--always", "--long"],
                             capture_output=True, text=True, check=True).stdout.strip()
        full = subprocess.run(["git", "-C", WEBAPP, "rev-parse", "HEAD"],
                              capture_output=True, text=True, check=True).stdout.strip()
        return {"describe": out, "commit": full}
    except (OSError, subprocess.CalledProcessError):
        return {"describe": "unknown", "commit": "unknown"}


def asset_path(css_rel, url):
    """A url() in a stylesheet, as a path under src/public, without ?query or #fragment."""
    url = re.split(r"[?#]", url, maxsplit=1)[0]
    if url.startswith("/"):
        return url.lstrip("/")
    return os.path.normpath(os.path.join(os.path.dirname(css_rel), url))


def tokens_in(css):
    """Custom properties declared in the first :root block of sui.css."""
    block = re.search(r":root\s*\{(.*?)\n\}", css, re.S)
    found = {}
    for name, value in re.findall(r"--([\w-]+)\s*:\s*([^;]+);", block.group(1) if block else ""):
        found[name] = value.strip()
    return found


def snapshot():
    """Everything about the webapp's SUI that the design system depends on."""
    files, classes, assets = {}, set(), set()
    for rel in BUNDLE_SOURCES + WATCHED_ONLY:
        css = read(rel)
        files[rel] = sha(css)
        if rel in BUNDLE_SOURCES:
            classes |= set(re.findall(r"\.((?:sui|icon)-[a-z0-9-]+)", css))
            assets |= {asset_path(rel, u) for _, u in URL.findall(css)} - DROPPED_ASSETS
    scripts = {}
    script_root = os.path.join(WEBAPP, "src", SCRIPT_DIR)
    for name in sorted(os.listdir(script_root)) if os.path.isdir(script_root) else []:
        with open(os.path.join(script_root, name), encoding="utf-8") as f:
            scripts[name] = sha(f.read())
    return {
        "webapp": webapp_commit(),
        "files": files,
        "scripts": scripts,
        "classes": sorted(classes),
        "tokens": tokens_in(read("css/sui/sui.css")),
        "assets": sorted(assets),
    }


def load(path, default):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def diff_lists(label, old, new, out):
    added, removed = sorted(set(new) - set(old)), sorted(set(old) - set(new))
    if added:
        out.append(f"{label} added ({len(added)}): " + ", ".join(added))
    if removed:
        out.append(f"{label} removed ({len(removed)}): " + ", ".join(removed))


def check(_args):
    pinned = load(MANIFEST, None)
    if pinned is None:
        print("No manifest yet. Run: sync.py pin")
        return 1
    now, report = snapshot(), []
    for rel, digest in now["files"].items():
        if pinned["files"].get(rel) != digest:
            role = "bundled" if rel in BUNDLE_SOURCES else "watched (not bundled)"
            report.append(f"changed: {rel} [{role}]")
    for name, digest in now["scripts"].items():
        if pinned["scripts"].get(name) != digest:
            report.append(f"changed: {SCRIPT_DIR}/{name}")
    diff_lists("scripts", pinned["scripts"], now["scripts"], report)
    diff_lists("classes", pinned["classes"], now["classes"], report)
    diff_lists("tokens", pinned["tokens"], now["tokens"], report)
    for name in sorted(set(pinned["tokens"]) & set(now["tokens"])):
        if pinned["tokens"][name].lower() != now["tokens"][name].lower():
            report.append(f"token value: --{name}: {pinned['tokens'][name]} -> {now['tokens'][name]}")
    diff_lists("assets", pinned["assets"], now["assets"], report)
    unmapped = sorted(set(now["assets"]) - set(load(ASSET_MAP, {})))
    if unmapped:
        report.append("assets with no blob id (upload, then add to asset-map.json): " + ", ".join(unmapped))

    print(f"pinned: structs-webapp {pinned['webapp']['describe']}")
    print(f"now:    structs-webapp {now['webapp']['describe']}")
    if not report:
        print("In step: the design system's copy matches the webapp.")
        return 0
    print(f"Drift ({len(report)}):")
    for line in report:
        print("  - " + line)
    print("Next: sync.py build --out <dir>, publish the files, update the sections the changes touch, then sync.py pin.")
    return 1


def build(args):
    asset_map = load(ASSET_MAP, {})
    missing = set()

    def repoint(css_rel, css):
        def swap(match):
            path = asset_path(css_rel, match.group(2))
            if path not in asset_map:
                missing.add(path)
                return match.group(0)
            return f'url("/_blob/{asset_map[path]}")'
        return URL.sub(swap, css)

    icons = read("css/structicons.css")
    # The artifact serves woff and ttf only; eot and svg sources are dropped.
    face = ("@font-face {\n  font-family: 'Structicons';\n"
            f"  src: url('/_blob/{asset_map.get('fonts/Structicons.woff', 'MISSING')}') format('woff'), "
            f"url('/_blob/{asset_map.get('fonts/Structicons.ttf', 'MISSING')}') format('truetype');\n"
            "  font-weight: normal;\n  font-style: normal;\n  font-display: block;\n}")
    for font in ("fonts/Structicons.woff", "fonts/Structicons.ttf"):
        if font not in asset_map:
            missing.add(font)
    icons, replaced = STRUCTICONS_FONT_FACE.subn(lambda _m: face, icons, count=1)
    if not replaced:
        sys.exit("structicons.css no longer has the Structicons @font-face block; update sync.py.")

    sui = repoint("css/sui/sui.css", read("css/sui/sui.css"))
    # Wrapped so the design system's own token overrides win over the webapp's defaults.
    sui = sui.replace(":root {", ":where(:root) {")
    if missing:
        print("Not built. Assets with no blob id (upload to the artifact, add to asset-map.json):")
        for path in sorted(missing):
            print("  - " + path)
        return 1

    commit = webapp_commit()
    header = (f"/* structs-webapp {commit['describe']}: structicons.css, then sui/sui.css. "
              "Unchanged except asset urls and :root wrapped in :where() so tokens.css wins. */\n")
    out_css = os.path.join(args.out, "components", "bundle.css")
    os.makedirs(os.path.dirname(out_css), exist_ok=True)
    with open(out_css, "w", encoding="utf-8") as f:
        f.write(header + icons.rstrip("\n") + "\n\n" + sui)
    print("wrote " + out_css)

    if args.tokens:
        tokens = load(args.tokens, None)
        if tokens is None:
            sys.exit("tokens file not found: " + args.tokens)
        live = tokens_in(read("css/sui/sui.css"))
        listed = set()
        for family in ("color", "spacing", "size", "zIndex"):
            for token in tokens.get(family, {}).get("tokens", []):
                listed.add(token["name"])
                # The webapp writes hex in capitals, tokens.json in lower case: not a change.
                if token["name"] in live and token["value"].lower() != live[token["name"]].lower():
                    print(f"token --{token['name']}: {token['value']} -> {live[token['name']]}")
                    token["value"] = live[token["name"]]
                elif token["name"] not in live:
                    print(f"token --{token['name']} is no longer in sui.css: remove it from tokens.json by hand")
        for name in sorted(set(live) - listed):
            print(f"token --{name} is in sui.css but not in tokens.json: add it by hand, with its usage")
        tokens.setdefault("meta", {})["webapp"] = commit
        out_tokens = os.path.join(args.out, "tokens.json")
        with open(out_tokens, "w", encoding="utf-8") as f:
            json.dump(tokens, f, ensure_ascii=False, indent=1)
        print("wrote " + out_tokens)
    return 0


def pin(_args):
    with open(MANIFEST, "w", encoding="utf-8") as f:
        json.dump(snapshot(), f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")
    print("pinned to structs-webapp " + webapp_commit()["describe"])
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("check").set_defaults(run=check)
    build_parser = commands.add_parser("build")
    build_parser.add_argument("--out", required=True, help="folder to write the artifact's project/ files into")
    build_parser.add_argument("--tokens", help="the artifact's current tokens.json, to update values in")
    build_parser.set_defaults(run=build)
    commands.add_parser("pin").set_defaults(run=pin)
    args = parser.parse_args()
    sys.exit(args.run(args))


if __name__ == "__main__":
    main()
