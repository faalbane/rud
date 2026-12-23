#!/bin/bash
# patch.sh: everything in this worktree that a commit on GitHub does not have (committed, changed or new), as text for the `patch` input of our workflows. Prints it, or says why not.
# Every file goes as git's own binary delta (only the changed bytes, not the long lines around them), xz, base64: a day's work fits. GitHub takes 65,535 characters for all inputs together, so more than 60,000 is an error:
# then push what you have to a branch, or to main with [skip ci] in the message, and start from there.
#   BASE=<commit on GitHub>  against that one instead of origin/main      BASE_TO=<file>  write down which commit it belongs to      LESS=":(exclude)tests"  leave something out
cd "$(git rev-parse --show-toplevel)" || exit 1; git fetch -q origin main; c=$(git rev-parse "${BASE:-origin/main}") || exit 1; [ -n "$BASE_TO" ] && echo "$c" > "$BASE_TO"
i=$(mktemp); a=$(mktemp); echo '* -diff' > "$a"; cp "$(git rev-parse --git-path index)" "$i"; GIT_INDEX_FILE=$i git add -A
# shellcheck disable=SC2086
GIT_INDEX_FILE=$i git -c core.attributesFile="$a" diff --cached --binary "$c" -- . $LESS | python3 -c "
import sys, base64, lzma
out = []; hunks = 0; skip = False # git writes every delta twice, there and back: the way back is not needed
for l in sys.stdin.buffer.read().split(b'\n'):
    if l.startswith(b'diff --git '): hunks = 0; skip = False
    if l.startswith((b'delta ', b'literal ')): hunks += 1; skip = hunks > 1
    if not skip: out.append(l)
raw = b'\n'.join(out).rstrip(b'\n')
sys.stdout.write(base64.b64encode(lzma.compress(raw + b'\n\n' if raw else b'', preset=9 | lzma.PRESET_EXTREME)).decode())" > "$i.b64"
n=$(wc -c < "$i.b64"); [ "$n" -lt 60000 ] || { echo "patch too long: $n of 60000 characters" >&2; rm -f "$i" "$i.b64" "$a"; exit 1; }
[ -n "$SAY" ] && echo "$n characters" >&2; cat "$i.b64"; rm -f "$i" "$i.b64" "$a"
