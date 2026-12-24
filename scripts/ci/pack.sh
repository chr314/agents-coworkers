#!/usr/bin/env bash
# Packs the four npm packages into <folder>, as a release publishes them. Each package builds
# itself first (its prepack), so this needs Node 22.18 or newer and the workspace installed. Bun packs
# them, not npm: it writes the exact version where they depend on each other as `workspace:*`.
set -euo pipefail
out=${1:?the folder to put the packages in}
mkdir -p "$out"
out=$(cd "$out" && pwd)
for package in packages/core packages/cli packages/alias plugins/opencode; do
  (cd "$package" && bun pm pack --destination "$out" --quiet)
done
ls -l "$out"
