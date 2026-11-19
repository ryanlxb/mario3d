#!/usr/bin/env bash
# 验收入口。适配你的栈：把 RUN 改成真实测试命令。
# 契约：VERIFY.log 首行必须是 exit=<code>，退出码原样返回（Stop hook 依赖它）。
set -uo pipefail

RUN=(python3 -m pytest -q)          # ← 改这里
if [ -f package.json ]; then RUN=(npm test --silent); fi
if [ -x .venv/bin/python ]; then RUN=(.venv/bin/python -m pytest -q); fi
# TESTS 非空时只跑这张卡的验收（plan.py 生成）
[ -n "${TESTS:-}" ] && RUN+=("$TESTS")

log="$(mktemp)"
"${RUN[@]}" > "$log" 2>&1
code=$?
{ echo "exit=$code"; cat "$log"; } > VERIFY.log
rm -f "$log"
exit $code
