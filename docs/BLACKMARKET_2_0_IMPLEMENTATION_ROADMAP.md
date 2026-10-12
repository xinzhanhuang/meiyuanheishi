# 黑市 2.0 二开实施路线草案（Batch H1）

**性质**：这是依据技术依赖提出的**建议顺序**，不等于产品负责人批准顺序，也不授权任何开发或部署。当前仍处 Inspect + Synthesize + Document + Plan。产品范围以 [PROJECT](../PROJECT.md) 为准，产品细则见[决策清单](BLACKMARKET_2_0_PRODUCT_DECISIONS.md)，技术落点见[实施矩阵](BLACKMARKET_2_0_TECHNICAL_BLUEPRINT.md)。每一批须单独批准、实施、测试、提交及明确回退；不得把多个高耦合链路同批重写。[二开指南](SECONDARY_DEVELOPMENT_GUIDE.md)。

## 1. 已知风险按事实状态与时机归类

| 优先级/事实状态 | 独立任务草案与修改边界 | 验收门槛/依赖 |
|---|---|---|
| P0-0 **云端待核实** | 只读取并记录两环境实际函数版本、集合规则/索引、触发器、脱敏样本和真机网络基线；重点 `users/ss/tianmeizhoubian/user_notification_signals` 的跨账号读取与客户端写入。**不擅改规则** | A/B 账号允许/拒绝矩阵、函数版本与 Git 提交可对应；不能把未知权限写成已泄漏 [G§7-8](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md) |
| P0-1 **已确认源码** | 只在 `publishPost` 的普通帖/派单/周边写入入口建立表单字段白名单、内部状态服务端初始化；保留 `ss` 与旧字段。同步安全检查的服务端底线以产品 D19 为准，不顺带引入 AI | 伪造 `ss_xx` 点赞/收藏/评论/举报/接单/审核字段不生效；正常图/GIF/投票、跨校发布、草稿、`users.wenzhang` 同步；A/B/preparing [B§6-7](DEEP_DIVE_B_CONTENT_LIFECYCLE.md)、[G§5](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md) |
| P0-2 **已确认源码** | 只在 `fbpl/fbzbpj` 以服务端真实评论树定位父评论与通知目标，评论者资料来自可信用户；父项缺失不发送；不改卡片/信号/UI | 普通评论、回复、马住、周边评价正常；伪造 `bhfid`/删父评论/跨校/并发零命中无误通知；实时卡片角标不退化 [C§6](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| P0-3 **已确认源码** | 只在 `ordernotice` 和必要的 `delete.toggleOrder` 校验真实派单、内容学校、作者/当前接单人、两态、可信联系资料；D08/09 先确认；不重做派单 UI | 普通帖伪派单/伪用户/伪学校拒绝；双人竞单只有一人成功；重开后旧接单人重新请求无私密字段；旧派单正常 [B§3,6-7](DEEP_DIVE_B_CONTENT_LIFECYCLE.md) |
| P0-4 **待核实后处理** | 如线上集合规则允许绕过 `getPublicContent` 直读受限字段，或信号跨人读取/客户端写入，提交最小规则/访问路径修复方案并单独批准；不为速度开放完整 `users` 或派单私密字段 | 两账号权限与旧公开列表/详情/周边/实时通知同时通过；先有线上规则证据 [G§5,7](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md) |
| P1 **相应功能前** | 学校键/运营配置、编辑学校锁定、搜索日志浏览校、旧投票重复路径、角色 ID 类型/学校权限（重点板块仅分工）、旧 `system.glids` 入口、索引与性能基线 | 逐模块 A/B/preparing、旧数据、拒绝/允许、真机请求数和冷热首屏；不能从本地提交宣称云端已更新 [A§8](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md)、[D§6](DEEP_DIVE_D_ADMIN_MODERATION.md)、[G§8](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md) |
| P2 **随功能逐步** | 浏览量防刷、旧新闻/抓取任务去留、历史命名与长期身份适配、缓存与索引优化 | 有真实数据/产品决定再做；不为代码整齐迁移旧集合或破坏已验证体验 [G§8](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md) |

`adminAction` 混合校角色修复和 `getPublicContent` 置顶字段投影属于**本地已修、云端部署待核实**，不是再修一次源码的 P0。先比对部署版本，再做角色允许/拒绝矩阵和置顶结果/耗时基线。[D§1](DEEP_DIVE_D_ADMIN_MODERATION.md)、[G§1,7](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md)。

## 2. 技术建议阶段（每行均需独立批准）

| 批次/技术建议顺序 | 输入与最小范围 | 交付物 | 验收及回退 |
|---|---|---|---|
| T0 云端事实与可回退基线 | 当前 Git、两环境只读权限、测试账号；仅核实版本、规则、索引、脱敏样本、功能/性能基线，不改线上配置 | 云端事实表、风险转“确认/排除”、部署包和规则备份方案 | A/B/preparing 浏览、权限矩阵、通知真机、冷/热首屏记录；无修改故无需代码回退 [G§7-9](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md) |
| T1a 发布 P0 | T0 + D19 同步底线；仅 `publishPost` 与必要测试 | 字段契约、白名单、安全测试、独立 commit | 旧发布全类型和新恶意输入；回退本函数版本，保留原字段/数据，不降级已写新数据 [B§7](DEEP_DIVE_B_CONTENT_LIFECYCLE.md) |
| T1b 评论通知 P0 | T0；仅 `fbpl/fbzbpj` 与必要测试 | 父评论/身份服务端校验，独立 commit | 双账号回复/马住/周边/实时卡片、陈旧父项和通知去重；回退两函数并复核通知数据 [C§6](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| T1c 派单 P0 | T0 + D08/09；仅 `ordernotice`, `delete.toggleOrder` 必要路径与测试 | 两态及联系权限校验，独立 commit | 正常接单/重开、并发、跨校、访客/旧接单人读取；回退函数版本并检查受影响派单记录 [B§7](DEEP_DIVE_B_CONTENT_LIFECYCLE.md) |
| T1d 规则缺口（条件批次） | T0 证明确有缺口；先为受限集合/信号设计可验证最小规则，不改其他模块 | 单独批准的规则变更与客户端兼容清单 | 双账号拒绝与正常浏览、周边、通知 watch 同时通过；保存旧规则，可按审核通过的旧版本恢复 [G§5,9](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md) |
| T2 多校与旧体验稳定 | T1 + D03/05/14，真实 `schools/lunbotu3` 样本；按学校目录、配置、搜索归属、周边固定天美路径分小批 | 新校操作清单、学校键统一边界、缺素材降级、跨校查询/缓存回归 | A/B/preparing 首次注册、切校、分享、发布、搜索、周边；逐 Service/函数或配置批次回退 [A§8](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md)、[F§6](DEEP_DIVE_F_OPERATIONS_AND_CONFIG.md) |
| T3 核心内容与互动逐项升级 | T1/T2 + D10/11/12/13/18；分别实施帖子编辑/删除、派单细则、板块标签、搜索、互动唯一性、通知事件；一次只改一个链路 | 每模块字段/权限/旧数据契约与独立提交 | 列表/详情/编辑、`users.wenzhang`、旧 `ss_xx`、点赞/收藏/投票、分页/性能、通知；模块版本回退，不重写 `ss` [B§7](DEEP_DIVE_B_CONTENT_LIFECYCLE.md)、[C§5](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| T4 治理权限和学校运营 | T0/T1 + H3 已确认规则；先旧功能回归和角色 ID/校级授权，再 HQ 任免、学校轻治理、校内冻结全写入口、处罚申诉，最后分批做两类主持人月度自动考核与最小职位竞选 | 授权和日志、校园管理最小入口；达标续任、观察保权、连续失标开放竞选、HQ 决定继任；复杂投票/换届呈现 P2 | HQ/学校允许与拒绝、A 管 B 拒、旧角色不自动映射；冻结最长 24 小时且只限本校，所有社区写入口服务端拦截；自动续任仅延长原任，不授予他人；按功能版本回退，旧角色记录不删除 [H3 设计](BLACKMARKET_2_0_ADMIN_DESIGN.md) |
| T5 AI 辅助审核与增长基础 | T1/T4 + D19；先异步风险记录/人工待办，后样本/增长归因；不串到发布热路径 | 结构化风险结果、人工处理审计、失败补偿；指标口径文档 | 正常发布延迟不明显退化、任务幂等、误判申诉、数据可追溯；可停异步任务回退，原内容与同步底线保留 [D§5](DEEP_DIVE_D_ADMIN_MODERATION.md) |
| T6 后续扩展（V1 非上线目标） | T2/T3/T4 + D06/07/22；大学圈只在产品批准后开发正式 Feed；服务号按绑定与事件资格独立立项 | 单帖多流、跨端通知模块的独立方案和交付 | 原 `schoolId`/同一互动、服务号绑定/退订/失败重试；独立功能开关回退，不复制内容 [E§4](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md)、[C§5](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |

上述 T 顺序是**技术建议**，负责人可按产品价值重排非依赖批次。硬前置是 T0 事实核验、对应 P0 安全/正确性修复以及会改变数据契约的产品决策。T3～T5 内部仍需按模块切更小提交，不能凭此表一次授权全部实施。

## 3. 共同验收与回滚规范

每批先保存上一个可用函数包、配置/权限规则和数据库备份点；部署记录环境、版本、提交、时间。自动化做语法、正常/恶意请求、旧/新字段样本、A/B/preparing 校、作者/访客/当前接单人/旧接单人及角色权限；真机记录首屏、翻页、详情、搜索、实时通知前后台、请求次数/响应字节。没有真机或云端条件时写“待测”，不得填估计性能。回滚优先恢复上版小程序/云函数/规则，先评估新数据兼容，禁止 `git reset --hard` 整体回退或擅改线上权限。[二开指南](SECONDARY_DEVELOPMENT_GUIDE.md)、[G§9](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md)。

## 4. 建议首个获批开发范围

先单独批准 **T0 只读云端事实核验**，得到真正的权限、索引和部署版本。其后按负责人确认的 D19 审核底线，优先批准 **T1a 发布字段白名单** 这一条独立代码批次；T1b/T1c 分别另批。这样先解决已确认的写入信任问题，同时维持旧首页、派单、通知和同 `ss` 结构。当前 H1 文档本身不实施任何 T 阶段。
