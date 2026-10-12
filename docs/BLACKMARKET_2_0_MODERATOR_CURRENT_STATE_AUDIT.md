# 黑市 2.0 第二阶段第 1 轮：现有管理员系统审计

> 2026-10-09；只读核查当前工作区源码与既有文档。本报告描述**本地代码能力**，不把设计稿或云函数 `Active` 状态当作业务验收。工作区在本轮开始时已有大量未提交修改；本轮未改业务代码、数据库、云端或原有文档，未提交 Git。周边只记录共用管理入口，不提出本轮修改。

## 1. 依据与结论口径

已读取的指定文件均存在：`PROJECT.md`、`docs/BLACKMARKET_2_0_ADMIN_DESIGN.md`、`docs/BLACKMARKET_2_0_ADMIN_PERMISSION_MATRIX.md`、`docs/BLACKMARKET_2_0_ADMIN_API_DESIGN.md`、`docs/BLACKMARKET_2_0_H4_DEVELOPMENT_TASKS.md`、`docs/BLACKMARKET_2_0_PHASE1_COMPLETION_REPORT.md`、`docs/CORE_ARCHITECTURE_CONTRACT.md`。产品目标以 `PROJECT.md:770-852,865-1007` 为准；后三份 H3 文档是目标设计，不证明功能已上线。阶段 1 报告末节记载了单账号模拟器测试和实时信号集合缺失；角色账号、双校、真机与安全规则未验收。

状态词：【已经实现】有当前页面或服务端可执行代码；【部分实现】有可用链路但与目标规则或界面不完整；【仅文档设计】仅 H3/H4 描述；【尚未实现】当前源码未找到对应能力；【存在风险】源码可证实的问题或明确待云端核实事项。

## 2. 当前入口、身份与权限链路

| 项目 | 当前代码事实 | 判断 |
| --- | --- | --- |
| 管理入口 | `miniprogram/pages/my/wd/wd.wxml:71-75` 导航到 `Bgd_control`；`wd.js:42-77` 仍用 `app.glids` 与 `app.userInfo._id` 控制旧入口显示。`Bgd_control.js:6-15` 实际再请求 `admin-service.getAdminContext()`，按权限生成内容审核、采集审核、用户、日志、总部治理卡片。 | 【已经实现】旧管理中心入口与页面骨架；前端显示不是授权。入口仍有旧 `_id` 口径，与新 `admin_roles` 的校级用户显示可能不一致，需现场核对。 |
| 新管理调用 | `miniprogram/services/admin-service.js:3-43` 统一调用 `adminAction`，默认携带当前浏览校作请求参数；`adminAction/index.js:336-358` 从微信可信 `OPENID` 查 `users`，要求永久 `userId`，再读授权。 | 【已经实现】服务端身份校验；客户端 `schoolId` 只是筛选参数，敏感操作再核真实对象学校。 |
| 授权记录 | `adminAction/index.js:8-19,99-156` 实际角色是 `super_admin/school_admin/school_moderator`；`readRole` 先查 `system.system01.system.glids` 中的 `users._id`，再以 `users.userId` 查 `admin_roles.userId` 且 `active=true`。`mergeRoleRecords/roleForSchool` 保留多校混合角色，逐目标学校选权限。`createAdminRole/deactivateAdminRole` 仅 super_admin 可写，新增授权使用永久 `userId`（`627-649`）。 | 【已经实现】两套旧授权来源并存，不是 H3 的三级主持人。`system.glids` 是旧总部兼容入口，不能授予校级人员。历史 `admin_roles.userId=users._id` 记录不经当前查询生效；旧值覆盖需核真实数据。 |
| 权限与审计 | `scopeError` 要求学校、目标校角色和动作权限（`150-156`）；内容操作先读帖子真实 `schoolId`（`370-377`），举报处理再比对（`425-428`）；关键写入在事务里追加 `admin_logs`（`190-213,406-409,437-440`）。 | 【部分实现】可复用的权限底座。仅覆盖进入 `adminAction` 的动作；`admin_logs.actorId` 当前写的是永久 `userId`（`197-209`），旧历史日志语义需按版本区分。真实数据库权限未核实。 |

## 3. 已有管理功能逐项核查

| 能力 | 页面 → 服务端 → 数据 / 证据 | 状态与限制 |
| --- | --- | --- |
| 管理概览、用户列表/搜索 | `Bgd_control.js:6-15` → `admin-service.js:16,20-23` → `adminAction.dashboard/listUsers`（`225-249,302-320`）→ `users/ss/tianmeizhoubian` 计数及用户白名单。 | 【已经实现】按授权学校概览及分页用户列表；学校管理员看授权校，总部可全局概览。`getUser` 用用户 `schoolId` 控制校级资料访问（`362-366`），跨校内容行为与用户所属校不是同一概念。 |
| 待审内容、审核、隐藏、软删除、恢复 | `audit-list.js:14-54,79-132`、`work_manager.js:99,170,194` → `adminAction.listPendingPosts/reviewPost/softDeletePost`（`323-333,370-410`）→ `ss` 与周边集合、`admin_logs`。服务端按内容原学校授权。 | 【已经实现】待审、通过/拒绝、软删除；【部分实现】`hidePost/restorePost` 有云端动作（`389-403`），当前核查的管理页未见对应按钮/调用。审核拒绝不见在 `adminAction` 内向作者发处罚通知，不能认定旧通知体验已由新链路完整继承。 |
| 举报 | 普通用户 `jubao/index.js:34-99` 更新内容举报数组，达到阈值写作者消息并触发信号；旧总部 `jubaoplus/index.js:23-90` 可加权举报/处理；`adminAction.listReports/resolveReport`（`413-441`）读报表并更新 `ss_xx.reportStatus`、写日志。 | 【部分实现】旧自动阈值及服务端举报处理动作存在；在已检查管理页没有 `listReports/resolveReport` 可操作页面。`jubaoplus` 是旧总部特权，不属于主持人接口。 |
| 用户限制、全局处罚、申诉 | `checkuser.js:21-50,58-93` → `adminAction.restrictUser/restoreRestriction/createGlobalBanRequest`；总部页 `admin-governance.js:4-12` → 角色、封禁申请和申诉；服务端见 `adminAction/index.js:444-567`，写 `user_restrictions/moderation_requests/appeals/admin_logs`。本人申诉页 `miniprogram/pages/my/appeal/appeal.js:2` 调本人的限制/申诉接口。 | 【部分实现】校级发帖/评论限制、向总部申请全局封禁、总部审批、本人申诉和总部处理均有代码；不是 H3 的校内紧急冻结、分权申诉和处罚通知闭环。 |
| 管理员授权 | `admin-governance.js:3-12` 提供旧 `school_admin/school_moderator` 授权、撤权；`adminAction/index.js:582-586,627-649` 仅 `super_admin` 可查/写 `admin_roles` 并记日志。 | 【已经实现】旧角色管理；【尚未实现】新 `hq_admin/big_host/small_host` 授权、任命/撤职、任期。 |
| 日志 | `Bgd_control.js:6` 有日志卡片，`admin-governance.js:6` 可读；`adminAction.listLogs`（`570-579`）校级按校过滤，总部可全局。 | 【部分实现】服务端日志读写有代码；`Bgd_control.cardTap` 仅在卡片有 `url` 时导航（`Bgd_control.js:9`），日志卡片没有 `url`，校级日志入口未形成完整页面。 |
| 学校管理 | 学校目录由 `miniprogram/services/school-service.js:22` 读取；当前 `adminAction` 动作清单以 `UNKNOWN_ACTION` 结束（`652`），没有学校创建、状态变更或开校审批动作。 | 【尚未实现】H3 目标中的总部建校、切 `preparing/active`、校园配置审批和学校负责人任命；目录读取不等于管理。 |
| 通知 | 旧通知写入 `users.message/dzmessage`；`miniprogram/services/message-service.js:29-110` 监听 `user_notification_signals/{userId}` 后经 `login` 白名单读取，`login/index.js:281-288` 支持移除/清空。举报阈值写消息见 `jubao/index.js:71-98`。 | 【部分实现】旧用户通知及轻量实时机制有代码；`adminAction` 限制、审核、申诉、授权动作未见统一处罚/结果通知写入。阶段 1 报告“单账号云端验收”记载信号集合当时不存在，当前云端状态未再核实。 |
| 运营采集/AI | `work_manager.js` 提供采集/发布审核 UI；`getworkmessage/index.js:42-90,96-113` 包括总部手动操作及定时任务入口。 | 【部分实现】旧采集能力存在；H3 异步 AI 风险识别、人工复核任务和样本库未因此实现。 |

### 有代码但没有完整页面的动作

`adminAction` 的 `hidePost/restorePost`（`389-403`）、`listReports/resolveReport`（`413-441`）、`listUserRestrictions`（`596-624`）有服务端分支和/或 Service 封装，当前已核查管理页面没有独立完整操作入口；`Bgd_control` 的“用户管理”“操作日志”卡片无 `url`（`Bgd_control.js:6,9`），用户详情可从列表 `checkuser` 进入（`15`），不能把卡片本身当作完整导航。`adminAction` 的 `emergencyFreeze` 服务端分支存在但旧校级角色权限表没有赋予该动作（`8-19,467-469`），属于高风险旧代码基础，不等于校内冻结已实现。

## 4. 旧入口、重复身份体系与安全边界

1. **【已经实现／存在风险】旧总部通道独立于 `admin_roles`。** `system.glids` 以 `users._id` 为成员，`adminAction.readRole` 将其解释为全局 `super_admin`（`129-143`）；`delete/index.js:21-29,43-59`、`jubaoplus/index.js:23-35`、`getworkmessage/index.js:32-47`、`checknotice/index.js:23-31`、周边专属 `update_post_status/index.js:27-40` 分别作服务端可信 OpenID→users→`glids` 校验。校级 `admin_roles` 不自动继承这些旧总部操作。`login.configView` 仅将本人匹配的旧管理 ID 返回前端（`login/index.js:102-110`），`wd` 仍拿它决定旧入口（`wd.js:42-77`）。这是**双授权来源**，非同一角色系统；不要直接删除仍有效的总部能力，也不要把旧全局入口开放给新校级角色。
2. **【存在风险】紧急冻结语义与已确认目标不同。** 当前 `adminAction.emergencyFreeze` 要求证据帖子与目标作者吻合，期限固定 24 小时（`461-481`），但明确写 `scopeSchoolId:'*'`（`476`），而且旧 `school_admin` 没有此动作权限。它不能直接用作“大主持人仅本校最长 24 小时冻结”；全局限制被若干互动函数按 `scopeSchoolId='*'` 读取，例如 `jubao/index.js:23-46`、`delete/index.js:32-40`。还需逐写入口核实覆盖，不能只靠页面隐藏。
3. **【存在风险】旧 `checknotice` 能查看按校用户并直接写 `users.ban`。** 该函数先校验旧总部 ID（`23-31`），随后 `setUserBan` 按用户学校匹配并写 `ban`（`64-78`），未进入 `adminAction` 的事务审计与新限制模型。当前小程序源码未检出 `checknotice` 调用；仍不能据此断言云端无外部调用。属于受保护的待淘汰接口，不得给校级主持人复用。
4. **【存在风险】`jubaoplus` 可直接影响举报权重、作者违规数与 `ban`。** 旧总部身份校验后，`jubaoplus/index.js:40-89` 更新举报总数并可能改 `users.ban`，没有 `admin_logs` 事务记录；`getworkmessage` 的旧删除/审批同样走独立服务端门禁（`42-90`）。这些是旧行为兼容，开发新主持人前需决定保留的调用范围与审计边界，不能视为 H3 已统一治理。
5. **【存在风险】校级用户可见性与内容治理范围不同。** `adminAction.getUser/listUserRestrictions` 使用目标用户 `users.schoolId` 作校级访问条件（`362-366,596-624`），但内容治理按内容 `schoolId`（`370-377`）。B 校内容的 A 校作者，B 校管理员能治理内容，不一定能通过用户详情看作者/限制；这应在新角色开发前确定最小必要资料视图，不能用 `currentSchoolId` 或 `homeSchoolId` 擅自扩权。
6. **【待云端验证】权限/部署事实。** 阶段 1 报告记载本地与已部署 `adminAction` 代码回读一致，以及一个普通账号 `listAdminRoles` 被拒；尚无校管/HQ 多账号允许与拒绝、A/B 学校范围、数据库安全规则、旧触发器调用和真机验证。`user_notification_signals` 在当次云端测试返回集合不存在；本轮不创建也不修改规则。

## 5. 与 H3 目标的明确差距

| 目标 | 当前状态与依据 |
| --- | --- |
| 总部／大主持人／小主持人三级、永久 ID 授权 | 【仅文档设计】H3 主设计 §2-4、权限矩阵 §2、API 设计；当前代码角色仍是三种**旧名与旧语义**（`adminAction/index.js:8-19`），仅 `admin_roles` 新记录按永久 `userId` 写（`648`）。不得把 `school_moderator` 自动等同小主持人。 |
| 小主持人全校轻治理、不可冻结 | 【尚未实现】当前 `school_moderator` 可 `reviewPost/hidePost/resolveReport`（`adminAction/index.js:16-19`），与轻治理目标不同；无推荐/可疑标记/高优先级举报对应角色流程。 |
| 大主持人本校紧急冻结、校内申诉 | 【仅文档设计／旧动作不适用】目标见 `PROJECT.md:826-852,957-1007`、H3 权限矩阵；当前冻结写全局 `*`，申诉处理仅 `super_admin`（`adminAction/index.js:476,545-567`）。 |
| 总部最终任免、申请、试任、月度考核、竞选 | 【仅文档设计】H3 主设计 §3-4；当前代码只会创建/停用旧管理员角色（`adminAction/index.js:627-649`），未见 `host_applications/host_terms/host_monthly_reviews/host_competitions` 的小程序或云函数引用。 |
| 学校管理、校园配置、统一待办、AI 人工复核、操作日志全覆盖 | 【部分实现或尚未实现】旧审核页、旧日志和采集页可复用；目标能力见 `PROJECT.md:865-926,1011-1104` 和 H3 设计 §5，当前 `adminAction` 无学校管理动作，处罚/申诉通知与统一待办未闭环。 |

## 6. 复用判断、优先问题与下一轮研究焦点

**整体完成情况：** 已有可运行的旧管理中心、按校内容审核、用户限制/申诉、总部角色管理、旧采集能力与服务端权限底座；这些是**旧管理员系统**，不是已完成的主持人系统。现有底座的可信 OpenID→永久 `userId`、逐校角色选择、目标内容校核验、事务日志可复用（`adminAction/index.js:109-156,336-350,370-441`）。保留旧帖子、派单和通知体验；本轮不改周边专属代码、不开发大学圈，也不处理 `users.wenzhang` 膨胀。

**主持人开发前优先解决：** (1) 明确旧 `system.glids` 总部通道、`admin_roles` 旧角色与未来永久 ID 授权之间的并存边界，逐旧接口做总部/校级/普通账号拒绝测试；(2) 校内紧急冻结不能复用当前全局 `*` 写法，必须先列齐受限写入口及申诉/通知链路；(3) 决定旧 `school_moderator` 已有最终审核/隐藏权限如何与新小主持人轻治理隔离；(4) 校级查看跨校作者资料、举报证据与日志的最小权限边界；(5) 补充真实 A/B 学校、HQ/校管账号、数据库规则和通知集合状态的云端核验。以上是下一轮角色与权限设计的**研究输入**，不是本轮实施方案。

**下一轮应重点研究：** 每个管理动作的“目标对象原学校→授权角色→权限→副作用”矩阵；旧总部有效入口的调用方及过渡期限；跨校混合角色的目标校选择；校内冻结完整写入口与解除、申诉分权；审计日志和处罚通知的一致性；`preparing` 学校能否作为管理范围。下一轮仍须把 H3 文档建议与已确认产品规则分开。
