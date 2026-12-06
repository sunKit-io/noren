#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C

if [[ ! -f pnpm-lock.yaml ]]; then
  echo 'Missing pnpm-lock.yaml.' >&2
  exit 1
fi

if grep -Eq 'workspace:|link:\.\./|patchedDependencies:' pnpm-lock.yaml; then
  echo 'pnpm-lock.yaml contains workspace overrides, relative links, or stray patches. Regenerate it standalone with: pnpm install --ignore-workspace' >&2
  exit 1
fi
