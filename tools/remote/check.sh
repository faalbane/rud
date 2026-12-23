#!/bin/bash
# check.sh: all tests (each file on a machine of its own), types and the production build of THIS worktree on GitHub's machines. About 3 minutes. Prints what failed.
. "$(dirname "$0")/lib.sh"; r=$(begin check.yml '{}') || exit 1; echo "run $r"; await "$r"
jobs_of "$r" | grep -v " success " | while read -r id _ name; do echo "FAILED $name"; gh api "repos/$REPO/actions/jobs/$id/logs" 2>/dev/null | sed 's/^[^ ]* //' | grep -E "✖|not ok|rror|xpected|actual" | head -30 | cut -c1-300; done
