#!/usr/bin/env bash
set -euo pipefail

mkdir -p "$RUNNER_TEMP/pr-diagnostics"
for check in install lint test; do
  outcome=${check}_outcome
  if [[ "${!outcome}" == failure && -f "$RUNNER_TEMP/$check.log" ]]; then
    tail -c 16384 "$RUNNER_TEMP/$check.log" > "$RUNNER_TEMP/pr-diagnostics/$check.log"
  fi
done
