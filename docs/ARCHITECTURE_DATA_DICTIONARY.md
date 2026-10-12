# 黑市 2.0 数据字典初稿

> **2026-10-08 更新：**本文件保留盘点时的历史字段事实。第一阶段新普通帖、派单和互动的用户关联目标值改为永久 `users.userId`；旧 `users._id` 仅作为数据库文档键。项目未上线，不安排旧业务关联迁移。周边分支暂缓。以 [第一阶段报告](BLACKMARKET_2_0_PHASE1_COMPLETION_REPORT.md) 区分已修改、未完成及云端待验证部分。

状态：2026-10-08 静态源码核对。类型指**当前 JS 代码使用的形态**，不是数据库 schema；没有线上集合导出、数据样本或权限规则，实际存量值与可选性均待验证。`PROJECT.md` 是目标规则，本文件区分现状和目标。证据以文件及函数标出，行号随实现变化。

## 集合索引

| 集合 | 已核实用途 | 主要读写入口 | 状态 |
| --- | --- | --- | --- |
| `users` | 微信登录映射、用户资料、发布记录、通知与旧业务关联 | `cloudfunctions/login/index.js`；`publishPost`、`fbpl/fbzbpj`、`dianzan`、`ordernotice`、`adminAction` | 源码确认，线上样本待验证 |
| `ss` | 普通帖子与派单共用内容集合，亦承载活动等旧类型 | `publishPost` 写；`getPublicContent` 读；评论、互动、投票、治理函数更新 | 源码确认 |
| `tianmeizhoubian` | 店铺、资料、课程等周边内容 | `publishPost` 写；`getPublicContent` 读；`fbzbpj`、`update_post_status` 更新 | 源码确认 |
| `schools` | 学校目录及状态 | `school-service` 读；`login`、`publishPost`、`getPublicContent` 校验 | 源码确认；管理写入入口待验证 |
| `system` | 页面配置与旧管理员信息 | `login.getClientConfig`、`adminAction`、部分旧管理函数读 | 源码确认；配置写入来源待验证 |
| `user_notification_signals` | 本人通知版本信号 | `message-service.watch` 读；多云函数的 `notification-signal.js` 写 | 源码确认 |
| `admin_roles` / `admin_logs` | 管理角色范围 / 操作审计 | `adminAction` 读写 | 源码确认 |
| `user_restrictions` / `moderation_requests` / `appeals` | 限制、总部治理请求、申诉 | `adminAction` 读写；业务云函数查限制 | 源码确认 |
| `VoteOption` / `VoteRecord` | 投票选项计数 / 用户投票记录 | `publishPost`、`VoteOption` | 源码确认 |
| `searchLogs` / `search_keywords` | 搜索记录 / 汇总建议词 | `login`、`home-service`、搜索及聚合函数 | 源码确认 |
| `lunbotu3` | 轮播等旧配置 | `home-service`、`post-zhoubian` 直读 | 源码确认；字段样本待验证 |
| `work_queue` / `fetch_states` / `ssss` | 历史内容抓取、队列与新闻 | `getnewlines`、`getworkmessage`、`AiNews` | 源码确认；线上是否使用待验证 |
| `tj` | 旧留言路径的动态集合名 | `delete`、`ordernotice`、`getPublicContent.detail` | 源码确认引用；结构与线上存在性待验证 |

集合名来自源码引用，不能据此断言线上都已创建。帖子和派单**继续共用 `ss`**，不把拆集合列为默认方案。

## `users`

| 字段 / 当前代码类型 | 含义与关联 | 写入 / 读取依据 | 兼容及待验证 |
| --- | --- | --- | --- |
| `_id`：字符串 | 数据库文档 ID；旧 `lzid`、接单人、通知接收者、管理角色实际引用它 | `login.createUser` 建档；`publishPost` 写 `ss_xx.lzid`；`adminAction.readRole` 按此查角色 | 旧业务关联保留；**不等于永久业务 `userId`** |
| `_openid`：字符串 | 当前微信小程序认证映射 | `login` 从可信微信上下文查询和建档；业务云函数据此定位操作者 | 不作为新业务主键；不下发给普通页面 |
| `userId`：`usr_` 前缀字符串 | 服务端生成且永久不变的 2.0 业务用户 ID | `login/index.js` 与 `login/identity.js` 创建、补齐；唯一索引由云控制台建立 | 新业务引用使用它；既有 `_id` 引用按模块迁移，不批量改名 |
| `phone`：字符串 | 本人手机号 / 联系信息 | `login.getSelfContact` 只返本人；`getphone`、`login` 更新 | 与派单 `orderdetail` 联系方式语义不同；线上值格式待验证 |
| `userinfo`：对象 | 昵称、头像、性别、专业等展示资料 | `login` 创建和更新；`publishPost` 取作者展示快照 | 子字段可能不齐；旧展示字段保留 |
| `registrationCompleted`：布尔值 | 注册资料状态 | `login` 建档及注册路径 | 旧记录缺字段的实际值待验证 |
| `homeSchoolId`：字符串或空值 | 身份所属学校 | `login` 注册／首次设校；`app.applyCurrentUser` 读取 | 不随浏览或外部分享改变 |
| `schoolId`：字符串或空值 | 旧身份学校兼容镜像 | `login` 与 `homeSchoolId` 一起写；旧管理查询读取 | 不等于 `currentSchoolId`；新代码优先 `homeSchoolId` |
| `wenzhang`：数组 | 我的发布摘要，含内容 ID、学校、类型、正文摘要等 | `publishPost` 事务写入，最多保留最近 50 条；个人发布页读取 | 长度不是历史累计总发文数；删除同步路径需回归 |
| `message` / `dzmessage`：数组 | 原通知列表及点赞类消息 | 评论、点赞、派单、治理等云函数写；`login.getUserUpdates` 和消息页读 | 消息所属学校随消息记录保存；具体存量对象形态待验证 |
| `msgnb`：数组；`online`：布尔；`logintime`：数值 | 旧角标／在线状态／最后登录时间 | `login` 更新；消息、首页统计等读取 | 旧字段，不直接用作 2.0 身份或授权依据 |
| `createdAt` / `updatedAt`：数值 | 创建／更新时间戳 | `login` 新建或补号 | 老测试记录可能缺失，待样本验证 |

## `ss`：普通帖子与派单

| 字段 / 当前代码类型 | 含义与关联 | 写入 / 读取依据 | 兼容及待验证 |
| --- | --- | --- | --- |
| `_id`：字符串 | 内容文档 ID；分享、评论、投票和 `users.wenzhang` 引用 | `publishPost` 新建；`getPublicContent` 按 ID 读取 | 分享还必须显式带学校 ID |
| `schoolId`：字符串 | 内容真实所属学校；治理范围 | `publishPost.resolveActiveSchoolId` 验 `active/preparing` 后写；读取按精确学校校验 | 缺失时不得猜 `tjarts`；旧测试数据的完整覆盖率待验证 |
| `postType`：字符串 | 新写入区分 `post/order/activity` 等 | `publishPost` 依据表单计算；内容读取 | 老记录常以 `orderdetail.openlocationtitle` 判断类型，需兼容 |
| `authorId`：字符串 | 当前写入的作者旧文档 ID | `publishPost` 写 `actor._id` | 名称不是永久 `userId`，不得据此推断已迁移 |
| `authorSchoolId`：字符串 | 发布时作者身份学校快照 | `publishPost` 取 `users.homeSchoolId` 或旧镜像 | 与内容 `schoolId` 可不同 |
| `time` / `createdAt` / `updatedAt`：数值 | 排序及时间记录 | `publishPost` 写；列表按 `time` 排序 | 实际存量时间单位待验证 |
| `status` / `moderationStatus`：字符串 | 内容可见及治理状态 | `publishPost` 初始化；`adminAction` 等更新；`getPublicContent` 过滤 | 老记录可缺字段；不能简单把缺字段等同已删除 |
| `ss_xx`：对象 | 旧内容载体 | `publishPost` 写；详情、评论、点赞、派单云函数更新 | 不能整体替换为新模型；新字段要同时核对读写白名单 |
| `ss_xx.schoolId`：字符串 | 旧结构中的内容学校镜像 | `publishPost` 同步写；部分旧路径读取 | 顶层 `schoolId` 为新路径归属依据，镜像暂保留 |
| `ss_xx.lzid`：字符串 | 历史发布者 `users._id` | `publishPost` 写；评论通知、删除、详情作者交互读取 | 只作历史关联，不作为前端授权凭证 |
| `ss_xx.nr/tp/choosetitle`：字符串／数组／字符串 | 正文、图片、旧板块 | 发布页提交；卡片、搜索、详情读取 | `tp` 元素与存储文件权限待样本验证 |
| `ss_xx.huifunr/huifunb`：数组／数值 | 嵌入评论回复树及计数 | `fbpl/fbzbpj` 更新；列表预览、详情读取 | 回复内部 ID、作者和删除语义需单独字段样本 |
| `ss_xx.dianzanid/dianzannb`：数组／数值 | 旧点赞参与者与计数 | `dianzan` 更新；`getPublicContent` 计算本人 `love` | 数组目前仍以旧文档 ID 判定，不表示已 `userId` 化 |
| `ss_xx.Mazhu`：数组 | 旧收藏／评论通知接收者 | `dianzan` 更新；`fbpl` 从服务端帖子读取通知对象 | **不是马甲 `identityId`**；不可用名称推断马甲功能 |
| `ss_xx.jubao`：数组 | 旧举报参与者及计数 | 举报函数更新；内容读取只返必要状态／计数 | 子元素形态据代码为 `[参与者, 计数]`，存量待验证 |
| `ss_xx.orderdetail`：对象 | 派单类型、标题、报酬、接单状态、联系及位置 | `publishPost` 写；`ordernotice` 更新；`getPublicContent.detail` 授权投影 | `openlocationtitle/ordertitle/jg/takeorder` 用于旧 UI；`lianxi/weixin/phone/starPOINT/endPOINT/takeorderphone/takeorderid` 的可见性按当前发布者和接单人服务端判定 |
| `voteOption/votepeopleNumber/isEnd`：数组／数值／布尔 | 投票选项、参与数和结束状态 | `publishPost` 初始化；`VoteOption` 更新；详情读取 | 与独立 `VoteOption/VoteRecord` 有冗余，改动须核对一致性 |

## `tianmeizhoubian`

与 `ss` 共用顶层 `_id/schoolId/postType/authorId/authorSchoolId/status/time` 及嵌套 `ss_xx` 的部分旧字段，仍为独立周边集合。下表为专有或用途不同的字段。

| 字段 / 当前代码类型 | 含义与关联 | 写入 / 读取依据 | 兼容及待验证 |
| --- | --- | --- | --- |
| `ss_xx.zilei/type`：数值 | 大类 0 店铺、1 资料、2 课程及子类 | 发布表单、`getPublicContent.list` 的周边筛选 | 线上子类取值范围待验证 |
| `ss_xx.checked`：布尔或数值 | 旧审核状态；新发布先写 `false` | `publishPost`、`update_post_status`、`getPublicContent` | 旧值含 `true/false/2`；完整状态含义待数据核实 |
| `ss_xx.zbtitle/jg/tp`：字符串／字符串或数值／数组 | 标题、价格、图片 | 发布页提交；周边卡片与详情读取 | `jg` 历史类型待验证 |
| `ss_xx.lianxi/weizhi/latitude/longitude/link/fujian`：字符串／字符串／数值／数值／字符串／数组 | 发布者填写的商家联系方式、位置、资料链接与附件 | `publishPost` 保存；`getPublicContent.detail` 按周边类型返回；编辑页读取 | 用户主动公开的商家资料与派单履约私密联系不同；附件 `fileID` 与云存储规则仍待核实 |
| `ss_xx.remark_num/int/percent/downloads`：数值或其他旧类型 | 评分、展示及下载相关计数 | 周边列表／详情、评分及浏览函数 | `int/percent` 具体业务含义及类型待线上样本验证 |

## `schools`、`system`、通知与管理

| 集合 / 字段 / 当前代码类型 | 用途、读写与关联 | 兼容及待验证 |
| --- | --- | --- |
| `schools._id/id/schoolId`：字符串 | `school-service` 通过 `id → schoolId → _id` 规范学校；`login`、`publishPost`、`getPublicContent` 可按这些键校验 | 三键实际一致性、唯一索引待线上核实；新写入选一个稳定学校 ID |
| `schools.name/shortName/status/city/logo`：字符串 | `config/schools.js.normalizeSchool` 返回目录；只接受 `active/preparing` | 控制台谁负责创建和维护待验证；`preparing` 可正常使用 |
| `system.system.about/tpcheck/ADcheck/lunbotu/lunbotutool`：类型待验证 | `login.configView` 按字段返回必要页面配置 | 源码未给完整 schema；以真实配置样本补类型 |
| `system.system.glids`：数组；`system.glid`：类型待验证 | 旧总部管理员 ID 列表与配置；`adminAction.readRole` 按 `users._id` 判断 | 与 `admin_roles` 并存；不可直接删除或向普通页面下发全量名单 |
| `user_notification_signals._id/userId`：字符串；`_openid`：字符串；`version/updatedAt`：数值 | `_id=userId`；`login/notification-signal.js` 初始化／递增；客户端只监听本人版本 | 信号非消息正文；客户端权限规则是否如设计生效待云端验证 |
| `admin_roles.userId`：字符串；`role`：字符串；`schoolIds`：数组；`active`：布尔 | `adminAction` 写角色、按 `actor._id` 查询 | **当前实际存 `users._id`**，与字段名冲突；目标角色映射待后续确认 |
| `admin_logs.actorId/actorRole/action/target/schoolId/before/after/result/requestId/createdAt`：字符串／对象／数值 | `adminAction.logData` 自动记录高权限变更 | `actorId` 当前为 `users._id`；日志保留原义，不能无迁移说明改名 |
| `user_restrictions.userId/scopeSchoolId/type/active/startsAt/expiresAt`：字符串／布尔／数值 | `adminAction` 写，发布、评论、互动等函数查询 | 目前多处传 `users._id`；与永久 `userId` 的迁移契约待明确 |
| `moderation_requests.targetUserId/sourceSchoolId/evidencePostIds/status/createdBy`：字符串／数组 | 总部封禁申请与证据 | `targetUserId/createdBy` 当前按旧文档 ID 写；勿按字段名猜测 |
| `appeals.targetUserId/restrictionId/status`：字符串 | 用户申诉与限制记录关联 | 当前关联键按 `adminAction` 旧文档 ID；线上样本待验证 |

## 待验证清单

1. 上述集合在线上是否存在、真实字段类型与缺失比例、索引、读写规则。
2. `tj` 留言集合及 `ssss`、队列集合是否仍实际使用。
3. 周边附件 `fileID` 的存储权限与主动公开范围。
4. `system` 子字段、`schools` 三种标识、旧评论／投票存量记录的真实结构。
5. 各业务旧 ID 到永久 `userId` 的覆盖率；本阶段不做回填。
