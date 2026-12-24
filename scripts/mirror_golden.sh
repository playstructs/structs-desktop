#!/usr/bin/env bash
# Regenerate src-tauri/src/mirror/golden/work.json from the chain's own proof
# rules. Run after every chain upgrade that touches timed_work.go or
# production_work.go:
#
#   STRUCTS=../structs scripts/mirror_golden.sh
#
# The functions are lifted verbatim, by name, out of the chain's files and
# compiled next to scripts/mirror_golden/main.go. Their bodies are stdlib-only,
# so there is no Cosmos dependency tree and no network.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/.." && pwd)"
structs="${STRUCTS:-$repo/../structs}"
types="$structs/x/structs/types"
timed="$types/timed_work.go"
prod="$types/production_work.go"
out="$repo/src-tauri/src/mirror/golden/work.json"

for f in "$timed" "$prod"; do
  [ -f "$f" ] || { echo "no $(basename "$f") at $f (set STRUCTS=<structsd checkout>)" >&2; exit 1; }
done

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cp "$here/mirror_golden/main.go" "$tmp/main.go"

lift() { # file, function
  awk "/^func $2\\(/,/^}/" "$1" | grep . || { echo "func $2 not found in $1" >&2; exit 1; }
}
constant() { # name: its value, wherever the types package declares it
  grep -hE "^[[:space:]]*(const )?$1( uint64)?[[:space:]]*(uint64)?[[:space:]]*=" "$types"/*.go | grep -v pb.go | head -1 | sed -E 's/.*=[[:space:]]*//; s,//.*,,' | grep . \
    || { echo "const $1 not found in $types" >&2; exit 1; }
}
{
  echo "package main"
  echo 'import ("crypto/sha256"; "encoding/binary"; "encoding/hex"; "math"; "math/big"; "strconv")'
  echo "const OpeningBits = $(constant OpeningBits)"
  echo "const RaidBonusPercent = $(constant RaidBonusPercent)"
  echo "const PlanetaryShieldBase = $(constant PlanetaryShieldBase)"
  echo "const ProductionWork uint64 = $(constant ProductionWork)"
  for f in workPower TimedTarget FirstLegalHeight RaidRange; do lift "$timed" "$f"; done
  for f in ScoreMeetsWork WorkDigest CheckWorkProof; do lift "$prod" "$f"; done
} > "$tmp/chain.go"

# The attribute enums the store keys are numbered by, from the generated protobufs.
python3 - "$structs/x/structs/types" > "$tmp/enums.json" <<'PY'
import json, re, sys, glob
out = {}
for f in glob.glob(sys.argv[1] + "/*.pb.go"):
    for m in re.finditer(r"^\s+(GridAttributeType|PlanetAttributeType|StructAttributeType)_([A-Za-z]+)\s+\1\s+=\s+(\d+)", open(f).read(), re.M):
        out.setdefault(m.group(1), {})[int(m.group(3))] = m.group(2)
print(json.dumps({k: [v[i] for i in sorted(v)] for k, v in out.items()}))
PY
printf 'module mirrorgolden\n\ngo 1.21\n' > "$tmp/go.mod"

# The release these rules shipped in: the newest upgrade handler in the tree.
version="$(ls "$structs/app/upgrades" | grep -E '^v[0-9_]+$' | sort -V | tail -1 | tr _ .)"
commit="$(git -C "$structs" rev-parse --short HEAD 2>/dev/null || echo unknown)"
sha="$(cat "$timed" "$prod" | shasum -a 256 | cut -d' ' -f1)"

(cd "$tmp" && GOFLAGS=-mod=mod GOLDEN_SOURCE="structsd $version ($commit) x/structs/types/{timed,production}_work.go" GOLDEN_SHA="$sha" go run .) > "$out"
echo "wrote $out ($(wc -c < "$out") bytes) from structsd $version ($commit)"
