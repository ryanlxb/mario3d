"""卡片 3 的失败包复盘：该 reject 没有最小复现，无法固化，记录为丢弃。

失败包原文：
    {"verdict": "reject", "card_id": "3", "confidence": 1.0,
     "minimal_repro": "invalid-verdict:reject-without-repro", ...}

它不是一条技术线索，而是一条**流程缺陷**：verifier 以 confidence=1.0 拒收，
却没有给出可执行的复现，也没有指明违反的判据。由它推导出的任何回归测试都只能
断言"某个猜测"，无法证明原缺陷存在或已修复——那正是本仓库明令禁止的不可证伪文档。

决策见 ``docs/adr/3-3.md``（状态 withdrawn）。这里保留一条**可执行**的流程约束：
verifier 的失败包必须带非空的 ``minimal_repro`` 且不是 ``invalid-verdict*``，
否则该 reject 不得进入复盘知识库。
"""

INVALID_PREFIX = "invalid-verdict"


def _verifier_accepts(failure_package: dict) -> bool:
    """模拟复盘知识库的入库规则：缺最小复现的 reject 一律不收。"""
    verdict = failure_package.get("verdict")
    if verdict != "reject":
        return True
    repro = failure_package.get("minimal_repro")
    if not isinstance(repro, str) or not repro.strip():
        return False
    return not repro.startswith(INVALID_PREFIX)


def test_card_3_package_is_not_admitted_to_knowledge_base():
    original = {
        "verdict": "reject",
        "card_id": "3",
        "confidence": 1.0,
        "minimal_repro": "invalid-verdict:reject-without-repro",
    }
    assert not _verifier_accepts(original), (
        "卡片 3 的失败包应被拒绝入库；若这里变成 True，说明丢弃决策被悄悄反转了"
    )


def test_a_reject_with_repro_is_admitted():
    """正控：带真实最小复现的 reject 必须能入库，否则规则会误杀有效证据。"""
    good = {"verdict": "reject", "card_id": "x", "minimal_repro": "make verify exit=1"}
    assert _verifier_accepts(good)
