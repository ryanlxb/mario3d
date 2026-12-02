# 归档：旧 pytest 回归脚本（2026-12-02）

这两个脚本由 2026-11-20 的失败包复盘产出，**从未接入 `make verify`**，且本机未安装 pytest。

- `test_card_2.py`：帧率无关性回归，与冻结验收 `specs/1/acceptance/a4_frame_independence.test.js` 重复。
- `test_card_3.py`：验证者失败包必须带 `minimal_repro` 的**流程元测试**，不是游戏行为测试。

按 2026-12-02 评审 **ISS-08** 归档（保留历史，不运行）。若将来要运行，先安装 pytest，
再显式把路径加入 verify 的 `TESTS` 清单。
