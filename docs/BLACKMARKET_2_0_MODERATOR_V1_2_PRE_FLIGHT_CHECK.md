# V1-2 隔离事务测试执行前安全检查

> 2026-10-10。只读审查仓库与现有说明；未连接云端核对环境元数据，未运行探针，未执行任何数据库写入。

> **负责人事后更正：**`cloudbase-5gz26l7717d976f6` 是当前测试环境；正式环境尚未创建，未来将由另一账号建立。下表保留本轮审查时的证据状态，不再将该 ID 视为正式环境。探针现有硬拒绝与此事实冲突，未获修改脚本指令前仍禁止写入。

## 检查结果

| 项目 | 源码或文档证据 | 结论 |
| --- | --- | --- |
| 测试环境 ID | [操作手册 §3](BLACKMARKET_2_0_MODERATOR_V1_2_TRANSACTION_TEST_RUNBOOK.md)原要求负责人指定 `<测试环境ID>`；`BM_TX_PROBE_ALLOWED_ENV_ID` 在仓库中无实际配置。 | 负责人事后明确 `cloudbase-5gz26l7717d976f6` 为测试环境；本轮未通过控制台独立核实。 |
| 与正式环境隔离的证明 | [探针 `preflight`](../tools/moderator-v1-2-transaction-probe/index.js)误把上述测试环境硬拒绝，并要求可信 `getWXContext().ENV` 同时匹配服务端环境变量和请求值。 | 负责人表示正式环境尚未创建，未来另用账号建立；本轮未通过控制台环境清单独立核实。当前硬拒绝必须在另行批准的工具修复中调整，不能直接绕过。 |
| 集合访问 | 探针常量 `COLLECTION='moderator_tx_probe'`；所有 `db.collection()` 与 `tx.collection()` 均使用该常量。 | 源码未包含访问 `admin_roles`、`admin_logs`、`users`、`schools`、`system` 的路径；模拟席位与日志都写专用集合。未部署，云端权限及同名集合真实用途未核。 |
| 环境哨兵 | 写入前读取固定 `_id='txprobe_guard_sentinel'`，要求 `kind`、`namespace`、`envId` 与可信上下文一致。 | 缺失或不匹配会阻断脚本写入；但哨兵由人工配置，不能替代独立的环境身份确认。当前哨兵实际存在与否**未核实**。 |
| 写入确认与绕过 | 仅 `event.action==='run'` 可达 `runScenario`；此前要求 `BM_TX_PROBE_ENABLE_WRITE=yes`、准确确认字串、环境三方一致、专用集合、合法场景与 `runId`；默认分支不访问数据库。[门槛测试](../tests/moderator-v1-2-transaction-probe-guard.test.js)覆盖默认、缺配置、已知环境和缺哨兵。 | 代码中未见绕过 `preflight`/哨兵进入写入的导出调用路径；本地 mock 测试不能证明云端环境变量及可信 `ENV` 实际行为。云函数入口必须只指向 `exports.main`，不能另行暴露 `runScenario`。 |
| 测试记录标识 | `runId` 必须匹配 `txprobe_` 加 8～24 位小写字母数字；场景记录 `_id` 由 `runId + scenario + seat/log` 构成，创建时也写 `runId` 和 `namespace`。 | 可按本次运行精确定位；脚本没有覆盖已存在记录的清理路径。执行者须每场景使用新的 `runId`。 |
| 清理范围 | 探针没有删除或自动清理操作；[操作手册 §5](BLACKMARKET_2_0_MODERATOR_V1_2_TRANSACTION_TEST_RUNBOOK.md)要求先核对环境、集合、`runId`、前缀与数量，再按 ID 清理场景记录，保留哨兵。 | 脚本不会误删业务数据；未来人工清理仍需要复核，不能无条件清空集合。 |
| SDK 与运行时 | [事务核实文档 §1](BLACKMARKET_2_0_MODERATOR_V1_2_TRANSACTION_VALIDATION.md)记载 `adminAction/package.json` 为 `wx-server-sdk: latest`，无该函数 lockfile/本地安装；旧云函数包副本为 4.0.2。探针默认只读调用可返回自身 `sdkVersion/nodeVersion/cloudEnv`。 | 有**执行前核实方法**，但当前云端 `adminAction` 的实际安装版本、运行时及探针将采用的版本均未核实。旧副本不能充当现行部署证明。 |

## 阻塞与放行条件

1. 已获得负责人提供的测试环境 ID；仍需通过云开发控制台只读核对环境名称、所属项目与用途，确认没有其他应保护的正式环境。不能只凭测试环境的自定义变量和哨兵自证。
2. 在该环境创建或核实专用集合与哨兵之前，先确认同名集合没有业务用途；这些操作均不属于本轮。
3. 只读核对当前云端 `adminAction` 的实际 SDK 版本、Node 运行时和函数超时，再决定探针测试包的精确版本。探针默认只读返回值只能证明**探针自身**，不能替代 `adminAction` 版本核对。
4. 获负责人另行批准后，才可部署独立探针并按操作手册开启写入；本报告不构成写入授权。

**更新后结论：仍禁止写入。**测试环境 ID 已由负责人说明，但云端元数据未核实，且探针错误硬拒绝该 ID；本轮不擅自修改脚本。待工具修复获批、只读环境核验及独立写入批准后再运行。未进入 V1-3。
