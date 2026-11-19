"""来自卡片 3 的失败包：reject:code

目标：把这条线索固化成断言。补完之后去掉 skip，它就成了永久检查。
线索：{"verdict": "reject", "card_id": "3", "confidence": 1.0, "minimal_repro": "invalid-verdict:reject-without-repro", "acceptance_map": [{"criterion": "verdict-cont
"""

import pytest


@pytest.mark.skip(reason="ARCHIVIST: 待把失败包固化为断言")
def test_card_3_regression():
    raise AssertionError("待实现：用上面的线索构造最小复现")
