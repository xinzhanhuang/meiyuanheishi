# 校园主持人月度考核部署准备（本地实现，未部署）

## 数据契约

- 新任或重新任命的大小主持人授权在 `admin_roles` 写入服务端 `appointedAt`（毫秒时间戳）。旧授权若缺少该字段，显示“任命时间待核实”，定时任务跳过自动结算和月底提醒，不推算、不扣分；不能用客户端时间回填。
- 复用 `host_assessments`。新规则的正式结果分别采用 `small_host_monthly_v2`、`big_host_monthly_v1`；旧 `small_host_monthly_v1` 结果保留且不会触发追溯撤权。结果 ID 包含记录类型、学校、永久 userId、月份和任命时间，同一人重新任命后开启新考核周期。
- 小主持人连续两个正式考核月不达标时，在同一事务内写结果、将对应学校授权标记为撤销、写 `admin_logs` 并发送站内通知；大主持人相同情形只设置 `challengeOpen`，继续履职。后续达标且无在途竞选时关闭挑战。旧 KPI 与人工评价记录不参与五帖五评判定。
- `users.message` 复用系统消息类型 `host_assessment`。结果与本人站内消息在同一事务写入；总部提醒有独立去重 ID。`user_notification_signals` 更新仅用于及时刷新红点，失败后消息仍可在消息中心读取。
- 月份以北京时间自然月为准。有效内容按 `ss.authorId` / `post_comments.authorUserId` 和真实 `schoolId` 查询；派单、无效状态、已删除和违规内容不计。指标只在后台查询，不影响发帖评论提交响应。

## 上线前人工配置

1. 确认测试环境中的 `host_assessments`、`post_comments`、`schools`、`admin_roles`、`users` 已存在，且管理结果集合不能由普通客户端直接读写；不要在本地开发阶段改库。
2. 核查查询索引：`ss(authorId, schoolId, createdAt, _id)`、`post_comments(authorUserId, schoolId, createdAt, _id)`、`admin_roles(schemaVersion, subjectIdType, role, active, _id)`、`host_assessments(recordType, schoolId, month, _id)`、`users(userId)`。具体索引字段顺序与 CloudBase 实际查询计划需在测试环境核实，不能仅凭此清单直接创建。
3. 经单独授权后，按兼容顺序部署 `adminAction`、`login` 与 `smallHostMonthly` 的本地版本，并更新小程序预览包；`smallHostMonthly` 的 `index.main` 和 `wx-server-sdk@4.0.2` 必须包含同目录指标模块及锁定文件。
4. 将 `smallHostMonthly` 云函数的**普通客户端调用权限设为拒绝**；仅允许服务端定时触发。未确认该限制前，不要启用定时任务。部署后用普通微信账号验证直接调用被拒绝。
5. 仅在前述条件及真实任命时间确认后，设置 `SMALL_HOST_MONTHLY_ENABLED=1`、`HOST_ASSESSMENT_V2_START_MONTH=YYYY-MM`（新规则首个允许结算的月份）。不能设置为上线前历史月份，否则可能错误追溯撤权；缺少变量时函数安全失败。
6. 为该函数配置 `config.json` 中的 `small_host_monthly_daily` 定时触发器（七段 cron：`0 0 2 * * * *`）；云端实际时区须核实。函数按北京时间自行判定月底三天与上月结算，重复执行不会重复写结果和消息。
7. 观察函数返回摘要 `settled`、`exempt`、`reminders`、`hqNotices`、`unknownAppointments`、`duplicateGrants`、`duplicateBigHosts`、`failed`。出现 `PARTIAL_FAILURE` 时先修数据或索引问题，再让下一次定时执行补偿；不得通过修改角色权限来消除告警。

## 回退

暂停定时触发器或将 `SMALL_HOST_MONTHLY_ENABLED` 设为非 `1`，即可停止新的结算、提醒和自动撤权。已写入的结算、日志和消息保留审计价值，不自动删除或自动复职。云端事务、定时触发、客户端拒绝调用及索引行为尚待受控测试环境验证。
