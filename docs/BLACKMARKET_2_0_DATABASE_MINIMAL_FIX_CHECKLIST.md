# 黑市 2.0 数据库最小修复清单

核查对象：`cloudbase-5gz26l7717d976f6`。本文件仅依据当前源码及前一轮只读元数据结果；未读取用户记录，未修改云端。前一轮确认 `users`、`schools`、`ss`、`admin_roles`、`admin_logs`、`VoteOption`、`VoteRecord` 存在，`user_notification_signals` 不存在。索引元数据显示 `users`、`ss` 仅有 `_id`，`admin_roles` 和 `admin_logs` 仅有 `_id`、`_openid`。真实安全规则仍未核实。

## A. 主持人 V1 部署前必须解决

| 项目 | 实际查询／写入依据 | 最小处理及先决检查 |
| --- | --- | --- |
| `users.userId` 唯一索引 | `adminAction.getUser` 以 `userId` 定位目标（`cloudfunctions/adminAction/index.js:461-464`）；`login.createUser/reserveUserId` 先查重再创建／补写（`cloudfunctions/login/index.js:115-165`、`identity.js:18-43`） | 建立 `{userId:1}`、**唯一**，但先做下述脱敏检查；现阶段不可直接创建。没有数据库唯一约束时，应用层先查重不能排除跨用户并发碰撞。 |
| `admin_roles` 客户端权限 | `adminAction.readActiveRoleRecords` 依服务端身份读取授权（`index.js:129-151`），`changeHostGrant` 写新版授权（`:339-410`） | 控制台确认普通客户端不能直接创建、修改、删除授权；同时核对读取权限，避免暴露其他管理员数据。若客户端可写，不能部署任免接口。 |
| `admin_logs` 客户端权限 | 任免与治理在事务内 `appendLog`（`index.js:481-502`、`:372-409`） | 控制台确认普通客户端不能篡改日志；管理日志读取亦需按权限收口。若客户端可写，不能部署任免接口。 |
| `users` 客户端读取权限 | `users` 包含手机号、微信映射及消息；普通页面经 `login` 白名单取资料（`cloudfunctions/login/index.js:82-108`） | 控制台核对客户端不能任意读取他人完整 `users` 文档。CloudBase 文档型数据库规则按文档控制，不能把字段投影视为字段级授权。 |

### 建立唯一索引前的最小脱敏只读检查方案

新用户创建时写入随机 `usr_` ID；已有测试用户首次登录若缺失，则 `reserveUserId` 补写。因此**目标数据契约是每位用户都有 `userId`，但不能由代码推断云端存量已满足**。本轮未读取记录，缺失数和重复数均未知。

获准执行时，使用仅输出聚合数字的管理端只读脚本：统计用户总数、`userId` 缺失／空值数量、非 `usr_[0-9a-f]{32}` 格式数量、按 `userId` 分组后重复组数及最大重复数；不输出 `_openid`、手机号、用户 ID 或单条记录。先核实 CloudBase 对缺失字段建立唯一索引的行为；若存在缺失或重复，先单独制定修复方案，不在本清单中擅自回填或建索引。

## B. 主持人 V1 云端测试前必须解决

| 建议索引（字段顺序） | 唯一 | 直接对应的查询 | 说明 |
| --- | --- | --- | --- |
| `admin_roles`: `{userId:1, active:1, _id:1}` | 否 | 登录后按主体／有效状态分页查授权（`adminAction/index.js:134-142`） | 旧版与新版记录共用集合；此索引不改变旧角色语义。 |
| `admin_roles`: `{userId:1, schoolId:1, schemaVersion:1, subjectIdType:1, active:1, role:1, _id:1}` | 否 | 任免前查同校有效主持人席位（`:339-348`） | 确定性文档 `_id` 与事务负责单席位并发；普通复合索引不是唯一性保证。字段较多，需在测试环境以真实查询计划确认成本后建立。 |
| `admin_roles`: `{schemaVersion:1, subjectIdType:1, role:1, schoolId:1, _id:1}` | 否 | 总部按校列出主持人授权（`:311-330`） | 不按学校筛选时索引适用性可能不同；先测实际分页查询计划，避免为可选学校条件盲建第二个索引。 |
| `admin_logs`: `{requestId:1, actorId:1}` | 否 | 请求幂等查日志（`:479-484`） | 不设唯一，因旧日志可能缺失该字段，且现有代码未证明全局唯一写入契约。 |
| `admin_logs`: `{schoolId:1, action:1, createdAt:-1}` | 否 | 本校帖子处理记录（`:205-212`） | 大主持人工作台。 |
| `ss`: `{schoolId:1, time:-1}` | 否 | 本校帖子管理列表（`:218-231`） | 现有页面按学校倒序翻页；同时间稳定性与普通列表 `_id` 次序应一并测试。 |

上述为**按源码得出的候选索引**，不是已建索引或经云端执行计划验证的最终配置。`admin_logs` 旧管理日志按 `schoolId + createdAt` 查询（`:887-894`），`ss` 首页／板块／热门还有不同过滤与排序（`cloudfunctions/getPublicContent/index.js:49-86`）；这些索引应按实际流量和查询计划补充，不应仅为本次部署一次性全建。`users._openid` 查询也广泛存在（例如 `adminAction/index.js:129-132`、`login/index.js:75-79`），本轮元数据未显示对应索引，需在云端性能检查中一并确认。

## C. 可以后续处理，但相关功能验收前不可遗漏

| 项目 | 代码事实 | 处理边界 |
| --- | --- | --- |
| `user_notification_signals` 集合 | `message-service.subscribeCurrentUser` 监听 `.doc(userId)`（`miniprogram/services/message-service.js:30-78`）；`login/notification-signal.js:1-42` 按 `_id=userId` 创建并递增 `version`，评论／点赞／派单等通知函数复用同类写入 | **实时通知必需**，但不是主持人任免或本校帖子管理的直接依赖。创建前先确定规则：客户端仅能读／监听自己的信号，不得写；云函数写。字段为 `_id`、`_openid`、`userId`、`version`、`updatedAt`。以 `_id` 精确读写，初期无需额外业务索引。集合缺失时通知信号失败，登录函数会记录错误继续执行。 |
| 普通内容列表索引 | `getPublicContent.ssWhere/orderFields` 按学校、可见性、板块、时间／点赞／评论／浏览量查询排序（`cloudfunctions/getPublicContent/index.js:49-86,260-296`） | 后续按首屏、翻页、搜索的真实查询计划逐项补索引；正则搜索与多条件排序不能靠一个通用索引解决。 |

## 安全规则核查方式

本机已用 CLI 附带的官方 `@cloudbase/manager-node` 读取集合和索引，但该版本的 `database` 服务未暴露自定义安全规则读取方法。腾讯云官方 [DescribeDatabaseACL](https://cloud.tencent.com/document/product/876/34821) 只说明读取基础 ACL 标签；基础 ACL 不能代替自定义规则的核查。腾讯云[安全规则文档](https://cloud.tencent.com/document/product/876/41802)指出规则是文档级客户端控制，不是字段级控制，且云函数管理端访问不受同样的客户端规则限制。

最简人工核查：在微信开发者工具打开目标环境的**云开发 → 数据库**，分别进入 `users`、`admin_roles`、`admin_logs`、`ss`（通知集合创建后再检查它）的**权限设置／安全规则**，记录当前规则文本或截图；只查看，不保存修改。重点确认 `admin_roles`／`admin_logs` 的客户端写入被拒绝、`users` 他人完整文档不可任意读取，以及 `ss` 当前客户端直读与写入边界符合既有功能。若仅看到“所有人可读”等基础标签，应继续查看是否存在自定义规则，不能据此宣称安全。

## 结论与顺序

1. **现在不能确认可安全部署新版 `adminAction`。** 先核查 `users.userId` 存量缺失／重复，再建立唯一索引；同时核实 `users`、`admin_roles`、`admin_logs` 的实际安全规则。
2. 随后按实际查询计划补主持人授权、日志和本校帖子列表索引，进行 V1 云端联调；本轮没有创建任何索引。
3. `user_notification_signals` 独立安排创建与规则核验，完成后才能验收实时通知；不将其误列为主持人任免本身的阻塞项。
