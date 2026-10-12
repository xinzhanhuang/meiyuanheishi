# 黑市 2.0 主持人研究第 3 轮：工作台、任免与授权数据架构

> **设计稿，不是已实现功能或部署清单。** 本轮仅核对本地源码和指定文档，未修改业务代码、数据库、集合、权限、云函数或原有文档，未部署、未提交 Git。依据依次为 `PROJECT.md`、[第 1 轮现状审计](BLACKMARKET_2_0_MODERATOR_CURRENT_STATE_AUDIT.md)、[第 2 轮权限设计](BLACKMARKET_2_0_MODERATOR_ROLE_PERMISSION_DESIGN.md)、H3 主设计/矩阵/API 设计及[核心契约](CORE_ARCHITECTURE_CONTRACT.md)。上述文件均存在。源码与早期 H3 文档冲突时，以**当前源码描述现状**，以负责人新确认规则描述目标。周边、大学圈、`users.wenzhang` 膨胀及考核/竞选算法均不在本轮。

## 1. 已确认规则与设计约束

以下四项已由负责人确认，不再作为待选项：大主持人可审核、隐藏、**软删除**本校帖子，不能物理删除记录；小主持人仅看必要审核信息、提交处理建议与协助运营，不看手机号、派单私密联系/详细位置，不直接处罚；原处罚执行人不能独自审核该处罚的申诉，本校没有其他合格审核人时上交总部；同一永久 `userId` 可以在 A、B 校拥有不同独立角色，A 校权限绝不自动扩至 B 校。总部最终任免和全平台处罚权、按内容真实 `schoolId` 治理等既有规则继续生效（`PROJECT.md:801-851,927-1007`；[第 2 轮 §2～7](BLACKMARKET_2_0_MODERATOR_ROLE_PERMISSION_DESIGN.md)）。

现行管理动作 `softDeletePost` 写 `moderationStatus/status='deleted'` 而非 `remove()`（`cloudfunctions/adminAction/index.js:370-409`），适合作为大主持人软删底座；作者自删与旧总部入口位于 `cloudfunctions/delete/index.js:99-115,121-205`，不能把这类物理删除能力赋给大主持人。现行 `adminAction.listPendingPosts` 对 `ss` 和周边集合读完整文档再以递归 `safe()` 删少数字段（`adminAction/index.js:60-89,323-333`）；这**不足以**保证小主持人看不到 `orderdetail` 私密联系或位置。小主持人工作台应由服务端返回单独的必要字段白名单，不能复用完整管理帖对象。

## 2. `admin_roles` 当前事实与方案 A/B 比较

### 2.1 本地代码可确认的真实结构与读取

`adminAction.readActor()` 从可信 OpenID 查 `users._openid`（`cloudfunctions/adminAction/index.js:124-127`）；`readRole()` 先检查 `system.system01.system.glids` 是否含用户**旧文档 `_id`**，命中即作为 `super_admin` 返回；否则按 `actor.userId` 查询 `admin_roles` 中 `active:true`，只接纳 `super_admin/school_admin/school_moderator`（`129-143`）。`createAdminRole` 当前写 `{userId: target.userId, role, schoolIds, active, createdBy: actor.userId, createdAt, updatedAt}`，仅允许创建两种旧校级角色；`deactivateAdminRole` 更新 `active:false,updatedBy,updatedAt` 并写 `admin_logs`（`627-649`）。`listAdminRoles` 读 `userId/role/schoolIds/active/createdAt/updatedAt`（`582-586`）。`mergeRoleRecords/roleForSchool` 已按目标校保留多条不同角色记录（`109-121`），但 `getContext` 仅返回选中学校的一个角色及权限（`352-358`），不足以支持多校工作台菜单。

早期 `CORE_ARCHITECTURE_CONTRACT.md:15` 与 H3 主设计 §2 仍记载 `admin_roles.userId=users._id`，这是历史快照；**现行读写代码已采用永久 `users.userId`**。云端是否仍有旧 `_id` 值记录、数量、索引及权限规则尚未核实，不能把历史数据推断为已迁移。新授权绝不把 `_id` 写进 `admin_roles.userId`；旧 `system.glids` 暂保留受保护的总部兼容路径，不能让新校级角色继承。[第 1 轮 §2、§4](BLACKMARKET_2_0_MODERATOR_CURRENT_STATE_AUDIT.md)

| 比较项 | A：扩展现有 `admin_roles` | B：新增 `admin_grants_v2` |
| --- | --- | --- |
| 多校多角色 | 保留当前一人多条记录；v2 推荐**每人每校最多一条有效校级授权**，各校独立；现有 `schoolIds[]` 旧记录只服务旧动作。 | 新集合也可一人每校一条，建模更纯净，但需与旧集合并行读。 |
| 旧角色隔离 | 新记录显式 `schemaVersion:2`、永久 `userId`、新 `role` 和单一 `schoolId`；旧 `school_admin/school_moderator/super_admin` 不自动映射。需重写角色查询分流。 | 天然集合隔离，旧角色误授权概率较低；但旧 `system.glids` 仍是第三种总部来源。 |
| 立即撤权 | 更新同一授权记录为 `revoked`，每次高权动作查当前状态/版本；已打开页面动作被服务端拒绝。 | 机制相同，但要处理两个集合及总部旧入口的优先级。 |
| 历史和审计 | 不在有效授权记录上无限追加历史；另用已有 `admin_logs` 记每次决定，任职期另存不可变快照。 | 同样需要日志和任职历史，不能仅靠新增授权集合解决。 |
| 接口改动 | 改 `readRole/getContext/createAdminRole/deactivateAdminRole/listAdminRoles` 的 v2 分支，旧 action 保持；减少一个长期有效授权集合。 | 同样改上述接口，还要维护双集合查询、冲突、撤权、菜单与索引，以及数据一致性。 |
| 开发/维护/安全成本 | 改动局部，但必须做严格的 `schemaVersion + role + userId` 筛选、禁止旧角色提升、去重与真实云端旧记录核对。 | 新模型初期隔离容易理解；长期双权威源、旧 HQ 通道叠加，维护与撤权遗漏成本更高。 |
| 回滚 | 旧角色记录与旧页面继续可用；v2 权限可单独停用，不删除旧数据。 | 可停用新集合读取，但若同一人有旧授权，新旧回退边界仍需单独处理。 |

### **推荐 A：`admin_roles` 作为唯一长期有效管理授权集合。**

第一阶段已经建立它的永久 `userId` 查询、写入和跨校混合角色判定；采用 A 可在同一授权源内以**强区分的新旧记录**渐进扩展，无明确技术必要长期维持第二套有效管理员授权集合。第 2 轮和 H3 文档曾建议 B，理由是隔离旧角色；本轮重新核对现行代码后，认为 `schemaVersion`、严格角色白名单、单校 v2 记录和独立查询分支足以提供隔离，且避免两套长期授权体系。**B 不选为推荐方案**：它不能消除 `system.glids`，却会形成 `system.glids + admin_roles + admin_grants_v2` 三处授权事实；立即撤权和同人多角色解释都更复杂。若真实云端发现无法可靠区分旧 `_id` 记录、集合规则无法对新记录安全收口，才重新评估 B；不得在未核实前擅自创建集合。

### 2.2 推荐的 v2 单条授权契约（仅设计）

`admin_roles` 新记录建议包含：`_id`；`schemaVersion:2`、`subjectIdType:'userId'`、`userId`（永久）；`role:'hq_admin'|'big_host'|'small_host'`；`schoolId`（校级必须存在，HQ 用明确全局标记而非随意学校值）；`active/status`（至少 active/revoked）；`version`；`grantedByUserId/revokedByUserId`；`reason/sourceApplicationId/termId`（可为空）；`startsAt/revokedAt`、`createdAt/updatedAt`。**新授权不写旧 `schoolIds[]`**；同一人 A 大+B 小是两条独立校级记录。旧记录仍保留 `schoolIds[]` 及原角色语义。HQ 与校级记录允许同人并存，分别生效；HQ 授权撤销后不能因角色合并残留全局权。建议同一 `userId+schoolId` 至多一条**有效**校级 v2 记录；同校角色调整在同一受控事务内撤旧、开新，历史通过任职记录和日志保存。HQ 的授予/撤销必须来自已验证 HQ，不通过旧校管自行授权；`system.glids` 到 HQ grant 的首次建档需受控核对，不接受客户端自报 HQ。

建议索引：`(schemaVersion,userId,active)` 供上下文；`(schemaVersion,userId,schoolId,active)` 供学校判定；`(schemaVersion,schoolId,role,active)` 供团队列表；授权记录 `_id` 供撤权。**“同一人同校仅一条有效授权”不能仅凭普通复合索引保证**，需服务端事务或可唯一约束的授权键；CloudBase 实际索引能力、旧数据和线上规则必须先核实。现行 `readRole().limit(10)`（`adminAction/index.js:137`）不能作为未来多校授权完整性保证，需分页或有界目标校查询。不要假设这些索引已在线上存在。

授权历史无需再开一套“授权审计集合”：`admin_logs` 已记录动作、前后值、操作者和 `requestId`（`adminAction/index.js:190-213,627-649`）；新动作补 `actorUserId/idVersion` 或明确 `actorId` 类型，避免旧日志语义混淆。任职期/离任原因/起止时间是**业务历史**，不等同于权限日志，建议单独的 `host_terms`（见 §7）。是否以版本化 `admin_roles` 记录直接承担任职历史，应在真实记录和查询性能核对后再定；当前推荐保留独立任职历史，避免授权查询混入历任记录。

## 3. 管理页面复用与端形态

`PROJECT.md:865-926,1264-1279,1358-1382` 已明确 V1 同一微信小程序，不单独做管理员小程序或 Web Admin。当前 `miniprogram/app.json:2-25` 把所有管理页放在主包，没有 `subPackages`。**推荐在现有小程序中设独立管理分包**：主包保留“我的”入口与无权限提示，管理分包承载 HQ 和校园工作台页面；共用 `admin-service` 和轻组件，避免重复实现列表、理由弹窗、权限错误状态。分包改变路径会影响现有导航，实施时逐页迁移并保持旧入口转发/兼容；须检查微信分包跨包引用及大小限制，不在本轮假定已可直接移动。

| 现有页面/入口 | 实际能力与证据 | 复用判断 |
| --- | --- | --- |
| `pages/my/wd/wd` | `wd.wxml:71-75` 有管理导航；`wd.js:42-77` 用旧 `app.glids` 与 `_id` 判断展示，管理页内再调 `getContext`。 | 保留普通用户入口位置；入口显示需改用服务端逐校权限摘要。旧 HQ 入口兼容期间不把前端判断当授权。 |
| `pages/Bgd_control/Bgd_control` | `Bgd_control.js:5-15` 取旧角色上下文、生成卡片、按当前浏览校选校及概览；切校调用 `schoolContext.set`（`8`）。 | 复用卡片/概览交互骨架；新管理学校选择应是**工作台筛选**，避免为管理多校而改普通浏览 `currentSchoolId`。按角色分别展示 HQ/大/小任务。 |
| `pages/audit-list/audit-list` | `audit-list.js:14-54,79-132` 有待审列表、通过/驳回与软删。 | 大主持人/HQ 可复用内容列表和确认交互；小主持人只用服务端轻摘要，不复用高权按钮或完整数据响应。隐藏/恢复仍需补入口。 |
| `pages/checkuser/checkuser` | `checkuser.js:21-50,58-93` 查用户摘要、限制、冻结和上报。 | 高风险操作骨架可复用给 HQ/大主持人，但旧 `emergencyFreeze` 写 `*`（`adminAction/index.js:461-481`），新校内冻结必须用新动作；小主持人不进入此页。 |
| `pages/admin-governance/admin-governance` | `admin-governance.js:3-12` 旧角色授权、全局封禁申请、申诉与日志；页面要求 `super_admin`。 | HQ 旧治理页继续兼容；新任免/历史/申请应拆成明确 HQ 页面或任务区，不把旧角色表直接当主持人任命表。 |
| `pages/work_manager/work_manager` | `work_manager.js:62-99,170-194` 采集及审核。 | 仅保留旧 HQ/相应旧管理能力；不自动成为小主持人页面。 |
| `pages/my/appeal/appeal` | `appeal.js:1-2` 本人查看限制/申诉。 | 保留普通用户通道；处罚期间仍可使用，不纳入必须有管理权限的分包入口。 |

**三端比较：**同小程序分包沿用当前微信登录、`admin-service`、通知及旧管理入口，最少新增身份映射，符合 `PROJECT.md`。独立管理小程序会有新 AppID/OpenID 映射、发布和回归成本；Web Admin 会新增登录会话与安全部署面，均为后续可能形态，不是 V1 推荐。分包只是代码与加载边界，**不是权限边界**；云函数依然验证每次操作。

## 4. 总部后台页面结构

| 总部页面/区块 | 现有基础 | 本轮设计的数据与权限依赖 |
| --- | --- | --- |
| 总部管理首页 | `Bgd_control` 概览卡片（`Bgd_control.js:5-8`）可改造 | HQ grant、跨校待办数量、学校列表摘要；不逐卡片发 N+1 请求。 |
| 学校管理 | 无专门管理页；仅目录服务 `school-service.js:22-27` | `schools` 状态/公开配置、HQ 专属变更动作、审计；`preparing` 是有效学校。 |
| 学校主持人列表 | 旧 `admin-governance` 角色列表（`admin-governance.js:3-8`）可复用列表交互 | 按学校分页的 v2 `admin_roles`，仅返回永久 ID、角色与授权状态；历史记录另取。 |
| 主持人申请审核 | 未实现 | `host_applications` 待办/申请详情；大主持人的意见与 HQ 最终决定分开展示。 |
| 主持人任命 | 旧 `createRole` 确认弹窗可参考（`admin-governance.js:8`） | HQ-only 授权写入、校/人/角色校验、申请或直接任命来源、审计与通知。 |
| 主持人撤职 | 旧 `deactivate` 确认理由可参考（`admin-governance.js:9`） | HQ-only 撤销指定 v2 授权，版本校验、任职历史结案、通知。 |
| 主持人任职历史 | 未实现 | `host_terms` 历次任职/角色调整/离任原因；不从当前有效角色反推历史。 |
| 全平台举报管理 | `adminAction.listReports/resolveReport` 已有服务端动作但无完整管理页（`adminAction/index.js:413-441`） | 跨校过滤、举报状态与真实内容校、最小证据，HQ 最终决定/审计。 |
| 全平台处罚管理 | `admin-governance` 封禁申请区可复用（`admin-governance.js:6,10`） | `moderation_requests/user_restrictions`，只有 HQ 可批准/解除全局处罚。 |
| 申诉复核 | `admin-governance` 申诉区可复用（`admin-governance.js:6,11`） | `appeals → restriction` 校/执行人、HQ 上交和全局件；不得让原处罚执行人独裁。 |
| 主持人考核结果入口 | 未实现；H3 为设计 | 只预留入口及未来结果读取契约，**不定义本轮算法、阈值或结算**。 |
| 竞选管理入口 | 未实现；H3 为设计 | 只预留入口及未来待办引用，**不定义竞选规则或投票实现**。 |

## 5. 大、小主持人工作台

**大主持人**：本校概览（复用 `Bgd_control` 样式与 `dashboard` 摘要）、内容审核（复用 `audit-list`，允许审核/隐藏/软删，无物理删除）、举报处理（接 `listReports/resolveReport`）、本校处罚入口（新校内冻结，不能调用旧全局动作）、申诉处理（按原处罚校、执行人回避）、小主持人协作（只看本校授权与工作建议）、候选推荐及撤职建议（不触发授权变更）、本校运营数据与本人考核结果入口。与内容相关的目标学校均由 `ss.schoolId` 决定；当前 `adminAction` 内容操作读真校（`370-377`），可复用这一点。审批/申诉内容列表不能返回派单私密联系，需按动作返回白名单。[权限边界：第 2 轮 §3](BLACKMARKET_2_0_MODERATOR_ROLE_PERMISSION_DESIGN.md)

**小主持人**：本校内容巡查、待处理问题、内容处理建议、优质内容推荐、工作记录、本人考核信息入口。可跨本校全部板块轻治理，重点负责板块只用于排序和分工；不能复用 `audit-list` 的“通过/删除”可执行权限，也不能用完整 `listPendingPosts` 原响应，因为当前 `safe()` 仅剔除 `phone/_openid` 之类字段，嵌套的派单联系方式仍可能留下（`adminAction/index.js:60-69,323-333`）。小主持人的内容卡片应由服务器只返回标题/摘要、公开图片、学校/板块、举报或待审类型等必要字段；手机号、微信、派单履约联系、详细位置、完整用户文档、举报人身份和无关证据默认不返回。需要更详细证据时另设授权读取，不能靠前端隐藏字段。

**进入与退出：**普通用户在“我的”看到校园管理入口仅当 `getContext` 返回至少一条有效授权；未授权时不展示，深链直接进入仍由服务端拒绝并安全返回普通页面。页面 `onShow`/从后台恢复时刷新本人的授权摘要，校级多校者从**授权学校**列表切换工作台上下文，而非改普通浏览 `currentSchoolId`；若同时 HQ+校级，可在工作台显式切换视图，但每次动作由服务端按 grant/目标校重判。撤职后已打开页面下一次调用立刻拒绝；页面清掉受限列表/缓存并退出或降回普通视图。敏感列表不长期本地缓存。按钮只按响应权限控制入口，不能作为最终授权。[现行前端旧校选择和服务端查校：`Bgd_control.js:6-8`、`adminAction/index.js:150-156,352-358`]

## 6. 申请、推荐、任命、撤职和角色调整

### 6.1 最小状态流与三条来源

```text
本人申请／大主持人推荐／总部直接提名
  → 待总部审核（推荐可附本校初审意见）
  → HQ 拒绝〔留理由、通知、保留历史〕
    或 HQ 批准〔事务写授权＋任职记录＋日志〕
  → 授权生效、通知本人、正常任职
  → 续任/角色调整〔只改变当前授予范围和任职记录〕
    或 HQ 撤职〔立即撤权、结案历史、通知〕
```

本人申请以服务端可信 OpenID 找永久 `userId`，不得在请求中自称候选人；学校必须存在且状态允许。大主持人推荐只针对其授权学校，产生建议/证据并进入 HQ 待办，**不产生有效授权**。总部直接任命可没有既有申请，但必须写可追溯的来源、原因与审计。HQ 拒绝仅关闭申请并通知，不改角色；HQ 最终任命前再次核人、校、现有授权和目标角色。[现行可信身份和旧 HQ 角色写入：`adminAction/index.js:124-143,627-649`；H3 API 设计 §3]

建议申请记录状态：`pending → recommended/rejected_by_school（仅意见） → approved_by_hq/rejected_by_hq/withdrawn`。状态名是实现建议，**学校意见不等于任命**；如果先无大主持人，HQ 可直接审。重复有效申请以 `(applicantUserId,schoolId,desiredRole)` 校验或幂等返回，不能产生多个待审同类申请；重复 HQ 任命对同一学校现有有效角色应返回冲突或既有结果，不能叠加两条有效授权。重复 `requestId` 应只产生一次申请/授予/日志/通知；目前 `adminAction.alreadyDone` 以 `admin_logs.requestId+actorId` 查重（`190-194`），并发时还须有唯一键或事务条件，不能仅靠先查后写。

### 6.2 任职、撤职与历史

**授权与任职期分开**：`admin_roles` 回答“现在能否操作”；建议 `host_terms` 回答“何时以何角色在何校任职、经谁批准、为何结束”。新任职记录存永久 `userId`、`schoolId`、`role`、`grantId`、`startAt/endAt`、`phase`（若需）、`sourceApplicationId`、`appointedByUserId`、`endedByUserId`、`endReason`、状态及版本。任命时在事务内创建有效授权、任职记录和 `admin_logs`；撤职时事务内撤权、关闭任职记录和写日志，通知可在提交后以可靠待发送事件/补偿机制完成。若事务中任一步失败，**不产生部分授权**；通知信号失败不能把已经成功的任命/撤职改判失败，但必须记录、补偿同步。详情以授权状态为准，不能用通知成功与否决定权限。

任期开始可由 HQ 审核决定但不得早于权限允许的生效时间；任期结束与“自动失权”的关系需遵守已确认月度观察/竞选期间保权规则：考核结果或名义周期到日**不得擅自撤权**，只有已授权的总部任免动作或明确批准的到期策略才改变 grant。具体自动续任/到期规则留第 4 轮。角色调整（如本校小→大）建议 HQ 同一事务撤销旧校级 grant、建立新校级 grant、结束旧 term、开启新 term 并记一笔关联决策；不改变别的学校任职。多校任职各校独立授权/历史，同人 HQ+校级授权也分别记录。[H3 主设计 §3-4；第 2 轮 §2](BLACKMARKET_2_0_MODERATOR_ROLE_PERMISSION_DESIGN.md)

**撤职即时失效的并发边界**：服务端高权动作须在最终写入前再次校验目标校有效授权及 `version`，不能仅依赖页面打开时的权限。撤权和管理写入竞态需设计成可核顺序：若动作的最后授权检查先于已提交撤权，如何处理并发事务由实现时用事务读/版本条件解决；验收以“撤权提交后发起的请求必拒绝，撤权中的并发动作不跨越有效授权边界”为准。客户端应清空已显示的敏感列表，但这不是服务端撤权的替代。

## 7. 数据集合、索引与读写权设计

以下均为**建议字段/索引**，不是线上已存在事实；不创建集合或规则。`users.userId` 是业务主体；`users._id` 仅文档定位、`_openid` 仅服务端登录映射。`schools` 记录学校 ID/status，`preparing` 仍是有效管理空间；`system.glids` 只保留旧总部门禁，不能新增主持人；消息正文沿用 `users.message`，轻量信号沿用 `user_notification_signals`，其云端存在性和安全规则待核。源码证据：`login/index.js:75-128`、`school-service.js:22-27`、`adminAction/index.js:124-143`、`message-service.js:29-75`。

| 集合 | 本轮建议用途与字段 | 索引建议及权限 |
| --- | --- | --- |
| `users`（现有） | 不加角色权威字段；以永久 `userId` 关联申请、授权、历史及通知。 | 已有 `userId` 唯一索引是否存在待云端核实；普通用户不能写授权。 |
| `schools`（现有） | `id/status` 确定授权学校存在与状态；申请/任命不得把缺校默认 `tjarts`。 | 学校 ID 唯一及状态查询索引需核实；公开目录可读，状态修改仅 HQ 服务端。 |
| `admin_roles`（现有，推荐的唯一授权源） | 旧记录原样；新 v2 字段见 §2.2，单人单校单有效角色，HQ 为全局独立授权。 | 建议 `(schemaVersion,userId,active)`、`(schemaVersion,userId,schoolId,active)`、`(schoolId,role,active)`；仅服务端受控读写，普通客户端不可直接改。索引实际可用性待核。 |
| `system`（现有） | `system01.system.glids` 旧 HQ 身份兼容，不能授新校级角色；不写入新主持人。 | 旧入口只读服务端可信身份匹配；真实规则待核。 |
| `admin_logs`（现有） | 授/撤权、申请审/拒、角色调整、申诉、软删等高权动作的不可变审计；新日志显式永久 `actorUserId`/ID 类型，保存 `requestId`、学校、前后摘要。 | 建议 `(requestId,actorUserId)` 幂等、`(schoolId,createdAt)`、`(target.type,target.id,createdAt)`；客户端不可写，列表受角色/校范围过滤，敏感前后值脱敏。 |
| `users.message` + `user_notification_signals`（现有设计，云端待核） | 任命/撤职/申请拒绝/处罚等站内消息；信号仅用户本人读/监听且客户端不可写。 | 信号按 `userId` 文档 ID 读；服务端写，通知失败补偿；阶段 1 报告记载单账号测试时信号集合不存在，现状未复核。 |
| `host_applications`（**建议新增，必要**） | `_id, applicantUserId, schoolId, desiredRole, source:self/recommendation, recommenderUserId?, evidenceRefs?, schoolOpinion?, status, reviewedByUserId?, reason, requestId, createdAt,updatedAt`。一个集合同时承载主动申请和大主持人推荐，**不另建推荐集合**；总部直接任命可以无申请但需记录来源。 | 建议 `(applicantUserId,schoolId,status)`、`(schoolId,status,createdAt)`、`(requestId,applicantUserId)`；重复有效申请需唯一/事务约束。本人只读本人，校级大主持人仅读本校必要摘要，HQ 全部受限资料；客户端不直接写审批。 |
| `host_terms`（**建议新增，必要**） | `_id,grantId,userId,schoolId,role,startAt,endAt?,status,sourceApplicationId?,appointedByUserId,endedByUserId?,endReason?,version,createdAt,updatedAt`；保存历次任职、角色调整与撤职后的历史，不作权限判定。 | 建议 `(userId,startAt)`、`(schoolId,status,startAt)`、`(grantId,startAt)`；服务端独占写，本人可读自己的摘要，大主持人按本校看团队摘要，HQ 可看全部。 |

`host_recommendations` **不建议新增**：推荐是申请/提名记录的来源及处理意见，复用 `host_applications` 与 `admin_logs` 足够；只有将来出现独立多人背书或推荐投票需求，才评估新集合。`admin_grants_v2` **不建议新增**，原因见 §2。`admin_logs` 负责授权操作审计，`host_terms` 负责面向业务的任职历史，两者语义不同；不需要第三套“授权审计集合”。真实云端集合、索引、安全规则未核实，不能据代码宣称已存在或安全上线。

## 8. 建议云函数接口与实施依赖（不实现）

优先扩展 `cloudfunctions/adminAction/index.js` 并复用 `miniprogram/services/admin-service.js:7-43`；新动作以 `v2.*` 区分，旧 action 和旧页面不做隐式映射。**不以每个新页面新建云函数**。建议读动作：`v2.getContext`（本人逐校角色/撤权版本）、`v2.listSchoolsForAdmin`、`v2.listHostApplications`、`v2.listSchoolHosts`、`v2.listHostTerms`、`v2.getWorkbenchSummary`、`v2.listReports`（按校/总部）和 `v2.getMyHostStatus`（仅本人）；列表分页并白名单返回。建议写动作：`v2.submitHostApplication/withdrawHostApplication`（本人）、`v2.recommendHost/reviewHostApplication`（大主持人仅推荐/意见，HQ 可复核）、`v2.appointHost/revokeHost/changeHostRole`（**仅 HQ**）、`v2.schoolSoftDeletePost` 或给现有 `softDeletePost` 加 v2 授权（大主持人仅本校软删）、`v2.submitModerationAdvice`（小主持人轻动作）、`v2.processSchoolAppeal`（排除原处罚人，无合格人交 HQ）。沿用第 2 轮设计的校内冻结独立动作，不复用旧 `emergencyFreeze` 写 `*`（`adminAction/index.js:461-481`）。

| 现有接口/位置 | 需要的最小改变 |
| --- | --- |
| `adminAction.readRole/roleForSchool/scopeError`（`129-156`） | 新旧记录/角色严格分流，v2 按永久 ID+目标校查有效授权；不能由 `glids` 直接获得 v2 校级或 HQ 权。 |
| `adminAction.getContext`（`352-358`） | 返回多校逐角色摘要及有效版本；旧页面旧形状保留，工作台单独使用 v2 摘要。 |
| `adminAction.listPendingPosts/safe`（`60-89,323-333`） | 小主持人必要审核摘要采用真正白名单；不得下发 `ss_xx.orderdetail` 私密字段、完整举报参与者数组或用户文档。 |
| `adminAction.reviewPost/softDeletePost/restorePost/resolveReport`（`370-441`） | 大主持人按真实内容校最终审核/隐藏/软删，禁止物理删除；小主持人只能提交建议；HQ 强制内容不能由校级恢复。 |
| `adminAction.createAdminRole/deactivateAdminRole/listAdminRoles`（`582-586,627-649`） | 保留旧动作；新增 HQ-only v2 任免与按校列表，事务联动 `admin_roles/host_terms/admin_logs`，新角色不能由旧 `createAdminRole` 参数偷渡。 |
| `adminAction.createAppeal/processAppeal`（`272-286,545-567`） | 申请人对本人限制、校内申诉复核人回避及 HQ 上交；处理动作按真实限制学校和原执行人判断。 |
| `login`/通知信号（`cloudfunctions/login/index.js:281-288`；`miniprogram/services/message-service.js:29-75`） | 沿用现有站内消息机制发任免/申请结果；信号集合缺失和权限规则须先核实，不因信号失败回滚已成功授/撤权。 |

**依赖顺序建议：** 核云端旧 `admin_roles/system.glids` 样本及安全规则 → 定 v2 记录和索引约束 → 服务端授权读/拒绝测试 → HQ 任免事务和任职历史 → 申请/推荐 → 工作台逐校摘要/菜单 → 校内审核与轻治理；校内冻结须等所有社区写入口服务端限制检查、通知和申诉闭环完成后再开放。分包迁移放在权限接口稳定后做，避免同时改身份、路由与权限。每批均回归普通帖子、派单、互动、通知及旧 HQ 有效入口；云端 A/B/preparing、多角色、撤职后的已开页面和隐私投影必须实测。

## 9. 待负责人确认与下一轮技术依赖

已确认四项规则见 §1，无须重问。仍需确认且会影响实施的事项：

1. **现有旧管理员名单**：哪些 `system.glids` 成员保留总部兼容、哪些旧 `admin_roles` 人员经 HQ 审查转为新角色；不自动转换。
2. **HQ 直接任命的材料要求**：是否必须绑定申请/推荐记录，还是有理由和审计即可；本文建议允许受控直接任命并记来源。
3. **任期边界**：约定到期是否由 HQ 决定撤权，还是续任流程保持原授权有效；本轮不规定考核阈值/竞选规则，须与第 4 轮保持一致。
4. **任命/撤职通知的展示与送达范围**：本人必通知；团队、学校是否同步公告需产品确定，不用站内信号集合存在与否推断已送达。
5. **管理工作台多校入口表现**：一个人兼任 HQ 与校级时是否默认打开 HQ 视图、是否手动选管理学校；服务端权限不受此 UI 选择影响。

下一轮若研究考核/竞选，先依赖本轮的 `admin_roles` 有效授权、`host_terms` 任职历史、可靠审计/通知、可按学校和角色查询的事实数据；不得把 `users.wenzhang` 或客户端自报行为直接当考核权威事实。真实云端索引、规则和实时通知集合未核实之前，本设计只能用于开发拆解，不能声称已上线。
