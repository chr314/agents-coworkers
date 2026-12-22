#!/usr/bin/env bash
# Packs the four npm packages into <folder>, as `npm publish` would send them. Each package builds
# itself first (its prepack), so this needs Node 22.18 or newer and the workspace installed.
set -euo pipefail
out=${1:?the folder to put the packages in}
mkdir -p "$out"
out=$(cd "$out" && pwd)
for package in packages/core packages/cli packages/alias plugins/opencode; do
  (cd "$package" && npm pack --pack-destination "$out" --silent)
done
ls -l "$out"
