#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C

version=${1:?usage: check-release-version.sh <version> <prerelease>}
prerelease=${2:?usage: check-release-version.sh <version> <prerelease>}

number='(0|[1-9][0-9]*)'
identifier="($number|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)"
pattern="^$number\\.$number\\.$number(-$identifier(\\.$identifier)*)?$"

if [[ ! $version =~ $pattern || ${#version} -gt 128 ]]; then
  echo 'Use a SemVer version such as 1.2.3 or 1.2.3-rc.1 (no v prefix or +metadata).' >&2
  exit 1
fi

case "$prerelease" in
  true) ;;
  false)
    if [[ $version == *-* ]]; then
      echo 'A version with a prerelease suffix requires the prerelease checkbox.' >&2
      exit 1
    fi
    ;;
  *)
    echo 'prerelease must be true or false.' >&2
    exit 1
    ;;
esac

pkg_version=$(node -p "JSON.parse(require('node:fs').readFileSync('package.json', 'utf8')).version")
if [[ "$pkg_version" != "$version" ]]; then
  echo "package.json version ($pkg_version) does not match requested release version ($version)." >&2
  exit 1
fi
