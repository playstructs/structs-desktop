#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
WEBAPP_DIR="$PROJECT_DIR/structs-webapp"
FRONTEND_DIR="$PROJECT_DIR/frontend"
BUILD_DIR="$PROJECT_DIR/.build-tmp"

echo "==> Updating submodules..."
cd "$PROJECT_DIR"
git submodule update --init --remote --recursive 2>/dev/null || true

# Verify webapp source exists
if [ ! -d "$WEBAPP_DIR/src/js" ]; then
  echo "ERROR: structs-webapp/src/js not found."
  echo "  WEBAPP_DIR=$WEBAPP_DIR"
  echo "  Contents of structs-webapp/:"
  ls -la "$WEBAPP_DIR/" 2>/dev/null || echo "  (directory does not exist)"
  ls -la "$WEBAPP_DIR/src/" 2>/dev/null || echo "  (src/ does not exist)"
  exit 1
fi

echo "==> Preparing build directory..."
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"

# Copy the webapp src directory for patching and building
cp -r "$WEBAPP_DIR/src/js" "$BUILD_DIR/js"
cp "$WEBAPP_DIR/src/package.json" "$BUILD_DIR/package.json"
cp "$WEBAPP_DIR/src/package-lock.json" "$BUILD_DIR/package-lock.json" 2>/dev/null || true
cp "$WEBAPP_DIR/src/webpack.config.js" "$BUILD_DIR/webpack.config.js"

# Drop the `test` entry. It builds js/tests/test.js, the webapp's own in-browser
# test page, which this app never loads: ~3.1 MB of the bundle, dead. It is also
# a standing build hazard, because those test files import things the build
# directory does not have (we copy src/js only, not src/public or src/tests):
# webapp 247ac06d added JournalTest.js and ObjectiveStateMergeTest.js, which
# import public/data/journal/en/index.json and tests/fixtures/*.json, and the
# whole sync failed on them. Upstream test churn should not be able to stop us
# shipping. Asserted both ways so a rename is loud rather than silent.
grep -q "test: './js/tests/test.js'," "$BUILD_DIR/webpack.config.js" \
  || { echo "ERROR: webpack entry 'test' not found — upstream renamed it; update sync.sh" >&2; exit 1; }
sed -i.bak "/test: '\.\/js\/tests\/test\.js',/d" "$BUILD_DIR/webpack.config.js"
rm -f "$BUILD_DIR/webpack.config.js.bak"
grep -q "js/tests/test.js" "$BUILD_DIR/webpack.config.js" \
  && { echo "ERROR: webpack entry 'test' survived removal" >&2; exit 1; }
for e in "index: './js/index.js'," "sectorBlitz: './js/sector_blitz.js',"; do
  grep -qF "$e" "$BUILD_DIR/webpack.config.js" \
    || { echo "ERROR: webpack entry missing after edit: $e" >&2; exit 1; }
done
cp "$WEBAPP_DIR/src/tsconfig.json" "$BUILD_DIR/tsconfig.json"
# v0.22 webapp: webpack.config.js requires local plugins from src/webpack/.
[ -d "$WEBAPP_DIR/src/webpack" ] && cp -r "$WEBAPP_DIR/src/webpack" "$BUILD_DIR/webpack"

echo "==> Applying patches..."
bash "$SCRIPT_DIR/apply-patches.sh" "$BUILD_DIR"

echo "==> Installing dependencies..."
cd "$BUILD_DIR"
npm install

echo "==> Building with webpack..."
npx webpack --mode=production --no-devtool

# v0.22 webapp emits content-hashed entry bundles (index.<hash>.js) plus a
# manifest.json mapping "js/index.js" -> "js/index.<hash>.js" (Symfony reads it).
# Our windows load the stable names, so alias each entry back to its plain name.
# Lazy chunks keep their hashed names; webpack's runtime resolves those itself.
if [ -f "$BUILD_DIR/public/js/manifest.json" ]; then
  echo "==> Aliasing hashed entry bundles to stable names..."
  node -e '
    const fs = require("fs"), path = require("path");
    const dir = process.argv[1];
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    for (const [stable, hashed] of Object.entries(manifest)) {
      const from = path.join(dir, path.basename(hashed));
      const to = path.join(dir, path.basename(stable));
      if (!fs.existsSync(from)) { console.error("ERROR: manifest names missing bundle " + hashed); process.exit(1); }
      fs.copyFileSync(from, to);
      console.log("    " + path.basename(stable) + " <- " + path.basename(hashed));
    }
  ' "$BUILD_DIR/public/js"
fi

echo "==> Stripping source maps (defense in depth)..."
find "$BUILD_DIR/public/js" -name '*.map' -delete 2>/dev/null || true
find "$BUILD_DIR/public/js" -name '*.js' -exec \
  sed -i.bak -E 's|^[[:space:]]*//[#@] sourceMappingURL=.*$||' {} \;
find "$BUILD_DIR/public/js" -name '*.bak' -delete 2>/dev/null || true

echo "==> Assembling frontend directory..."
# Keep index.html and structs-config.js (they're maintained in the repo)
# Clear and rebuild the rest
rm -rf "$FRONTEND_DIR/css" "$FRONTEND_DIR/fonts" "$FRONTEND_DIR/img" "$FRONTEND_DIR/lottie" "$FRONTEND_DIR/structicons" "$FRONTEND_DIR/js" "$FRONTEND_DIR/data"

# Copy static assets from webapp
cp -r "$WEBAPP_DIR/src/public/css" "$FRONTEND_DIR/css"
cp -r "$WEBAPP_DIR/src/public/fonts" "$FRONTEND_DIR/fonts"
cp -r "$WEBAPP_DIR/src/public/img" "$FRONTEND_DIR/img"
cp -r "$WEBAPP_DIR/src/public/lottie" "$FRONTEND_DIR/lottie" 2>/dev/null || true
cp -r "$WEBAPP_DIR/src/public/structicons" "$FRONTEND_DIR/structicons" 2>/dev/null || true
# The Journal and Codex fetch their own content at runtime:
# JournalRepository.BASE_PATH is '/data/journal'. Without this the pages load
# and every entry 404s, which looks like an empty feature rather than a
# packaging mistake.
cp -r "$WEBAPP_DIR/src/public/data" "$FRONTEND_DIR/data" 2>/dev/null || true

# Copy webpack build output
mkdir -p "$FRONTEND_DIR/js"
cp -r "$BUILD_DIR/public/js/"* "$FRONTEND_DIR/js/"

# SUI's own behaviour modules, UNBUNDLED. The game gets these through webpack,
# but the Team Ops board is plain scripts, so it loads them as native ES
# modules instead of reimplementing the stepper/tooltip/offcanvas behaviour.
# Copied (not vendored by hand) so they stay in lockstep with the submodule.
# NOTE: board.html deliberately imports the individual features rather than
# SUI.js — that aggregator has an extensionless `import "./SUIOffcanvas"`,
# which webpack resolves but a browser will not.
rm -rf "$FRONTEND_DIR/sui"
cp -r "$WEBAPP_DIR/src/js/sui" "$FRONTEND_DIR/sui"

# Copy vendor scripts that aren't part of webpack
cp "$WEBAPP_DIR/src/public/js/plugins.js" "$FRONTEND_DIR/js/plugins.js"
cp "$WEBAPP_DIR/src/public/js/main.js" "$FRONTEND_DIR/js/main.js"
mkdir -p "$FRONTEND_DIR/js/vendor"
cp "$WEBAPP_DIR/src/public/js/vendor/liga.js" "$FRONTEND_DIR/js/vendor/liga.js"
cp "$WEBAPP_DIR/src/public/js/vendor/lottie-5.12.2.min.js" "$FRONTEND_DIR/js/vendor/lottie-5.12.2.min.js" 2>/dev/null || true

echo "==> Syncing compendium..."
COMPENDIUM_SRC="$PROJECT_DIR/structs-ai"
COMPENDIUM_DST="$HOME/.config/structs-app/compendium"
if [ -d "$COMPENDIUM_SRC" ]; then
  rm -rf "$COMPENDIUM_DST"
  mkdir -p "$COMPENDIUM_DST"
  for dir in knowledge playbooks patterns awareness protocols schemas api skills; do
    [ -d "$COMPENDIUM_SRC/$dir" ] && cp -rL "$COMPENDIUM_SRC/$dir" "$COMPENDIUM_DST/" 2>/dev/null || true
  done
  for f in QUICKSTART.md AGENTS.md TOOLS.md COMMANDER.md CHANGELOG.md; do
    cp "$COMPENDIUM_SRC/$f" "$COMPENDIUM_DST/" 2>/dev/null || true
  done
  echo "    Compendium synced to $COMPENDIUM_DST"
else
  echo "    Compendium source not found at $COMPENDIUM_SRC (skipping)"
fi

echo "==> Cleaning up..."
rm -rf "$BUILD_DIR"

echo "==> Done! Frontend assembled in $FRONTEND_DIR"
