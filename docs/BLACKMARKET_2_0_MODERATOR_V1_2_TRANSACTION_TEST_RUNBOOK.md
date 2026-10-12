# V1-2 授权事务隔离验证操作手册

> 探针的独立部署配置已在本地准备，尚未部署、没有运行任何云端写入。负责人已指定当前项目环境为测试环境；部署和写入分别需要独立核准。

> **负责人确认：**`cloudbase-5gz26l7717d976f6` 是当前唯一获准的测试目标；正式环境尚未创建。探针本地代码已改为只允许这个 ID。本地修复不等于已部署或已批准云端写入。

## 1. 工具与安全边界

脚本：[tools/moderator-v1-2-transaction-probe/index.js](../tools/moderator-v1-2-transaction-probe/index.js)。这是一个独立的云函数入口文件，不导入 `adminAction`，不调用真实任免接口。只允许使用预先存在的专用集合 `moderator_tx_probe`；不创建集合，不访问 `admin_roles`、`admin_logs`、`users`、`system`，不使用真实管理员账号。席位与日志都是**该集合中的模拟文档**，每个 `_id` 和 `runId` 带 `txprobe_...` 前缀。

默认调用（不传 `action:'run'`）也先检查环境，成功后只返回 SDK、Node、云环境信息，**不初始化数据库句柄、不发起数据库操作**。[CloudBase 官方文档](https://docs.cloudbase.net/cloud-function/resource-integration/cloudbase)说明云函数运行时的 `TCB_ENV` 可提供环境 ID；探针先要求它与服务端配置 `BM_TX_PROBE_ALLOWED_ENV_ID` 同为固定白名单 `cloudbase-5gz26l7717d976f6`，再以该固定 ID 调用 `cloud.init`，核对 `getWXContext().ENV`。SDK 文档没有保证初始化前可从 `getWXContext` 获取有效 `ENV`，故不依赖该顺序。若调用方声明 `expectedEnvId` 或 `envId`，也必须匹配；调用方声明不能替代可信运行时信息。其他、空值或未知环境均拒绝，不使用 `DYNAMIC_CURRENT_ENV` 或默认环境回退。

写入入口另要求 `expectedEnvId`、`BM_TX_PROBE_ENABLE_WRITE=yes`、请求 `confirmWrite=WRITE_TEST_PROBE_ONLY`、专用集合名、合法 `runId` 与场景名；`BM_TX_PROBE_DENY_ENV_ID` 可额外拒绝环境。通过后才显式针对固定环境初始化数据库句柄，随后只读检查固定哨兵文档 `txprobe_guard_sentinel`，其 `envId` 须等于可信 SDK 上下文。任一条件缺失即在写入前失败。真实云端 `TCB_ENV`、SDK 上下文及哨兵行为仍待只读验证。

## 2. 本轮可确认的环境事实

- [adminAction/package.json](../cloudfunctions/adminAction/package.json) 声明 `wx-server-sdk: latest`，该目录无 lockfile 或本地 `node_modules`；项目默认 `node` 为 16.18.1，另有 18.20.4。`project.config.json` 指定业务函数根目录，但没有该函数的运行时版本。独立探针的[配置](../tools/moderator-v1-2-transaction-probe/cloudbaserc.json)固定 `Nodejs18.15`、[依赖](../tools/moderator-v1-2-transaction-probe/package.json)固定 `wx-server-sdk 4.0.2`；这是拟部署版本，不代表现有 `adminAction` 的云端版本。
- 上次保存的云函数包副本显示 `wx-server-sdk 4.0.2`、底层 `@cloudbase/node-sdk 3.17.2`；这是**旧快照**。此前报告记载运行时 `Nodejs16.13`、超时 3 秒，也不是本轮重新读取的当前云端事实。详见 [事务核实文档 §1](BLACKMARKET_2_0_MODERATOR_V1_2_TRANSACTION_VALIDATION.md)。
- `adminAction` 已有 `db.runTransaction` 写业务与日志，但没有同校席位并发实测，且现有 `appendLog` 包装参数与旧包底层原始对象签名需实测核对。探针直接使用事务 `doc(id).create/get/update` 的原始对象签名；若当前 SDK 不支持，将失败并记录，**不要自动改成生产业务写法**。

## 3. 部署前人工准备（本轮不执行）

1. 在控制台只读确认负责人指定的测试环境 `cloudbase-5gz26l7717d976f6` 的名称、ID、项目归属与用途；核对目前没有其他需保护的正式环境。记录负责人批准。确认运行账户仅用于隔离测试，不具备真实 `system.glids` 或 `admin_roles` 管理身份。
2. 只读查看**当前**测试云环境和当前 `adminAction` 云函数的 Node 运行时、超时、包内 `wx-server-sdk/package.json` 版本；不要把旧快照当现状。探针初始只读部署拟使用固定 `wx-server-sdk 4.0.2` 和 `Nodejs18.15`，部署后核对实际安装版本。事务写入验证前须再次比较目标函数的实际 SDK/运行时兼容性；若版本无法确定，停止写入准备。探针配置超时 30 秒（冲突屏障最长 5 秒），不调整 `adminAction` 配置。
3. 经批准后，仅在测试环境预建专用集合 `moderator_tx_probe`，设置仅测试云函数可写；客户端不得写。人工建立唯一哨兵文档 `_id='txprobe_guard_sentinel'`，内容为 `{kind:'probe-sentinel',namespace:'moderator-v1-2-probe',envId:'<测试环境ID>'}`；其余记录应为空。**本轮不创建集合、文档或规则**。确认测试环境没有同名业务集合，且测试账号无任何真实管理员授权。
4. 探针环境门槛和独立部署配置已在本地准备；部署前仍须完成安全复核并取得明确授权。只可部署新函数 `moderatorV12TxProbe` 到白名单测试环境，不得覆盖 `adminAction`，不得复制 `system.glids` 名单或真实账号资料。初始配置 `BM_TX_PROBE_ALLOWED_ENV_ID=cloudbase-5gz26l7717d976f6`、`BM_TX_PROBE_ENABLE_WRITE=no`，只允许只读 dry-run。将来如需写入，须独立批准后再调整开关，不能随初次部署开启。拟执行的单函数命令及条件见[部署前检查](BLACKMARKET_2_0_MODERATOR_V1_2_DEPLOY_PREFLIGHT.md)；本轮不执行。
5. 先用空事件调用探针；环境门槛通过后核对返回的 `cloudEnv`、`sdkVersion`、`nodeVersion` 与控制台一致。若被环境门槛拒绝、不一致或 `cloudEnv:null`，停止，不通过写入入口探测。再以独立只读手段核对哨兵文档和其余记录；默认 dry-run 不读取哨兵。任何不明数据先核查，不自动删除。

## 4. 调用格式与场景

在**测试环境的云函数调试界面**调用。每个场景使用一个全新的 `runId`，格式为 `txprobe_` 加 8～24 位小写字母或数字。例如：

```json
{
  "action": "run",
  "scenario": "doubleAppoint",
  "runId": "txprobe_20261009a01",
  "expectedEnvId": "<已批准的测试环境ID>",
  "collection": "moderator_tx_probe",
  "confirmWrite": "WRITE_TEST_PROBE_ONLY"
}
```

一次调用只运行一个场景。**不要重复使用同一个 `runId` 重新执行场景**；重复请求场景在单次调用内部模拟。工具返回 `passed:true`、每个并发结果的 `committed/rejected`、最终席位状态和 `recordPrefix`；失败会抛错，不应把函数成功返回但 `passed:false` 视为通过。记录云函数日志、请求 ID、耗时、SDK 版本与测试集合的最终文档。场景执行顺序：

| `scenario` | 验证动作 | 通过标准 |
| --- | --- | --- |
| `doubleAppoint` | 两个事务争同一确定性席位 `_id`，各写模拟日志 | 正好一个成功；一条活跃席位、一条提交日志。 |
| `appointRevokeRace` | 对初始 inactive 席位并发激活/撤销 | 终态版本等于提交日志数；若只激活提交，终态 active；若二者提交，终态 inactive。 |
| `duplicateRequest` | 相同日志 ID 依次两次激活 | 仅首个改变席位，第二次返回重复，版本为 1。 |
| `auditFailure` | 席位更新后尝试创建已占用日志 ID | 事务失败；席位仍 inactive、版本 0。 |
| `midFailure` | 席位更新后故意抛错 | 事务失败；席位仍 inactive、版本 0，无新日志。 |
| `conflictRetry` | 两事务首次读到同一版本，再争同一席位 | 仅一次撤销生效，版本为 1；另一方被拒绝；返回的 `transactionAttempts` 总和须大于 2，证明事务回调确曾重试。检查日志的实际冲突码。若等候屏障超时，判失败并单独分析锁行为。 |
| `timeoutRetry` | 故意忽略第一次操作返回值，再以同一 ID 调用 | 第二次识别已提交日志，席位只变化一次。**这不是实际网络超时注入**；真正的调用超时仍须单独联调。 |
| `schoolIsolation` | A、B 两个独立席位并发激活 | 两者各成功一次、各自版本为 1。 |

探针只测数据库事务原语和模拟席位，不使用永久用户身份或学校目录，也不证明正式任免接口的服务端权限校验。任命/撤职均不得因这些探针通过而直接上线。

## 5. 结果核验与残留数据

每个场景后在测试集合按 `runId` 精确查询，核对所有场景文档的 `_id` 都以返回的 `recordPrefix` 开头，并且 `namespace='moderator-v1-2-probe'`。哨兵文档不计入场景记录。预计会有模拟 seat/log 文档；故意失败场景可能保留预置的模拟日志。检查其他集合 `admin_roles/admin_logs/users/system` 的测试前后只读快照：本探针不应触及。发现异常或权限变化立即停止，保留日志。

清理**不是脚本功能**。测试负责人先核对环境 ID、集合名、`runId`、`namespace`、ID 前缀和记录数量，再在**测试环境**按场景记录 ID 人工删除或使用另行审核的清理工具；保留哨兵文档，不能用无条件清空集合、模糊 `deleteMany` 或任何正式环境操作。清理后再次按 `runId` 查询为空，并保留执行记录。未知来源的文档不得清理。

## 6. 仍需真实接口联调的结论

探针通过后，仍需针对正式实现另验：可信 OpenID 到永久 `userId` 的总部授权、`active/preparing` 真实学校校验、旧 `system.glids` 兼容、同校冲突/跨校隔离、旧 v2 随机 ID 的处理、撤权后下一次 `getAdminContext` 立即失效、正式 `admin_logs` 字段与隐私白名单、客户端超时重试及测试环境实际索引/规则。还要核实 3 秒的正式 `adminAction` 超时是否适合有限冲突重试。以上均**未在本轮验证**。

**本轮状态：准备完成，待负责人批准隔离测试环境验证；未执行云端写入。**
