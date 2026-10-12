# 第二轮深度盘点 Batch A：用户身份与多院校业务链路

基准：当前工作区 `ca7f758`，静态代码检查，2026-10-08。依据根目录 `PROJECT.md`、`AGENTS.md`，第一轮四份盘点、`CORE_ARCHITECTURE_CONTRACT.md`、`ARCHITECTURE_DATA_DICTIONARY.md`、`SECONDARY_DEVELOPMENT_GUIDE.md`；**结论均重新对照当前代码**。未读取真实云数据库、权限规则或真机日志。`legacy-baseline` 只作旧路径参考，不把旧行为直接当作 2.0 目标。文中“确认”指源码确定的行为，不等于云端验收。

## 1. 结论和架构概览

**现有基础足以渐进二开，无需重建账号系统或拆分学校工程。** `login` 使用可信微信上下文解析 OpenID，静默创建 `users.userId`；`school-context-service` 管理浏览校，`login` 管理身份校，`publishPost/getPublicContent/adminAction` 使用内容校或目标校做服务端校验。需要补齐的是跨端/手机号恢复、角色 ID 契约、学校管理流程、部分旧入口的学校作用域及云端权限/数据验证。证据：`cloudfunctions/login/index.js:65-83,119-171`，`miniprogram/services/school-context-service.js:88-130`，`cloudfunctions/publishPost/index.js:83-100`，`cloudfunctions/adminAction/index.js:109-154`。

```text
微信 OPENID ──认证映射──> users._openid ──同一文档──> users.userId（永久业务 ID）
                                               └── users._id（旧引用/文档 ID）
users.homeSchoolId（身份学校）        app.currentSchoolId + 本地缓存（浏览学校）
                \                         /
                 发布表单显式 schoolId ──服务端校验──> ss/tianmeizhoubian.schoolId（内容/治理学校）
```

`users.schoolId` 是旧身份校镜像，`ss_xx.schoolId` 是旧内容校镜像。切换浏览校不改身份校；跨校发帖允许作者身份校与内容校不同。缺失学校不自动归 `tjarts`：`school-query-policy.js:15-20,70-80` 拒绝缺校；`config/schools.js:1-11` 的 `tjarts` 仅为本地目录真实学校。`PROJECT.md:122-134,202-323,927-956` 是目标约束。

## 2. 身份业务调用链

| 场景 | Page → Service / App → 云函数 → 集合 | 当前行为及边界 |
| --- | --- | --- |
| 首次进入/静默建号 | `app.js:onLaunch:9-86` → `app.ensureCurrentUser:258-276` → `user-service.ensureUser:22` → `login.handleUserAction:146-171` → `users` | 从 `getWXContext().OPENID` 查 `_openid`；无文档则 `createUser:119-143`；生成随机 `usr_` ID，文档 ID 为 OpenID 哈希但不等于业务 ID。建号后尝试 `ensureSignal`。 |
| 老测试用户补号 | 同上 → `login/identity.js:18-44 reserveUserId` → `users` 事务 | 仅缺 `userId` 时补充，不批量回填。候选碰撞检查/重试；云端唯一索引仍是必需防线。 |
| 再次进入/前台恢复 | `app.js:onShow:98-102` → `ensureCurrentUser({create:true,refresh:true})` → `login.ensureUser` → `applyCurrentUser:236-255` | 同一 `userSessionPromise` 合并请求；白名单资料写入 app 缓存，`homeSchoolId` 从新字段或旧镜像取；恢复消息并启动本人信号监听。 |
| 用户资料展示 | 页面 → `user-service.getCurrentUser/ensureUser/getSelfContact` → `login` → `users` | `login.publicUserView:81-91` 下发 `_id/userId/homeSchoolId/旧兼容字段/展示资料/本人消息`，不下发 `_openid/phone`；手机号仅 `getSelfContact:184-186` 本人读取。`user-service.js:26-34` 的旧 `getByOpenId/getById` 也只返回当前本人。 |
| 手机授权 | `pages/my/set/set.js:getPhoneNumber:243-274` → `getphone/index.js:15-24` → `users.phone` | `getphone` 用可信微信 OpenID 找文档并写手机号。页面缓存本人联系 `user-service.setCachedSelfContact`。手机号验证/账号恢复并未实现。 |
| 首次注册 | `pages/my/set/set.js:291-419,530-668` → `login.updateProfile:209-237` → `users.userinfo/registrationCompleted/homeSchoolId/schoolId` | 客户端选择学校、昵称/专业等；云端校验学校 active/preparing，若已有身份校且不同则拒绝。天津美院有客户端题库 `set.js:437-504`，云函数未验证答题。`registrationCompleted` 的真实性目前只代表此接口收到该参数并通过学校校验。 |
| 后续资料更新 | `set.js:615-668` → `login.updateProfile` → `users.userinfo.*` | 昵称、专业、性别、头像在服务端按字段接受；`registrationCompleted=false` 不改学校。页面头像上传另经 `login.updateProfile`。客户端保存成功后改 app 缓存。 |
| 发布操作者 | `post/post.js:365` → `post-service.runPublishTask/publishPost:184-215,81-108` → `publishPost/index.js:56-100` → `users/ss` | 云函数从 OPENID 查作者、检查 ban/限制，取作者资料和 `actor._id` 写旧作者字段；前端自报 userId/lzid 不作操作者证明。 |
| 管理操作者 | 管理页 → `admin-service` → `adminAction.readActor/readRole:124-142` → `users/admin_roles/system` | OPENID 查当前用户；旧角色按 `actor._id` 查 `admin_roles.userId`，`system.glids` 命中给 super_admin。目标永久 ID 尚未用于角色记录。 |
| 注销/异常 | `login` 有 `UNAUTHENTICATED`、`USER_NOT_FOUND` 等返回；`publishPost:67-68` 拒绝 ban | 未找到用户自助注销、删除账号后重新绑定、封禁用户不可登录的完整流程。`login.ensureUser` 对已删除用户可再次建号；该行为是否符合产品要求需确认。不能把 `ban` 当作注销。 |

特别注意：`getphone` 的手机号并不作为当前登录查询键；当前仍是单微信小程序 OpenID 映射（`login.getUser:76-79`）。`PROJECT.md:89-105` 的手机号换绑/恢复、UnionID 辅助映射是**规划**，不应描述为已实现。`users.userId` 唯一索引此前有用户报告云端创建成功，但本次未复核当前云环境。

## 3. 学校业务调用链

| 场景 | 页面/Service/云函数/集合 | 实际结果和限制 |
| --- | --- | --- |
| 首次普通进入 | `app.js:onLaunch:23-31` → `school-context-service.get/refresh:39-47,110-130` → `school-service.loadSchoolCatalog:22-40` → `schools`；`pages/index/index.js:onLoad:136-143` | 未存 currentSchoolId 时首页刷新目录后跳学校选择页。目录失败会用 `config/schools.js` 本地 `tjarts` **选项**，不会自动选中它。 |
| 学校目录 | `school-service.js:27` 读 `status in(active,preparing)`，`config/schools.js:25-43 normalizeSchool` | 数据字段接受 `_id/id/schoolId` 任一作 ID。云目录为空/不可读时退本地唯一 `tjarts`；因此“新增学校只建云记录就一定在所有客户端可见”取决于云读取规则/可用性。 |
| 主动切校 | `pages/school-selector/school-selector.js:19-66` → `school-selector-service.validateSchoolSelection/selectBrowseSchool:25-46` → `school-context-service.set:88-106` | 仅更新 `app.currentSchoolId` 和本地 `currentSchoolId`，清学校缓存并通知订阅者，不写 `users.homeSchoolId`。`school-selector-feature.js:1-16` 当前 `FORCE_ENABLED=true`，上线开关仍需产品/发布确认。 |
| 注册身份校 | `set.js:onSchoolChange:367-376,tijiao:576-627` → `login.updateProfile:216-227` → `users.homeSchoolId/schoolId` | 首次注册可设 active/preparing 学校；已有身份校不同则拒绝 `SCHOOL_CHANGE_REQUIRES_REVIEW`。`school-selector-service.selectMainSchool:48-61` 经 `app.setMainSchoolId → login.setMainSchool:200-206` 也只允许初次设校。正式换校审核不存在。 |
| 再次进入 | `school-context-service.readStoredSchoolId:20-28,refresh:110-130` | 从本地恢复 current；云目录成功且学校已不存在/状态不允许时清空并要求重新选。目录未成功时保留 pending 目标直到可验证；本地失败可用本地目录。 |
| 外部分享 A→B | `util.getPostTarget:287-303` → `plate2-lifecycle.js:onLoad:8-16` 或 `plate-zhoubian.js:93-98` → `school-context-service.set` → `post-service.getPost` → `getPublicContent.detail:205-222` | 明确 `schoolId=B` 先给页面详情请求，外部 `source=share` 可把全局 current 置 B；`homeSchoolId` 不动。冷启动目标未在目录时暂存 `pending`；云端按 B 校有效性与内容归属再验证。Batch 6 本地测试在 `tests/school-share-cold-start.test.js`，真机未验。 |
| 内部跨校消息/收藏 | `message-service.filterMessages:5-13` 不按浏览校过滤；详情路由 `getPostTargetUrl` → `post-service.getPost(collection,id,schoolId)` | 带内容学校加载，不应改变全局 current；需要逐入口真机确认所有消息、收藏、我的发布均显式带内容校。`util.getPostTargetUrl:304-322` 若调用者漏传学校会用**当前浏览校**补路由参数，存在误路由风险，服务端详情仍能拒绝错校内容。 |
| 内容列表/搜索 | `content-list-service.list:4-25` 默认 current → `getPublicContent.list:228-279` → `ss/tianmeizhoubian` | 云端校验学校 active/preparing，并按顶层 `schoolId` 过滤。旧缺校内容不会被猜为 tjarts。`post-list-service.getSearchSuggestions/getTagPostCounts:25-40` 也显式传 current。 |
| 发布到 B 校 | 发布页锁定 `snapshot.schoolId` → `post-service.runPublishTask:184-215` → `publishPost.resolveActiveSchoolId:11-23,83-100` → `ss.schoolId/ss_xx.schoolId` | 云端必须查到目标学校 active/preparing，禁止缺校时退 home/tjarts；作者 `authorSchoolId` 另取 users 身份校。旧 `_id/lzid` 兼容仍保留。 |
| 评论/投票/治理 | `comment-service.js:14-48`、`vote-service.js:14-25` 要求显式内容校；`fbpl/index.js:81-108` 从帖子真实学校校验；`adminAction.postSchoolId/scopeError:48-57,149-155` | Batch 7 已删评论/投票 Service 缺校→tjarts 路径；管理动作按**目标内容校**而非操作者 home 校判断，混合学校角色的选择在 Batch 5 修复。仍需云端/真机复核。 |

## 4. 核心字段与关联表

| 字段 | 所在位置与读写者 | 当前实际语义；二开约束 |
| --- | --- | --- |
| `users._openid` | `login.getUser/createUser:76-79,119-143`；其他云函数用 `getWXContext` 查 users | 微信小程序认证映射；不能作为新增业务唯一键或让客户端指定当前操作者。 |
| `users._id` | `login.createUser`；`publishPost:75,95` 写 `lzid/authorId`；`adminAction.readRole:136` | 文档定位与大量旧业务关联；不是永久 `userId`。新建文档 ID 用 OpenID 哈希保证同微信并发建号幂等，不应据此赋予永久业务语义。 |
| `users.userId` | `login/identity.js:newUserId/reserveUserId`、`app.applyCurrentUser`、通知信号 `_id` | 永久业务 ID；当前帖子/角色/评论仍未整体迁移。未来主身份与大学圈应复用它，不另造跨校账号 ID。 |
| `users.homeSchoolId` / `users.schoolId` | `login.setMainSchool/updateProfile:200-227`；`app.applyCurrentUser:247-250` | 前者为身份学校，后者旧镜像；只首次绑定或已授权换校能改。当前尚无审核换校接口。 |
| `currentSchoolId` | `school-context-service:20-35,88-106`、`app.getCurrentSchoolId:155-158` | 客户端会话/本地浏览学校，非 users 字段，不能用于内容归属或管理授权。 |
| `ss/tianmeizhoubian.schoolId` | `publishPost:83-100` 写，`getPublicContent:43-75,205-279` 读，`adminAction.postSchoolId:48-49` 治理 | 内容学校；单条内容单校，后续大学圈只加分发/可见范围，不改原校归属。 |
| `ss_xx.schoolId` / `authorSchoolId` | `publishPost:71-100` | 旧内容镜像和作者身份校快照；作者可跨校，二者不能互相推断。 |
| `admin_roles.userId` / `schoolIds` | `adminAction.readRole:136`、`createAdminRole:640-648` | 字段名虽是 userId，目前实际写 `users._id`；`schoolIds` 是授权校数组。迁新角色时需显式适配，不能混存无标记的 ID 类型。 |
| `user_restrictions.userId` | `publishPost.activeRestriction:37-52`、`adminAction` | 当前路径以 `users._id` 作关联；学校限制另看 `scopeSchoolId`。同样不能凭字段名认定永久 ID。 |

## 5. 现有能力复用与二开分类

分类按本次目标的具体能力判断，不按文件新旧判断。“直接复用”指当前代码机制无需先改；真实云端验收仍单列。

| 能力 | 分类 | 代码证据及判断 |
| --- | --- | --- |
| 单小程序静默建号、随机永久 userId | 直接复用 | `app.ensureCurrentUser`、`login.createUser`、`login/identity.js`；新业务直接引用现有 `userId`。 |
| 可信当前操作者解析、本人资料白名单 | 直接复用 | `login.handleUserAction` 从微信上下文解析，`publicUserView` 返回明确字段。新增敏感操作仍需各云函数自己校验。 |
| 旧测试用户首次登录补 userId | 直接复用 | `login.handleUserAction:155-162`、`identity.reserveUserId`；未上线前提下无需复杂批量回填。 |
| currentSchoolId 恢复、主动切校、缓存清理 | 直接复用 | `school-context-service:88-130`；只需验证目标页面缓存/调用。 |
| active/preparing 学校目录与基本进入/发布 | 直接复用 | `school-service:27`、`school-selector-service:7-29`、`publishPost.resolveActiveSchoolId`。 |
| 帖子/派单单校归属与跨校发布 | 直接复用 | `publishPost:83-100`；`ss` 共用保持原状。 |
| 分享冷启动目标校保留 | 小幅扩展/验证 | `school-context-service:91-96,110-130`、`plate2-lifecycle:8-16`；Batch 6 已修，本地测过，需覆盖所有外部入口与真机。 |
| 学校目录后台创建/配置 | 需要新增 | 当前 `school-service` 只读，未找到创建/改状态的管理云函数；先可由受控控制台维护，规模化运营再做 HQ 管理接口。 |
| 专业/注册资料按学校配置 | 需要调整 | `set.js:437-504` 天美题库与固定选项；新增学校可能无同样题库/专业列表，服务端当前不验证题库。需产品先定题库是否必须。 |
| 旧管理角色与跨校混合权限 | 小幅扩展/验证 | `adminAction.mergeRoleRecords/roleForSchool:109-122` 已修，可保留学校作用域判断；但目标主持人角色/任期是新增模型，不能直接改名。 |
| 手机换绑、账号找回、多端映射 | 需要新增 | `getphone` 仅绑定本微信文档；`PROJECT.md:89-105` 的恢复流程未见代码。先明确身份合并条件和高权限账户校验。 |
| 正式换校申请/审核 | 需要新增 | `login.setMainSchool/updateProfile` 拒绝已有 homeSchoolId 改动，未见审核通过后执行入口。 |
| 新业务按 userId 唯一性/关联 | 需要调整 | `publishPost:95`、`adminAction:136` 和旧互动仍用 `_id/OpenID`；按模块适配，不做全局替换。 |
| 云端集合权限、索引、学校真实记录 | 待确认 | 仓库静态代码不能证明规则生效；需控制台证据。 |

## 6. 多院校扩展操作清单

**新增一所学校的当前最小路径：**在 `schools` 建一条稳定 ID、名称、状态为 `preparing` 或 `active` 的记录，并核对 `_id/id/schoolId` 的选用。目录客户端 `school-service.loadSchoolCatalog` 自动读取；`login.isActiveSchool`、`publishPost.resolveActiveSchoolId`、`getPublicContent.schoolAvailable` 自动校验；`school-selector-service` 自动展示。**核心学校列表不必为每校改代码**。但这以客户端有权读取 `schools` 且云函数可读、真实记录键一致为前提。若目录失败，客户端仅有本地 `tjarts` 兜底（`config/schools.js:1-11`），新增学校不会出现。当前未找到后台建校/变更状态入口，需受控控制台操作。

**仍写死或半写死的配置：**`pages/my/set/set.js:437-504` 天美首次注册题库；`pages/post-zhoubian/post-zhoubian.js:944` 按“天津美术学院”读轮播；`utils/index-home.js:getBannerList` 以学校**名称**读 `lunbotu3.schooltype`；`config/schools.js` 只有天美本地兜底；`cloudfunctions/getnewlines/index.js:141` 显式给天美旧新闻内容写校 ID，属于专用功能而非全局默认。`school-selector-feature.js:2` 当前强制开放切校。`system/lunbotu3` 可在云端人工配置，但尚无通用的学校级后台管理权限/界面。学校主页、群、公告、板块/标签配置仍需后续模块。

**隔离方式：**内容列表按顶层 `schoolId` 过滤；详情要求请求校与内容校一致；发布检查学校存在且状态允许；治理以内容 `schoolId` 和授权 `schoolIds` 判断。`getPublicContent/index.js:205-279`，`adminAction/index.js:149-155,371-440`。浏览他校内容已支持，外部分享可改变 current，内部跨校详情应保留 current。云数据库客户端直读权限可能绕过云函数字段投影，必须读取真实规则才能断言隔离/隐私已上线。

## 7. 风险、事实状态与兼容要求

| 状态 | 发现、触发与影响 | 代码证据；建议验证/处置 |
| --- | --- | --- |
| **已确认的语义差异** | 搜索结果/建议以浏览校发起，但 `recordSearch` 日志写 `getActorSchoolId(user)`（home 校），跨校搜索会计入身份校热词；未绑定 home 时日志校为空，首页热词按 current 校聚合可能看不到。 | `plate4.js:627-634`、`post-list-service.js:25-40`、`login/index.js:277-297`、`home-service.js:14-20`。搜索模块实施前明确统计口径，服务端验证所传浏览校，不能让客户端任意写任意校日志。 |
| **已确认的契约缺口** | `admin_roles.userId` 实际是 `users._id`；未来直接写永久 `userId` 会查不到角色。当前旧角色自身仍按既定方式工作，不视为现行错误。 | `adminAction/index.js:136,640-648`、`CORE_ARCHITECTURE_CONTRACT.md:5-16`。主持人/RBAC 前明确新记录标记或适配路径，不无标记混写。 |
| **已确认的扩校障碍** | 轮播/旧周边与天美题库存在学校名/ID 硬编码，新增校的核心目录和内容可工作，但配置体验不能自动齐备。 | `post-zhoubian.js:944`、`utils/index-home.js:getBannerList`、`set.js:437-504`。先定配置作用域和题库规则；不重写旧发帖链。 |
| **潜在误路由** | `util.getPostTargetUrl` 在调用者缺内容校时用 current 补，跨校消息/收藏若漏传会生成错校链接；服务端会拒错校，表现为内容打不开。 | `util.js:304-322`。审计全部导航调用，优先携带内容自身 schoolId；缺校明确提示，不以当前校猜内容归属。 |
| **潜在 UI 状态差异** | `post-service.managePost/reportPost/moderatePost/toggleLike/takeOrder` 默认 current 校；跨校详情可能产生学校参数不一致，最终是否被服务端正确拒绝需逐入口测试。 | `post-service.js:50-78`。相关模块改动前用 A 浏览校/B 内容校实测，按内容校传参；勿据此断言已有越权。 |
| **潜在账号异常** | 未见自助注销/恢复路径；`login.ensureUser` 对 OpenID 无记录会新建账号，删除旧文档后永久 userId 无法自然恢复。 | `login/index.js:119-171`、`identity.js`。账号安全模块开发前定注销、重建、手机号恢复及禁止重复账号规则。 |
| **潜在目录一致性** | 客户端目录容忍 `_id/id/schoolId`，`publishPost` 云端仅按 `_id` 或 `id` 校验；若真实学校记录只有 `schoolId` 且 `_id` 不等目标 ID，客户端可选但发布可能拒绝。 | `config/schools.js:25-29`、`school-service.js:27-40`、`publishPost/index.js:11-23` 对照 `login.isActiveSchool:25-55`。用真实学校记录验证，后续统一键契约。 |
| **旧数据兼容** | 旧 `users._id/lzid/admin_roles.userId` 保留；旧内容缺顶层 `schoolId` 会不可见，旧分享缺校不猜 tjarts。项目尚未正式上线，暂无真实历史用户/内容需复杂迁移。 | `school-query-policy.js:15-20`、`getPublicContent/index.js:43-75,205-222`、`PROJECT.md` 与本轮前提。仅对仍要展示的测试数据做单独核对，不建长期回填系统。 |
| **已修复、真机待验** | Batch 5 跨校混合角色按目标校选有效角色；Batch 6 分享冷启动保留目标校；Batch 7 评论/投票 Service 缺校报错而非回 tjarts。不能重复记为未修复。 | `adminAction/index.js:109-122`、`school-context-service.js:91-96`、`comment-service.js:3-26`、`vote-service.js:4-23`；本地测试 `admin-mixed-school-roles.test.js`、`school-share-cold-start.test.js`、`content-school-service.test.js`。 |
| **需要云端验证** | `schools` 真数据及键/索引、`users.userId` 唯一索引、客户端 `schools` 读取规则、`ss/tianmeizhoubian/users` 受限读取规则、通知信号本人 watch 规则未由源码证实。 | `school-service.js:22-40`、`getPublicContent`、`message-service.js:67`；以控制台规则、脱敏样本和双账号实测核实。 |

## 8. 二开技术方案（只设计，不实施）

| 建议批次/分类 | 具体文件与函数/接口 | 字段/集合/旧数据影响 | 依赖、验收、回退 |
| --- | --- | --- | --- |
| A0 云端事实核验；待确认 | 无代码修改。读取 `schools/users/ss/admin_roles` 脱敏样本、索引、权限；核对 `login/getPublicContent` 实际部署版本 | 无字段或集合变动 | 先验证 active/preparing、三种学校键、userId 唯一索引、本人信号规则及 A/B 用户越权拒绝。形成可复查记录。 |
| A1 学校键/配置契约；小幅扩展 | 优先统一 `schools` 规范键；若真实记录必须兼容 `schoolId` 字段，则最小改 `publishPost.resolveActiveSchoolId` 与相关校验函数，核对 `login.isActiveSchool/getPublicContent.schoolAvailable`；改 `utils/index-home.js:getBannerList`、`post-zhoubian.js` 的学校配置读取 | 优先**不增集合、不迁内容字段**；可能补齐学校记录的 `id`，须受控且经批准；旧轮播数据保留 | 依赖 A0 和总部/校园配置产品决策。A/B/preparing 目录、注册、发布、详情、轮播一致；每个函数独立回退。 |
| A2 跨校入口参数检查；小幅扩展 | 审计 `util.getPostTargetUrl` 全部调用、`post-service.js:50-78` 与详情页操作；只在缺内容校的调用点补显式 `content.schoolId`，必要时收紧路由辅助函数 | 不加字段/集合；旧缺校链接可提示无法确定；不改当前浏览校 | 依赖 A0。测 A 首页→B 分享/消息/收藏→点赞/举报/接单→返回 A；首页 current 不漂移，云端拒伪造校。 |
| A3 角色 ID 与主持人基础契约；需要调整/新增 | `adminAction.readRole/createAdminRole/roleForSchool`、`admin-service`；在正式主持人功能开发时选定新记录存永久 `userId` 的显式版本/适配，旧 `admin_roles.userId=users._id` 维持可读 | 可能给新角色记录增加 `idType` 或采用明确的新集合，**两者择一需设计批准**；不在旧字段无标记混写；不批量迁移历史角色 | 依赖 A0 和主持人角色产品定义。A 校管理员/B 校审核员、无授权校、super_admin、旧 `system.glids`、权限日志全面测；独立提交回退。 |
| A4 账号恢复/换校审核；需要新增 | 未来扩 `login` 或独立受信 API：手机号验证、当前微信与新凭据映射、审核后的 `homeSchoolId` 更改；Page/Service 复用 `user-service` 与 `school-selector-service` | 是否增身份映射集合/审核集合取决于多端时序；**本轮不预定集合**。永久 `userId` 不变，旧 `_id` 关联需明确处理 | 依赖账号注销/恢复、换校证明/审批产品规则；双账号、换机、旧号不可用、高权限账号、多校历史内容验收。 |
| A5 搜索归因校修正；需要调整 | `plate4.js:627-634`、`user-service.runUserAction('recordSearch')`、`login.handleUserAction.recordSearch:277-297`、`home-service.getHotSearches` | `searchLogs.schoolId` 应记录经服务端验证的目标浏览校还是操作者 home 校，由产品定；已有测试日志可不迁 | 依赖统计口径决策。A 身份校/B 浏览校搜索后仅预期校热词变化，伪造不可写任意校；不增加正常搜索额外请求。 |
| A6 大学圈预留；现在不实施 | 未来内容分发层，复用 `users.userId` 与 `content.schoolId`；不改当前 `ss` 学校归属 | 不需新增身份字段或虚拟学校；分发/可见范围字段待大学圈正式设计 | 依赖 A1/A3、统一内容权限及产品批准。原帖子单记录、原校治理权不变。 |

## 9. 产品负责人需确认

1. **账号生命周期**：用户自助注销后能否同一微信重新建号？手机号换绑/旧手机号丢失时用哪些证明，是否允许合并两个已有 `userId`？当前仅 OpenID 映射和手机号绑定（`login/getphone`）。
2. **学校身份变更**：首次选校后更换 `homeSchoolId` 的申请人、审批人、证明、等待期与旧内容作者学校快照如何展示？当前 `login.setMainSchool/updateProfile` 直接拒绝不同校。
3. **天美注册题库**：这是临时旧体验、天美永久规则，还是未来每校都需要题库？目前仅客户端验证且其他学校跳过（`set.js:437-504`）。
4. **学校配置来源**：新校建立与 `preparing→active` 由总部控制台手动操作，还是先做 HQ 管理页？公告、轮播、群入口中总部与本校配置如何覆盖？
5. **管理员/主理人语义**：旧 `school_admin/school_moderator` 是否对应目标大/小主持人，还是保留为过渡管理角色？若新增主理人任期和跨校任命，是否允许一人多校不同角色？当前可做后者，但角色名/任期未实现。
6. **跨校搜索与运营统计**：A 校身份在 B 校浏览/搜索时，`searchLogs.schoolId` 和热词应计入 B 校还是 A 校？当前代码计入 A 校，列表按 B 校查询。
7. **大学圈时序**：按 `PROJECT.md:325-338`，V1 仅保留架构预留；是否继续保持不开发正式跨校 Feed？无需改变当前 `userId` 或单条内容原校归属。

本轮没有实施任何方案。下一步应先确认 A0 的云端事实及上述会改变数据语义的产品决策，再逐批批准最小修改。
