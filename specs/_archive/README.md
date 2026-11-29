# 归档目录

这里的 Spec 与其验收资产已被退役，保留下来只为追溯历史。归档内容**一字未改**，
只是从 `specs/<id>/` 移动到了 `specs/_archive/<id>/`。

## 已归档

| 目录 | 原卡 | 退役原因 | 退役日期 |
|---|---|---|---|
| `44/` | #44 跳跃拖尾残影状态机 | 卡 #58 整体删除跳跃残影代码，取代 #44 | 2026-11-29 |
| `49/` | #49 残影视图（draw call 预算） | 卡 #58 整体删除跳跃残影代码，取代 #49 | 2026-11-29 |

退役决定由 owner 于 2026-11-29 做出（卡 #58）。这两张卡的验收断言的就是残影本身，
残影代码删除后必然全红，因此整体归档而不是改写 assertions。

`scripts/verify.sh` 的 glob 是 `specs/*/acceptance/*.test.js`，只匹配
`specs/<id>/acceptance/`；归档后路径多了一层（`specs/_archive/<id>/acceptance/`），
不会被验收默认清单命中。

## 如何取回

取回某一卡的完整历史（保留文件内容）：

```sh
git mv specs/_archive/44 specs/44
git mv specs/_archive/49 specs/49
```

若只想查看某个文件：

```sh
git show c758bfb:specs/44/spec.md        # #58 动手前的最后一版
```

取回后如需重新冻结，请按验收资产的原始流程重新生成 `MANIFEST.sha256`。
