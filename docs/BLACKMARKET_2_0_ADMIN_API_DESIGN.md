# 黑市 2.0 管理接口设计（H3，设计稿）

> 接口契约建议，不是现有可调用 API。以[主设计](BLACKMARKET_2_0_ADMIN_DESIGN.md)、[权限矩阵](BLACKMARKET_2_0_ADMIN_PERMISSION_MATRIX.md)及 [PROJECT.md §17～20](../PROJECT.md) 为准。本轮不新增云函数或集合。目标是优先扩展现有 [`adminAction`](../cloudfunctions/adminAction/index.js) 和 [`admin-service`](../miniprogram/services/admin-service.js)，不为每个按钮创建函数；若后续单函数过大再按独立高风险域拆分，须证明必要性。

## 1. 统一请求、响应与鉴权流水线

建议保持当前 `adminAction({ action, ... })` 兼容协议；新动作前缀 `v2.*`，不覆盖旧 action 语义。客户端只提供目标 ID、表单字段、可选学校筛选、幂等 `requestId`；**不提供可信操作者 ID/角色**。返回 `{success, code, message, data, requestId}`，列表用游标/limit（上限由服务端定），受限资料白名单投影；拒绝类统一 `UNAUTHENTICATED / ROLE_REVOKED / PERMISSION_DENIED / SCHOOL_SCOPE_DENIED / TARGET_MISMATCH / INVALID_TRANSITION / CONFLICT`。重点板块不是权限边界；月度观察/竞选开放不构成 `ROLE_EXPIRED`。外部响应不带 `_openid`、手机号、完整派单联系或无关申请材料。[adminAction:124-155,193-216](../cloudfunctions/adminAction/index.js)

每个新动作固定执行：① `getWXContext().OPENID` 找 `users`，取得永久 `userId` 与旧 `_id`；② 读 `admin_grants_v2` 的有效角色和学校，旧角色仅用于显式兼容动作；③ 读目标实体，取得**服务端** `schoolId/author`，板块仅作小主持人任务分工；④ 验证 `role+permission+schoolId+撤权状态`，HQ 专属动作还验证 HQ grant；⑤ 校验字段白名单、状态版本、理由/证据；⑥ 事务写目标和 `admin_logs`（涉及消息信号的非关键失败不回滚已成功业务，须记录并补偿）；⑦ 返回最小结果。不同校混合授权逐目标选角色，不合并最高权限；`currentSchoolId` 只作 UI 筛选。[adminAction:109-155](../cloudfunctions/adminAction/index.js)、[核心契约](CORE_ARCHITECTURE_CONTRACT.md)

## 2. 读接口（建议复用 `adminAction`，均分页）

| action / 状态 | 输入 | 授权与服务端读取 | 返回/审计 |
|---|---|---|---|
| `getContext`（复用但扩 v2） | 可选 `schoolId` | 当前用户本人；查有效 grant，返回该校角色和菜单权限；旧上下文仍服务旧页面 | `roles/scopes/permissions/termEndsAt`；不返回他人授权或敏感用户字段；切校后刷新 |
| `v2.listSchoolsForAdmin`（新增动作） | `cursor,limit` | HQ 全部；大/小主持人仅授权校；读 `schools` | 校 ID、名、状态和本人权限摘要 |
| `listPendingPosts/listReports`（扩展） | `schoolId,focusBoardId?,cursor,limit` | HQ 或大主持人本校；小主持人可看本校全部板块轻治理摘要，重点板块仅排序；内容原校过滤 | 列表白名单；保留旧调用返回兼容，管理新页用 v2 投影 |
| `v2.listModerationTasks`（条件新增） | `schoolId,kind,status,cursor,limit` | 按校/任务类型/分配人；重点板块不拒绝小主持人参与本校其他板块；先聚合现有待审、举报、申请、申诉 | 任务摘要、数量；不逐任务额外查用户形成 N+1 |
| `v2.listHostApplications`（新增） | `schoolId,status,cursor,limit` | HQ 全部；大主持人本校；用户另有 `v2.getMyApplications` | 脱敏申请摘要；材料详情需独立授权读取 |
| `v2.getMyApplications`（新增） | `cursor,limit` | 本人 `userId` | 本人申请/结果、任期状态 |
| `v2.listHostTerms`（新增） | `schoolId,userId?,cursor,limit` | HQ 全部；大主持人本校团队；小主持人仅本人 | 任期历史摘要，不暴露他校人事详情 |
| `v2.getSchoolStats`（新增或扩 dashboard） | `schoolId,range` | HQ/大主持人本校；小主持人仅本人贡献视图 | 可核指标和来源时间；不按卡片逐次查 DB |
| `listLogs`（扩展） | `schoolId?,actorUserId?,cursor,limit` | HQ 全部；大主持人本校必要日志；小主持人仅本人回执（建议） | 旧 `actorId` 与新 `actorUserId` 分开解释；前后值脱敏，不返回隐私快照 |
| `v2.getMyRestrictions` / 现有 `getMyRestrictions` | 无或 `cursor` | 本人，即使被冻结仍可查 | 类型、范围、期限、原因及申诉入口 |

## 3. 写接口：动作、影响、审计

表中“新增”指 **`adminAction` 新 action 或必要现有动作扩展**，不是立即新增云函数。高权限写入原则上同一事务写 `admin_logs`；通知经现有站内消息/信号机制按产品事件矩阵投递，不能把客户端传的接收者当事实。

| action / 复用性 | 最小输入与可写字段 | 服务端权限/校验 | 数据修改、日志和通知 |
|---|---|---|---|
| `v2.createSchool`, `v2.changeSchoolStatus`（新增） | 稳定 `schoolId`、学校公开资料或 `status`, `reason`, `requestId`, `expectedVersion` | 仅 HQ；合法状态/必备项；不得以缺校默认天美 | `schools`，校配置摘要；日志 before/after；preparing 仍可正常使用 |
| `v2.updateSchoolConfig`（新增） | `schoolId`, 公开字段白名单, `expectedVersion`, `reason`, `requestId` | HQ 或大主持人本校；HQ 强制字段校级不可写 | 对应配置对象；审计；旧 `system/lunbotu3` 保持兼容读取 |
| `v2.submitHostApplication` / `v2.withdrawHostApplication`（新增） | 本校 ID、志愿板块/材料引用；撤回时申请 ID；`requestId` | 申请人来自微信上下文；校存在且 `active/preparing`；本人撤回，重复有效申请拒绝 | `host_applications`；处理历史/通知；不授予角色 |
| `v2.reviewHostApplication`（新增） | 申请 ID、推荐/不推荐、理由、版本、`requestId` | 大主持人仅本校审核并提出建议；HQ 可复核；大主持人不能借该动作授予身份 | 更新审核建议并审计；仅总部最终任免 |
| `v2.proposeHostRemoval`（新增） | 主持人 grant ID、理由、证据、`requestId` | 大主持人仅针对本校主持人提出撤职建议，不能变更授权 | 建议及 HQ 待办留痕，原主持人权限保持 |
| `v2.appointHost`（新增） | 申请 ID/目标永久 `userId`, `role`, `schoolId`, 可选 `focusBoardIds`, `phase`, `startsAt`, 理由, `requestId` | **仅 HQ** 最终任命大、小主持人；校/申请状态核验；重点板块只分工 | `admin_grants_v2` + `host_terms` 同事务，`admin_logs`，通知本人；旧 `admin_roles` 不写新 ID |
| `v2.revokeHost` / `v2.replaceHost`（新增） | grant/term ID、撤销/继任理由、`expectedVersion`, `requestId` | **仅 HQ**；大主持人只能提建议；更换者需可信审核，不能因候选/考核自动授予新角色 | HQ 事务性撤旧/授新及通知、审计；无合适继任者不撤旧，授权下一请求按 HQ 决定生效 |
| `v2.configureMonthlyReview`（新增） | `role`, 可选学校适用范围、规则版本、`effectiveMonth`, 指标/阈值配置、理由、`requestId` | 仅 HQ；规则数值必须由负责人批准后录入，不能让客户端或定时任务擅自定阈值 | 版本化考核规则与审计；两类主持人不同规则，旧月结果保留 |
| `v2.runMonthlyReview`（定时受信入口） | `month`, `ruleVersion`, `runId` | **仅可信定时触发/受控 HQ 操作**，不向普通小程序端开放；按永久 `userId+schoolId+role` 结算 | 读去重贡献事实，写 `host_monthly_reviews/host_terms/admin_logs`；达标续任一月、首次失败观察、观察达标恢复、连续两月失败开放竞选，始终保留原 grant；失败重试幂等 |
| `v2.listCompetitions` / `v2.applyForCompetition`（新增最小竞选入口） | 校/职位/申请材料、`requestId` | 两次未达标后才开放，候选人本人申请；大主持人可推荐；HQ 决定关闭/换人 | `host_competitions`/候选申请，通知与审计；不实现未经确认的投票/排名 |
| `v2.decideCompetition`（新增） | 竞选 ID、`keep_incumbent/replace`, 继任候选 ID（若更换）、理由、`requestId` | **仅 HQ**；不能由自动考核或大主持人直接执行 | 无合适继任者时保留原授权并记录结论；更换时事务性授权变化；全部留痕 |
| `reviewPost` / `hidePost` / `softDeletePost` / `restorePost`（复用并加 v2 授权） | `postId`, decision/reason, `expectedVersion`, `requestId` | 服务端读原内容校/板块、状态；HQ/大主持人；小主持人只可推荐，不调用最终治理；HQ 强制内容校级拒绝 | `ss/tianmeizhoubian` 现有字段及 `admin_logs`；按事件矩阵通知作者；不改变作者旧物理删除入口 |
| `resolveReport`（复用并加 v2 授权） | 举报目标 ID、`keep/hide/escalate`、理由、版本、`requestId` | HQ/大主持人本校；小主持人高权重举报是**提交**不是处理；同一举报不可重复决定 | 原举报/内容状态、日志；必要时创建 HQ 上报，通知按事件矩阵 |
| `v2.recommendContent` / `v2.markSuspicious` / `v2.priorityReport` / `v2.submitActivityTask`（新增轻动作） | 本校内容 ID、建议/证据、理由、`requestId` | 小主持人可对**本校全部板块**操作，重点板块仅任务分工；大/HQ 也可；不直接封禁、冻结或最终删除 | 推荐/可疑标记/高优先级举报/任务回执与日志；采纳由上级另动作审计 |
| `v2.updateSchoolBoard` / `v2.updateSchoolAnnouncement` / `v2.updateSchoolGroup`（新增） | 校 ID、目标 ID、公开字段白名单、版本、理由、`requestId` | HQ 或大主持人本校；总部强制板块/公告校级不可编辑；群链接合规校验 | 校级配置/公告对象、日志；是否群发消息按产品事件矩阵，旧配置继续读 |
| `restrictUser` / `restoreRestriction`（复用并限制 v2 scope） | 目标永久 `userId` 或内容证据 ID、`post/comment/both`, 本校 ID, 期限, 理由, `requestId` | HQ 或大主持人本校；服务端按证据校/授权校；新主持人不能传 `scopeSchoolId='*'`；小主持人拒绝 | `user_restrictions` 单条兼容记录（永久+旧 ID）/日志；解除仅本校对应记录，旧 HQ 全局记录校级拒绝 |
| `v2.schoolEmergencyFreeze`（**新增动作，不能复用旧语义**） | `targetUserId`（永久）、证据内容 ID、理由、`durationMs≤24h`, `requestId` | HQ 或**证据内容学校的大主持人**；小主持人拒绝；证据作者及校从 DB 取；目标学校不得是 `*` | `user_restrictions` 写本校 `scopeSchoolId`、期限，事务审计；自动站内处罚通知含原因/范围/期限；目标校发帖、评论/回复、点赞/收藏/马住、投票、接单、编辑/删除、举报等社区写入均服务端拒绝；登录、浏览、看通知、申诉、必要账号安全可用，他校正常 |
| `createGlobalBanRequest`（复用上报） | 证据 ID、原因、`requestId` | 大主持人本校；小主持人可走高权重举报/上报（最终形式待定）；申请不生效 | `moderation_requests`、日志、HQ 待办 |
| `approveGlobalBan/rejectGlobalBan`（复用 HQ） | 申请 ID、决定/理由、版本、`requestId` | 仅 HQ 有效 grant；全平台处罚由 HQ 决定 | `user_restrictions.scopeSchoolId='*'` 或驳回；日志+申诉入口；学校级不可批准 |
| `createAppeal/processAppeal`（复用申诉提交；校级处理须扩展） | 本人限制 ID/理由/证据；处理决定/理由、`requestId` | 当前 `processAppeal` **仅 `super_admin`**；目标为本校处罚由本校大主持人处理，原处罚执行人不能独自裁决，无合适人上交 HQ；全平台处罚仅 HQ | `appeals`、限制状态、每步日志与结果通知；被冻结仍可提交/查看申诉，复核人身份服务端验证 [现行实现](../cloudfunctions/adminAction/index.js) |

对于校内紧急冻结，**不能只改 `adminAction`**：`publishPost/fbpl` 已能按学校查本地限制，但 `dianzan/VoteOption/fbzbpj/jubao/ordernotice/delete` 等当前多只查 `scopeSchoolId='*'`，须逐一按**目标内容原校**执行；编辑/删除/派单重开及未来社区写入同样不能遗漏。报告属于社区互动，也须限制；申诉、查看处罚通知及必要账号安全动作必须放行。前端按钮隐藏不构成授权。[publishPost:37-53](../cloudfunctions/publishPost/index.js)、[dianzan:32-42](../cloudfunctions/dianzan/index.js)、[ordernotice:23-39](../cloudfunctions/ordernotice/index.js)。

## 4. 兼容、数据和部署边界

1. **旧角色**：`admin_roles.userId=users._id` 与 `system.glids` 继续用于既有旧动作；新 v2 grant 使用永久 `userId`。旧 `school_admin.emergencyFreeze` 当前写全局 `*`，必须与新 `v2.schoolEmergencyFreeze` 分支隔离并在 P1 上线前决定旧入口过渡；不把它映射给大主持人。[adminAction:129-142,462-498](../cloudfunctions/adminAction/index.js)
2. **旧限制记录**：旧 `user_restrictions.userId=users._id` 保留；新记录同时带明确 `subjectUserId` 和 `idVersion=2` 供新接口使用，旧字段仍给现有业务写入口查询。实施前核脱敏真实样本与索引，不批量改历史数据。[H3 主设计 §4](BLACKMARKET_2_0_ADMIN_DESIGN.md)
3. **旧管理页和函数**：`Bgd_control/checkuser/audit-list/admin-governance` 复用 UI 骨架；`checknotice/update_post_status/jubaoplus/getworkmessage/delete` 等 `system.glids` 路径限旧总部兼容，不授新校园角色。审计覆盖差异单列，不能以删旧函数修复。[Batch D §3](DEEP_DIVE_D_ADMIN_MODERATION.md)
4. **上线顺序**：先核云端角色、规则、索引和函数版本；受控写新授权及双账号测试；服务端 v2 拒绝矩阵；菜单切换；校内冻结必须在所有受影响云函数部署并验证后才开放入口。任何阶段撤回新入口/函数时保留已有新记录及旧兼容字段，备份权限规则与函数包。[G §7～9](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md)

## 5. 最小 API 验收

模拟 A/B/preparing 学校、双账号及同人 A 大主持人+B 小主持人。逐 action 验证可信微信操作者、伪造永久/旧 userId 和学校/证据作者拒绝、A 角色不管 B、撤销即时拒绝；**重点板块以外的本校轻治理允许**。小主持人不能冻结或任免；HQ 才能最终任免。大主持人冻结后 A 校所有社区写入拒绝、登录/浏览/处罚通知/申诉/账号安全放行、B 校正常，24 小时后恢复；原执行人不能独自裁决申诉。月度规则按角色配置、四种状态流转（达标、首次未达标、观察恢复、连续两次不达标）、重复定时执行、无继任者继续履职和 HQ 更换均测；自动续任不能给他人授权。重复 `requestId` 仅一次修改/日志，返回不泄漏敏感字段。真实云端权限、索引、版本和真机性能另验。[权限矩阵 §4](BLACKMARKET_2_0_ADMIN_PERMISSION_MATRIX.md)
