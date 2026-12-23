#!/usr/bin/env bash
# Creates the leaderboard database for RUD in your own Google account. Made for https://shell.cloud.google.com, where you are signed in already.
#
# It only ever touches a project that it made itself (label app=rud-leaderboard): no other project is read or changed.
# No billing account is attached, so the project stays on Firebase's free plan. Safe to run again: it carries on where it stopped.
# To undo everything:  gcloud projects delete <the project id it prints>
set -u

RULES_URL=https://raw.githubusercontent.com/faalbane/rud/main/database.rules.json
FIREBASE=https://firebase.googleapis.com/v1beta1
DATABASE=https://firebasedatabase.googleapis.com/v1beta
WAIT=${WAIT:-8}

say() { printf '%s\n' "$*"; }
stop() { printf '\nStopped: %s\nNothing is broken. Copy the lines above to Claude, or run the same command again.\n' "$*"; exit 1; }
json() { python3 -c 'import json,sys
try: v = json.loads(sys.argv[1])
except Exception: v = {}
for k in sys.argv[2].split("."): v = v.get(k, "") if isinstance(v, dict) else ""
print(v if isinstance(v, str) else json.dumps(v))' "$1" "$2"; }

# call METHOD URL [BODY]  ->  STATUS and REPLY. The token goes in through a pipe, never on the command line.
call() {
  local out args=(-sS --max-time 60 -X "$1" -H @- -H 'Content-Type: application/json' -w '\n%{http_code}')
  [ $# -ge 3 ] && args+=(--data-binary "$3")
  out=$(printf 'Authorization: Bearer %s\nx-goog-user-project: %s\n' "$TOKEN" "$PROJECT" | curl "${args[@]}" "$2" 2>&1)
  STATUS=${out##*$'\n'}; REPLY=${out%$'\n'*}
}
# Fresh projects take a moment to be known everywhere: ask again while Google says "not yet".
patiently() {
  local i
  for i in 1 2 3 4 5 6 7 8 9 10 11 12; do
    call "$@"
    case $STATUS in 2*|409) return 0;; esac
    case $REPLY in *"Tos Not Accepted"*|*"Terms of Service"*) return 1;; esac
    [ "$i" = 12 ] || sleep "$WAIT"
  done
  return 1
}

main() {
  command -v gcloud >/dev/null || stop 'gcloud is missing. Please run this in https://shell.cloud.google.com'
  local account; account=$(gcloud config get-value account 2>/dev/null </dev/null)
  TOKEN=$(gcloud auth print-access-token 2>/dev/null </dev/null) || TOKEN=
  [ -n "$TOKEN" ] || stop 'you are not signed in. Press Authorize if Google asks, then run this again.'
  say "Signed in as ${account:-you}."

  PROJECT=$(gcloud projects list --filter='labels.app=rud-leaderboard AND lifecycleState=ACTIVE' --format='value(projectId)' --limit=1 2>/dev/null </dev/null)
  if [ -n "$PROJECT" ]; then say "1/4 Carrying on with project $PROJECT"
  else
    PROJECT=rud-board-$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')
    say "1/4 Creating project $PROJECT"
    gcloud projects create "$PROJECT" --name='RUD leaderboard' --labels=app=rud-leaderboard --quiet </dev/null || stop 'Google did not create the project (reason above).'
  fi
  gcloud services enable firebase.googleapis.com firebasedatabase.googleapis.com --project="$PROJECT" --quiet </dev/null || stop 'could not switch on Firebase for the project (reason above).'

  say '2/4 Adding Firebase to it (up to a minute)'
  if ! patiently POST "$FIREBASE/projects/$PROJECT:addFirebase" '{}'; then
    case $REPLY in
      *"Tos Not Accepted"*|*"Terms of Service"*) stop 'Firebase wants you to accept its terms once: open https://console.firebase.google.com/?forceCheckTos=true, then run this again.';;
      *) say "$REPLY"; stop "Firebase answered $STATUS.";;
    esac
  fi
  local op i; op=$(json "$REPLY" name)
  if [ "$STATUS" != 409 ] && [ -n "$op" ]; then
    for i in $(seq 1 30); do
      call GET "$FIREBASE/$op"; [ "$(json "$REPLY" done)" = true ] && break
      [ "$STATUS" = 404 ] && break # finished operations are tidied away
      sleep "$((WAIT / 2))"
    done
    [ -z "$(json "$REPLY" error.message)" ] || [ "$STATUS" = 404 ] || { say "$REPLY"; stop 'Firebase could not be added.'; }
  fi

  say '3/4 Creating the database'
  local id=$PROJECT-default-rtdb url
  patiently POST "$DATABASE/projects/$PROJECT/locations/us-central1/instances?databaseId=$id" '{"type":"DEFAULT_DATABASE"}' || { say "$REPLY"; stop "the database was not created ($STATUS)."; }
  patiently GET "$DATABASE/projects/$PROJECT/locations/us-central1/instances/$id" || { say "$REPLY"; stop "the database cannot be found ($STATUS)."; }
  url=$(json "$REPLY" databaseUrl); url=${url%/}
  case $url in https://*) ;; *) say "$REPLY"; stop 'the database has no address yet.';; esac

  say '4/4 Setting its rules: anyone may add a run, nobody may change or delete one'
  local rules; rules=$(curl -fsSL --max-time 30 "$RULES_URL") && [ -n "$rules" ] || stop 'could not download the rules.'
  patiently PUT "$url/.settings/rules.json" "$rules" || { say "$REPLY"; stop "the rules were not accepted ($STATUS). The database is locked until they are. Its address is $url"; }

  # What a stranger gets: the list of runs, and nothing else.
  local open shut; open=$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 "$url/runs/v2.json?orderBy=\"s\"&limitToLast=1"); shut=$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 -X PUT -d '1' "$url/runs/v2/test.json")
  [ "$open" = 200 ] && [ "$shut" = 401 ] || stop "the rules do not work as they should (reading $open, writing nonsense $shut). The address is $url"
  printf '\nDone. Send Claude this address (it is not a secret):\n\n    %s\n\n' "$url"
}
main "$@"
