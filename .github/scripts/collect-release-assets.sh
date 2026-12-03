#!/usr/bin/env bash
set -euo pipefail

output="$RUNNER_TEMP/release-assets"
mkdir -p "$output"
read -ra assets <<< "$EXPECTED_ASSETS"
for asset in "${assets[@]}"; do
  asset="${asset/VERSION/$VERSION}"
  if [[ ! -s "release/$asset" ]]; then
    echo "::error::Missing or empty release asset: $asset"
    exit 1
  fi
  if [[ "$asset" == latest*.yml ]] && ! grep -Fxq "version: $VERSION" "release/$asset"; then
    echo "::error::Unexpected update manifest version in $asset"
    exit 1
  fi
  cp "release/$asset" "$output/"
done
