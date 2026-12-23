#!/bin/bash
# collect.sh <run number> <name>: for a run that has been started already: waits for it and puts its logs and pictures into .remote/<name>/
. "$(dirname "$0")/lib.sh"; o=$OUT/$2; mkdir -p "$o"; echo "$1 $(await "$1" 10)"
jobs_of "$1" | while read -r j c name; do f="$o/log-$(echo "$name" | tr -c 'A-Za-z0-9\n' '-').txt"; fetch "$j" "$f" "$o"; echo "== $name: $c ($f)"; ours "$f" | tail -80 | cut -c1-600; done; small "$o"
