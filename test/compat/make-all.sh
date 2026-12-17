#!/usr/bin/env bash
# Make the compatibility fixture for each release from git (run from the repo root):
#   test/compat/make-all.sh v1.0.0=1.0.0 3849275^=1.1.0 v1.2.0=1.2.0
# Each release's src/ is checked out into a temp folder inside the repo (so it finds node_modules)
# and runs test/compat/make-fixture.mjs from the current checkout. Add the new release here, once,
# when it is published; never regenerate an existing fixture.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
for spec in "$@"; do
  rev="${spec%%=*}"; ver="${spec#*=}"
  dir=".compat-src/$ver"; rm -rf "$dir"; mkdir -p "$dir"
  git archive "$rev" src package.json | tar -x -C "$dir"
  node test/compat/make-fixture.mjs "$dir" "$ver"
  rm -rf "$dir"
done
rmdir .compat-src 2>/dev/null || true
