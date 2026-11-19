#!/usr/bin/env bash
# Stop hook: refuse to finish without evidence.
# exit 2 => the model is told to keep working.
set -uo pipefail

# Only the implementer needs to prove changes. Verifier/BA/splitter are read-only
# or produce non-code artifacts and must be able to stop.
if [ "${AGENT_ROLE:-}" != "dev" ]; then exit 0; fi


if [ -z "$(git status --porcelain 2>/dev/null)" ]; then
  printf 'No changes detected. Implement the card before stopping.\n' >&2
  exit 2
fi

if [ ! -s VERIFY.log ]; then
  printf 'Verification has not run. Run `make verify` and keep the output in VERIFY.log.\n' >&2
  exit 2
fi

if ! head -n1 VERIFY.log | grep -q 'exit=0'; then
  printf 'Last verification failed (see VERIFY.log line 1). Fix it until exit=0.\n' >&2
  exit 2
fi

exit 0
