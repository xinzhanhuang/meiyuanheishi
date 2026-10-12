# 黑市 2.0 深度盘点 Batch G：技术基础设施、部署与历史兼容

> 2026-10-08；范围：当前工作区源码、仓库配置及已有设计文档。只作检查与计划，未连接云开发控制台、未读取线上集合规则或索引、未部署。`已确认`指当前源码事实；`云端待核实`不能由 Git 历史或本地测试替代。此前 Batch A～F 的判断均以本次源码复核为准。

## 1. 结论与证据边界

现有 `users`、`ss`（帖子与派单共用）、`schools`、`tianmeizhoubian` 和现有 Service/云函数能够作为渐进二开的底座，无需预设拆集合或整体迁移。阻碍扩大使用范围的主要因素是发布及互动入口仍接受若干客户端内部字段，以及真实云端集合权限、索引、函数版本不可从仓库确认。内容列表、详情已有服务端过滤；但客户端若能直读完整集合，该过滤不能构成保密边界。[publishPost](../cloudfunctions/publishPost/index.js)、[getPublicContent](../cloudfunctions/getPublicContent/index.js)、[home-service](../miniprogram/services/home-service.js)。

仓库未发现数据库安全规则或索引的导出配置；下文索引一律为**建议核验/候选**，不是“已建”。`users.userId` 唯一索引曾由项目负责人报告创建并完成真实登录验证，当前云环境的索引状态仍需再次核对。`adminAction` 混合学校角色修复和 `getPublicContent` 置顶投影虽在本地源码，部署状态待核实。[adminAction:109-142](../cloudfunctions/adminAction/index.js)、[getPublicContent:272](../cloudfunctions/getPublicContent/index.js)。

## 2. 数据库集合清单与字段契约

下表是源码中实际引用的 20 个集合。`索引/规则`列的“无证据”表示仓库无可证明线上配置的文件；并不表示云端没有。字段仅列本轮能定位的核心字段，其余按对应实现核对。读写位置是主要入口，不代表唯一入口。

| 集合 | 用途与核心字段 | 主要读/写入口 | 身份、学校关联 | 索引/规则证据及扩展 |
|---|---|---|---|---|
| `users` | `_id`, `_openid`, `userId`, `phone`, `userinfo`, `registrationCompleted`, `homeSchoolId`, 兼容 `schoolId`, `wenzhang`, `message`, `dzmessage`, `msgnb`, `ban`, `logintime` | [login](../cloudfunctions/login/index.js)、[publishPost](../cloudfunctions/publishPost/index.js)、评论/点赞/管理函数；[home-service:24](../miniprogram/services/home-service.js) 客户端计数 | `_openid` 登录映射，`userId` 永久业务身份；旧互动/管理仍用 `_id` | 唯一 `userId` 为人工报告，当前环境待核；全量文档权限待核；新功能不以 `_id` 作为永久身份 |
| `ss` | 帖子与派单；`schoolId`, `postType`, `status`, `moderationStatus`, `time`, `ss_xx`（作者、评论、互动、派单状态等） | [publishPost](../cloudfunctions/publishPost/index.js)、[getPublicContent](../cloudfunctions/getPublicContent/index.js)、[adminAction](../cloudfunctions/adminAction/index.js)、`fbpl/dianzan/VoteOption/ordernotice` | 顶层 `schoolId` 是内容归属；`ss_xx.schoolId` 旧镜像；`ss_xx.lzid` 旧作者 `users._id` | 无线上索引/规则证据；将来大学圈宜复用同一文档和互动，不复制帖 |
| `tianmeizhoubian` | 周边内容及编辑；`schoolId`, `ss_xx.zilei/type/checked/fujian` 和联系方式/位置等 | [publishPost](../cloudfunctions/publishPost/index.js)、[getPublicContent](../cloudfunctions/getPublicContent/index.js)、`fbzbpj`、[adminAction](../cloudfunctions/adminAction/index.js) | 顶层内容学校；旧作者 ID | 无证据；公开商家联系方式与私人派单联系信息应区分 |
| `schools` | `id/schoolId/_id`, `status`, 学校名称等目录字段 | [school-service:27](../miniprogram/services/school-service.js) 客户端读取；[login:30-45](../cloudfunctions/login/index.js)、[getPublicContent:23-32](../cloudfunctions/getPublicContent/index.js)、[publishPost:15-19](../cloudfunctions/publishPost/index.js) | `active` 与 `preparing` 均可使用；不以学校名作归属键 | 线上主键形态、唯一性及目录读权限待核；多种别名查询是兼容成本 |
| `system` | `system01` 公开配置及旧 `glids`、`001` 等 | [login:186-187](../cloudfunctions/login/index.js)、[adminAction:131](../cloudfunctions/adminAction/index.js)、`checknotice/getworkmessage/update_post_status` | `glids` 为旧管理身份路径 | 配置读写规则、旧名单与新角色映射待核；不宜直接删除 |
| `lunbotu3` | 轮播/广告；`schoolId`, `schooltype` 等 | [home-service:37](../miniprogram/services/home-service.js)、[post-zhoubian](../miniprogram/pages/post-zhoubian/post-zhoubian.js) | 按学校查询，仍有学校名称查询路径 | 权限/索引无证据；新增学校需核对名称配置 |
| `VoteOption` | 选项 `id`（帖子 ID）、`voteNumber`, `schoolId` | [publishPost:163](../cloudfunctions/publishPost/index.js)、[VoteOption](../cloudfunctions/VoteOption/index.js) | 选项关联 `ss._id` | 无证据；计数与记录并发核验 |
| `VoteRecord` | `voteItemId`, `voterId`, `schoolId` | [VoteOption:62,95,116](../cloudfunctions/VoteOption/index.js) | 当前 `voterId` 为 OpenID，历史唯一性依赖此语义 | 无证据；候选唯一 `(voteItemId,voterId)`，需先清理重复测试数据 |
| `user_notification_signals` | `_id=userId`, `_openid`, `userId`, `version`, `updatedAt` | [message-service:67](../miniprogram/services/message-service.js) watch、[notification-signal](../cloudfunctions/login/notification-signal.js) 及通知函数 | 新信号用永久 `userId`，`_openid` 支持仅本人读取规则 | 客户端本人只读/监听且禁止写的**线上规则未核实**；文档键可供点查 |
| `admin_roles` | `userId`, `role`, `schoolIds`, `active` | [adminAction:136,635-648](../cloudfunctions/adminAction/index.js) | **此处 `userId` 实际是 `users._id`**，不同于 2.0 永久 ID | 无证据；候选 `(userId,active)`；历史记录不可直接解释为 `users.userId` |
| `admin_logs` | `actorId`, `requestId`, `schoolId`, `createdAt`, 前后状态 | [adminAction:195-216,572-579](../cloudfunctions/adminAction/index.js) | `actorId` 为旧文档 ID | 无证据；幂等性和日志保留期需核 |
| `user_restrictions` | `userId`, `active`, `scopeSchoolId`, `type`, 有效期 | [adminAction:262,451-493](../cloudfunctions/adminAction/index.js)、[publishPost:40](../cloudfunctions/publishPost/index.js)、互动函数 | 当前 `userId` 为旧文档 ID，`*` 表示全局 | 无证据；按用户/有效状态/范围核验 |
| `moderation_requests` | `targetUserId`, `schoolId`, `status`, 处理人 | [adminAction:517-539](../cloudfunctions/adminAction/index.js) | 旧文档 ID、学校作用域 | 无证据；新主持人权限须约束学校/板块 |
| `appeals` | `targetUserId`, `restrictionId`, `status` | [adminAction:285-297,549-564](../cloudfunctions/adminAction/index.js) | 旧文档 ID 与限制关联 | 无证据；跨校查看权限需核 |
| `searchLogs` | `searchText`, `schoolId`, `timestamp` | [login:261](../cloudfunctions/login/index.js) 写；[home-service:16](../miniprogram/services/home-service.js) 客户端聚合；`getSearchSuggestions/aggregateSearchKeywords` 读 | 搜索学校取值需与浏览学校核对 | 无证据；客户端聚合权限待核；候选学校+时间/关键词 |
| `search_keywords` | `keyword`, `schoolId`, 统计次数等 | [aggregateSearchKeywords:53-76](../cloudfunctions/aggregateSearchKeywords/index.js) 写 | 学校维度热词 | 无证据；聚合任务调用和去重核验 |
| `work_queue` | 校园新闻/工作队列；`schoolId`, `created_at`, 状态 | [getnewlines:10](../cloudfunctions/getnewlines/index.js)、[getworkmessage:11](../cloudfunctions/getworkmessage/index.js) | 旧默认学校来源需隔离 | 无证据；非核心 2.0 内容，不因存在就默认复用 |
| `fetch_states` | 抓取进度、来源 | [getnewlines:11](../cloudfunctions/getnewlines/index.js) | 非用户集合 | 无证据；定时任务并发核验 |
| `ssss` | 旧 AI 新闻内容 | [AiNews:6](../cloudfunctions/AiNews/index.js) | 无明确 2.0 多校契约 | 无证据；不是未来 AI 审核实现 |
| `tj` | 旧留言/历史动态集合 | `fbpl/fbzbpj/delete/ordernotice` 的动态集合路径、`look` | 旧字段及学校作用域可能不完整 | 无证据；保留兼容前须核实真实数据和调用是否仍可达 |

动态集合名及直接客户端访问应与实际线上规则一起审核；完整直读若开放，云函数字段白名单无法阻止绕过。[getPublicContent:205-272](../cloudfunctions/getPublicContent/index.js)、[home-service:16-37](../miniprogram/services/home-service.js)。

## 3. 云函数调用与权限矩阵

仓库共 24 个云函数目录。下面的“入口”是代码可见路径，线上是否部署/可调用待核；`上下文`表示服务端从 `cloud.getWXContext()` 或复用的登录查询取得操作者，不能理解为所有请求参数都已验证。

| 云函数 | 调用入口与集合 | 当前权限/正确性边界及需核项 |
|---|---|---|
| `login` | `user-service/config-service/app`；`users/schools/system/searchLogs` | OpenID 定位用户、生成 `userId`、白名单返回；更新动作权限和搜索学校来源复核 [login:76-143,186-287](../cloudfunctions/login/index.js) |
| `getphone` | 注册页面；`users` | 微信可信手机号凭证与当前用户映射，线上授权核验 |
| `publishPost` | `post-service`；`users/ss/tianmeizhoubian/VoteOption/schools` | 可信 OpenID 定位作者，但嵌套发布字段仍可由客户端注入；编辑学校可变，见 §5 [publishPost:64-83,118-125](../cloudfunctions/publishPost/index.js) |
| `getPublicContent` | `content-list-service/post-service`；`schools/users/ss/tianmeizhoubian` | 列表/详情/作者编辑读取有学校和字段过滤；数据库规则须阻止绕过 [getPublicContent:205-272](../cloudfunctions/getPublicContent/index.js) |
| `fbpl`, `fbzbpj` | `comment-service`；内容、`users`、通知信号 | 操作者经 OpenID，但父评论和客户端回复目标/展示资料尚需收口 [fbpl:81-170](../cloudfunctions/fbpl/index.js)、[fbzbpj:98-185](../cloudfunctions/fbzbpj/index.js) |
| `dianzan` | `comment-service/post-service/部分页面`；内容、`users` | 旧参与者数组和计数、通知信号；重复提交及学校校验需并发测试 |
| `VoteOption` | `vote-service`；`ss/VoteOption/VoteRecord/users` | 新分支有记录校验；旧 `legacyVote` 可直接加计数，`voterId` 仍 OpenID [VoteOption:32-49,55-129](../cloudfunctions/VoteOption/index.js) |
| `ordernotice` | `post-service`；`ss/tj/users` | 可信接单者查询，但请求决定集合/联系方式，需校验真实派单及联系资料 [ordernotice:36-87](../cloudfunctions/ordernotice/index.js) |
| `delete` | `post-service/comment-service/旧页面`；`ss/tj/users` | 旧作者/管理员兼容，逐 action 复核目标学校与权限 |
| `jubao`, `jubaoplus` | `post-service/页面`；内容/`users/system` | 举报与旧管理路径；幂等、治理学校、旧 glids 权限核验 |
| `look` | `post-service`；`ss/tianmeizhoubian` | 按客户端参数增加浏览量，无可信身份/频控，指标可刷 [look:8-59](../cloudfunctions/look/index.js) |
| `adminAction` | `admin-service`；管理五集合及业务集合 | 可信操作者 + 学校角色权限 + 日志；跨校混合角色修复在本地，云端版本待核 [adminAction:109-216,635-665](../cloudfunctions/adminAction/index.js) |
| `checknotice`, `update_post_status` | 旧管理入口；`system/users/tianmeizhoubian` | 沿用 `system.glids`，并非新 RBAC/统一日志；调用可达性与旧权限范围核验 [checknotice:23-77](../cloudfunctions/checknotice/index.js)、[update_post_status:28-96](../cloudfunctions/update_post_status/index.js) |
| `getworkmessage` | `work-service/post-service`、定时任务；`work_queue/ss/system/users` | 旧 glids 与定时执行路径并存，学校与动作授权核验 [getworkmessage:34-103](../cloudfunctions/getworkmessage/index.js) |
| `getTagPostCount`, `getSearchSuggestions` | `post-list-service`；`ss/searchLogs` | 学校参数校验，聚合数量/搜索范围与频次核验 [getTagPostCount:26-47](../cloudfunctions/getTagPostCount/index.js)、[getSearchSuggestions:23-46](../cloudfunctions/getSearchSuggestions/index.js) |
| `checkStr`, `checkImg` | `comment-service/post-service`；微信审核能力 | 前端触发的发布前审核；`publishPost` 自身未强制复核，直接调用可绕过流程 |
| `aggregateSearchKeywords` | 定时/后台调用待核；`searchLogs/search_keywords` | 源码可写聚合结果；触发器与外部调用限制待核 [aggregateSearchKeywords:15-76](../cloudfunctions/aggregateSearchKeywords/index.js) |
| `getnewlines`, `AiNews` | 定时/后台调用待核；`work_queue/fetch_states/ssss` | 旧外部抓取/生成链路，不等同 2.0 AI 审核；调用限制、密钥环境变量与默认学校待核 [getnewlines:10-11,141](../cloudfunctions/getnewlines/index.js)、[AiNews:6](../cloudfunctions/AiNews/index.js) |

## 4. 不可随意改写的历史契约

| 字段 | 真实含义与写入/读取 | 兼容要求 |
|---|---|---|
| `users._id` | 数据库文档 ID；`admin_roles.userId`, 旧 `ss.ss_xx.lzid`、通知目标及管理日志仍引用它 [adminAction:125-142,645-648](../cloudfunctions/adminAction/index.js)、[publishPost:64-73](../cloudfunctions/publishPost/index.js) | 不能在旧关联中直接换成永久 `userId`；新增业务用 `userId`，边界显式转换 |
| `users.userId` | 登录函数服务端生成并检查碰撞，给 2.0 身份及通知信号使用 [login:119-143](../cloudfunctions/login/index.js) | 创建后不变；核对云端唯一索引与重复测试用户 |
| `_openid` | 微信小程序认证映射，登录云函数按它找 `users` [login:76](../cloudfunctions/login/index.js) | 不作为新增业务主键；仅认证及必要的云数据库本人规则 |
| `admin_roles.userId` | 名称易误读，当前关联 `users._id` [adminAction:136,645-648](../cloudfunctions/adminAction/index.js) | 后续角色扩展须保持旧记录可读，另行设计过渡，不批量改写 |
| `ss.ss_xx.lzid` | 旧作者 `users._id`，互动/内容链路仍读；顶层 `authorId` 等新字段见发布实现 [publishPost:73-100](../cloudfunctions/publishPost/index.js) | 保留旧帖子、通知、个人发布关联；不全局替换 |
| `homeSchoolId` / 兼容 `users.schoolId` | 绑定学校写入登录函数；旧字段仍镜像 [login:200-226](../cloudfunctions/login/index.js) | 主身份学校不随浏览/分享切校；新增学校需核学校目录记录 |
| `currentSchoolId` | 会话/本地浏览学校，不是 `users` 字段；由学校上下文 Service 管理 [school-context-service](../miniprogram/services/school-context-service.js) | 切校后列表缓存按学校隔离；不决定跨校详情归属 |
| 内容顶层 `schoolId` / `ss_xx.schoolId` | 顶层是内容治理归属，嵌套为旧结构镜像 [publishPost:73-100](../cloudfunctions/publishPost/index.js) | 发布显式传学校并经服务端校验；大学圈仅增加分发作用域，原学校不变 |
| `schooltype` | 旧周边/轮播按学校名称查询 [home-service:37](../miniprogram/services/home-service.js) | 不能当规范学校 ID；新增学校前核对历史查询和配置 |

项目未正式上线，历史主要为测试数据，故不建议复杂全量回填；但未查真实数据前，仍需保留旧关联并做样本验证。未来主持人角色应以明确的学校/板块授权检查内容顶层 `schoolId`；大学圈不改变作者身份与内容治理学校。

## 5. 安全及数据正确性风险登记

| 级别/状态 | 源码证据、触发条件与影响 | 解决方向/验证 |
|---|---|---|
| P0 已确认源码问题 | `publishPost` 用客户端 `event.ss_xx` 整体合并，只覆盖少数作者字段；可注入内部评论、互动、举报、派单状态等嵌套值 [publishPost:73-100](../cloudfunctions/publishPost/index.js) | 服务端发布字段白名单及内部状态初始化；恶意参数/旧内容类型回归 |
| P0 已确认源码问题 | `ordernotice` 集合/内容类型由请求路径决定，未证明文档确为派单；`takeorderphone` 可用客户端值 [ordernotice:41-87](../cloudfunctions/ordernotice/index.js) | 根据服务端内容类型、学校、状态与可信资料决定接单；双账号并发测试 |
| P0 已确认源码问题 | `fbpl/fbzbpj` 父评论不存在时仍可能使用客户端 `bhfid` 写通知，展示名/头像也取请求；可误通知或冒名 [fbpl:115-170](../cloudfunctions/fbpl/index.js)、[fbzbpj:129-185](../cloudfunctions/fbzbpj/index.js) | 服务端从实际评论树解析回复目标，缺父项拒绝；资料从已认证用户读取；通知回归 |
| P0 依赖云端验证 | 列表/详情函数过滤私密字段，但客户端完整直读 `ss/tianmeizhoubian/users` 若在线上允许，过滤可绕过；通知信号需本人只读监听、禁止客户端写 [getPublicContent:164-217](../cloudfunctions/getPublicContent/index.js)、[message-service:67](../miniprogram/services/message-service.js) | 导出线上集合安全规则，用两账号验证允许/拒绝，不擅自放宽权限 |
| P0/P1 已确认源码问题 | 发布审核由客户端先调 `checkStr/checkImg`，`publishPost` 未强制校验审核结果；绕过客户端即可尝试直接发布 [publishPost:64-151](../cloudfunctions/publishPost/index.js) | 产品确定同步审核底线及失败策略；服务端校验/异步复核设计后实施 |
| P1 已确认源码问题 | 周边编辑仅校验作者后用新请求的 `schoolId` 生成更新字段，可改变原内容学校 [publishPost:118-125](../cloudfunctions/publishPost/index.js) | 编辑锁定原文学校，拒绝跨校改写；作者/非作者双校测试 |
| P1 已确认源码问题 | `VoteOption` 旧投票分支直接递增，缺重复记录限制 [VoteOption:32-49](../cloudfunctions/VoteOption/index.js) | 核旧调用是否可达，保持旧票数据兼容后收口；并发/重复点击测试 |
| P1 已确认源码问题 | `look` 依客户端 `type/num/id` 更新浏览数，无身份或去重，易刷量 [look:8-59](../cloudfunctions/look/index.js) | 未来热门依赖前增加限流/去重；先采样真实调用 |
| P1 已确认源码问题 | `login.recordSearch` 与当前浏览学校来源需核：跨校浏览时可能将搜索记到用户绑定学校 [login:261-278](../cloudfunctions/login/index.js) | 以明确浏览学校记录并校验学校，热词回归 |
| P1 潜在/云端待核 | `getnewlines/AiNews/aggregateSearchKeywords` 有后台写入和外部消耗；未见统一调用者授权证据 | 核云端触发器、可调用性、环境变量和执行频率；不要仅凭目录判定正在运行 |
| P1 已修复但未核部署 | `adminAction` 已按目标学校选择混合角色，未发现原跨校合并问题仍在当前源码 [adminAction:109-152](../cloudfunctions/adminAction/index.js) | 比对云端函数版本并做 A 管理员+B 审核员允许/拒绝矩阵 |
| P1 旧兼容风险 | `checknotice/update_post_status/getworkmessage` 等使用 `system.glids` 旧管理路径，日志与新 RBAC 不完全统一 [checknotice:23-77](../cloudfunctions/checknotice/index.js)、[update_post_status:28-96](../cloudfunctions/update_post_status/index.js) | 先确认入口是否可达、人员名单及学校限制，再决定与 `adminAction` 的过渡 |

重复提交及并发风险还需针对 `ss` 嵌套评论数组、点赞计数、票数和接单状态做真实云端双账号压测；事务存在不等于所有派生计数绝不会错。通知写入失败的补偿依赖前台同步，须验证信号和 `users.message` 的一致性。

## 6. 查询成本、候选索引与测量计划

不提供虚构耗时。以下为从查询条件推导的**候选**，应先取控制台索引、Explain/慢查询和真实请求样本，再决定创建。索引是否支持嵌套字段、`or` 和排序须按云数据库实际能力核对。

| 路径及源码 | 查询/潜在成本 | 候选索引与必须测的数据 |
|---|---|---|
| 首页和列表 [getPublicContent:228-272](../cloudfunctions/getPublicContent/index.js) | 每请求学校校验最多 `_id/id/schoolId` 多次、可选当前用户查询、一次内容查询；普通列表读取完整文档再投影，嵌入评论可能放大传输 | `ss(schoolId,status,moderationStatus,time,_id)` 及内容类型/板块变体；记录每次函数 DB 次数、扫描/返回文档数、文档字节、冷/热启动、首屏总耗时 |
| 置顶 [getPublicContent:253-272](../cloudfunctions/getPublicContent/index.js) | 已加 `.field()`，只在此路径试验；是否减少计费/耗时尚无真机云端数据 | 同列表过滤+置顶排序字段；对比旧/新返回快照及 DB 获得字节和总时延 |
| 深分页与热门 [getPublicContent](../cloudfunctions/getPublicContent/index.js) | `skip` 深页、浏览量排序和多分支过滤可能变慢；热门双列表/首页置顶可能重复查学校用户 | 学校+审核+浏览量/时间候选；采集页号、扫描文档、返回体积、并行请求时间线 |
| 派单、周边 [getPublicContent:253-268](../cloudfunctions/getPublicContent/index.js) | 派单仍在 `ss`；周边按 `checked/zilei/type` 过滤 | `ss(schoolId,postType,time)`, `tianmeizhoubian(schoolId,ss_xx.checked,ss_xx.zilei,ss_xx.type,time)`，以真实查询解释验证 |
| 学校目录与切校 [school-service:27](../miniprogram/services/school-service.js) | 目录缓存减少重复读；异步恢复与跨校缓存需隔离 | `schools(id/schoolId)` 唯一性核验；测冷启动目录次数与切校缓存键 |
| 搜索/标签 [getSearchSuggestions:23-46](../cloudfunctions/getSearchSuggestions/index.js)、[getTagPostCount:26-47](../cloudfunctions/getTagPostCount/index.js) | 搜索日志聚合；标签计数每标签多次 count，学校数增加后调用/扫描可能放大 | `searchLogs(schoolId,timestamp/searchText)`、`ss(schoolId,ss_xx.choosetitle,time)`；测标签数、count 数和时延 |
| 互动/通知 [VoteOption:93-129](../cloudfunctions/VoteOption/index.js)、[message-service:67](../miniprogram/services/message-service.js) | 嵌入评论和参与者数组写热点；信号单文档 watch，变化后拉 `login.getUserUpdates` | `VoteRecord(voteItemId,voterId)` 唯一候选、`user_notification_signals._id` 点查；测并发重复票/通知延迟/重连次数 |
| 管理与队列 [adminAction:136,195,262](../cloudfunctions/adminAction/index.js)、[getworkmessage:56](../cloudfunctions/getworkmessage/index.js) | 角色/限制/日志/队列学校过滤及排序 | `admin_roles(userId,active)`, `admin_logs(actorId,requestId)/(schoolId,createdAt)`, `user_restrictions(userId,active,scopeSchoolId)`, `work_queue(schoolId,created_at)`；核查询计划 |
| 首页配置 [home-service:16-37](../miniprogram/services/home-service.js) | 轮播直读、`users` count、热词聚合并行；权限收紧可能影响现功能 | `lunbotu3(schoolId,schooltype)` 等候选；采集首屏瀑布与失败降级，先核读规则 |

大学圈将来宜基于同一 `ss` 文档增加分发范围查询，并在设计时验证复合索引、审核/隐藏在两个流中的一致性；现在不新增字段或索引。搜索、首页、详情真机基线按 p50/p95、请求次数、云函数 DB 次数、返回字节分别记录 A/B/preparing 校、已登录/游客、冷/热启动。[Batch E](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md)。

## 7. 环境、部署和云端事实核验

小程序在 [app:13-17](../miniprogram/app.js) 初始化云环境，[cloud-env](../miniprogram/config/cloud-env.js) 按 AppID 映射两套环境；[project.config.json](../project.config.json) 有当前 AppID、基础库版本和云函数根目录。多数函数使用 `cloud.DYNAMIC_CURRENT_ENV`，`AiNews` 使用隐式 `cloud.init()`；云存储引用及旧消息模板可能带特定环境/正式态配置，应逐一审视。仓库无统一部署脚本或线上版本清单；多数函数 `package.json` 使用不同范围的 `wx-server-sdk`，少数带锁文件，未从仓库确认云端 Node 运行时、实际依赖及触发器配置。两套 AppID/环境映射不等于已有完整测试/生产隔离，账号、集合和权限隔离仍待核。[cloudfunctions](../cloudfunctions)。

部署通常由微信开发者工具分别上传云函数/小程序；只改 Git 不会更新云端。特别核对：`adminAction` 混合角色修复、`getPublicContent` 置顶 `.field()`、Batch 1 通知信号写入和 `login` 版本。仓库中 `getnewlines/getworkmessage/AiNews` 的 `config.json` 可见定时配置，但**是否启用及上次运行**只能由控制台确认。不要依据本地提交宣称线上安全或性能改善。

**必须从云端导出的事实：**每个环境的 AppID/环境 ID 对应关系；24 个函数的部署版本、运行时、环境变量和触发器；20 个集合是否实际存在、文档量与样本字段；全部集合的读写安全规则；索引列表及唯一约束；云存储权限；当前小程序体验版/正式版版本；日志、监控与告警；定时任务调用身份；是否有生产/测试用户和数据隔离；备份与恢复点。尤其用普通账号 A/B 验证 `users/ss/tianmeizhoubian/user_notification_signals` 的跨账号读取、信号写入是否被拒绝。

## 8. 二开前置任务与顺序

| 优先级 | 任务及前置依赖 | 验收 |
|---|---|---|
| P0 | 导出并核对线上权限/索引/函数版本，先建立环境事实；涉及全模块 | 两环境配置清单、两账号权限允许/拒绝矩阵、部署 commit 可追溯 |
| P0 | 发布白名单和服务端审核底线；依赖内容字段契约及产品审核策略 | 伪造内部字段/跳过审核请求拒绝，旧内容类型发布与 `users.wenzhang` 正常 |
| P0 | 评论父项、身份资料、接单类型/联系方式服务端校验；依赖现有旧字段语义 | 伪造 `bhfid/postType/takeorderphone` 拒绝，正常通知与接单/重开仍正常 |
| P1 | 核对旧 `system.glids` 管理入口与 `adminAction` 部署、审计覆盖；依赖云函数调用日志 | 跨校混合角色矩阵、旧总部管理员兼容且无跨校提权 |
| P1 | 学校记录唯一性/别名与发布、浏览一致性；依赖真实 `schools` 样本 | 新增 active/preparing 学校无代码硬编码，目录/发布/详情同校 |
| P1 | 编辑学校锁定、投票旧分支/重复提交、搜索学校归属；依赖对应业务样本 | 跨校编辑拒绝，重复票/热词学校正确 |
| P1 | 基于实际慢查询决定多校/大学圈索引；依赖性能基线及未来分发契约 | A/B/preparing 冷热首屏、翻页、搜索 p50/p95、返回字节与查询计划 |
| P2 | 浏览量防刷、旧抓取/AI 新闻任务去留、字段命名与长期身份迁移；依赖产品决策 | 指标可解释、无无效任务支出、兼容方案单独审批 |

## 9. 回归、上线及回滚建议

先在隔离环境复刻必要集合、索引、规则与函数版本，再按“云函数兼容发布 → 两账号权限/功能回归 → 小程序体验版 → 生产”验证；数据库规则调整须用拒绝测试证明不泄漏，并用允许测试证明旧功能不退化。回归覆盖：首次/旧测试用户登录、注册/绑定/切校、A/B/preparing 内容读写、跨校分享、普通帖/派单/周边发布编辑删除、评论回复/马住/点赞收藏/投票/举报、接单/重开与私密数据、通知信号 watch/前后台恢复、各级管理角色与日志、搜索/热门/轮播、冷/热首屏和翻页。每步记录环境、函数版本、规则版本、测试账号和时间。

回滚准备：保留部署前函数包、权限规则和索引快照及数据备份；Git 的 `legacy-baseline` 与阶段提交仅能回退源码，不能回退云端配置或数据。按兼容优先次序恢复上一个函数版本/规则/小程序版本，确认旧字段继续可读；不要直接整体 `git reset --hard` 或未评估新写入数据就降级函数。若规则收紧造成旧直读失效，优先恢复经过审核的最小必要读取路径并重新验证，不以放开完整 `users`/派单隐私作为捷径。

## 10. 需产品负责人确认的技术决策

1. 发布前最低审核策略：服务端同步阻断哪些风险、审核服务不可用时如何处理，以及后续 AI 异步复核边界。[PROJECT](../PROJECT.md)
2. 派单联系方式：哪些是用户主动公开给访客的字段，哪些仅作者/当前接单人可见；重开后的旧接单人权限撤销时点。[Batch B](DEEP_DIVE_B_CONTENT_LIFECYCLE.md)
3. `tj` 留言、旧 AI 新闻/抓取和 `system.glids` 管理入口是否仍为必须保留的线上功能；在确认前不删除。[Batch D](DEEP_DIVE_D_ADMIN_MODERATION.md)
4. 大学圈是否允许派单分发、跨校搜索范围与隐藏内容在两个信息流的共同失效规则。[Batch E](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md)
5. 测试与正式环境的实际隔离方式、部署审批人和可接受的回滚窗口；在真实云端核验前不能确定。[cloud-env](../miniprogram/config/cloud-env.js)
