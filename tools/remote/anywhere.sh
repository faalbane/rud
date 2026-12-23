#!/bin/bash
# anywhere.sh <name> <os> "<bash command>" ["<playwright browsers>"] [build: yes|no]
# Runs one command on one of GitHub's machines, with the work of THIS worktree, npm packages and Playwright (in ./pw) in place. Waits, and prints the end of the log. Nothing is pushed.
# os: ubuntu-latest (4 cores, no graphics card), windows-latest (4 cores, Direct3D 11 in software, Windows SDK with fxc.exe, Chrome, Edge), macos-26 / macos-15 / xcode-27 (virtual M1 with a real card, Chrome, Safari, iOS simulators; long queues)
# Whole log and pictures: .remote/<name>/. At most 30 minutes a run.
#   tools/remote/anywhere.sh thumbs ubuntu-latest "node tools/thumbs.mjs --out out --print" webkit yes
. "$(dirname "$0")/lib.sh"; o=$OUT/$1; mkdir -p "$o"
r=$(begin anywhere.yml "$(python3 -c "import json,sys;print(json.dumps({'os':sys.argv[1],'run':sys.argv[2],'browsers':sys.argv[3],'build':sys.argv[4]}))" "$2" "$3" "${4:-}" "${5:-no}")") || exit 1
echo "run $r"; await "$r"; read -r j _ < <(jobs_of "$r"); fetch "$j" "$o/log.txt" "$o"; ours "$o/log.txt" | tail -80 | cut -c1-600
