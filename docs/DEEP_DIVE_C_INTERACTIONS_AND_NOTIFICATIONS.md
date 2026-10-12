# 黑市 2.0 深度盘点 Batch C：互动与通知

> 2026-10-08；依据当前工作区代码，参考 `PROJECT.md`、现有架构文档及 Batch A/B。本文是 Inspect + Document + Plan，不代表云端权限或真机验收。定位均为当前代码位置；旧版行为仅作兼容背景，不代替现行实现。

## 1. 结论与状态口径

现有 `ss` 嵌入式互动、事务化点赞/举报/接单和 `users.message` / `users.dzmessage` 消息可作为二开母体。互动的参与者大多仍写 `users._id`，通知正文也挂在 `users._id` 文档；轻量实时信号以稳定 `userId` 作键，形成兼容桥。未来唯一性应逐项改用 `userId`，不应全局替换历史数组。学校归属以内容的 `schoolId`（或旧镜像 `ss_xx.schoolId`）为准，`currentSchoolId` 不能代替内容学校。`PROJECT.md:83-96, 126-128, 178-198, 325-336, 626-657` 是目标，当前代码尚未完整实现身份、大学圈和统一事件通知层。

下文分类：**直接复用**指目前逻辑可继续使用；**小幅扩展**指现有链路可加能力；**需要调整**指存在明确障碍；**需要新增**指现无实现；**待确认**指需云端或产品核定。

## 2. 互动完整链路

| 互动 | 页面 → Service → 云函数 → 数据库 → 通知 | 身份、学校与现状 | 分类 |
| --- | --- | --- | --- |
| 普通评论/回复 | `miniprogram/utils/plate2-comments.js:80` → `services/comment-service.js:14-21` → `cloudfunctions/fbpl/index.js:39-110` → `ss.ss_xx.huifunr/huifunb`；作者、回复对象及马住者消息写 `users.message`，随后 bump 信号（`fbpl/index.js:126-166, 283-339`） | 服务端 OpenID 查 `users`，评论 `plrid=users._id`；内容自身校验学校，通知携 `schoolId`。回复定位依赖旧评论作者/时间。 | 小幅扩展；父评论缺失见 §6 |
| 周边评论/回复 | `utils/plate-zhoubian-comments.js:24` → `comment-service.js:23-28` → `fbzbpj/index.js:26-123` → `tianmeizhoubian`/旧 `tj` 的嵌入评论 → `users.message` + 信号（`fbzbpj/index.js:140-181, 293-332`） | 同上；旧留言类型由请求决定目标集合，具体权限与集合规则需云端复核。 | 小幅扩展；父评论缺失见 §6 |
| 帖子/评论点赞与取消 | 详情 `utils/plate2-interactions.js:7-76`、列表页交互 → `services/post-service.js:71-75` / `comment-service.js:44-48` → `cloudfunctions/dianzan/index.js:29-180` → `ss.ss_xx.dianzanid/dianzannb` 或评论 `dianzhanID/pldianzannb` → 点赞时 `users.dzmessage` + 信号，取消时无通知 | 事务切换；演员由可信 OpenID 映射 `_id`，不是请求的 `dzrid`。学校按实际内容检验，可拒绝显式不匹配。通知展示名/头像仍取客户端请求。 | 直接复用事务切换；展示资料需要调整 |
| 收藏/取消收藏（马住） | `utils/plate2-interactions.js:81-` → `post-service.js:66-69` → `dianzan/index.js:184-202` → `ss.ss_xx.Mazhu` | 数组保存旧 `_id`；当前没有“收藏成功”独立通知。`fbpl` 后续从内容读取 Mazhu 并向收藏者发新评论通知（`fbpl/index.js:33-37, 314-322`）。 | 直接复用；未来唯一性小幅扩展 |
| 投票与记录 | `utils/plate2-vote.js:4-27` → `services/vote-service.js:10-26` → `cloudfunctions/VoteOption/index.js:51-130` → `VoteOption.voteNumber`、`VoteRecord`、`ss.votepeopleNumber`；未发现投票通知 | v2 事务按可信 OpenID 查记录和限额，写 `voterId=openid`、`_openid`、`schoolId`；内容学校校验。旧版 `legacyVote` 仅递增计数（`VoteOption/index.js:32-49`），保留旧客户端协议，重复投票防护弱。`DEFAULT_SCHOOL_ID` 声明存在但未见有效使用。 | v2 复用；旧入口与新 `userId` 唯一性需要调整 |
| 普通举报 | `utils/plate2-management.js:21-104` → `post-service.js:56-59` → `cloudfunctions/jubao/index.js:20-95` → 内容 `ss_xx.jubao`、违规计数/文章记录；达到阈值给作者 `users.message` + 信号 | 服务端 OpenID 映射 `_id` 去重，实际内容学校校验；页面成功后才本地加数。只在阈值处理时通知，不是每次举报都通知。 | 直接复用基础举报；治理事件小幅扩展 |
| 管理举报/处理 | `post-service.js:61-64` → `jubaoplus/index.js:20-86`（旧管理员路径）或管理页面 → `adminAction/index.js:420-440` → 内容状态、`admin_logs` / 旧违规消息 | `jubaoplus` 对旧 `system.glids` 鉴权并向作者发消息；`adminAction` 按内容学校授权、记审计，但未见统一用户消息写入。两条治理链路须分清。 | 需要调整（统一产品行为） |
| 派单接单 | 详情按钮 → `post-service.js:76-79` → `cloudfunctions/ordernotice/index.js:32-116` → `ss.ss_xx.orderdetail.takeorder/takeorderid/takeorderphone/takeordername`，同事务写作者 `users.message`，再 bump 信号，条件满足时尝试小程序订阅消息 | 服务端 OpenID→`users._id`，学校从内容检验；事务拒绝已接单和自己接单。`ordernotice` 当前未明确验证目标内容确为派单，属已确认问题。 | 需要调整目标类型校验 |
| 派单重新开放 | 详情 `utils/plate2-management.js:127-143` → `post-service.managePost` → `cloudfunctions/delete/index.js:86-95` → 清空 `takeorder` 与接单人 ID/电话；未见通知 | 作者/管理员权限由 `delete` 执行；重新加载详情时旧接单人不再取得私密字段（`getPublicContent` 当前权限路径）。旧界面“结束/恢复”与目标 V1 状态表述需要产品确认。 | 直接复用状态操作；语义待确认 |

评论删除经 `comment-service.js:39-42` → `delete/index.js:130-194`，没有撤回既有通知的路径；保留旧评论树和历史 ID。周边评分经 `comment-service.js:31-36` → `fbzbpj`，本轮不当作点赞或通知新模型。内容详情所需已点赞/收藏/投票状态由当前详情读取与投票接口提供，不能只看本地按钮状态（`post-service.js:29-40`，`utils/plate2-data.js:32`）。

## 3. 身份、学校与失败恢复

| 位置 | 当前字段/规则 | 二开边界 |
| --- | --- | --- |
| `users` | `_openid` 仅供服务端识别；`_id` 是旧互动数组、评论作者、消息接收文档 ID；`userId` 用于 2.0 账号和信号（`login/index.js:76-143`，`dianzan/index.js:29-65`） | 新参与者唯一性和事件模型使用 `userId`；老数组须通过适配读取，不能假设 `_id=userId` |
| 内容与互动 | 内容顶层 `schoolId` 优先，旧 `ss_xx.schoolId` 镜像兼容；评论、举报、投票、接单由云函数读取内容判定学校（`fbpl/index.js:81-110`，`VoteOption/index.js:8-15, 91-107`，`ordernotice/index.js:41-51`） | 分享/消息跨校打开后传详情的 `schoolId`；不得以浏览校推断归属 |
| 客户端学校来源 | `comment-service`、`vote-service` 要求显式内容学校；`post-service` 多个旧互动包装默认使用 `app.getCurrentSchoolId()`，但调用方通常传 `this.data.schoolId` 覆盖（`post-service.js:51-79`，`plate2-management.js:76-86`） | 逐入口核实跨校来源：显式内容学校可用；未传时会误用当前校并触发拒绝，属可用性风险，不是越权许可 |
| 前端失败 | 评论/投票 `plate2-comments.js:80-`、`plate2-vote.js:4-27` 有等待态/失败态；详情评论点赞在云端成功后更新本地，失败只 toast（`plate2-interactions.js:43-76`）；举报云端成功后才本地增数（`plate2-management.js:76-101`） | 列表各入口及弱网重复点击仍需真机核验；不要笼统称全站乐观回滚已实现 |

## 4. 通知的产生、存储、读取、实时与“已读”

1. **产生**：评论/回复 `fbpl`、`fbzbpj` 写 `users.message`；新评论的 Mazhu 接收者来自服务端内容数组；点赞 `dianzan` 写 `users.dzmessage`；派单 `ordernotice` 写 `users.message`；举报达到阈值 `jubao`/旧管理 `jubaoplus`、旧周边驳回 `update_post_status/index.js:78-104` 写普通消息。未找到收藏、投票、派单重新开放及 `adminAction` 审核/删除的对应用户通知写入。`checknotice/index.js:88-` 是旧管理员 `uniformMessage` 外发，不能等同统一系统公告消息层。
2. **存储与关联**：正文在接收者 `users` 文档的 `message`/`dzmessage` 数组，接收者寻址主要为旧 `_id`；消息 `schoolId` 表示目标内容学校而非用户归属学校。`msgnb` 是订阅发送机会相关字段，不是所有消息的已读计数（`login/index.js:244`，`ordernotice/index.js:98-113`）。通知信号 helper 在各云函数目录复制，按接收者 `_id` 查 `users.userId` 后更新 `user_notification_signals/{userId}` 的版本/时间；其写失败被记录，不应回滚已成功互动（如 `ordernotice/index.js:87-91` 及相邻 `notification-signal.js`）。
3. **读取与实时**：`message-service.js:30-113` 只 watch 当前 `userId` 的轻量信号，版本变化调用 `user-service.getUserUpdates()` → `login` 白名单返回消息；`app.js:98-106, 133-160, 303-324` 管理前后台生命周期、同步、角标与通知卡片。旧完整 `users` 文档 watch 已退出此链路。`message-service.js:5-25` 只显示带 `schoolId` 的消息，且不按当前浏览学校过滤，所以跨校消息可见；历史无学校消息暂被隐藏。信号本身不含正文，不应允许客户端写；实际云数据库安全规则需云端核验。
4. **已读/删除**：消息页和点赞页 `pages/message/xiaoxi/xiaoxi.js:28-103`、`pages/message/dianzan/dianzan.js:28-90` 经 `login.removeMessage/clearMessages` 删除数组元素；`login/index.js:282-298` 用可信 OpenID 定位自身用户。当前未见独立 `readAt` 或已读位；打开普通消息通常不自动持久标已读，页面中的特殊驳回消息例外。角标按可见 `message+dzmessage` 数量计算（`app.js:124-139`）。缺 `schoolId` 的历史项既被隐藏，`clearMessages` 也不删除，需兼容决策。
5. **小程序外触达**：`fbpl`、`fbzbpj`、`ordernotice` 在特定条件下调用 `cloud.openapi.subscribeMessage.send`；`checknotice` 有旧 `uniformMessage.send`。它们不是统一事件/服务号适配器，是否具备当前平台发送资格、模板、配额及跨应用关系必须在接入时核实。

## 5. 复用、扩展位置与前置依赖

| 场景 | 判定与代码落点 | 字段/兼容风险 | 前置依赖及验证 |
| --- | --- | --- | --- |
| 多院校互动 | **直接复用**内容学校校验与跨校详情；**小幅扩展** `post-service.js:51-79` 旧包装显式传内容校、消息跳转带校。 | 不改变 `homeSchoolId`/`currentSchoolId`；历史缺 `schoolId` 内容需要明确失败策略。 | Batch A 学校契约；A/B/preparing 分享、收藏、消息进入后操作和返回测试。 |
| 大学圈同一内容多处展示 | **小幅扩展**分发读取层，保留唯一 `ss` 文档与原评论、点赞、收藏、通知，`PROJECT.md:325-336`。 | 不复制互动文档；通知仍指向唯一 `contentId+schoolId`，后续添加可见范围字段须确定。 | 内容可见范围/单一内容 ID 合约先定；双入口互动计数一致性测试。 |
| 主持人治理通知 | **需要调整/新增**：以 `adminAction/index.js:380-440` 审核、举报、隐藏、删除与 `admin_logs` 为接点，确定哪些动作生成作者/管理员通知；保留旧 `jubaoplus` 兼容。 | 校园权限依内容学校，HQ 全局；高权限操作审计先于触达；禁止前端伪造接收者。 | 产品事件清单、角色权限与审计契约；双校混合角色、重复处理测试。 |
| 马甲/唯一性 | **需要调整**评论展示身份与点赞、收藏、投票、举报唯一性分层；`PROJECT.md:145-198`。 | `identityId` 用于展示发言；`userId` 用于去重，旧 `_id`/OpenID 参与记录需适配；不整体迁移旧互动数组。 | 身份模型与回填/读取适配决策；同一用户两个马甲不可重复互动测试。 |
| 服务号通知 | **需要新增**统一事件记录与渠道适配，接在成功写入业务事件之后，不放在页面。现有 `users.message/dzmessage`、信号可作为小程序站内投递兼容层。 | 小程序 OpenID 与服务号 OpenID 不可直接视为相同用户；需可信 UnionID/绑定关系映射 `userId`；处理发送同意、模板资格、失败重试及幂等，不能用内容作者 OpenID 猜测目标。 | 产品通知类别/频率、账号绑定、渠道资格及隐私方案先确认；双账号绑定与失败补偿测试。 |

## 6. 已确认问题、潜在风险与待核实项

| 等级/性质 | 证据与触发条件 | 影响、建议 |
| --- | --- | --- |
| P0 已确认：父评论缺失仍可继续 | `fbpl/index.js:95-104, 115-166`、`fbzbpj/index.js:111-140, 174-181`：回复目标未找到时未直接拒绝；后续更新与通知链路未以实际命中父评论作为发送前提。 | 并发删除/陈旧详情可能导致零评论写入却向请求里的旧 `bhfid` 发送通知；先改为定位失败明确拒绝，并测试更新命中数和通知条件。Batch B 已记录，本轮复核。 |
| P1 已确认：接单目标类型缺口 | `ordernotice/index.js:41-87` 根据 `liuyan/postType` 选集合并校验学校/状态，但未确认 `ss` 内容为派单。 | 可能对非派单写 `orderdetail` 并通知；服务端以内容真实类型判定，另测伪造类型。 |
| P1 已确认：投票旧协议 | `VoteOption/index.js:32-49, 78-130` 的 legacy 分支只增计数；v2 `VoteRecord.voterId` 仍为 OpenID。 | 旧客户端或绕过 v2 时可能重复计数；停用时点与历史记录适配需要产品/部署确认。 |
| P1 已确认：消息历史学校缺失 | `message-service.js:5-25`、`login/index.js:282-298`。 | 无学校消息不可见且清空时留存；需要最小兼容/清理规则，不能默认为天津美院。 |
| P1 潜在：评论资料与通知展示伪造 | `fbpl/index.js:53-58`、`fbzbpj/index.js:71-75`、`dianzan/index.js:73-112` 使用请求内名称/头像等展示资料。 | 演员 ID 已由服务端决定，但通知/评论显示可能冒名；后续从可信 `users.userinfo` 或身份档案取展示资料，保留旧评论展示。 |
| P1 潜在：非幂等重复消息 | `fbpl/index.js:126-166, 283-339` 无客户端操作幂等键；`dianzan` 快速取消再点赞可再次通知；`jubaoplus/index.js:20-85` 每次 +10。 | 弱网重试/重复处理可重复评论或通知；按事件设计幂等键，先核实真实重复率。点赞事务可防同时写状态不一致，不能等同事件幂等。 |
| P1 潜在：跨校旧包装 | `post-service.js:51-79` 默认 `currentSchoolId`。 | 跨校分享/消息进入后调用方遗漏内容校时拒绝操作；逐入口补显式参数，不放宽服务端学校校验。 |
| 待云端核实：安全与并发 | `message-service.js:65-84` 客户端 watch 信号；`VoteOption/index.js:91-130` 事务查记录后新增；`getPublicContent` 派单私密字段权限。 | 核实信号只读本人且不可客户端写、相关集合规则、投票并发唯一性/索引、接单重新开放后旧接单人权限。代码审计不能代替云端验证。 |
| 已修复但待真机验收 | Batch 7 评论/投票取消缺学校时猜 `tjarts`；Batch 6 分享冷启动；Phase 3 轻量实时监听。 | 代码路径已有修复，需 A/B/preparing、冷启动、前后台及双账号弱网真机回归，不应再描述为未修复。 |

## 7. 建议实施依赖顺序（仅计划）

1. 先修正确性缺口：父评论不存在不得写通知、接单必须验证派单真实类型；为失败、重复提交和跨校入口加回归。保留旧字段、通知卡片及目前请求数。
2. 确定互动事件契约：`actorUserId`、可选 `identityId`、`contentId+schoolId`、事件类型、接收者与幂等键。先定义而后逐模块接入，不一次改写现有 `users.message`。
3. 按帖子/评论/互动阶段改 `userId` 唯一性与旧 `_id`/OpenID 适配；优先投票 v2、互动去重，再扩展马甲。历史测试数据不要求复杂迁移，正式上线前确认兼容窗口。
4. 以同一内容 ID 扩展大学圈分发；管理员治理按内容学校增加事件与审计；统一事件层成熟后再接服务号与外部渠道。
5. 每阶段验证：双账号评论/回复/点赞/马住/举报/接单通知、跨校分享/消息跳转、重复与失败恢复、信号失败后前台补偿、实际云权限及真机时序；未测项明确保留待验。

## 8. 产品负责人需确认

1. 哪些互动产生站内通知：收藏、投票、派单重新开放、管理审核/删除是否通知？是否允许同一人多次取消再点赞触发多次提醒？
2. “已读”仍采用删除即消失，还是以后保留消息并设已读状态？旧无 `schoolId` 消息如何展示/清理？
3. 大学圈是否始终沿用一个 `contentId+schoolId` 及同一套互动，大学圈来源是否需要在通知文案显示？
4. 主持人对举报处理的通知对象、学校范围和总部复核职责如何划分？
5. 服务号通知的首批事件、订阅/同意规则、频率与账号绑定方式；平台发送资格后续单独核实。
