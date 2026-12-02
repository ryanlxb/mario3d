#!/usr/bin/env bash
# 验收入口：按 TESTS 清单跑 Node/Playwright；契约：VERIFY.log 首行 exit=<code>。
#
# 浏览器用例依赖 python3 的 playwright 包。工具链缺失时不硬失败：
# runner 统一跳过浏览器用例并打印 SKIP 横幅，其余用例照常执行。
set -uo pipefail
log="$(mktemp)"
code=0

# 浏览器用例：通过 python3 调 Playwright 的测试文件。
is_browser_test() {
  case "$1" in
    tests/unit/*browser*.test.js|tests/unit/character.test.js|specs/*/acceptance/*browser*.test.js)
      return 0
      ;;
  esac
  return 1
}

run() {
  echo "## $*" | tee -a "$log"
  "$@" 2>&1 | tee -a "$log"
  local c=${PIPESTATUS[0]}
  [ "$c" -eq 0 ] || code=1
}

have_playwright=0
if python3 -c "import playwright" >/dev/null 2>&1; then
  have_playwright=1
fi

# 按可运行/跳过拆分文件列表；跳过仅由 runner 决定，不改动测试文件本身。
selected=()
skipped=()
select_file() {
  if [ "$have_playwright" -eq 0 ] && is_browser_test "$1"; then
    skipped+=("$1")
  else
    selected+=("$1")
  fi
}

run_selected() {
  if [ "${#selected[@]}" -gt 0 ]; then
    run node --test --test-concurrency=1 "${selected[@]}"
  fi
}

if [ -n "${TESTS:-}" ]; then
  for t in $TESTS; do
    select_file "$t"
  done
else
  if compgen -G "tests/unit/*.test.js" >/dev/null; then
    for f in tests/unit/*.test.js; do select_file "$f"; done
  fi
  if compgen -G "specs/*/acceptance/*.test.js" >/dev/null; then
    for f in specs/*/acceptance/*.test.js; do select_file "$f"; done
  fi
fi
run_selected

if [ "${#skipped[@]}" -gt 0 ]; then
  printf 'SKIP (playwright missing): %s\n' "${skipped[*]}" | tee -a "$log"
fi

{ echo "exit=$code"; cat "$log"; } > VERIFY.log
rm -f "$log"
exit "$code"
