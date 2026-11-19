# 项目约定（给 agent）

<!-- 由 agent-sdlc/templates/product-repo 复制而来。改这里之前先想清楚：这是所有 agent 的常驻上下文，越长越贵。 -->

## 这个项目是什么

<!-- 一句话。不要写历史。 -->

## 命令

| 用途 | 命令 |
|---|---|
| 构建 | `make build` |
| 单测 | `make test` |
| 验收（按卡） | `make verify CARD=<id>` |
| 静态检查 | `make lint` |

`make verify` 必须：把 `exit=<code>` 写到 `VERIFY.log` 首行，退出码原样返回。

## 铁律

1. `specs/**/acceptance/**` 只读。改它等于作弊。
2. 不要改 `.github/**`、`.claude/**`、本文件。
3. 不要 `git push`、不要合并 PR。留 diff 即可。
4. 完成后必须留下 `VERIFY.log`。

## 结构

```
specs/<id>/spec.md      需求（人 + BA 维护）
specs/<id>/tasks.md     子卡拆解（splitter 维护）
specs/<id>/acceptance/  可执行验收（只读）
docs/adr/               决策记录
src/                    业务代码
```

## 风格

<!-- 只写 agent 容易犯错的那些。不要写成 lint 规则的复述。 -->
- 错误处理：不要吞异常，不要 `except: pass`
- 依赖：新增第三方库需要在 `report.json` 里说明理由
