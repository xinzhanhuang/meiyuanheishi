# 黑市 2.0 核心架构契约

> **2026-10-08 第一阶段身份口径更新：**项目尚未正式上线。新写入的普通帖、派单、互动、通知、限制及管理员授权以永久 `users.userId` 关联；`users._id` 仅作为 users 文档定位键，`_openid` 仅作微信认证映射。下文关于旧业务字段值等于 `users._id` 的描述仅供读取历史源码，不作为新写入规则。本阶段不做旧业务关联数据迁移；周边功能暂缓，维持原行为。实施状态与未完成项见 [第一阶段报告](BLACKMARKET_2_0_PHASE1_COMPLETION_REPORT.md)。

状态：当前实现与新增代码约定。依据：`PROJECT.md`、`AGENTS.md`、`docs/CODEX_PHASES.md`、`docs/BLACKMARKET_2.0_MIGRATION_PLAN.md`，并按当前源码校验。本文不要求立即改造旧代码或迁移历史数据；实际集合字段见 `ARCHITECTURE_DATA_DICTIONARY.md`。

## 1. 身份契约

| 名称 | 当前含义 | 新代码规则 | 当前兼容边界 |
| --- | --- | --- | --- |
| `users.userId` | `login` 服务端生成的永久业务用户 ID，唯一索引需在云环境建立 | 新业务用户引用和唯一性以此为准，创建后不改变 | 不把旧 `_id` 直接赋值给它 |
| `users._id` | 云数据库文档 ID | 仅用于数据库定位及旧业务适配 | `ss_xx.lzid`、通知接收者、部分限制与管理员角色仍引用它 |
| `users._openid` | 当前小程序微信登录映射 | 只能由服务端可信微信上下文取得当前操作者；不作为业务主键 | `login` 和旧云函数用它定位用户，普通页面不获取全量记录 |
| `ss.ss_xx.lzid` | 历史作者 `users._id` | 新授权必须先解析可信操作者，并与服务端内容记录比较；不相信分享参数中的同名值 | 旧作者跳转、评论和删除关联保留 |
| `admin_roles.userId` | **当前实际值为 `users._id`**；`adminAction.readRole` 用 `actor._id` 查询 | 新角色方案中须显式选定永久 `userId`，并设计旧值适配；不得在同一字段无标记混写两种 ID | 旧角色、`system.glids` 和 `admin_logs.actorId` 维持原义直到单独迁移 |

同样需要明确的旧名：`user_restrictions.userId`、`moderation_requests.targetUserId`、`appeals.targetUserId` 当前管理路径仍按 `users._id` 关联。未来改动须在接口或 Adapter 处标明接受的 ID 类型。不可凭字段名假定它们已使用永久 `userId`。

### 当前操作者解析

`app.ensureCurrentUser` → `user-service.ensureUser/getCurrentUser` → `login` → `cloud.getWXContext().OPENID` → `users._openid` → 当前 users 文档。服务端写入或授权不得以客户端传入的 `userId/_id/_openid/lzid` 作为操作者证明。客户端会话可保留 `userId` 和旧 `_id` 供兼容，但不能决定云端权限。未来 `identityId` 属于展示身份边界，本阶段不定马甲集合或模型。

## 2. 学校契约

| 字段 | 归属 | 写入责任 |
| --- | --- | --- |
| `users.homeSchoolId` | 用户身份所属学校，可为空 | `login` 注册／首次确认学校时校验后写 |
| `currentSchoolId` | 当前浏览学校，仅会话和本地缓存 | `school-context-service` 管理；主动切校或有效外部分享更新 |
| `content.schoolId` | 内容实际所属学校与治理范围 | 发布请求显式提供；`publishPost` 校验 `schools` 为 `active/preparing` 后写 |

`users.schoolId` 只是旧身份学校镜像，`ss_xx.schoolId` 只是旧内容学校镜像；不以切校更新 `homeSchoolId`。内部消息／收藏跨校进入内容仅按内容学校加载，外部分享可改变浏览学校；分享链接须带内容 ID 和学校 ID。缺学校不猜测 `tjarts`。`tjarts` 可作为真实学校；`getnewlines` 的天津美院专属数据显式写入该校，与通用默认不同。

## 3. 内容与互动契约

1. 普通帖子和派单继续共用 `ss`。新写入的顶层 `schoolId` 是归属依据；`postType` 标识类型。旧内容可能仍依靠 `ss_xx.orderdetail.openlocationtitle` 区分派单，读取时按已确认的兼容规则处理，不全局改名。
2. `publishPost` 从服务端 `users` 取作者展示资料和旧文档 ID，验证内容学校后写 `ss/tianmeizhoubian`，并在同一发布流程更新 `users.wenzhang`。新字段须分清客户端可编辑、服务端计算、只读治理字段，不能直接把大块表单对象视为已验证字段。
3. `ss_xx.huifunr` 是旧嵌入评论／回复树；`fbpl/fbzbpj` 负责写入，详情接口负责展示字段。回复通知对象应从服务端实际评论树确定；不得由客户端自报接收者。
4. `ss_xx.dianzanid/Mazhu/jubao` 分别承载旧点赞、收藏及举报参与者。`Mazhu` 不是马甲。新互动唯一性最终应按永久 `userId`；当前旧云函数仍有 `_id` 或 OpenID 关联，后续逐个模块迁移，不在本阶段改写旧数组。
5. 派单 `ss_xx.orderdetail` 中公开卡片字段与履约联系／详细位置分开。发布者、**当前**接单人可见的字段由服务端据内容和可信操作者判断；重新开放后原接单人失权。用户主动公开的周边商家联系字段需按内容类型单独定义，不等同于派单履约私密字段。
6. `getPublicContent` 目前提供列表、详情和作者编辑视图；它的白名单是当前接口实现，不等于永久必须经过云函数。公开读取的实现方式可在真实权限和性能验证后调整，但 Page 不重新分散查询，受限字段授权始终在服务端。

## 4. 模块职责与当前例外

| 层 | 新代码职责 | 当前例外或过渡 |
| --- | --- | --- |
| Page / Component | 展示、交互状态、导航、发起 Service 调用；不得决定真实操作者和权限 | `post-zhoubian` 页仍直读 `lunbotu3`；部分设置／消息页直接调用 `login`；大型 `plate` 页面含旧业务编排 |
| Client Service | 统一会话、学校上下文、缓存、请求参数和 UI 所需的轻量适配；公开数据在安全规则允许时可直接读 DB | `post-service` 同时封装详情、草稿、发布、互动、管理与接单，职责偏宽；`home-service` 仍做用户人数 count |
| 云函数/API | 可信微信身份解析、写入与事务、权限／学校校验、受限字段投影、通知触发 | `login` 兼具身份、资料、搜索记录和消息操作；`fbpl/fbzbpj` 存在重复的评论／通知逻辑 |
| 数据库 | 按已确认集合和字段持久化，索引／安全规则在云环境核实 | 仓库没有线上规则与真实 schema；不能用前端 `.field()` 证明集合级保密 |

当前例外是待按业务模块处理的清单，不是本阶段修改指令。避免仅为层次整齐新增云函数、Repository、平行项目或一次性重写旧页面。

## 5. 维护和性能原则

- 一项新字段至少核对发布写入、列表投影、详情投影、编辑回填、旧数据缺字段行为、学校归属与管理视图；是否需要搜索另行判断。
- 列表每页一次内容读取，当前用户点赞／收藏状态随页批量计算；不得新增逐帖 N+1 请求。维持分页大小、排序和页面缓存，并在切校时失效学校相关缓存。
- 不根据调用层数推断性能。比较直读与云函数时记录同一设备／账号／学校／数据样本下的首屏、翻页、详情、冷启动、响应字节和实际请求数。
- 对通知保留实时 `watch()`、前台恢复同步、消息卡片和角标；通知信号失败不得使已成功业务操作失败。
- 重要云函数变更附上双账号、A/B/preparing 学校、旧字段兼容和真机／云端待测项；云端未测不得写“已安全上线”。
