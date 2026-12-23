#!/bin/sh
# Model, paint, pack: everything the ship is made of. PYTHON needs bpy, scipy, Pillow; about two minutes on one core.
set -e; cd "$(dirname "$0")/../.."; export OUT="${OUT:-$PWD/shots/.ship}"; "${PYTHON:-python3}" -B tools/ship/build.py "$@"; "${PYTHON:-python3}" -B tools/ship/paint.py "$@"; node tools/ship/pack.mjs
