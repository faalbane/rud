#!/bin/bash
# probe.sh <name> "<legs>" ["<flags>"] [query] [zone]: plays the production build of THIS worktree in real time (tools/mac-probe.mjs): start, frame times, memory, compile times, pictures. 6 to 15 minutes. Logs and pictures: .remote/<name>/
# legs: chrome (real Mac, three runs) safari15 safari27 windows webkit. Usual flags: "--pictures 1 --log-pictures --runs 1" ("--clip" films a clip too, "--trace" says what the graphics process did)
. "$(dirname "$0")/lib.sh"; o=$OUT/$1; mkdir -p "$o"
r=$(begin mac.yml "$(python3 -c "import json,sys;print(json.dumps(dict(zip(['legs','extra','query','zone'],sys.argv[1:]))))" "$2" "${3:---pictures 1 --log-pictures --runs 1}" "${4:-}" "${5:-downtown}")") || exit 1
echo "run $r"; await "$r" 12; jobs_of "$r" | grep -v " build\| table\| css" | while read -r j _ name; do f="$o/log-$(echo "$name" | tr -c 'A-Za-z0-9\n' '-').txt"; fetch "$j" "$f" "$o"; [ "$(wc -l < "$f")" -lt 200 ] && { rm -f "$f"; continue; }; echo "== $f"; grep -E "^(start|shaders|timeline|quality|errors):" "$f" | cut -c1-600; done
