#!/usr/bin/env bash
# 安装开发/验收依赖：Python Playwright 包 + Chromium 浏览器。
# 幂等：已安装时重复执行不会产生副作用。失败时给出清晰提示并非零退出。
set -euo pipefail

cd "$(dirname "$0")/.."

if ! command -v python3 >/dev/null 2>&1; then
  echo "ERROR: 需要 python3，请先安装 Python 3.9+" >&2
  exit 1
fi

if ! python3 -m pip --version >/dev/null 2>&1; then
  echo "ERROR: 需要 pip（python3 -m pip --version 失败）" >&2
  exit 1
fi

# 虚拟环境里不能用 --user；全局 Python 优先装到用户目录，避免写系统 site-packages。
echo "==> 安装 Python 依赖（requirements-dev.txt）"
if [ -n "${VIRTUAL_ENV:-}" ]; then
  python3 -m pip install -r requirements-dev.txt
else
  python3 -m pip install --user -r requirements-dev.txt
fi

echo "==> 安装 Chromium 浏览器（Playwright）"
python3 -m playwright install chromium

echo "==> 校验 playwright 可导入"
python3 -c 'import playwright; from importlib.metadata import version; print("playwright", version("playwright"), "import OK")'

echo "==> 完成。运行 make verify 检查环境。"
