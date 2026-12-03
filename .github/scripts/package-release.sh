#!/usr/bin/env bash
set -euo pipefail

case "$1" in
  mac)
    for credential in CSC_LINK CSC_KEY_PASSWORD APPLE_ID APPLE_APP_SPECIFIC_PASSWORD APPLE_TEAM_ID; do
      if [[ -z "${!credential}" ]]; then
        echo "::error::Missing macOS release credential $credential. See electron/RELEASING.md."
        exit 1
      fi
    done
    pnpm electron:pack --mac --universal --publish never -c.forceCodeSigning=true -c.mac.notarize=true
    ;;
  win)
    if [[ -z "$WIN_CSC_LINK" || -z "$WIN_CSC_KEY_PASSWORD" ]]; then
      echo "::error::Missing Windows release signing credentials. See electron/RELEASING.md."
      exit 1
    fi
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
