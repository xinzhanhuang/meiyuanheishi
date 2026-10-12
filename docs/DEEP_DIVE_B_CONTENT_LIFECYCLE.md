# 第二轮深度盘点 Batch B：帖子、派单与内容生命周期

基准：当前工作区 `ca7f758`，2026-10-08 静态代码检查。依据 `PROJECT.md`、`AGENTS.md`、核心架构契约、数据字典、第一轮四份盘点及 Batch A；旧版以 `legacy-baseline` 的实际代码作对照。**实现路径存在不等于线上已部署或真机/云权限验收通过。** 本轮只盘点和提出方案，不改代码、集合、规则或现有契约。

## 1. 总结与边界

普通帖子和派单**继续共用 `ss`**，从发布、展示到互动有较成熟的旧版链路，可渐进扩展，无需拆集合或重写派单 UI。现有 `postType` 与旧 `ss_xx.orderdetail.openlocationtitle` 并行区分类型；顶层 `schoolId` 是内容学校，`ss_xx.schoolId` 为兼容镜像；作者/互动大量仍用 `users._id`，不能误称已迁永久 `userId`。证据：`cloudfunctions/publishPost/index.js:71-100,149-185`、`getPublicContent/index.js:43-85,101-166`、`docs/CORE_ARCHITECTURE_CONTRACT.md:31-39`。

旧版在 `legacy-baseline:miniprogram/services/home-service.js:getPosts/getPinnedPosts`、`post-service.js:getPost` 经 Service 客户端直读 `ss`，当前同入口分别转到 `content-list-service → getPublicContent.list` 与 `post-service → getPublicContent.detail/edit`。当前路径有服务端字段投影与派单访问区分；**未实测两版速度，不能推断哪版更快**。旧版草稿键规则已原样提至 `post-draft-service.js`，页面调用不变。

## 2. 普通帖子完整调用链

| 环节 | Page → Service/工具 → 云函数 → 集合/存储 | 核实的行为及缺口 |
| --- | --- | --- |
| 发帖准备/学校锁定 | `pages/post/post.js:onLoad:539-582` → `app.getCurrentSchoolId`、`post-draft-service` | 页面入口锁定 `publishSchoolId`，无校先选校；跨校作者身份校不因此改变。旧草稿按 `postType:schoolId:users._id` 隔离。 |
| 草稿、失败恢复 | `post.js:tijiao2:310-395` → `post-service.saveDraft/runPublishTask/clearDraft` → 本地 `postDraft:*` | 发布前保存；任务失败保留草稿与首页发布状态；成功清除；中断时 `app.js:onLaunch:33-45` 将 loading 转 failed。无网络草稿操作。 |
| 图片/GIF | `post.js:chooseImg:400-480` → `post-service.reviewImages/uploadImages:160-185` → `checkImg`、云存储 → `ss_xx.tp` | 非 GIF 在页面压缩，GIF 跳过压缩；最多 9 张；图片检查受 `system.tpcheck` 控制，上传用并行 `Promise.all`，云文件 ID 写帖子。云存储权限/真实动图展示待验。 |
| 发布前审核与提交 | `post-service.runPublishTask:187-221` 并行 `checkStr/checkImg` → `post-service.publishPost:81-108` → `cloudfunctions/publishPost:index.js:56-185` → `users/ss/VoteOption` | 文本/图片先检再传/写，云端从 OpenID 取作者，校验 `schools active/preparing` 和限制；写顶层学校与旧镜像。`requestId` 先查重，事务写 `ss`、选项和最近 50 条 `users.wenzhang`。这是**基础同步安全检查**，不是规划中的异步 AI 审核。 |
| 板块/标签/匿名 | `post.js:795-915`、`post-service.buildPublishRecord:111-143` → `ss_xx.choosetitle` | 旧板块/话题名称有写入与查询；`#` 输入可成为 `choosetitle` 文本，不等于正式 tags 模型。`post.js:11` 有 `niming` 初值，但本次实际 `buildPublishRecord` 未写匿名身份字段；不能称 2.0 马甲或匿名发布已实现。 |
| 投票 | `post.js:704-773` → `publishPost:149-165` → `ss.voteOption/votepeopleNumber`、`VoteOption`；详情 `plate2-vote.js` → `vote-service` → `VoteOption/index.js` | 选项与计数有旧/新双结构；v2 事务限制投票次数，但 `VoteRecord.voterId` 仍是 OpenID，旧 `legacyVote` 路径仍在。需旧数据/同人测试。 |
| 首页/置顶 | `index/index.js:558`、`utils/index-home.js:getBannerList` → `home-service.getPosts/getPinnedPosts` → `content-list-service.list` → `getPublicContent.list` → `ss` | 当前列表按顶层学校、状态、举报数过滤；首页时间倒序 20 条，置顶实际上按 `ss_xx.look` 浏览数降序取 5 条，**不是后台指定置顶位**。`getPublicContent:52-85,227-279`。 |
| 板块/搜索/热门 | `plate1.js:59,229`、`plate4.js:408,627`、`zuiretiezi.js:306,323` → `post-list-service.queryPosts` → `getPublicContent.list` | `board/boardSearch/discover/globalSearch/hot` 各有查询与排序。`globalSearch` 仍按当前学校过滤，不是全平台搜索；旧热门页存在，但 `PROJECT.md:374-389` 不把推荐热榜作 V1 主 Feed。 |
| 详情/编辑读取 | `utils/plate2-data.js:17-32`、`plate2.js:419` → `post-service.getPost/getEditablePost` → `getPublicContent.detail/edit:204-225` → `ss` | 请求必须有内容 ID+学校；云函数核对内容顶层学校与可见状态、作者身份；详情返回白名单及 `love/bookmarked/reported/isOwner/isCurrentTaker`，编辑仅作者。缺校旧链接不猜 tjarts。 |
| 编辑/删除/隐藏 | `plate2.js:299` → `post-service.managePost` → `delete.managePost:44-112`；`plate2-management.js:165-179` 删除；`admin-service/adminAction:371-411` 隐藏/软删/恢复 | 普通作者通过 `delete` 的 `editPost` 改正文/派单字段，`deletePost` **物理删除**并同步 `users.wenzhang`、尝试删图片；治理走 `adminAction` 的状态隐藏/软删/恢复并写日志。两种删除语义并存，应保留兼容并明确产品规则。 |
| 举报/审核 | 页面 → `post-service.reportPost/moderatePost` → `jubao/jubaoplus`；管理页 → `admin-service → adminAction.reviewPost/hidePost/resolveReport` | `jubao` 按旧参与者数组/计数，满 10 可能通知作者及修改 `wenzhang/weiguinb`；`adminAction` 按内容学校授权并记录审计。旧 `jubaoplus`、`update_post_status` 为并行旧路径，权限语义需单独复核。 |
| 评论/回复/点赞/收藏通知 | `plate2-comments.js:80` → `comment-service` → `fbpl`；`plate2-interactions.js:48,128,168` → `dianzan`；消息写 `users.message/dzmessage`、信号 `user_notification_signals` | `fbpl` 从帖子取作者/Mazhu 和父评论树，云端取评论者 `_id`，但评论展示 `name/photo` 仍可来自客户端；点赞者身份由云端解析，通知展示 `name/photo/time` 仍受事件参数影响。父评论缺失时的通知分支还需服务端守卫，见风险表。信号 watch 与卡片体验待双账号云验。 |

**审核/置顶用词核对：**`ss` 新发布设置顶层 `status='active'`，未见普通帖子统一设置 `moderationStatus` 或 `ss_xx.checked=false`；周边新发才写 `checked=false`（`publishPost:94-120`）。`adminAction.reviewPost` 可写 `checked=1/2`；置顶列表只是按浏览量取前 5，并无已核实的手工置顶字段。不能把代码里的“置顶”直接理解为总部置顶运营能力。

## 3. 派单完整生命周期与权限

| 步骤/角色 | 当前调用与字段 | 已确认边界、待确认行为 |
| --- | --- | --- |
| 发布 | `post.js:onLoad:539-583,tijiao2:310-358` → `buildPublishRecord:111-143` → `publishPost` | `ss_xx.orderdetail` 初始 `takeorder=false,takeorderid='',takeorderphone=''`，价格 `jg`、类型 `openlocationtitle`、标题 `ordertitle`、起终点 `starPOINT/endPOINT`、联系 `lianxi/weixin`。`postType='order'` 由非空 `openlocationtitle` 推导，帖子仍同 `ss`。 |
| 列表访客 | `getPublicContent.publicPost:101-119` | 只返派单类型/标题/酬金/是否已接；不返 `lianxi/weixin/starPOINT/endPOINT/takeorderphone/takeorderid`。是否可从客户端直读原集合仍取决于线上规则。 |
| 详情访客 | `getPublicContent.detailPost:141-166` | 公开正文、图片、评论、价格及接单状态；普通访客不拿受限联系、详细位置、当前接单人 ID。`lzid` 仍为旧主页跳转字段，不作权限凭证。 |
| 发布者 | 同上服务端用 `actorId === lzid/authorId`；`plate2-data.js:128` 消费 `isOwner` | 可见自身发布联系/位置及接单人电话姓名；编辑通过 `delete.editPost` 或授权读取。前端分享参数 `lzid/takeorderid` 不决定访问权。 |
| 当前接单人 | `ordernotice/index.js:32-90`、`getPublicContent.detailPost:143-165` | 接单由可信 OpenID 查 `users._id`，事务把 `takeorderid` 写成真实操作者并写作者消息；之后当前接单人可见发布者联系/位置，但看不到其他内部参与者数组。 |
| 重新开放 | `plate2-management.js:127-143` → `post-service.managePost('toggleOrder')` → `delete/index.js:86-95` | `takeorder=false` 时清 `takeorderid/takeorderphone`；旧接单人**再次请求**详情失去受限字段。详情页刷新前清旧受限对象的行为仍需真机验证。 |
| “结束”、取消、完成 | 同一 `toggleOrder` 仅翻转 `takeorder` 布尔值，UI 文案为“结束/恢复”；未见独立取消接单、完成评价或完成状态。`PROJECT.md:490-534` 的 V1 仅未接/已接 | 现有作者可将未接单直接设 `takeorder=true`，且 `delete.toggleOrder` 不要求已有接单人；可能出现“已接单但无接单人”的记录。此为代码可触发的状态完整性缺口，是否保留“结束”操作需产品确认。 |
| 通知 | `ordernotice:60-116` 写 `users.message`、增通知信号，满足条件时发订阅消息 | 作者收到接单通知；重新开放的独立通知路径在 `delete.toggleOrder` 未见。评论/点赞通知继续走各自云函数。订阅消息实际授权、模板与真机效果待验。 |

**接单校验专项结论（已确认代码缺口）：**`ordernotice/index.js:39-52,78-90` 由客户端 `liuyan/postType` 选择 `tj/tianmeizhoubian/ss`，读取后仅检查学校和“非本人”、`takeorder` 是否为真，未核对 `post.postType==='order'` 或真实 `orderdetail.openlocationtitle`，也未在事务内核对内容仍为同一派单。对有 `ss_xx.lzid` 的普通帖子传入 ID，代码存在写入 `orderdetail.takeorder` 与作者通知的路径；这是当前实现与派单目标的**已确认差距**，线上权限不应作为此校验的替代。此结论来自现行代码，不按旧报告推断已修复。

**编辑归属专项：**`delete.editPost` 不更新顶层 `schoolId`，但 `publishPost` 的周边 `editId` 分支用新请求的 `commonFields` 更新原文档（`publishPost:117-125`）。本轮焦点为 `ss` 派单；周边编辑路径涉及相同学校/作者边界，建议后续单独复核原校不可变。不能因接口叫“编辑”就断言所有集合的学校归属均锁定。

## 4. 核心数据字段和旧数据兼容

| 数据/字段 | 写、读和关联 | 二开含义/兼容要求 |
| --- | --- | --- |
| `ss._id/schoolId/postType/time/status/moderationStatus` | `publishPost:89-100,149-160` 写，`getPublicContent:43-85,204-279` 筛选，`adminAction:371-411` 治理 | `_id` 是内容 ID；`schoolId` 顶层归属；`postType` 新类型，旧记录常按 `orderdetail.openlocationtitle` 区分。旧状态字段可缺，缺学校不猜 tjarts。 |
| `ss.authorId/authorSchoolId/ss_xx.lzid` | `publishPost:71-100` 从服务端用户写；`getPublicContent.detailPost:141-166` 判作者 | 目前 `authorId/lzid` 实际存 `users._id`；`authorSchoolId` 是发布时作者身份校快照，可异于内容校。未来 `userId` 新字段需明确，不能改旧字段语义。 |
| `ss_xx.nr/tp/choosetitle/huifunr/huifunb` | `buildPublishRecord:111-143`，`fbpl/fbzbpj` 更新，`getPublicContent:95-166` 列表预览/详情 | 正文、图片、板块、嵌入评论树及计数。大评论树可能增大详情读取；无实测不评估性能绝对值。正式标签另需语义。 |
| `ss_xx.dianzanid/dianzannb/Mazhu/jubao` | `dianzan`、`jubao` 写；`getPublicContent` 只给本人状态/举报数 | 旧参与者数组按 `users._id`；`Mazhu` 是收藏/通知对象，**不是马甲**；未来互动唯一性按永久 `userId` 逐模块处理。 |
| `ss_xx.orderdetail.*` | `buildPublishRecord`、`ordernotice`、`delete.toggleOrder` 写，`getPublicContent.detailPost` 按角色投影 | `takeorder/takeorderid` 是现有接单状态与当前接单人；公开价格/标题与受限联系/详细位置分开。不能把 `takeorder` 同时当“已接单”“已完成”新状态。 |
| `VoteOption/VoteRecord` 与 `ss.voteOption/votepeopleNumber` | `publishPost:149-165` 初始化，`VoteOption/index.js:81-129` 投票 | 同一投票存在冗余选项和计数；旧 `legacyVote` 与 v2 并存。不要为了命名迁数据，先验一致性。 |
| `users.wenzhang/message/dzmessage`、`user_notification_signals` | `publishPost:128-145,167-185`、`delete:99-106`、评论/互动/派单云函数与信号助手 | 我的发布摘要最近 50 条，删除同步；通知仍是 users 数组+轻信号。跨校消息必须保留内容学校，信号规则云端待验。 |

`legacy-baseline` 的内容 Service 已使用学校查询策略，但部分操作会从 current 校推断学校；当前列表/详情显式校 ID 与云端投影是 2.0 增量。旧测试内容若缺顶层 `schoolId`，新列表/详情无法自动归属；项目未正式上线，不需要设计复杂真实历史数据迁移，仍须按要保留的测试样本验证。`ss` 共用架构、`ss_xx` 旧字段与派单布局保留。

## 5. 复用、扩展和新增判断

| 能力 | 分类 | 依据与下一步 |
| --- | --- | --- |
| 帖子/派单同一发布页与同一 `ss`、旧卡片/接单交互 | **直接复用** | `post.js`、`post-service.buildPublishRecord`、`publishPost`、`plate2`。维持成熟 UI 和状态，不拆集合。 |
| 本地草稿、发布失败恢复、并行基础检查/图片上传 | **直接复用** | `post-draft-service.js:1-38`、`post.js:310-395`、`post-service:152-221`；键、异步顺序和体验保留。 |
| 多校顶层归属、preparing 发布、显式内容链接 | **直接复用并真机验收** | `publishPost.resolveActiveSchoolId`、`getPublicContent.detail/list`、`plate2-lifecycle`；A/B/preparing、分享冷启动待云测。 |
| 内容列表/详情白名单与作者/接单人投影 | **直接复用并核实云规则** | `getPublicContent:101-225`；服务端投影不能阻止客户端在宽规则下直读完整 `ss`。性能需同设备实测。 |
| 接单类型/状态守卫、重新开放语义 | **需要调整** | `ordernotice:39-90`、`delete.toggleOrder:86-95`；先定 V1 两状态动作，再在云端核实真实类型与事务状态。 |
| 嵌套发布字段白名单/内部字段服务端初始化 | **需要调整** | `publishPost:71-100` 先 `Object.assign({}, event.ss_xx, ...)`，仅覆盖部分内部字段。直接调用云函数可夹带未覆盖内部属性；相关字段必须限定可写，旧数据不迁。 |
| 评论展示身份、点赞通知展示资料 | **需要调整** | `fbpl:53-58` 当前 `name/photo` 来自请求或默认值；`dianzan:67-95` 把事件 `name/photo/time` 放进消息。操作者 ID 可信，但展示资料仍可伪造。马甲前须明确定义展示身份来源。 |
| 正式标签、马甲、大学圈分发、AI 异步审核 | **需要新增** | `PROJECT.md:135-201,325-338,535-582,1011-1044`；旧 `choosetitle`、`niming` 初值与 `checkStr/checkImg` 均不等于目标能力。 |
| 物理删除与软删/人工置顶运营规则 | **待产品确认** | 作者 `deletePost` 物理移除；管理 `adminAction.softDeletePost` 软删；置顶现为浏览数前五。保留旧行为直到确认新治理/运营规则。 |

## 6. 架构风险与证据状态

| 优先级/状态 | 触发、影响与证据 | 建议验证/处理边界 |
| --- | --- | --- |
| P0 已确认代码缺口 | `ordernotice:39-90` 未验证目标确为派单；`delete.toggleOrder:86-95` 可把未接单内容设为 `takeorder=true` 而无接单人 | 先定两状态业务动作；修时只改服务端校验和对应调用，测普通帖拒接、非作者拒重开、并发双接单、重新开放。 |
| P0 已确认信任边界 | `publishPost:71-100` 透传大量客户端 `ss_xx` 内部字段，`fbpl:53-58` 用客户端展示姓名/头像 | 按字段分公开输入与服务器状态；不新增云函数或改 schema 就能收口；需要旧页面回归测试。 |
| P0 已确认通知守卫缺口 | `fbpl/index.js:95-125` 与 `fbzbpj/index.js:111-140` 只在找到父评论时改写客户端 `bhfid`；找不到时仍进入更新的 `.then` 通知分支，未先检查匹配更新数。伪造或失效父评论可能沿客户端 `bhfid` 尝试写通知。 | 在既有评论云函数内先按服务端评论树确认父评论及接收者，更新未匹配则不得发送通知；测评论已删、跨校、伪造 `bhfid`，保留正常回复/Mazhu 卡片。 |
| P0 云端待验证 | `getPublicContent:141-225` 的受限投影依赖数据库规则阻止直接读取完整 `ss`；规则不在仓库 | 查真实安全规则并做发布者/现接单人/旧接单人/访客双账号测试；不得为性能放宽隐私字段。 |
| P1 已确认语义分叉 | 作者物理删 `delete:99-106`，管理员软删 `adminAction:390-411`；审核 `checked` 与顶层状态并存 | 先明确治理保留、申诉和删除恢复规则，逐入口对照，不全局迁状态。 |
| P1 已确认参数边界 | `post-service.js:51-78` 多操作默认 currentSchoolId；跨校详情若调用者漏传内容校可能失败或误路由 | 按内容对象显式传校并对照云端归属；Batch A 已列，本批仅列受影响内容操作，不说已越权。 |
| P1 待测 | `ordernotice` 发作者消息和订阅提醒；`delete.toggleOrder` 未见重新开放通知 | 双账号验证旧通知类型、卡片、角标；产品定是否要求重新开放提醒。 |
| P1 待测 | `ss_xx.huifunr` 内嵌评论，列表预览和详情投影；投票双计数 | 大帖子/深分页/热门并列排序实际体积、索引和性能需云测，不据代码层数下速度结论。 |
| P2 兼容保留 | `users._id/lzid/Mazhu/openlocationtitle` 历史语义，`VoteOption.legacyVote` | 不批量改名/迁移；新字段须列读写及旧缺字段行为。 |

## 7. 二开技术落点与依赖（仅方案）

| 顺序 | 页面/Service/云函数/字段 | 最小方案、旧数据影响与验收 |
| --- | --- | --- |
| B0 先验云事实 | 无代码修改；`ss/users/VoteOption` 样本、索引、云规则、云函数版本 | 核对普通帖/派单真实字段、旧缺校、受限字段规则和目前 `ordernotice` 部署版本；取脱敏样本，真机 A/B/preparing。 |
| B1 派单状态与安全 | `plate2.js:385-505`、`plate2-management.js:127-143`、`post-service.takeOrder/managePost`、`ordernotice`、`delete.toggleOrder`；`ss_xx.orderdetail.takeorder/takeorderid` | 保留 UI 与两状态，只补服务端“真实派单、原校、当前状态、作者/接单人”判断；不增集合/字段，不改旧派单布局。确认“结束”现有产品含义后实施。测普通帖/伪 postType/伪 liuyan、并发接单、重开后旧接单人失权。 |
| B2 发布和展示资料收口 | `post.js`、`post-service.buildPublishRecord`、`publishPost`、`fbpl/fbzbpj`、`dianzan`；`ss_xx` 与通知摘要 | 定义客户端可编辑白名单与服务器初始化字段、可信作者展示来源；父评论不存在或更新数为零时不通知。不迁 `ss_xx` 或评论结构。测帖子/派单/GIF/投票/草稿、评论马住通知和旧缺字段。马甲上马前再加 `identityId` 展示身份契约。 |
| B3 内容与治理一致性 | `getPublicContent` 读投影、`delete/adminAction`、管理页；`status/moderationStatus/checked/users.wenzhang` | 明确作者删除/后台软删和审核状态含义；按内容校授权；是否保留历史和日志由产品定。最小改已有函数，非必要不新增调用。测作者/主持人 A/B 校、隐藏/恢复、我的发布同步。 |
| B4 正式板块/标签及首页 | `post.js`、`post-service`、`publishPost`、`getPublicContent`、`post-item`、板块/搜索页；`choosetitle` 及新标签字段（若获批） | 复用旧板块与分页，新增标签需先定校作用域、旧记录无标签展示和搜索索引；不把 `#` 文本直接当正式标签。 |
| B5 大学圈预留（现在不实现） | `publishPost/getPublicContent`、分享/列表 Service；保留 `ss.schoolId`、同 `_id`、同评论点赞收藏 | 未来经产品批准后新增**可见/分发范围**字段或关联（择一设计），原内容和互动记录只一份，原校治理权不变。不得建虚拟学校或复制内容；依赖身份与主持人权限契约。 |
| B6 主理人/主持人治理 | `adminAction.roleForSchool/scopeError`、`admin-service`、管理页、`admin_logs`；角色/学校/permission | 复用按目标内容校授权、审核/隐藏/举报/日志；目标小/大主持人角色映射、任期、审批另设计。旧 `admin_roles.userId=users._id` 先适配，不混写永久 ID。 |
| B7 异步 AI 审核 | 发布成功后内容 ID+学校触发异步任务或云端事件，接入 `adminAction` 待办/审计；`status/moderationStatus` | 保留 `checkStr/checkImg` 必要同步硬检查；AI 不放进当前 `runPublishTask` 同步关键路径，避免阻塞发布。异步结果须结构化、人工最终决策和失败补偿；供应商与集合在独立设计中确定，不提前新增。 |

每批单独测试、提交和回退；当前文档不执行上述修改。用户体验、同 `ss`、旧消息卡片与实时监听是回归门槛。

## 8. 产品负责人需要确认

1. **派单“结束/恢复”到底表示什么？** V1 只定义未接/已接；是否允许发布者在无人接单时手动结束？是否需要独立“取消接单”或重新开放通知？当前 `toggleOrder` 只有布尔翻转。
2. **普通帖作者删除应物理删除还是软删除？** 当前作者与后台处理路径不同，决定了申诉/审计与图片清理语义。
3. **“置顶”是浏览数高的旧首页区块，还是需要人工/总部/校园指定？** 当前代码仅按浏览量取前五，不具指定置顶字段。
4. **旧热门页是否继续可见？** `PROJECT.md` 不做热门推荐主 Feed；现有页面与查询仍可运行。
5. **正式标签与匿名/马甲上线顺序**：当前 `#` 话题文本和 `niming` 初值不足以承载正式标签或马甲；如何与旧 `choosetitle` 并存？
6. **派单公开/受限字段清单**：价格、类型、概略位置是否公开；起终点、微信、电话只给发布者和当前接单人是否按 `PROJECT.md:499-534` 固定？
7. **大学圈时序**：按 `PROJECT.md:325-338` 暂不正式上线；未来同步发布是否只面向普通帖子、派单是否禁止进入大学圈？本轮不设计大学圈产品。
8. **AI 审核服务边界**：同步硬拦截的最小范围、异步失败时展示策略、人工复核 SLA；不能把现有旧新闻 AI 或 `checkStr/checkImg` 视为目标功能。

## 9. 本轮验证状态

已逐路径核对当前源码与 `legacy-baseline` 关键 Service/云函数；未运行功能测试，因为本轮为 Inspect + Document + Plan，且测试无法替代真实云权限/数据/双账号验证。待测：`ss` 与通知信号规则、接单云函数真实部署版本、旧/新数据字段样本、派单双账号敏感信息、A/B/preparing 隔离、首页/详情性能及图片/GIF 云存储权限。未修改业务代码、数据库、云函数、权限或 Git 历史。
