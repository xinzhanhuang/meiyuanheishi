# V1-2 事务探针只读 dry-run 检查结果

日期：2026-10-10。结论：**C．无法证明本轮要求的全部安全条件，禁止云端 dry-run 与写入。**本轮在静态检查后停止；没有部署、调用云函数或连接云端数据库。

## 执行记录

| 项目 | 实际结果 |
| --- | --- |
| 已执行命令 | `sed -n '1,120p' PROJECT.md`；`sed -n '1,100p' docs/BLACKMARKET_2_0_MODERATOR_V1_2_TRANSACTION_TEST_RUNBOOK.md`；`sed -n '1,160p' docs/BLACKMARKET_2_0_MODERATOR_V1_2_PRE_FLIGHT_CHECK.md`；`sed -n '1,240p' tools/moderator-v1-2-transaction-probe/index.js`；`sed -n '1,220p' tests/moderator-v1-2-transaction-probe-guard.test.js`；`rg -n 'moderator-v1-2-transaction-probe|moderator_tx_probe|BM_TX_PROBE_ALLOWED_ENV_ID' project.config.json cloudfunctions tools docs/BLACKMARKET_2_0_MODERATOR_V1_2_TRANSACTION_TEST_RESULT.md`；`find tools/moderator-v1-2-transaction-probe -maxdepth 2 -type f -print`；`git status --short -- docs/BLACKMARKET_2_0_MODERATOR_V1_2_DRY_RUN_RESULT.md tools/moderator-v1-2-transaction-probe/index.js`；`command -v tcb`、`command -v cloudbase`、本地探针依赖目录存在性检查。均为本地只读命令。 |
| 目标环境 ID | 负责人确认的唯一测试目标为 `cloudbase-5gz26l7717d976f6`；[探针第 7、52–53 行](../tools/moderator-v1-2-transaction-probe/index.js)的写入预检仅接受该 ID。**实际云端解析值未取得**，不能把目标值当成运行结果。 |
| dry-run 是否访问云端 | **未执行 dry-run；未访问云端。**没有探针部署证据；本地探针目录仅有 `index.js`，无安装依赖。现有操作手册要求先部署独立探针，部署被本轮明确禁止。 |
| 数据库读写 | 实际执行：读取 0、写入 0。静态代码显示默认入口没有 `get/create/update/runTransaction` 调用；但模块加载时已调用 `cloud.init({env: cloud.DYNAMIC_CURRENT_ENV})` 和 `cloud.database()`（第 12–13 行）。因此不能证明其在未知实际环境下绝无连接或初始化副作用。 |
| 环境哨兵 | 真实 `moderator_tx_probe/txprobe_guard_sentinel` **未核实**。只有 `action:'run'` 才会读取哨兵（第 191–198 行）；默认 dry-run 不检查哨兵。不得通过写入模式探测。 |
| SDK 版本 | 云端实际版本**未核实**。默认返回的 `sdkVersion()` 只在探针已部署且调用后才能代表探针自身；本地目录无 `node_modules`，历史包副本不能代表当前部署。 |
| 云函数运行时 | **未核实**。默认返回的 `nodeVersion` 尚无云端运行结果；仓库配置也未证明探针运行时。 |
| 集合与记录命名 | 静态代码只引用常量 `moderator_tx_probe`（第 5 行），`runId` 要求 `txprobe_` 加 8–24 位小写字母或数字（第 56 行），生成的记录 ID 包含 `runId` 与场景名（第 61–64 行）。没有创建集合或自动清理代码。真实集合存在性、权限及用途未核实。 |

## 静态执行路径与负面检查

`exports.main` 在第 185–190 行先取得可信微信上下文并构造返回信息；`event.action !== 'run'` 直接返回 `writeEnabled:false`，不进入第 191–198 行的哨兵读取和 `runScenario`。`runScenario` 内才有事务与模拟记录写入。该路径未见集合创建、哨兵修改、自动清理或部署调用。

但**默认 dry-run 没有环境白名单校验**；白名单位于仅供 `action:'run'` 使用的 `preflight`。模块加载还先以动态当前环境初始化 SDK 并取得数据库句柄。因此不能满足“不会连接默认或未知环境”的证明要求，实际 dry-run 已在执行前停止。不能把默认返回的 `cloudEnv` 当成白名单通过的证据。

现有[本地门槛测试](../tests/moderator-v1-2-transaction-probe-guard.test.js)使用模拟 SDK，覆盖错误/空环境、缺少配置、缺少双重确认、非专用集合及哨兵缺失或不匹配；这些测试**未在本轮重新执行**，也不连接其他环境。静态检查确认 `preflight` 对这些输入均在数据库读取前拒绝。该结论只适用于 `action:'run'` 的本地逻辑，不证明云端行为。

## 未满足的前置条件与下一步

1. 将只读 dry-run 的环境检查置于 SDK 数据库句柄初始化/任何可能的连接之前，并使默认入口也只接受固定测试环境；保留写入路径原有全部门槛。此项需要另行批准修改探针，本轮不改。
2. 在不部署的条件下无法调用云端探针。若要进行真实云端 dry-run，需要另行批准部署独立测试探针，并先核对目标环境及云函数配置；不得覆盖 `adminAction`。
3. 只读核实测试集合/哨兵、当前 SDK 与运行时；尚无这些真实云端证据。
4. 隔离事务**写入测试仍不得申请执行**；须先完成安全门槛修复、只读 dry-run 和独立写入批准。

本轮只新增本报告；未修改业务代码、探针、测试、数据库或云端，未提交 Git。
