# 验收资产（只读）

这个目录里的东西**只能由人（或 splitter 在冻结前）修改**。实现方改它 = 作弊，钩子会拦截。

## 约定

- 文件名即判据：`export_csv.spec.ts` 对应 spec 里的 A1。
- 一个文件只测一条验收，失败时能一眼看出是哪条。
- 必须能在 `make verify CARD=<id>` 里被自动发现。
- 不允许 `skip`、`only`、`todo`。

## 锁定

冻结时生成清单：

```bash
find specs/<id>/acceptance -type f ! -name MANIFEST.sha256 -exec shasum -a 256 {} \; \
  | sort -k2 > specs/<id>/acceptance/MANIFEST.sha256
```

校验：

```bash
cd specs/<id>/acceptance && shasum -a 256 -c MANIFEST.sha256
```

CI 里这一步失败 → 卡直接作废并告警，不进入评审。

## 验收写不出来怎么办

说明需求还没想清楚。回到 spec 的"验收草案"补，不要在实现之后再补验收——那时候写的验收是在描述已经做出来的东西，不是在定义正确。
