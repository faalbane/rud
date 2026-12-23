# GitHub's machines, borrowed

Nobody has Windows, a Mac, an iPhone simulator and twenty Linux machines at home. For a public repository GitHub lends them for nothing, by hand, through our own workflows. These scripts send **the work of your worktree**
along (committed or not, as a patch; nothing is pushed), wait, and bring logs and pictures back into `.remote/<name>/` (not in git).

They want the GitHub command line, logged in with a right to start workflows here (`gh auth status`), Python 3 and, for smaller copies of pictures, Pillow.

| Script | For | Takes |
|---|---|---|
| `check.sh` | all tests, types, production build | 3 min |
| `anywhere.sh <name> <os> "<command>" ["<browsers>"] [yes]` | any command; `yes` = build the game into `dist` first | as long as it takes, 30 min at most |
| `pics.sh <name> <shots.json>` | photographs and contact sheets, software renderer, one machine a page | 2 to 8 min |
| `studio.sh <name> <shots.json> [parts] [chrome\|webkit]` | the same on an Apple graphics chip, with prices | 4 to 8 min once a Mac is free |
| `probe.sh <name> "<legs>" ["<flags>"]` | plays the build in real time: start, frame times, memory, compile times | 6 to 15 min |
| `collect.sh <run> <name>` | fetches a run that was started before | |
| `patch.sh` | what the others send along | 60,000 characters at most: push large pictures first, to `main` with `[skip ci]` or to a branch, and set `BASE=<commit>` |

```bash
tools/remote/check.sh
T="NODE_PATH=pw/node_modules node tools/trouble.mjs --browser webkit --out out --print --case"
tools/remote/anywhere.sh wk1 ubuntu-latest "$T start,ends" webkit yes
tools/remote/anywhere.sh wk2 ubuntu-latest "$T back,board,links" webkit yes
tools/remote/anywhere.sh wk3 ubuntu-latest "$T cancel,tabs,paper,early,reload" webkit yes
tools/remote/anywhere.sh wk4 ubuntu-latest "$T offline,storage,gamepad,bill,lost,hidden,sizes,odd,nogl" webkit yes
tools/remote/anywhere.sh wk5 ubuntu-latest "$T honest" webkit yes
tools/remote/anywhere.sh thumbs ubuntu-latest "node tools/thumbs.mjs --out out --print" webkit yes
tools/remote/anywhere.sh ff ubuntu-latest "NODE_PATH=pw/node_modules LIBGL_ALWAYS_SOFTWARE=1 xvfb-run -a -s '-screen 0 1280x900x24' node tools/trouble.mjs --browser firefox --headed --case start,clip,back --out out --print" firefox yes
tools/remote/anywhere.sh win windows-latest "node tools/lab/start.mjs --launch --card" "" yes
tools/remote/anywhere.sh clip macos-26 "NODE_PATH=pw/node_modules node tools/trouble.mjs --browser webkit --out out --print --case clip,start" webkit yes
tools/remote/anywhere.sh iphone macos-26 "node tools/phone.mjs --dist dist --out out --device 'iPhone 17' --hand --every 900000 --query q=low --steps tools/phone-thumbs.json --limit 1700" "" yes
tools/remote/pics.sh places tools/remote/lists/places.json
```

Good to know
- Start them side by side: about twenty Linux machines and a few Windows ones run at once. **Macs are the bottleneck** (five at most, often one, with a queue of half an hour): only what a Mac alone can answer.
- Linux has no graphics card: about twenty times slower, colours and shapes right. No machine has a sound card: in Firefox "the sound is on" and "something can be heard" always fail there. Safari's engine on Linux cannot play its own clip.
- Chromium in software hardly gets through long cases of `trouble.mjs` within their time; Safari's engine and Firefox do.
- `anywhere.sh` runs what is on `main` for the workflow file itself, and your worktree for everything else.
- Shot lists: `lists/places.json` (all seven places, dive, crash and tour, desktop and phone), `lists/fall.json` (the fall, a picture every 0.1 s), `lists/count.json` (the countdown). Format: tools/studio.mjs.
- Merging long lines: `python3 tools/remote/conflicts.py` shows every conflict word for word, `python3 tools/remote/join.py` joins those in which both sides changed different words.
