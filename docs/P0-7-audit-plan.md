# P0-7 封帖事务减负与一致性实施计划

## 1. 当前现状与问题分析
1. 现状：
   - 在 `hostContentAction`（隐藏/恢复）、`resolveHostSuggestion`（采纳小主持建议）和 `handleAppealsAction`（申诉裁决）中，直接在 `db.runTransaction` 内部同时更新 `ss`、`users.wenzhang`、`users.message` 并记录日志。
2. 缺陷与风险：
   - 微信云数据库事务对于跨文档操作、大文档、并发读写非常敏感，若用户文档数据过大（历史消息多）、并发冲突或查询超时，会导致整个事务回滚；
   - 单纯的作者消息或冗余展示更新失败，直接导致了核心“封帖/恢复”决策失败；
   - 违背了《黑市 2.0 实施总计划》P0-7 的绝对原则：“将帖子状态+必需审计作为主处理链路；作者展示冗余记录、消息允许异步/补偿，不应把单纯的通知失败变成封帖失败”。

## 2. 改造方案
1. **主事务瘦身**：
   - 事务仅负责原子修改 `ss` 状态（或更新 `appeals` / `moderation_suggestions`）与写入 `admin_logs` 审计；
   - 保证治理事实的不可逆性与最高安全性。
2. **提取统一解耦补偿函数 `syncAuthorModerationState`**：
   - 主事务提交后，安全执行作者 `users.wenzhang` 状态更新、`users.message` 去重投递与 `user_notification_signals` 版本递增；
   - 完整包容在 try-catch 中，即使作者用户不存在、网络超时或文档超限，绝不阻断封帖主流程；
   - 事件 ID 保证唯一性（`mod:${postId}:${action}` 与 `appeal:${appealId}:${decision}`），实现幂等。
3. **展示最终一致性保障**：
   - 坚持以 `ss` 真实状态为事实依据，`users.wenzhang` 为展示兼容辅助；已发布列表按真实 `ss` 状态兜底校准。

## 3. 拟修改文件
- `cloudfunctions/adminAction/index.js`：
  - 增加 `syncAuthorModerationState` 辅助函数；
  - 改造 `hostContentAction`、`resolveHostSuggestion`、`handleAppealsAction` 中的事务边界。
- 新增自动化测试文件：
  - `tests/post-moderation-transaction-resilience.test.js`：
    - 验证作者用户文档更新抛出异常（如数据库写入故障）时，封帖主事务仍然成功，帖子状态正常变更，审计日志正常写入；
    - 验证用户缺失场景下封帖与申诉的容错性；
    - 验证通知事件键查重与幂等。

## 4. 验收标准
- 运行全量 30 个测试文件 100% 通过。
- 代码符合 KISS 原则，无破坏性改动。
