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
NAMED=1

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
  # Google wants to know which project asks. Only its own APIs do; the database itself does not care.
  local who=; case $2 in https://*.googleapis.com/*) [ "$NAMED" = 1 ] && who="x-goog-user-project: $PROJECT";; esac
  out=$(printf 'Authorization: Bearer %s\n%s\n' "$TOKEN" "$who" | curl "${args[@]}" "$2" 2>&1)
  STATUS=${out##*$'\n'}; REPLY=${out%$'\n'*}
}
# Google needs a few minutes until all of it knows that a fresh project is yours ("does not have required permission"): keep asking
# for up to six of them, now and then without naming the project. Anything else gets a minute and a half.
patiently() {
  local i=0 max dots=
  while :; do
    i=$((i + 1)); call "$@"
    case $REPLY in *"Only one default database"*) STATUS=409;; esac # 400 in Google's words, but it means: there is one already
    case $STATUS in 2*|409) break;; esac
    case $REPLY in *"Tos Not Accepted"*|*"Terms of Service"*) i=999;; esac
    case $REPLY in *USER_PROJECT_DENIED*|*"quota project"*|*SERVICE_DISABLED*|*"has not been used"*) max=45;; *) max=12;; esac
    [ "$i" -lt "$max" ] || break
    [ "$i" = 2 ] && printf '    Google is not ready yet. This can take a few minutes '
    [ "$i" -ge 2 ] && { printf .; dots=1; }
    NAMED=$(( i % 4 == 3 ? 0 : 1 )); sleep "$WAIT"
  done
  NAMED=1; [ -z "$dots" ] || echo
  case $STATUS in 2*|409) return 0;; esac; return 1
}

main() {
  command -v gcloud >/dev/null || stop 'gcloud is missing. Please run this in https://shell.cloud.google.com'
  local account; account=$(gcloud config get-value account 2>/dev/null </dev/null)
  TOKEN=$(gcloud auth print-access-token 2>/dev/null </dev/null) || TOKEN=
  [ -n "$TOKEN" ] || stop 'you are not signed in. Press Authorize if Google asks, then run this again.'
  say "Signed in as ${account:-you}."

  PROJECT=$(gcloud projects list --filter='labels.app=rud-leaderboard AND lifecycleState=ACTIVE' --format='value(projectId)' --limit=1 </dev/null) || stop 'Google did not list your projects (reason above), so nothing was created or changed.'
  if [ -n "$PROJECT" ]; then say "1/4 Carrying on with project $PROJECT"
  else
    PROJECT=rud-board-$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')
    say "1/4 Creating project $PROJECT"
    gcloud projects create "$PROJECT" --name='RUD leaderboard' --labels=app=rud-leaderboard --quiet </dev/null || stop 'Google did not create the project (reason above).'
  fi
  gcloud services enable firebase.googleapis.com firebasedatabase.googleapis.com --project="$PROJECT" --quiet </dev/null || stop 'could not switch on Firebase for the project (reason above).'

  say '2/4 Making sure Firebase is added (up to a minute)'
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

  local id=$PROJECT-default-rtdb at=$DATABASE/projects/$PROJECT/locations/us-central1/instances url
  call GET "$at/$id"
  if [ "$STATUS" = 200 ]; then say '3/4 The database is there already'
  else
    say '3/4 Creating the database, unless it is there'
    patiently POST "$at?databaseId=$id" '{"type":"DEFAULT_DATABASE"}' || { say "$REPLY"; stop "the database was not created ($STATUS)."; }
    patiently GET "$at/$id" || { say "$REPLY"; stop "the database cannot be found ($STATUS)."; }
  fi
  [ "$(json "$REPLY" state)" != DISABLED ] || stop "the database is switched off. Switch it on at https://console.firebase.google.com/project/$PROJECT/database, then run this again."
  url=$(json "$REPLY" databaseUrl); url=${url%/}
  case $url in https://*) ;; *) say "$REPLY"; stop 'the database has no address yet.';; esac

  say '4/4 Setting its rules: anyone may add a run, nobody may change or delete one'
  local rules; rules=$(curl -fsSL --max-time 30 "$RULES_URL") && [ -n "$rules" ] || stop 'could not download the rules.'
  patiently PUT "$url/.settings/rules.json" "$rules" || { say "$REPLY"; stop "the rules were not accepted ($STATUS). The database keeps the rules it had. Its address is $url"; }

  # What a stranger gets: the list of runs, and nothing else.
  local open shut; open=$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 "$url/runs/v2.json?orderBy=\"s\"&limitToLast=1"); shut=$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 -X PUT -d '1' "$url/runs/v2/test.json")
  [ "$open" = 200 ] && [ "$shut" = 401 ] || stop "the rules do not work as they should (reading $open, writing nonsense $shut). The address is $url"
  printf '\nDone. The leaderboard is open, and its rules are up to date. Its address (not a secret; Claude needs it once):\n\n    %s\n\n' "$url"
}
main "$@"
