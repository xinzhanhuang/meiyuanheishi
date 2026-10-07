# Phase 3 第一批：用户与配置访问收口

## 范围

本批仅处理当前用户、本人联系方式、消息提醒和客户端配置。帖子、派单、评论的数据结构和写入规则未改变；Phase 3 第二批尚未开始。

## 用户资料契约

`login.ensureUser/getCurrentUser` 从微信上下文取得 OpenID，查找或静默创建账号，返回明确白名单：`_id`（旧业务兼容）、`userId`、`homeSchoolId`、`schoolId`、注册状态、必要时间及旧页面仍使用的状态、公开资料、本人消息和历史列表。`_openid`、`phone` 和未列入白名单的数据库字段不会放入普通当前用户响应。`_id` 仍只表示旧数据库文档 ID。

`login.getSelfContact` 仅按可信微信上下文定位当前用户，单独返回本人的手机号；前端传入的用户 ID 不参与查找。注册页、关于页、派单发布预填与接单弹窗按需读取。`getphone` 原有微信授权流程保留，并更新本地联系方式缓存。

`login.getClientConfig` 返回 `about/tpcheck/ADcheck/lunbotu/lunbotutool` 等页面必需配置；`system.glids` 只为经服务端核对的旧管理员返回其自身文档 ID，不下发完整管理员名单。旧 `glid` 入口仅对该管理员返回。云函数自身仍须独立鉴权，前端摘要只控制入口。

## 监听与缓存

`app.js` 不直接监听完整 `users` 文档。`message-service` 在前台只监听本人 `user_notification_signals/{userId}` 的版本；版本变化后调用 `login.getUserUpdates` 取得白名单消息，并沿用原通知卡片、消息列表和角标链路。退到后台关闭监听，回到前台由 `ensureCurrentUser` 立即同步并重新监听。正常状态没有 8 秒轮询；监听异常最多退避重连 3 次，下次回到前台可重试。配置 Service 对并发请求合并并缓存 5 分钟；本人联系方式缓存至当前账号切换或微信授权更新。

信号集合字段：`_id=userId`、`userId`、`_openid`（微信认证归属）、`version`（服务端原子递增）、`updatedAt`。不存消息正文、电话或完整用户资料。首次登录由 `login` 初始化；现有通知写入云函数在成功写入消息后更新信号。信号失败仅记录错误，不使已成功的评论、点赞或派单失败；回到前台读取当前用户消息作为补偿。`login.removeMessage/clearMessages` 同样更新信号，使其他在线设备同步角标。消息正文仍暂存旧 `users.message/dzmessage`，本批未重构消息模型。

## 性能记录

本地相同 5 ms 延迟的模拟请求下，旧配置路径连续直读 3 次约 20 ms；新配置 Service 首次读取并复用缓存，连续调用 3 次约 6 ms。新配置接口日志记录冷请求耗时；新当前用户接口日志记录调用耗时。该模拟只比较重复请求与缓存效果，**不是微信云环境的网络基线**。实时信号仅包含轻量版本字段；连续版本变化时合并正在进行的请求。仍需真机测量消息到达延迟、流量和接口耗时，不得放宽数据库读取权限换取性能。

## 云环境待验证

- 重新部署 `login`、`fbpl`、`fbzbpj`、`dianzan`、`ordernotice`、`jubao`、`jubaoplus`、`update_post_status` 云函数，并将各目录内的 `notification-signal.js` 一同上传。
- 控制台创建 `user_notification_signals`；按当前环境支持的规则语法配置：仅文档 `_openid` 与可信微信 OpenID 相同的用户可读取和监听，客户端不可创建、更新或删除；仅受信云函数写入。`users` 完整文档的客户端读取权限不得放宽。前端 `doc(userId)` 和字段投影不是权限保障。
- 信号按 `_id` 精确监听，使用内置 `_id` 索引即可；本功能无需额外复合索引。
- 双账号验证：A 仅能监听自己的信号，不能读取 B 的信号、写入任意信号或读取完整 `users`；B 停留首页和帖子详情时，A 评论后应自动收到原卡片及角标；再测回复、点赞、派单、举报、后台恢复、消息删除和断网重连。
- 验证新用户/旧测试用户登录、注册资料和手机号授权、关于页、首页配置、管理入口、消息提醒及消息删除。
- 验证普通用户不能读取他人完整 `users` 文档或完整 `system` 管理配置；检查当前环境的集合安全规则。代码白名单不代替数据库安全规则。
- Phase 1、2 的真实云环境验收在本轮均标记为待完成。

## 本地检查

- 所有小程序、云函数和测试 JS 文件语法检查通过，`git diff --check` 通过。
- Phase 1 身份测试 8 项、Phase 2 学校测试 5 项、第一批用户与配置测试 3 项通过。
- 第一批测试覆盖当前用户白名单、伪造用户 ID 时仅返回本人电话、配置权限摘要、配置和电话并发请求合并、信号变化通知和停止订阅、信号写入失败时业务结果隔离。

## 暂留的直接数据库访问

页面：`pages/tools/tools.js`、`pages/post-zhoubian/post-zhoubian.js`。Service：`school-service.js`、`home-service.js`（非配置读取）、`post-service.js`、`post-list-service.js`、`work-service.js`。这些属于后续批次或既有公开读取；本批没有清理。`app.js`、`my/set/set.js`、`my/about/about.js` 和 `user-service.js` 已不直接打开云数据库。
