#!/usr/bin/env bash
# 租约门卫（lease gate）
#
# 解决的问题：Orca 的 precheck 原本是只读的，真正的锁（agent:in-progress）由 agent 启动后
# 才打上，中间有几十秒到几分钟的窗口。窗口期内定时器再 tick 一次，或人手动触发一次，
# 同一张卡就会被派给两个 worker（2026-11-25 的 #49 真实发生过：两套验收草案互相覆盖）。
#
# 做法：把抢锁提前到 precheck —— 派活之前就把卡从 agent:ready 改成 agent:in-progress。
# 幂等：已带 agent:in-progress 的卡不会被再次抢到。
#
# 用法：
#   lease.sh <role> [stale_hours]
#     role        例如 role:dev / role:test-designer（也接受 dev / test-designer 简写）
#     stale_hours 超过这么多小时仍 in-progress 视为僵死租约，自动释放回 agent:ready（默认 3）
#
# 退出码：0 = 抢到一张（stdout 打印卡号）；1 = 无活可接
set -uo pipefail

RAW="${1:?usage: lease.sh <role> [stale_hours]}"
case "$RAW" in
  role:*) ROLE="$RAW" ;;
  *)      ROLE="role:$RAW" ;;
esac
STALE_H="${2:-3}"
REPO="${LEASE_REPO:-ryanlxb/mario3d}"
ROOT="${LEASE_ROOT:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"

now=$(date +%s)
iso_to_epoch() {
  # GitHub 返回 Z 结尾的 UTC 时间；必须按 UTC 解析，否则在 CST 下会凭空多出 8 小时
  TZ=UTC date -j -f "%Y-%m-%dT%H:%M:%SZ" "$1" +%s 2>/dev/null \
    || TZ=UTC date -d "$1" +%s 2>/dev/null \
    || echo 0
}

# ── 1. 释放僵死租约（只处理本 role，避免误放别的工序的锁）──────────────────────
gh issue list -R "$REPO" --state open --limit 200 --json number,labels,updatedAt \
| python3 -c '
import json,sys
role=sys.argv[1]
for i in json.load(sys.stdin):
    names=[l["name"] for l in i["labels"]]
    if role in names and "agent:in-progress" in names:
        print("%s\t%s" % (i["number"], i["updatedAt"]))
' "$ROLE" 2>/dev/null \
| while IFS=$'\t' read -r n ts; do
    [ -n "${n:-}" ] || continue
    t=$(iso_to_epoch "$ts")
    [ "$t" -gt 0 ] || continue
    age_h=$(( (now - t) / 3600 ))
    if [ "$age_h" -ge "$STALE_H" ]; then
      gh issue edit "$n" -R "$REPO" --remove-label agent:in-progress --add-label agent:ready >/dev/null 2>&1 \
        && gh issue comment "$n" -R "$REPO" --body "租约僵死 ${age_h}h（无 worker 心跳），已自动释放回 \`agent:ready\`。" >/dev/null 2>&1 \
        && echo "# released stale lease $n (${age_h}h)" >&2
    fi
  done

# ── 2. 抢下一张可接的卡 ────────────────────────────────────────────────────────
# 刻意不用 --search "-label:agent:in-progress"：搜索索引有秒级延迟，刚抢到的锁会看不见。
# 这里拉一次 REST 列表、在本地按标签过滤。
for n in $(gh issue list -R "$REPO" --state open --limit 200 --json number,labels \
  | python3 -c '
import json,sys
role=sys.argv[1]
for i in json.load(sys.stdin):
    names=[l["name"] for l in i["labels"]]
    if role in names and "agent:ready" in names and "agent:in-progress" not in names:
        print(i["number"])
' "$ROLE" 2>/dev/null); do
  # 每个工序的准入条件不同（G1 按 role 解释）：
  #   role:dev          -> 必须有冻结验收（MANIFEST）或验收草案
  #   role:test-designer-> 必须有已冻结的 spec
  #   role:architect    -> 必须有已冻结的 spec（ADR 由 spec 驱动）
  #   role:game-designer-> 必须有已冻结的 spec
  spec_frozen() { [ -f "$ROOT/specs/$n/spec.md" ] && grep -q "状态：frozen" "$ROOT/specs/$n/spec.md"; }
  ok=0
  case "$ROLE" in
    role:dev)
      if [ -f "$ROOT/specs/$n/acceptance/MANIFEST.sha256" ] \
         || [ -f "$ROOT/docs/reports/$n-acceptance-draft/README.md" ]; then ok=1; fi ;;
    role:test-designer|role:architect|role:game-designer)
      spec_frozen && ok=1 ;;
    *) ok=1 ;;
  esac
  if [ "$ok" -eq 1 ]; then
    # 先抢锁再放行 —— 这两步的顺序就是整个机制的意义
    gh issue edit "$n" -R "$REPO" --add-label agent:in-progress --remove-label agent:ready >/dev/null 2>&1 || continue
    # 复核：锁必须真的落地，否则宁可这轮不派活
    if gh issue view "$n" -R "$REPO" --json labels -q '[.labels[].name] | index("agent:in-progress")' 2>/dev/null | grep -q '[0-9]'; then
      echo "$n"
      exit 0
    fi
    echo "# lease verify failed for $n, skip" >&2
  fi
done

exit 1
