#!/bin/bash
# pics.sh <name> <shots.json>: photographs of THIS worktree on GitHub's free Linux machines, one machine per page of the list, no waiting for a Mac. Software renderer: colours and shapes are right, times are not.
# Pictures: .remote/<name>/. DPR=<n>: more pixels per point (default at most 1). Lists: tools/remote/shots/*.json, format in tools/studio.mjs.
. "$(dirname "$0")/lib.sh"; o=$OUT/$1; mkdir -p "$o"; N=$(python3 -c "import json,sys;print(len(json.load(open(sys.argv[1]))))" "$2") || exit 1
for i in $(seq 0 $((N - 1))); do
  J=$(python3 -c "import json,base64,sys;p=json.load(open(sys.argv[1]))[int(sys.argv[2])];p['dpr']=min(p.get('dpr',1),float(sys.argv[3]));print(base64.b64encode(json.dumps([p]).encode()).decode())" "$2" "$i" "${DPR:-1}")
  r=$(begin anywhere.yml "{\"os\":\"ubuntu-latest\",\"browsers\":\"chromium\",\"build\":\"no\",\"run\":\"echo $J | base64 -d > /tmp/s.json && node tools/studio.mjs --shots /tmp/s.json --browser chromium --out studio --log-pictures --limit 1500\"}") || continue
  echo "run $r, page $i"; ( s=$(await "$r" 12); read -r j _ < <(jobs_of "$r"); f=$o/log-$i.txt; fetch "$j" "$f" "$o"; echo "page $i: $s"; ours "$f" | grep -E "\[ *[0-9.]+s\]|rror" | grep -v "dev server\|all done\|KB, " | cut -c1-400 ) &
done; wait; small "$o"
