#!/bin/bash
# studio.sh <name> <shots.json> [parts 1-3] [chrome|webkit]: photographs of THIS worktree on a real Apple graphics chip, 4 to 8 minutes once a Mac is free. Pictures and prices: .remote/<name>/
. "$(dirname "$0")/lib.sh"; o=$OUT/$1; mkdir -p "$o"
r=$(begin studio.yml "$(python3 -c "import json,sys;print(json.dumps({'shots':json.dumps(json.load(open(sys.argv[1]))),'parts':sys.argv[2],'browser':sys.argv[3]}))" "$2" "${3:-1}" "${4:-chrome}")") || exit 1
echo "run $r"; await "$r" 10; jobs_of "$r" | while read -r j _ name; do f="$o/log-$(echo "$name" | tr -c 'A-Za-z0-9\n' '-').txt"; fetch "$j" "$f" "$o"; ours "$f" | grep -E "\[ *[0-9.]+s\]|rror" | grep -v "dev server\|all done\|KB, " | cut -c1-600; done | tee "$o/prices.txt" | head -60; small "$o"
