#!/usr/bin/env bash
set -euo pipefail

check=$1
shift
"$@" 2>&1 | tee "$RUNNER_TEMP/$check.log"
