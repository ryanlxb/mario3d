"""来自卡片 2 的失败包：reject:scope

目标：把这条线索固化成断言。补完之后去掉 skip，它就成了永久检查。
线索：make: *** [verify] Error 1
"""

import pytest


@pytest.mark.skip(reason="ARCHIVIST: 待把失败包固化为断言")
def test_card_2_regression():
    raise AssertionError("待实现：用上面的线索构造最小复现")
