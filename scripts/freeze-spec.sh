#!/usr/bin/env bash
# 冻结一张卡的 spec，并把它推进到下一道工序。
#
# 这是「人唯一需要敲的那条命令」：冻结本身就是人授权，所以顺手把下游标签也打了 ——
# 否则流程会停在“spec frozen 但没标签，没人接”的空档里。
#
# 用法：scripts/freeze-spec.sh <卡号> [下一道工序]
#   下一道工序默认 role:test-designer（先起草验收，再进 dev）
#   想跳过验收直接开发：scripts/freeze-spec.sh 56 role:dev
set -euo pipefail
N="${1:?usage: freeze-spec.sh <issue-number> [next-role]}"
NEXT="${2:-role:test-designer}"
REPO="${LEASE_REPO:-ryanlxb/mario3d}"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
SPEC="$ROOT/specs/$N/spec.md"

[ -f "$SPEC" ] || { echo "找不到 $SPEC —— 先让 mario3d-spec 产出 spec 草案" >&2; exit 1; }
grep -q '^- 状态：draft' "$SPEC" || grep -q '^- 状态：frozen' "$SPEC" || {
  echo "spec 里没有可识别的状态行，手工确认后再冻结" >&2; exit 1; }

if grep -q '^- 状态：frozen' "$SPEC"; then
  echo "spec 已 frozen，只补标签"
else
  sed -i '' 's/^- 状态：draft.*$/- 状态：frozen（人已确认：'"$(date +%F)"'）/' "$SPEC" 2>/dev/null \
    || sed -i 's/^- 状态：draft.*$/- 状态：frozen（人已确认：'"$(date +%F)"'）/' "$SPEC"
  echo "spec/$N 状态 → frozen"
fi

gh issue edit "$N" -R "$REPO" \
  --remove-label state:proposed --remove-label state:blocked \
  --add-label "$NEXT" --add-label agent:ready >/dev/null
echo "卡 #$N → $NEXT + agent:ready（下一轮门卫会抢它）"
gh issue comment "$N" -R "$REPO" --body "spec 已由人冻结，转入 \`$NEXT\`。证据：\`specs/$N/spec.md\` 状态 frozen。" >/dev/null
echo "已在 issue 留痕"
