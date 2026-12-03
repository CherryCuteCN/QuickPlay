#!/usr/bin/env bash
set -euo pipefail

version=$(node -p "require('./package.json').version")
if [[ ! "$TAG" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ || "$TAG" != "v$version" ]]; then
  echo "::error::Expected a stable tag matching package.json (v$version), got $TAG."
  exit 1
fi
echo "version=$version" >> "$GITHUB_OUTPUT"
echo "commit=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"
