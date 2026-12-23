# What the scripts next to this one share. REPO=owner/name if it is not ours; OUT=<folder> for logs and pictures (default: .remote in this worktree, not in git).
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); ROOT=$(git rev-parse --show-toplevel) || exit 1; REPO=${REPO:-faalbane/rud}; OUT=${OUT:-$ROOT/.remote}
command -v gh > /dev/null || { echo "needs the GitHub command line (gh), logged in with a right to start workflows" >&2; exit 1; }
# begin <workflow> <json of inputs, without patch and commit>: starts it with the work of this worktree on top; prints the number of the run
begin() { local b t r P; b=$(mktemp); t=$(mktemp); P=$(BASE_TO=$b "$HERE/patch.sh") || exit 1
  P=$P python3 -c "import json,os,sys; d=json.loads(sys.argv[1]); d['patch']=os.environ['P']; d['commit']=open(sys.argv[2]).read().strip(); json.dump(d,open(sys.argv[3],'w'))" "$2" "$b" "$t"
  r=$(gh workflow run "$1" -R "$REPO" --ref main --json < "$t" | grep -o 'runs/[0-9]*' | cut -d/ -f2); rm -f "$b" "$t"; [ -n "$r" ] || { echo "not started" >&2; exit 1; }; echo "$r"; }
# await <run>: waits until it is over; prints how it ended
await() { local s; while :; do s=$(gh api "repos/$REPO/actions/runs/$1" --jq '.status+" "+(.conclusion//"")' 2>/dev/null); case "$s" in completed*) break;; esac; sleep "${2:-8}"; done; echo "$s"; }
jobs_of() { gh api "repos/$REPO/actions/runs/$1/jobs" --jq '.jobs[]|select(.conclusion!="skipped")|"\(.id) \(.conclusion) \(.name)"'; }
# fetch <job> <log file> <folder for pictures>: the log without time stamps; pictures that were printed into it (PIC-BEGIN name, PIC-DATA base64, PIC-END name) become files
fetch() { gh api "repos/$REPO/actions/jobs/$1/logs" 2>/dev/null | sed 's/^[^ ]* //; s/\r$//' > "$2"; node "$ROOT/tools/mac-probe.mjs" --unpack "$2" --out "$3" > /dev/null; grep -v 'PIC-DATA' "$2" > "$2.t"; mv "$2.t" "$2"; }
# ours <log file>: only what our own command said
ours() { awk '/^##\[group\]Run bash -eo/{p=1} p' "$1" | grep -v '^##\[\|^\x1b\|^shell:\|^env:\|^  [A-Z_]*: \|PIC-\|punycode\|trace-deprecation\|^\[command\]\|^Post job\|^git version\|^Copying\|^Temporarily\|^Adding rep\|^Cleaning\|^Cache hit'; }
# small <folder>: every large picture once more as a jpg of at most 1440 pixels, if Python has Pillow
small() { python3 - "$1" <<'PY'
import glob, os, sys
try: from PIL import Image
except ImportError: sys.exit(0)
for f in sorted(glob.glob(sys.argv[1] + '/*.webp')):
    j = f[:-5] + '.jpg'
    if os.path.exists(j): continue
    im = Image.open(f).convert('RGB'); k = min(1, 1440 / max(im.size)); im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS).save(j, quality=88); print(j, im.size)
PY
}
