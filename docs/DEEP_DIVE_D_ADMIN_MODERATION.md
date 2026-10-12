# 黑市 2.0 深度盘点 Batch D：管理、主持人与内容审核

> 2026-10-08，Inspect + Document + Plan。以当前 Git 工作区为准；`PROJECT.md` 是目标，文中区分已实现、部分实现、未实现与待产品确认。没有云端规则、脱敏数据或真机结果，不能据源码推断部署已生效。本轮未修改业务、数据库、权限或云函数。

## 1. 结论

现有 `adminAction` 已有可信操作者识别、按**目标内容学校**授权、管理变更与 `admin_logs` 同事务记录，适合作为校园治理的渐进式基础；Batch 5 的混合角色修复已在 `roleForSchool/mergeRoleRecords`，不得重复列为缺陷（`cloudfunctions/adminAction/index.js:109-155`，`tests/admin-mixed-school-roles.test.js`）。当前 `school_admin/school_moderator` 只是过渡管理角色，尚无产品定义中的大/小主持人、板块范围、任期、竞选或 KPI。旧总部专用云函数与新管理入口并存，权限语义和审计不一致，是主持人开发前最应厘清的边界。

## 2. 现有权限架构和调用链

| 环节 | 当前实现与证据 | 状态/边界 |
| --- | --- | --- |
| 管理入口 | `pages/Bgd_control/Bgd_control.js:6-15`、`audit-list/audit-list.js:16-39,119-145`、`work_manager/work_manager.js:62-99,170-195`、`checkuser/checkuser.js:22-91`、`admin-governance/admin-governance.js:1-12` → `services/admin-service.js:4-43` | 已实现页面侧入口和权限提示；页面显示不能替代服务端授权。另有 `plate2`/周边页按 `app.glids` 判断旧管理员按钮（`utils/plate2-lifecycle.js:154-159`、`pages/plate-zhoubian/plate-zhoubian.js:253-263`）。 |
| 可信身份 | `adminAction/index.js:124-140,342-361`：微信上下文 OpenID → `users._openid` → `actor._id`；先查 `system.system.glids`，命中为全局 `super_admin`，否则查 `admin_roles.userId=actor._id` | 已实现服务端身份解析。**字段名 `admin_roles.userId` 当前实际是旧 `users._id`**，不是永久 `users.userId`；目标新角色不能在同字段无标记混写（`docs/CORE_ARCHITECTURE_CONTRACT.md:5-19`）。 |
| 角色与学校 | `adminAction/index.js:8-24,99-155` 定义 `super_admin/school_admin/school_moderator` 与动作白名单；多个角色记录保留，按目标学校选该校有效角色，同一角色多校仍可用 | 已实现总部全局、校园按校授权；Batch 5 已修复不同学校不同角色合并丢范围。`getContext` 返回当前选校角色和权限（`adminAction/index.js:353-363`），切校后应重新取。 |
| 授权管理 | 总部页 → `admin-service.createAdminRole/deactivateAdminRole` → `adminAction/index.js:581-600,630-649` → `admin_roles` + `admin_logs` | 已实现总部新增/停用，角色只允许校园管理员/审核员；未有学校主理人任命、到期或候选。学校 ID 仅按非空数组校验，未见查 `schools` 实际状态。 |
| 日志与幂等 | `adminAction/index.js:193-217` 以 `requestId+actorId` 查 `admin_logs`，高权限变更在事务中 `appendLog`；日志含 actor、角色、学校、对象、前后值、结果、时间 | 已实现主要动作审计与请求去重；无显式稳定请求 ID 时用毫秒时间生成，跨请求重试不一定去重；旧函数操作不自动写该日志。 |

### 三级权限现状

- **总部**：`system.glids` 旧名单或 `admin_roles` 的 `super_admin` 全局；全局封禁审批、申诉处理、管理员授权只允许 `super_admin`（`adminAction/index.js:525-566,581-649`）。旧 `system.glids` 仍被 `checknotice`、`getworkmessage`、`update_post_status`、`jubaoplus`、`delete` 使用，不能直接删。
- **学校**：`school_admin` 可校内审核、隐藏/软删/恢复、举报处理、用户限制、紧急冻结和日志；`school_moderator` 可审核、隐藏、举报处理、发起全局封禁申请（`adminAction/index.js:8-24`）。内容操作从文档取 `schoolId` 再调用 `scopeError`，不信请求学校（`adminAction/index.js:371-440`）。用户列表按请求学校过滤（`adminAction/index.js:305-336`）。
- **板块/小组**：没有角色记录里的 `boardId/groupId` 或相应 `scopeError` 判定。当前 `school_moderator` 的审核/隐藏权限覆盖整个授权学校；直接映射为“小主持人”会扩大目标权限（`adminAction/index.js:17-24,99-155`；`PROJECT.md:770-850,927-956`）。

## 3. 治理能力逐项追踪

| 能力 | 页面 → Service → 云函数 → 数据 → 日志/通知 | 服务端权限与复用判断 |
| --- | --- | --- |
| 内容审核 | `audit-list`/`work_manager` → `admin-service.adminAction('listPendingPosts'/'reviewPost')` → `adminAction/index.js:325-336,369-411` → `ss`/`tianmeizhoubian.ss_xx.checked`、`moderationStatus`；事务写 `admin_logs`。旧周边 `update_post_status/index.js:27-104` 可审核，驳回写 `users.message` + 信号。 | 新链路按目标内容校和角色服务端校验，可复用；旧链路仅 `system.glids` 全局管理员、无 `admin_logs`，需保留兼容并厘清入口。新链路未见审核结果通知。 |
| 举报处理 | 普通用户 → `post-service.reportPost` → `jubao` → `ss_xx.jubao`；管理端 `adminAction('listReports'/'resolveReport')` → `ss_xx.reportStatus` + `admin_logs`（`adminAction/index.js:414-441`）。旧工具页/`post-service.moderatePost` → `jubaoplus` 修改举报数及作者消息（`pages/tools/tools.js:438-456`，`jubaoplus/index.js:23-85`）。 | 新处理按内容校授权，可复用；旧 `jubaoplus` 为 `system.glids` 专用，无统一处理日志；自动阈值、人工处理与通知可能语义分叉。 |
| 隐藏、软删、恢复 | 管理端 → `adminAction('hidePost'/'softDeletePost'/'restorePost')` → `status/moderationStatus/deletedAt/deletedReason/restoredAt` + `admin_logs`（`adminAction/index.js:369-411`）；作者或旧总部走 `delete/index.js:43-112` 可物理删。 | 新治理按内容校授权且有审计，可复用；旧物理删除与软删并存，恢复/保留证据范围需产品明确。新治理动作未见用户通知。 |
| 置顶 | 首页 `getPublicContent` 的所谓置顶列表按浏览量排序（`docs/DEEP_DIVE_B_CONTENT_LIFECYCLE.md:21,28`；`getPublicContent/index.js` 列表路径）。 | 未找到管理端指定置顶位、置顶期限或总部优先级；属未实现，不能把现有热门前五当运营置顶。 |
| 公告 | `system` 的 `lunbotu/lunbotutool` 等配置经 `login` 白名单供首页/工具页使用（`login/index.js:103-110,183-190`，`utils/index-home.js:33-38`）。`checknotice/index.js:84-114` 是给旧管理员发微信统一消息，非校园公告发布。 | 旧配置展示可复用；总部/本校公告内容、审批、有效期和管理端不存在或未在本次查到，需新增。 |
| 广告/轮播 | 首页 `system.lunbotu` 和 `lunbotu3`（`services/home-service.js:37`）；周边发布页仍按“天津美术学院”直读轮播（`pages/post-zhoubian/post-zhoubian.js:944`）。 | 旧轮播可复用展示；独立广告对象、HQ/学校覆盖与审计未实现；固定校名影响新校配置。`PROJECT.md:1177-1194` 的广告为未来预留。 |
| 用户违规 | `checkuser` → `admin-service` → `adminAction.restrictUser/restoreRestriction/emergencyFreeze/createGlobalBanRequest` → `user_restrictions`、`moderation_requests`、`appeals` + `admin_logs`（`adminAction/index.js:444-566`）。旧 `checknotice.setUserBan` 直接改 `users.ban`（`checknotice/index.js:70-79`）。 | 新链路具按校权限、申诉、HQ 审批，可复用；旧 `users.ban` 路径仅旧总部，审计与新限制模型不一致。 |
| 学校开放/关闭 | `services/school-service.js:22-40` 读取 `schools` 的 active/preparing；`publishPost/index.js:11-23` 校验可发布。 | 未找到建校、状态切换的管理 Page/Service/云函数；云端改校状态操作流程需新增并由总部授权、审计。`preparing` 是可正常进入使用，不应当视为关闭。 |

### 旧管理路径与新架构的明确边界

`getworkmessage/index.js:32-88` 是旧总部采集/待发布内容管理：`system.glids` 校验，显式学校筛选，但可直接删 `work_queue/ss`，无 `admin_logs`；`work-service.js` 与 `post-service.getPendingPosts` 仍调用。`update_post_status` 和 `jubaoplus` 同为旧总部路径。`checknotice` 可旧总部读取单个完整 `users` 文档（`checknotice/index.js:64-68`）及设 `users.ban`，且微信统一消息跳转缺 `schoolId`（`checknotice/index.js:80-114`）。这些不是仅靠页面按钮限制；云函数有 `system.glids` 服务端校验，但**没有按学校角色授予或统一审计**，也不应直接开放给未来校园主持人。`delete` 的旧管理员例外亦仅认 `system.glids`（`delete/index.js:26-31,43-112`）。

## 4. 主理人与主持人：最小扩展方案

| 目标/状态 | 复用点及拟改位置（仅计划） | 新能力、数据与权限边界 | 依赖/兼容/验收 |
| --- | --- | --- | --- |
| 总部统一运营：部分实现 | 复用 `adminAction.readRole/scopeError`、`admin-governance`、`admin_logs`；日后扩 `admin-service` 和 HQ 页。 | 学校创建/状态、HQ 公告、团队任命、总部广告与审核策略须有服务端动作和审计；配置按作用域建契约，是否新增集合取决于具体对象。 | 先核实旧 `system.glids` 账户与云规则；不能把 HQ 设置交给校园角色。总部跨校双账号测试。 |
| 大主持人（学校主理人）：未实现产品角色 | `adminAction.roleForSchool/ROLE_PERMISSIONS` 可作为授权框架；管理中心 `Bgd_control` 可逐项加入口。 | 先定义角色与权限清单、任期、团队管理；校内内容/公告/群/板块按 `schoolId` 校验；不得改总部强制内容或全局封禁。新角色记录应以永久 `userId` 建显式 ID 版本或新集合适配，不在旧 `admin_roles.userId` 混写。 | 依赖身份 ID 契约、学校配置作用域及产品审批。旧 `school_admin` 不自动等于大主持人。测 A 校角色在 B 校所有拒绝。 |
| 小主持人：未实现 | 复用旧举报、内容候选列表、审计方法，但**不能直接复用 `school_moderator` 全校审核权**。 | 新权限应包含学校+板块/小组范围与操作白名单；推荐/高权重举报/活动任务独立于删除、封禁。对内容读出真实板块后授权，不能相信请求 `boardId`。 | 依赖板块稳定 ID、内容板块字段、主持人任务规则。测跨校、跨板块及无板块旧内容。 |
| 候选、竞选、任期轮换：未实现 | `adminAction` 的申请→总部审批模式与 `moderation_requests/admin_logs` 可借鉴，不直接挪用封禁申请字段。 | 需候选/任期/任免状态和时间、审批/投票规则、历史记录；具体集合或字段在规则确定后择最小设计。到期撤权必须在**服务端实时授权**生效，不只隐藏 UI。 | 依赖角色契约、候选资格与审批人决定；过期、撤销、重任、跨校混合角色测试。`PROJECT.md:786-850` 周期为可调整建议，不应写死。 |
| KPI/贡献：未实现 | 可复用 `admin_logs` 的治理操作、`ss.schoolId/authorId`、用户发表摘要、互动记录；旧仪表盘仅人数/待审/举报（`adminAction/index.js:227-259`）。 | 先记录可追溯、可去重的发帖/有效互动/拉新/板块建设/活动执行事件，关联永久 `userId`、学校、板块、内容与发生时间；原始事件与聚合分开，避免按按钮点击数直接考核。 | 依赖产品指标口径、有效/撤回/作弊定义、身份唯一性和增长归因；历史 `_id` 先显式适配，真实数据样本验证。不预建复杂评分引擎。 |

`PROJECT.md:770-925,1075-1175` 明确目标：总部、学校、板块三级范围，高权限操作日志；现有三角色只是技术过渡。用户身份应延续 `users.userId`，旧 `admin_roles.userId`、`admin_logs.actorId`、`user_restrictions.userId` 实际仍用 `users._id`（`adminAction/index.js:124-140,198-213,466-506`），需有标记的转换边界，不做无理由历史迁移。

## 5. AI 审核接入边界

当前普通发帖在 `post-service.runPublishTask:187-220` 并行 `checkStr/checkImg`，通过后上传图片并调用 `publishPost`；周边发帖页也直接调用这两个安全检查（`pages/post-zhoubian/post-zhoubian.js:233-260,477,679-685`）。云函数 `checkStr/index.js`、`checkImg/index.js` 调微信安全接口；`publishPost/index.js:56-100` 校验演员、学校及发帖限制并写内容，周边待审 `ss_xx.checked=false`（`:117-120`）。举报与人工复核走 §3 的 `jubao/adminAction`。`AiNews` 针对 `ssss` 新闻生成，与用户内容审核无关（`AiNews/index.js:6,35-`）。**现无结构化 AI 内容分类/风险评分/复核任务流水**。

建议未来在成功持久化内容后，以 `contentId+schoolId+内容版本` 异步派发审核任务；保留必要同步安全检查，不把模型调用串到首发关键路径（`PROJECT.md:1011-1044`）。结果记录风险类别、分数、置信度、模型/策略版本、建议动作和任务状态；相同内容版本只处理一次，编辑后另起版本。中高风险进入人工待办，管理员最终操作继续由 `adminAction` 按内容学校授权并写 `admin_logs`；AI 不直接永久封禁。同步阻断范围、异步待审期间可见性、AI 失败补偿、撤回/误判申诉和数据留存需产品先定。任务/样本集合是否新增、保留时长及供应商适配在独立设计后决定，本轮不预建。

## 6. 风险、待核实与实施顺序

| 等级 | 代码证据、触发及影响 | 建议 |
| --- | --- | --- |
| P0 开发前权限契约 | `adminAction/index.js:17-24` 的 `school_moderator` 可全校 `reviewPost/hidePost`，而目标小主持人仅指定板块轻治理。直接映射会越权。 | 先定目标角色×学校×板块×动作表；服务端判定内容真实学校/板块，权限拒绝测试。 |
| P0 开发前身份契约 | `adminAction/index.js:136,643-648` 用 `_id` 查询/写 `admin_roles.userId`。新主持人按永久 `userId` 写同字段会查不到。 | 明确新记录 ID 类型及旧适配，禁止同字段无标记混写；保留旧记录。 |
| P1 已确认语义冲突 | `adminAction/index.js:12-16,464-480` 授予 `school_admin` 的 `emergencyFreeze` 会写 `scopeSchoolId='*'`、24 小时全局冻结；目标原则全局账号处罚归总部（`PROJECT.md:927-956,957-1010`）。 | 产品确认学校紧急冻结是否允许短时跨校生效及 HQ 复核时限；确定前不把此权限自动给大主持人。 |
| P1 旧路径无统一审计 | `getworkmessage/index.js:32-88` 可删队列/帖子，`update_post_status/index.js:27-104` 可审核/物理删，`checknotice/index.js:64-79` 可直接设 ban，均仅旧 HQ 校验；未见 `admin_logs` 写入。 | 盘点实际入口与使用量，保留旧 HQ 功能，未来高权限操作逐项接审计或明确封存路径；不一次删旧函数。 |
| P1 治理结果通知不一致 | `adminAction/index.js:369-440` 写状态与日志，未见 `users.message`；旧 `update_post_status/index.js:78-104` 驳回会通知。 | 产品确认通知矩阵后，以事件形式统一，避免重复通知和遗漏；保留现有实时信号。 |
| P1 配置/学校边界 | `adminAction.createAdminRole` 只检查 `schoolIds` 非空（`:643-648`）；旧周边轮播固定天美（`post-zhoubian.js:944`）；无学校管理 API。 | HQ 建校/授权时校验真实学校与状态，确定 preparing 权限；轮播按目标校配置逐模块修。 |
| 待云端核实 | `admin_roles/admin_logs/user_restrictions/schools/system` 的实际样本、索引和安全规则不可由源码证明。 | 脱敏核实旧管理员 ID、跨校混合角色、日志查询、普通用户拒读；云端/真机双账号验证。Batch 5 修复仅本地测试，不再列作未修复。 |

顺序：**D0 云端事实与产品权限矩阵** → **D1 角色 ID/学校和板块作用域契约** → **D2 旧总部路径审计与校园管理权限收口** → **D3 大/小主持人团队、任期及候选** → **D4 事件化贡献记录和运营统计** → **D5 异步 AI 辅助审核**。每步仅动相关 Page/Service/云函数，保留旧功能；以不同学校、不同板块、旧 HQ 角色、已撤销/到期角色、审计完整性和通知回归验收。回退以模块独立提交恢复旧调用，旧数据字段与集合不删。

## 7. 需要产品负责人确认

1. 旧 `school_admin/school_moderator` 是继续作过渡角色，还是逐步转换为大/小主持人？具体可审核、隐藏、删除、看用户资料的动作矩阵是什么？
2. 小主持人管理范围按板块、标签还是小组 ID？没有板块的旧内容归谁治理？
3. 学校主理人紧急冻结能否全平台临时生效？若能，最长时限、总部复核和撤销责任是什么？
4. 候选/任期：谁提名、谁任命、试任与到期是否自动撤权、换届历史如何展示？文档中的观察与任期周期是否仅运营建议？
5. 审核/举报处理后，作者、举报人、HQ 分别收到哪些消息？旧驳回通知与新管理动作如何避免重复？
6. 总部和校园公告、轮播、广告、学校开闭由谁发布与审批；总部强制内容能否由校园编辑？
7. AI 审核同步阻断范围、异步待审可见性、人工复核时限、误判申诉和样本留存规则；KPI 的“有效互动/有效拉新”口径。
