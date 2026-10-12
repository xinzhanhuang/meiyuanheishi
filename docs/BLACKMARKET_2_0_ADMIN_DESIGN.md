# 黑市 2.0 管理员与主持人系统设计（H3，设计稿）

> 仅设计，未改代码、集合、权限或部署。优先级：本轮 H4 前已确认规则 → [PROJECT.md §17～20](../PROJECT.md) → [H2 对齐](BLACKMARKET_2_0_PRODUCT_ALIGNMENT.md) → [H1 技术蓝图](BLACKMARKET_2_0_TECHNICAL_BLUEPRINT.md) → 旧版实现。接口与逐动作矩阵分别见[API 设计](BLACKMARKET_2_0_ADMIN_API_DESIGN.md)、[权限矩阵](BLACKMARKET_2_0_ADMIN_PERMISSION_MATRIX.md)。旧函数目录存在不代表云端版本已部署。

## 1. 目标与确定边界

- 同一小程序内呈现普通用户、**小主持人、大主持人、总部管理员**的不同入口；服务端始终做最终授权。学校和内容治理按内容**原始** `schoolId`，不能因操作者 `homeSchoolId`、当前浏览校或分享参数改变。[PROJECT.md §17～19](../PROJECT.md)
- 小主持人可参与**本校全部板块**的轻治理：推荐优质内容、标记可疑内容、提交高优先级举报和协助活动；“重点负责板块”仅用于任务分工，**不是严格授权边界**。小主持人无封禁、冻结等高风险处罚权；旧 `school_moderator` 不自动改名或继承。大主持人负责本校内容、公告、群及团队审核/推荐，能对**本校范围**实施最长 24 小时紧急冻结，不得跨校冻结。全平台处罚及大、小主持人**最终任免**仅总部执行。旧权限不能覆盖这些已确认规则。[旧版 `adminAction` 权限表](../cloudfunctions/adminAction/index.js)、[H2 D15/16](BLACKMARKET_2_0_PRODUCT_ALIGNMENT.md)
- 新学校先招募约 5 名小主持人，经真实运营观察后产生大主持人；7～14 天观察、约 30 天试任、约 3 个月任期是可调整参考，**非硬编码阈值**。本轮进一步确认：两类主持人均每月自动考核，按各自可配置指标判断；达标自动续任一个月，首次不达标进入留任观察，观察期达标恢复正常，连续两个月不达标仍保留权限并开放职位竞选；竞选后由总部决定是否更换，无合适继任者时原主持人继续履职。P1 需实现该最小闭环；复杂竞选投票和荣誉呈现仍按 §33 的 P2 边界另批。[PROJECT.md §17.2, §33](../PROJECT.md)
- 旧版成熟的帖子、派单、评论、通知及管理功能默认保留。只在多校、明确安全漏洞、兼容或 `PROJECT.md` 新设计要求下作局部调整。[H2 继承原则](BLACKMARKET_2_0_PRODUCT_ALIGNMENT.md)

## 2. 分层与可信授权流程

```text
管理 Page（菜单/待办/确认理由）
  → admin-service（统一上下文、参数、分页、错误展示）
  → adminAction 的受控新动作（尽量复用现有函数，不按按钮新建云函数）
  → 可信微信上下文 → users._openid → users.userId + 旧 _id
  → v2 授权记录 + 目标内容/学校的真实范围 → 动作权限判定
  → 事务修改业务记录 + admin_logs 审计（必要时触发原有通知信号）
```

Page 不提交“我是主持人”、操作者 `userId` 或可信的目标学校；这些都由服务端定位或校验。需要读取受限资料的管理列表只返回该动作必需字段。对内容治理，先读 `ss/tianmeizhoubian` 的顶层 `schoolId` 与真实板块，再验证授权；对用户校内处罚，作用域来自目标事件/证据内容所属校或明确授权校，**不能**来自目标用户 `homeSchoolId`，也不能凭请求 `schoolId` 扩权。[现有 `adminAction.readActor/readRole/scopeError`](../cloudfunctions/adminAction/index.js)、[核心契约](CORE_ARCHITECTURE_CONTRACT.md)

### 身份兼容边界

新管理授权以永久 `users.userId` 为主体。旧 `admin_roles.userId`、`admin_logs.actorId`、`user_restrictions.userId` 目前实际使用 `users._id`，不得在同字段无标记混写。**建议**新授权用独立 `admin_grants_v2`；`adminAction` 在兼容期分别解析 v2 授权与旧授权：旧 `school_admin/school_moderator` 仅保留旧动作，**不自动提升为大/小主持人**；旧 `system.glids` 仅作旧总部入口兼容，新总部权限由一次受控授权建立。既有跨校混合角色修复保留，不再重做。[adminAction:109-155](../cloudfunctions/adminAction/index.js)、[Batch D §2](DEEP_DIVE_D_ADMIN_MODERATION.md)。

## 3. 主持人生命周期

| 阶段 | 状态/责任 | 最小数据与服务端规则 | P1 / P2 |
|---|---|---|---|
| 招募开放 | 总部建校后开启本校申请；preparing 也可申请 | `host_applications` 以 `userId+schoolId` 记录来源、志愿板块、材料、版本；无学校默认值 | P1 |
| 申请与撤回 | 用户本人提交/撤回；重复有效申请拒绝或幂等返回 | 可信身份，资料最小化；无须学生证作为 V1 通用门槛；保留处理历史 | P1 |
| 初审/候选 | 大主持人审核、推荐本校申请与撤职建议；新校尚无大主持人时总部代管；小主持人可推荐 | 大主持人的审核结论**不是任命或撤权**；本人不得独自处理涉及自身决定的申诉；状态流转与建议留痕 | P1 |
| 小主持人任命 | **总部**签发本校 grant | 校验学校与申请状态；重点板块仅记录分工，不限制参与本校其他板块轻治理；约 5 人是运营参考 | P1 |
| 大主持人候选/试任 | 总部根据运营表现任命试任 | 产生 `big_host` 试任授权及独立任期记录；试任只能本校，结束时服务端立即失权 | P1 |
| 月度考核/自动续任 | 大、小主持人每月分别按可配置指标计算有效发帖、真实互动、活跃度和运营贡献 | 达标自动续任一个月；首次不达标转留任观察，观察期达标恢复正常。配置带版本和生效月，任务幂等且可重算核对；不预置数值 | P1 |
| 连续不达标/职位竞选 | 连续两个月不达标时自动标记职位开放竞选，原主持人继续履职 | 最小竞选状态/候选申请可复用申请入口；不自动撤权或给候选人授权。竞选结束由 HQ 决定；无合适继任者原主持人继续履职 | P1 最小闭环；复杂投票/换届展示 P2 |
| 退出/撤权/继任 | 本人申请退出；大主持人可提撤职建议；**总部最终决定并执行任免** | 只有总部事务性撤旧 grant、授新 grant 并写审计；月度日期或竞选结束本身不撤权，旧内容作者身份不变 | P1 |

状态设计：申请 `submitted → reviewed/recommended → HQ_approved/HQ_rejected/withdrawn`；任职考核 `normal → observation → normal` 或 `observation → competition_open → HQ_decision`。试任、正式任职和月度考核状态分别记录，不能用“到期”直接取消权限。月度考核必须按**两类不同的可配置规则**从可信业务事实计算，避免只数按钮点击或重复内容；一次月度结算以 `userId+schoolId+role+month+ruleVersion` 幂等，结果及数据来源留痕。考核通过产生一个月续任记录；不达标仅改变考核状态，**授权仍有效**；HQ 决定替换或撤职时才撤销 grant。阈值、首次考核月与试任衔接属待定配置，不自行填固定值。

## 4. 数据模型草案及兼容策略

所有新集合只是**后续获批时的候选**，本轮不创建。字段以服务器写入为准；时间统一毫秒或云端时间一种格式，实施前定死。建议索引必须在真实云端查询/唯一性样本核验后决定。[G 云端核验](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md)

| 对象 | 建议字段与约束 | 写入/读取、旧数据处理 |
|---|---|---|
| `admin_grants_v2`（新授权） | `_id`, `userId`（永久）, `role: hq_admin/big_host/small_host`, `schoolId`（HQ 为 null，其余必填）, `focusBoardIds`（重点分工，**非权限范围**）, `permissionsVersion`, `status`, `startsAt`, `revokedAt?`, `sourceApplicationId`, `termId`, `grantedByUserId`, `revokedByUserId`, `reason`, `createdAt/updatedAt` | **仅总部最终授予/撤销主持人角色**。按 `userId,status,schoolId` 查，逐请求检查撤权；月度考核日期、观察或竞选开放不使授权过期。旧 `admin_roles` 不迁移、不删、不混写永久 ID；跨校混合角色按目标校判定。 |
| `host_applications`（申请） | `_id`, `applicantUserId`, `schoolId`, `desiredRole`, `boardIds`, `evidenceRefs`（受限）, `status`, `reviewedByUserId`, `decisionReason`, `submittedAt/reviewedAt`, `requestId` | 本人看自己，学校大主持人看授权校，HQ 全局；同一人同校同时仅一项有效申请，利用事务/唯一约束策略避免重复。 |
| `host_terms`（任期与月度状态） | `_id`, `grantId`, `userId`, `schoolId`, `role`, `phase: trial/regular`, `startsAt`, `currentCycleEndAt`, `reviewState: normal/observation/competition_open`, `consecutiveMisses`, `lastReviewMonth`, `status`, `appointedByUserId`, `previousTermId`, `competitionId?` | 保留任期历史。`currentCycleEndAt` 是**考核周期边界，不是自动撤权时间**；自动续任推进一月，观察/竞选期间权限仍有效；只有总部任免动作改变 grant。竞选引用可用于 P1 最小开放状态，复杂投票仍 P2。 |
| `host_contribution_events`（可信贡献事实） | `_id`, `eventKey`（幂等）, `userId`, `schoolId`, `focusBoardId?`, `eventType`, `sourceType/sourceId`, `occurredAt`, `validity`, `recordedBy` | P1 月度考核所需；事件来自真实发帖、有效互动、活动/运营及管理结果，去重、撤销/违规结果可标无效；不由客户端自报、不以点击次数充数。旧 `admin_logs/ss` 可作初始事实来源，不能仅靠 `users.wenzhang` 最近 50 条作累计指标。 |
| `host_review_rules` / `host_monthly_reviews`（考核配置/结果） | 规则：`role`, `schoolScope`, `effectiveMonth`, `version`, 可配置指标及阈值、`updatedByUserId`；结果：`userId`, `schoolId`, `role`, `month`, `ruleVersion`, 事实摘要, `passed`, 前后状态, `nextReviewAt`, `requestId` | 两角色规则不同；HQ 配置并审计，不在代码写固定数值。每月定时/重试幂等结算；结果可供本人/HQ/本校大主持人按权限查看，自动续任/观察/开放竞选均留日志。 |
| `host_competitions`（最小职位竞选状态） | `_id`, `schoolId`, `role`, `incumbentUserId`, `triggerReviewIds`, `status: open/closed/HQ_decided`, 候选申请引用, `openedAt/closedAt`, `decisionByUserId?` | 连续两个月不达标时开放职位与候选申请，原主持人继续履职；**只有 HQ 决定更换时**变更授权。复杂拉票/计票/P2 换届表现不在 P1 先实现。 |
| `user_restrictions`（复用） | **旧字段** `userId=users._id` 供现有写链查询；新增候选 `subjectUserId=users.userId`, `idVersion=2`, `scopeSchoolId`, `type`, `startsAt`, `expiresAt≤24h`（校内紧急冻结）, `active`, `createdByUserId`, `evidencePostId`, `reason` | 一条记录同时有永久主体与显式旧适配 ID，不复制限制。校内冻结 `scopeSchoolId=证据内容学校`，**绝不为 `*`**；按该校阻断发帖、评论/回复、点赞/收藏、投票、接单、编辑/删除及其他社区互动（含举报/马住等）；登录、浏览、处罚通知、申诉和必要账号安全可用；他校不受影响。旧全局记录保留可读，新大主持人不得写。 |
| `moderation_requests` / `appeals`（复用） | 现有旧 ID 字段保留；新记录可加 `subjectUserId`, `idVersion`, `schoolId`, `decisionScope`, `status`, `reason/evidenceRefs` | 校内申诉和上报 HQ 复用现有闭环；跨校/全局处罚由总部审批。敏感证据不进入公开 `schools/users` 文档。 |
| `moderation_tasks`（候选） | `targetType/targetId`, `schoolId`, `boardId?`, `source: report/AI/system`, `riskLevel`, `status`, `assignedToUserId?`, `dueAt`, `version`, `requestId` | 统一待办时才新增；P1 可先聚合已有 `ss` 待审、举报和申请，不先迁旧评论/举报模型；AI 风险不能自动高风险删除。 |
| `admin_logs`（复用审计） | 保留旧 `actorId=users._id`；新动作增加 `actorUserId`, `actorIdType`, `role`, `scopeSchoolId`, `focusBoardId?`, `action`, `target`, `before/after`（脱敏）, `requestId`, `createdAt`, `result` | 事务内写且不可由客户端改；旧日志不回填。总部最终任免、考核结算/自动续任/开放竞选、冻结/解除、处罚通知和申诉复核均留痕；相同事件/请求幂等。 |
| `schools`/公告/板块/群配置 | `schools.id/status` 保留；校级配置候选明确 `schoolId`, `ownerScope: hq/school`, `version`, `updatedByUserId` | 具体集合随相应运营功能批准；HQ 强制对象学校不可改，`preparing` 是有效学校。旧 `system/lunbotu3` 保持可读，不批量迁移。 |

`users.homeSchoolId` 只描述用户身份校；管理任命按授权记录中的 `schoolId`，并不因用户主动切浏览校改变。校内治理依据**内容的原始学校**，A 校身份用户在 B 校发帖由 B 校大主持人治理；本人收藏、主身份和跨校帖子不随授权撤销改变。[PROJECT.md §19](../PROJECT.md)

## 5. 校园管理中心及待办

| 角色 | 入口/菜单（同一小程序） | 待办和数据边界 |
|---|---|---|
| 小主持人 | “校园管理”轻量首页：我的月度考核/贡献、全校内容推荐与可疑标记、高优先级举报、重点负责板块任务、活动协作、本人任期 | 可参与本校**全部板块**的轻治理，重点板块仅排序/分工；不见无关电话或派单私密字段，没有封禁、冻结、永久删除或总部配置入口。 |
| 大主持人 | 本校概览、待审内容/举报、本校板块/标签、公告、校园群、活动、主持人申请审核与任免建议、本校配置/数据、月度考核、校内限制与申诉 | 目标内容校必须等于授权校；无授予/撤销角色按钮；紧急冻结要求证据、理由、期限≤24h；本校处罚申诉原则上处理，但原处罚执行人不能独自裁决。 |
| 总部管理员 | 学校创建/状态、全平台内容与审核、跨校举报/申诉、主持人授权、全局公告/强制板块、AI 配置、样本、平台数据、审计 | 可按校筛选但总部角色不由切校改变；全平台处罚只有 HQ 执行；全局配置与跨校审批写日志。广告为未来能力。 |

管理入口可复用 `Bgd_control/checkuser/audit-list/admin-governance` 与 `admin-service` 的加载和交互骨架；新增菜单逐项接新权限，隐藏按钮不能替代云端验证。统一待办先聚合现有待审/举报/申请/申诉，不要求一开始迁移所有旧业务队列。[现有管理页](../miniprogram/pages/Bgd_control/Bgd_control.js)、[PROJECT.md §18](../PROJECT.md)

## 6. 旧模块复用与必须调整的边界

**可复用**：`adminAction` 的微信上下文定位、学校范围/事务审计/请求去重、跨校混合角色修复；`admin-service` 调用门面；管理页基本列表、审核/举报、申诉入口；`ss/tianmeizhoubian` 原校字段与 `users` 旧关联；通知信号卡片机制。[Batch D](DEEP_DIVE_D_ADMIN_MODERATION.md)

**必须按最小范围调整**：新角色不能直接复用 `school_moderator` 的全校审核/隐藏；旧 `admin_roles.userId` 不接收永久 ID 新值；旧 `school_admin.emergencyFreeze` 写 `scopeSchoolId='*'`，新大主持人不得调用此分支，需校内冻结新动作及各业务云函数按目标校执行；旧 `system.glids`/`checknotice` 等总部路径要标明兼容与审计差距，不直接开放给主持人。[adminAction:9-19,462-498](../cloudfunctions/adminAction/index.js)、[checknotice](../cloudfunctions/checknotice/index.js)。

## 7. P1 最小可交付与验收

建议按 [H4 任务拆解](BLACKMARKET_2_0_H4_DEVELOPMENT_TASKS.md) 的依赖顺序分批：先核云端事实及旧功能回归，再建永久 ID 授权与 HQ 最终任免，接申请/推荐和全校轻治理，之后接校内冻结的**全写入口**服务端约束与通知申诉，最后做月度自动考核、续任、观察、开放竞选和 HQ 决定。各批独立测试/提交/回退，不删除旧 `admin_roles`、`admin_logs` 或帖子。

最低验收：A 校大主持人+B 校小主持人混合授权，A 校内容由 A 治；B 校小主持人可参与 B 校**全部板块**轻治理但不能冻结，重点板块不构成拒绝边界；跨校、伪造 userId/schoolId、撤销授权均拒绝；A 校冻结使用户仅能在 A 校浏览/看处罚通知/申诉/必要账号安全，B 校可正常互动，24 小时后恢复；处罚通知、分权申诉与日志均生效；月度考核所有状态分支和 HQ 最终任免均测试；preparing 校可用，旧用户功能和通知不退化。线上规则与部署版本须真实核验。[权限矩阵](BLACKMARKET_2_0_ADMIN_PERMISSION_MATRIX.md)

## 8. 尚需产品细则（不重问已确认规则）

1. 两类主持人月度考核的**可配置阈值、指标权重、有效数据判定和首次考核月**；本设计不填数值。
2. “职位竞选”P1 最小流程的报名资格、开放时长与总部决定时点；复杂投票/换届表现可后置 P2。
3. 大主持人执行的本校处罚遇到本人申诉时，除原执行人外是否需要第二名大主持人，还是直接交总部；负责人已确认**无合适审核人必须上交总部**，只待实际人员分配规则。
