#!/usr/bin/env bash
set -euo pipefail

require_release_credentials() {
  local platform="$1" credential missing=0
  shift
  for credential in "$@"; do
    if [[ -z "${!credential-}" ]]; then
      echo "::error::Missing $platform release credential $credential. See electron/RELEASING.md."
      missing=1
    fi
  done
  return "$missing"
}

case "$1" in
  mac)
    if [[ "${RELEASE_WITHOUT_SIGNING_CERTS:-}" == true ]]; then
      echo "::warning::Building macOS packages with ad-hoc signing and without notarization. macOS updates require a manual installation."
      unset CSC_LINK CSC_KEY_PASSWORD
      pnpm electron:pack --mac --universal --publish never -c.mac.identity=- -c.mac.notarize=false
      exit 0
    fi
    require_release_credentials macOS CSC_LINK CSC_KEY_PASSWORD APPLE_ID APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID
    pnpm electron:pack --mac --universal --publish never -c.forceCodeSigning=true -c.mac.notarize=true
    ;;
  win)
    if [[ "${RELEASE_WITHOUT_SIGNING_CERTS:-}" == true ]]; then
      echo "::warning::Building a Windows installer without Authenticode signing."
      pnpm electron:pack --win --x64 --publish never -c.win.signExecutable=false
      exit 0
    fi
    require_release_credentials Windows WIN_CSC_LINK WIN_CSC_KEY_PASSWORD
    pnpm electron:pack --win --x64 --publish never -c.forceCodeSigning=true
    ;;
  linux)
    pnpm electron:pack --linux AppImage "--$2" --publish never
    ;;
  *)
    echo "::error::Unknown packaging platform: $1"
    exit 1
    ;;
esac
