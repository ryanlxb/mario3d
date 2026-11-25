#!/usr/bin/env bash
# 租约门卫（lease gate）
#
# 解决的问题：Orca 的 precheck 是只读的，真正的锁（agent:in-progress）由 agent 启动后
# 才打上，中间有几十秒到几分钟的窗口。窗口期内定时器再 tick 一次，或人手动触发一次，
# 同一张卡就会被派给两个 worker（2026-11-25 #49 真实发生过）。
#
# 做法：把抢锁提前到 precheck 里 —— 派活之前就把卡从 agent:ready 改成 agent:in-progress。
# 幂等：重复调用不会重复抢同一张（拿到锁的卡已不带 agent:ready）。
#
# 用法：
#   lease.sh <role> [stale_hours]
#     role        例如 role:dev / role:test-designer
#     stale_hours 超过这么多小时仍 in-progress 的租约视为僵死，自动释放回 agent:ready（默认 3）
#
# 退出码：0 = 抢到一张（stdout 打印卡号）；1 = 无活可接
set -uo pipefail

ROLE="${1:?usage: lease.sh <role> [stale_hours]}"
STALE_H="${2:-3}"
REPO="${LEASE_REPO:-ryanlxb/mario3d}"
ROOT="${LEASE_ROOT:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"

now=$(date +%s)
iso_to_epoch() {
  # macOS: date -j -f; GNU: date -d
  date -j -f "%Y-%m-%dT%H:%M:%SZ" "$1" +%s 2>/dev/null \
    || date -d "$1" +%s 2>/dev/null \
    || echo 0
}

# ── 1. 释放僵死租约 ────────────────────────────────────────────────────────────
# 只看本 role 的卡，避免误放别的工序的锁。
gh issue list -R "$REPO" --state open --label "$ROLE" --label agent:in-progress \
  --limit 50 --json number,updatedAt \
  -q '.[] | "\(.number)\t\(.updatedAt)"' 2>/dev/null |
while IFS=$'\t' read -r n ts; do
  [ -n "${n:-}" ] || continue
  t=$(iso_to_epoch "$ts")
  [ "$t" -gt 0 ] || continue
  age_h=$(( (now - t) / 3600 ))
  if [ "$age_h" -ge "$STALE_H" ]; then
    gh issue edit "$n" -R "$REPO" --remove-label agent:in-progress --add-label agent:ready \
      --add-label agent:blocked >/dev/null 2>&1 \
      && gh issue comment "$n" -R "$REPO" --body "租约僵死 ${age_h}h（无 worker 心跳），已自动释放回 \`agent:ready\` 并标记 \`agent:blocked\` 供人查看。" >/dev/null 2>&1 \
      && echo "# released stale lease $n (${age_h}h)" >&2
  fi
done

# ── 2. 抢下一张可接的卡（必须已有冻结验收或验收草案）──────────────────────────
for n in $(gh issue list -R "$REPO" --state open --label "$ROLE" --label agent:ready \
             --search "-label:agent:in-progress" --limit 20 \
             --json number -q '.[].number' 2>/dev/null); do
  if [ -f "$ROOT/specs/$n/acceptance/MANIFEST.sha256" ] \
     || [ -f "$ROOT/docs/reports/$n-acceptance-draft/README.md" ]; then
    # 先抢锁，再放行 —— 这两步的顺序就是整个机制的意义
    gh issue edit "$n" -R "$REPO" --add-label agent:in-progress --remove-label agent:ready >/dev/null 2>&1 || continue
    echo "$n"
    exit 0
  fi
done

exit 1
