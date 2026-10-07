# Phase 0 历史资料与复用边界

## 文档清单与优先级
| 文件 | 定位 |
|---|---|
| `AGENTS.md` | 施工规则 |
| `PROJECT.md` | 产品最高标准 |
| `README.md` | 历史/迁移背景，仅供核对，不自动覆盖 PROJECT.md |
| `docs/BASELINE_AUDIT.md` | 历史/迁移背景，仅供核对，不自动覆盖 PROJECT.md |
| `docs/BLACKMARKET_2.0_MIGRATION_PLAN.md` | 历史/迁移背景，仅供核对，不自动覆盖 PROJECT.md |
| `docs/CALL_GRAPH.md` | 历史/迁移背景，仅供核对，不自动覆盖 PROJECT.md |
| `docs/CODEX_PHASES.md` | 阶段验收规范 |
| `docs/LEGACY_DATA_MAP.md` | 历史/迁移背景，仅供核对，不自动覆盖 PROJECT.md |
| `miniprogram/pages/index/components/home-add-tips/README.md` | 历史/迁移背景，仅供核对，不自动覆盖 PROJECT.md |

## 现有模块 A/B/C 初判
静态初判；实际复用结论须以样本数据和回归测试校正。
| 模块 | 初判 | 依据 |
|---|---|---|
| `school-query-policy.js`、`school-context-service.js` | B | 已有多校过滤与默认校兼容，仍以旧 schoolId 和 active 状态为中心 |
| `adminAction` | B | 有服务端学校范围及审计事务，但角色仍为旧三类与 glids 兼容 |
| `publishPost` | B | 服务端校验/写入较集中，作者仍绑定旧用户 ID，筹备校被拒 |
| `fbpl`、`dianzan`、`VoteOption` | B | 旧嵌套评论与 OpenID/文档 ID 耦合 |
| 派单页面与流程 | B（交互保护） | 成熟体验可保留，敏感字段读取与接单授权需专项校验 |
| 旧固定 plate 页面 | B/C 待定 | 可作板块内容/交互参考，目标为数据驱动板块 |
| `getworkmessage` 外部采集 | C 待产品确认 | 与 V1 校园内容主线关系需核实，不能仅因旧代码存在而继承 |

## 配置与历史说明观察
- `README.md` 是 2022 年旧工程说明。
- `docs/BLACKMARKET_2.0_MIGRATION_PLAN.md` 属历史迁移规划；如与 `PROJECT.md` 或本次 Phase 规范冲突，以后者为准。
- `miniprogram/pages/index/components/home-add-tips/README.md` 为局部组件说明。
- `reference/duoduo/` 在当前工作区不存在，未将其视为实现依据。
- 未找到数据库 schema/权限规则导出、线上部署清单或测试数据说明；需在后续阶段补充。

## Phase 1 前建议
先保存可回退工程基线，再取脱敏旧数据样本和云权限规则，确认 `users._id`、`_openid`、`lzid` 的真实对应关系；待用户确认后才进入身份专项。
