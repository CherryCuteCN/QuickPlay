#!/usr/bin/env bash
set -euo pipefail

if [[ ! "$TAG" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  echo "::error::Expected a stable release tag in vMAJOR.MINOR.PATCH format, got $TAG."
  exit 1
fi
echo "version=${TAG#v}" >> "$GITHUB_OUTPUT"
echo "commit=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"
