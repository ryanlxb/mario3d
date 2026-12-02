#!/usr/bin/env bash
# 验收入口：按 TESTS 清单 / CARD 作用域跑 Node/Playwright；契约：VERIFY.log 首行 exit=<code>。
#
# 用法：
#   ./scripts/verify.sh               全量：tests/unit + 所有 specs/*/acceptance
#   ./scripts/verify.sh               环境变量 CARD=<n> 只跑 specs/<n>/acceptance + tests/unit
#   ./scripts/verify.sh               环境变量 TESTS="<文件...>" 只跑显式列出的文件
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
  run_selected
else
  if [ -n "${CARD:-}" ]; then
    case "$CARD" in
      *[!0-9]*)
        echo "ERROR: CARD 必须是数字（收到 CARD='$CARD'）" | tee -a "$log"
        code=1
        ;;
      *)
        if [ ! -d "specs/$CARD/acceptance" ]; then
          echo "ERROR: 找不到 specs/$CARD/acceptance/，无法按卡 CARD=$CARD 验收" | tee -a "$log"
          code=1
        else
          if compgen -G "tests/unit/*.test.js" >/dev/null; then
            for f in tests/unit/*.test.js; do select_file "$f"; done
          fi
          if compgen -G "specs/$CARD/acceptance/*.test.js" >/dev/null; then
            for f in specs/"$CARD"/acceptance/*.test.js; do select_file "$f"; done
          fi
        fi
        ;;
    esac
    run_selected
  else
    if compgen -G "tests/unit/*.test.js" >/dev/null; then
      for f in tests/unit/*.test.js; do select_file "$f"; done
    fi
    if compgen -G "specs/*/acceptance/*.test.js" >/dev/null; then
      for f in specs/*/acceptance/*.test.js; do select_file "$f"; done
    fi
    run_selected
  fi
fi

if [ "${#skipped[@]}" -gt 0 ]; then
  printf 'SKIP (playwright missing): %s\n' "${skipped[*]}" | tee -a "$log"
fi

{ echo "exit=$code"; cat "$log"; } > VERIFY.log
rm -f "$log"
exit "$code"
