#!/usr/bin/env bash
# 安装开发/验收依赖：Python Playwright 包 + Chromium 浏览器。
# 幂等：已安装时重复执行不会产生副作用。失败时给出清晰提示并非零退出。
set -euo pipefail

cd "$(dirname "$0")/.."

if ! command -v python3 >/dev/null 2>&1; then
  echo "ERROR: 需要 python3，请先安装 Python 3.9+" >&2
  exit 1
fi

if ! command -v pip3 >/dev/null 2>&1 && ! python3 -m pip --version >/dev/null 2>&1; then
  echo "ERROR: 需要 pip（python3 -m pip --version 失败）" >&2
  exit 1
fi

echo "==> 安装 Python 依赖（requirements-dev.txt）"
python3 -m pip install -r requirements-dev.txt

echo "==> 安装 Chromium 浏览器（Playwright）"
python3 -m playwright install chromium

echo "==> 完成。运行 make verify 检查环境。"
