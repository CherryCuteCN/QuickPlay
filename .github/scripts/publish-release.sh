#!/usr/bin/env bash
set -euo pipefail

if [[ "$(gh api "repos/$GH_REPO/commits/$TAG" --jq .sha)" != "$COMMIT" ]]; then
  echo "::error::The release tag no longer points to the commit that was built."
  exit 1
fi
assets=()
for platform in mac-universal windows-x64 linux-x64 linux-arm64; do
  if [[ ! -d "assets/release-$platform" ]]; then
    echo "::error::Missing the release artifact for $platform."
    exit 1
  fi
  assets+=(assets/release-"$platform"/*)
done
if ! draft=$(gh release view "$TAG" --json isDraft --jq .isDraft); then
  gh release create "$TAG" --verify-tag --draft --title "QuickPlay $TAG" --generate-notes
  draft=true
fi
gh release upload "$TAG" "${assets[@]}" --clobber
if [[ "$draft" == true ]]; then
  gh release edit "$TAG" --verify-tag --draft=false --prerelease=false --latest
fi
