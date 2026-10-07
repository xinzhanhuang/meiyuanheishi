# Phase 1｜稳定用户身份契约与验收

## 范围

本阶段只建立 `users.userId` 与统一当前用户获取路径。项目尚未上线，旧记录主要是开发测试数据；已有测试用户首次登录时补齐 `userId`，不做批量回填、双写或长期迁移框架。学校、帖子、评论、派单、互动、权限模型及 UI 留在后续阶段。

## `users` 字段契约

| 字段 | 含义 |
|---|---|
| `_id` | 云数据库文档 ID；旧业务暂时继续引用，不作为 2.0 永久业务身份 |
| `_openid` | 当前小程序登录映射；只由云函数从可信微信上下文取得 |
| `userId` | 服务端随机生成的永久内部业务身份，形如 `usr_` 加 32 位十六进制字符；创建后不修改 |
| `phone` | 已有手机号字段，本阶段不修改认证或换号流程 |
| `registrationCompleted` | 已有资料完成状态 |
| `userinfo` | 已有昵称、头像、专业等资料容器 |
| `schoolId` | 现有主学校字段；Phase 2 再区分 `homeSchoolId/currentSchoolId` |
| `createdAt` / `updatedAt` | 新建时记录；已有测试用户首次补充 `userId` 时初始化缺失的创建时间并更新时间 |

原有消息、历史记录、发布列表等字段继续保留。`identityId` 只在 `user-service` 接口边界预留，不写入 `users`。

## 登录与静默建号

`app.onLaunch` 调用 `app.ensureCurrentUser({ create: true })` → `user-service.ensureUser()` → `login` 云函数。云函数从 `cloud.getWXContext().OPENID` 查询 `users._openid`：

1. 已有用户：返回原文档；若缺 `userId`，事务中只补一次，并重新读取当前值。
2. 新用户：服务端生成随机 `userId`，检查冲突；以 OpenID 摘要作为确定性的**文档 ID**建立用户，以避免同一微信身份并发首次打开生成两个文档。该文档 ID 不用作 2.0 业务身份。
3. 新旧用户均通过 `user-service.getCurrentUser()` / `app.ensureCurrentUser()` 取得会话。云函数不接受前端 `userId` 作为当前操作者。

`userId` 冲突时重新生成，最多尝试五次；控制台还需建立唯一索引作为并发冲突的最终数据库约束。旧的 `getOpenId/getByOpenId` 暂留给兼容调用，页面当前用户获取不再经过该组合。

## 旧逻辑边界

`publishPost`、`fbpl`、`delete`、`dianzan`、`VoteOption`、`ordernotice`、`adminAction` 等云函数及相关页面仍用 `_id`、`lzid` 或 OpenID 处理旧业务；本阶段没有把这些旧字段改称 `userId`。`app.userInfo._id` 仍供旧业务使用，新增的 `app.userInfo.userId` 才是 2.0 身份。后续按模块迁移时分别替换。

## 验证与环境操作

- 本地执行 `node tests/phase1-identity.test.js`：重复登录、并发首次登录、伪造前端身份、测试用户补充和随机 ID 冲突重试。
- 全部 JavaScript 使用 `node --check` 检查；检查 `git diff --check`。
- 需在微信云开发控制台为当前环境的 `users.userId` 建立**唯一索引**，并部署更新后的 `login` 云函数（包含 `identity.js`）。若测试集合已有重复非空 `userId`，先核对并处理测试数据，避免索引建立失败。
- 需在微信开发者工具中用测试账号验证首次打开、再次打开、分享落地、我的页面、用户消息监听和原有发布入口；本地无法替代真实云环境与数据库权限规则验证。
