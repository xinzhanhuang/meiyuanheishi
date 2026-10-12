# 黑市 2.0 云端联调准备检查

日期：2026-10-10。目标环境：`cloudbase-5gz26l7717d976f6`。本轮仅核对现有本地文件、此前只读下载的 `adminAction` 部署包和云端函数元数据；未部署、调用业务函数或修改数据库。现有工作区改动均保留。

## 1. 数据库核查结果

当前 CloudBase CLI 2.1.11 登录可读取指定环境的函数元数据，但没有集合、索引或安全规则的列表命令。官方管理 SDK 的 `listCollections`、`describeCollection` 是只读接口，官方数据库 ACL API 和控制台也可查看权限；管理 SDK 文档示例使用管理凭据。当前未取得无需额外凭据的授权路径，本轮未创建、导出或读取凭据，也未读取业务文档。因此以下均为**未核实**，不是“不存在”：

| 集合 | 本地代码用途 | 必须核实的关键点 |
| --- | --- | --- |
| `users` | `_openid` 定位操作者；`userId` 定位任命目标 | 集合存在；`userId` 唯一索引；普通客户端权限 |
| `schools` | 判定授权学校真实存在及 `active/preparing` | 集合存在；ID 与状态字段、可用学校数据 |
| `ss` | 主持人读取、隐藏和恢复普通帖 | 集合存在；`schoolId + time` 查询索引；客户端权限 |
| `admin_roles` | 新旧授权，V2 主持人席位 | 集合存在；`userId + active`、`schoolId + schemaVersion + role` 查询索引；仅管理端可写 |
| `admin_logs` | 任免及内容操作在事务内记日志 | 集合存在；`schoolId + action + createdAt` 查询索引；客户端不可任意写入 |
| `VoteOption`、`VoteRecord` | 既有投票链路 | 集合与投票唯一性索引、权限；不是 `adminAction` 新增依赖 |
| `user_notification_signals` | 实时消息信号 | 集合存在；客户端只能读取/监听本人信号、不能写入 |

字段是否已有、索引是否存在和规则是否匹配，均不能由源码推断。历史单账号验收曾报告通知信号集合缺失，现状需要重新核对。

**最少人工只读操作**：在该环境的云开发控制台「文档型数据库 → 集合管理」确认上表八个集合的存在状态；查看 `users.userId` 唯一索引、`admin_roles` / `admin_logs` / `ss` 的查询索引；在每个关键集合的「权限管理」查看基础权限或安全规则，尤其 `users`、`ss`、`admin_roles`、`admin_logs`、`user_notification_signals`。只需名称、索引定义和规则文本/截图，不需打开用户文档。官方参考：[管理 SDK 数据库只读接口](https://docs.cloudbase.net/api-reference/manager/node/database)、[安全规则入口](https://docs.cloudbase.net/database/security-rules)、[数据库 ACL 查询 API](https://cloud.tencent.com/document/product/876/34821)。

## 2. `adminAction` 本地与云端差异

2026-10-10 前一轮只读下载的云端 `index.js` SHA-256 为 `12235624857c...`，当前本地为 `0e9b110a5b02...`，不一致。云端函数详情显示环境 ID 正确、状态“部署完成”、入口 `index.main`、运行时 `Nodejs16.13`、超时 3 秒，最近修改时间 2026-10-09 09:38:15。云端代码仍是旧版管理实现；不能把本地主持人测试通过视作已部署。

本地新增、云端缺少：

1. V2 `hq_admin` / `big_host` / `small_host` 授权解析、有效期和重复授权拒绝、逐校权限摘要（`adminAction/index.js:134-183`）。
2. `listHostGrants`、`appointHost`、`revokeHost`，使用 `admin_roles` 的确定性席位 ID、事务更新及 `admin_logs` 审计（`:275-414`）。
3. 普通帖 `listHostPosts`、`getHostPost`、`hideHostPost`、`restoreHostPost`、`listHostPostLogs`；新主持人只处理 `ss`，小主持人无隐藏/恢复权限，大主持人不能恢复非自身来源的隐藏帖（`:185-274`）。
4. `getContext` 的 V2 摘要、超过 10 条授权的分页读取，以及禁止旧撤权入口撤销 V2 授权（`:625-670, :942-953`）。

## 3. 旧功能兼容与影响

对部署包和本地 `index.js` 的差异检查显示：旧 `ROLE_PERMISSIONS`、旧管理员处理举报/内容/用户/申诉/日志/旧角色等 action 主体仍保留。旧 `system.glids` 仍通过可信 OpenID 找到的用户文档 ID 判定总部身份；新 `hq_admin` 没有映射为旧 `super_admin`。旧 `school_admin` / `school_moderator` 没有自动得到新主持人 action。新内容 action 只读写 `ss`，不改变旧周边分支。

这些是**静态代码判断和本地模拟回归**，不是云端旧功能验收。局部行为变化包括旧授权读取由 `.limit(10)` 改为分页查询、`getContext` 增加 V2 摘要，以及旧 `deactivateAdminRole` 拒绝 V2 授权；部署前应在目标环境对旧总部和旧校管入口作允许/拒绝回归。上一轮本地测试 21 文件、120 项通过，不能替代真实 SDK/数据库验证。

## 4. 部署依赖与风险

- **后续本地准备已完成**：`cloudfunctions/adminAction/package.json` 将 `wx-server-sdk` 从 `latest` 固定为 `4.0.2`，新增 `package-lock.json`（含完整性校验）；`npm ci --ignore-scripts` 安装及 `npm ls` 均确认实际为 `4.0.2`。前次只读下载的云端包亦为 `4.0.2`。这只消除依赖版本漂移，不证明新版业务代码的云端行为。
- 云端运行时为 `Nodejs16.13`，本地 `node --check cloudfunctions/adminAction/index.js` 通过，且之前本地用 Node 16.18.1 完成 120 项测试；实际云端事务、SDK 行为和索引仍未验证。
- 未发现本地新代码要求新增环境变量；新代码需要现有 `users`、`schools`、`ss`、`admin_roles`、`admin_logs`，不要求新集合，但这些集合的当前云端状态未核实。
- 新授权使用 `schemaVersion:2`、`subjectIdType:'userId'`、`schoolId` 和确定性文档 ID；新帖子治理会写 `ss.hostHiddenByRole`。字段可选且不要求历史回填，但索引、权限及真实事务行为应在后续联调中验证。
- 如果只覆盖部署 `adminAction` 而不核实上述数据条件，旧管理路径和新 V2 路径都可能因集合、索引或 SDK 差异出现错误。当前只有一个开发测试环境，没有独立生产环境。

## 5. 结论与下一步最小操作

**现在不建议把新版 `adminAction` 作为“安全可联调版本”直接部署。** 最少先完成：

1. 控制台只读确认 `users`、`schools`、`ss`、`admin_roles`、`admin_logs` 的集合、关键索引和权限；同时确认投票及通知信号集合状态。
2. 确认单函数部署会使用已固定的 `package.json`/锁文件。旧版已保存到项目外 `/Users/xiyunhui/Desktop/黑市2.0_云函数备份/adminAction_2026-10-10/`，含展开文件、部署配置和重新打包的归档；CLI 未保留云端原始 ZIP 字节流。回退时仍须单独验证部署方式与目标环境，不得自动覆盖。
3. 制定单函数覆盖与回退准备，并为旧总部/旧校管及新主持人的允许和拒绝路径安排测试环境验收；另行批准部署及写入测试。

本轮没有执行上述变更、部署或测试。
