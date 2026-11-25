#!/usr/bin/env bash
# 验收入口：按 TESTS 清单跑 Node/Playwright；契约：VERIFY.log 首行 exit=<code>。
set -uo pipefail
log="$(mktemp)"
code=0

run() {
  echo "## $*" | tee -a "$log"
  "$@" 2>&1 | tee -a "$log"
  local c=${PIPESTATUS[0]}
  [ "$c" -eq 0 ] || code=1
}

if [ -n "${TESTS:-}" ]; then
  for t in $TESTS; do
    case "$t" in
      *.test.js|*.test.mjs) run node --test --test-concurrency=1 "$t" ;;
      *.py)                 run python3 "$t" ;;
      *)                    run node --test --test-concurrency=1 "$t" ;;
    esac
  done
else
  if compgen -G "tests/unit/*.test.js" >/dev/null; then run node --test --test-concurrency=1 tests/unit/*.test.js; fi
  if compgen -G "specs/*/acceptance/*.test.js" >/dev/null; then
    run node --test --test-concurrency=1 specs/*/acceptance/*.test.js
  fi
fi

{ echo "exit=$code"; cat "$log"; } > VERIFY.log
rm -f "$log"
exit "$code"
