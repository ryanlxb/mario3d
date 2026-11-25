# A5 验收入口（不是 `.test.js`，原因见下）

判据：`make verify` 退出码 0，既有单元与冻结验收不回归。

## 为什么没有 `a5_*.test.js`

A5 就是“验收入口本身”。若把它写成会被 `scripts/verify.sh` 自动发现的
`.test.js`，promote 后 `make verify` 会在这个测试里再次调用 `make verify`
（`specs/*/acceptance/*.test.js` 包含它自己），造成递归，而不是回归。

因此 A5 由 **G3 闸门**直接执行，不在验收目录里再包一层：

```bash
make verify CARD=44                     # VERIFY.log 首行必须是 exit=0
cd specs/44/acceptance && shasum -a 256 -c MANIFEST.sha256
```

`make verify` 已经会跑：

- `node --test tests/unit/*.test.js`（既有单元）
- `node --test specs/*/acceptance/*.test.js`（既有冻结验收 + 本卡 A1–A4）

所以“既有单元与冻结验收不回归”由同一个 gate 覆盖。验收 bot 独立重跑，不采信
worker 自报。

## 判定

| 观察量 | 通过条件 |
|---|---|
| `VERIFY.log` 首行 | `exit=0` |
| 本卡 `MANIFEST.sha256` 校验 | 全部 OK |

任一条不满足 → A5 失败，卡打回。
