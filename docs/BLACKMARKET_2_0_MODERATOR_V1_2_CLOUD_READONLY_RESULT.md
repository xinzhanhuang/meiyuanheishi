# V1-2 独立事务探针首次部署与只读验收

日期：2026-10-10（中国标准时间）。**结论 B：首次部署成功，但默认只读入口因环境校验失败，验收未通过。**已按失败处理要求停止云端调用；未重试部署、未删除函数、未执行事务或数据库写入。

## 授权范围与部署前核验

- 唯一环境：`cloudbase-5gz26l7717d976f6`；唯一函数：`moderatorV12TxProbe`；源码目录：`tools/moderator-v1-2-transaction-probe`。
- 部署前 `tcb fn list -e cloudbase-5gz26l7717d976f6 -l 100 -o 0` 成功返回 71 个函数，未发现同名函数。CLI 2.1.11 已登录，命令明确指定环境、函数名和目录；没有 `--all`、`--force` 或默认环境回退。
- 配置固定 `Nodejs18.15`、`index.main`、无触发器、`BM_TX_PROBE_ENABLE_WRITE=no`。本次部署源码另加入 `READ_ONLY_DEPLOYMENT=true`；`action:'run'` 在 `cloud.database()` 之前被无条件拒绝，即使环境变量误设为 `yes` 且请求带齐确认参数也不能进入数据库路径。
- 本地 `wx-server-sdk` 为 4.0.2。部署前 Node 18.20.4 下完整测试 100/100 通过，探针语法检查和 `git diff --check` 通过；拒绝写入测试使用模拟 SDK 验证数据库初始化、读和写均为零。部署前文件名检查未发现 `.env`、私钥或无关报告；配置排除上传本地 `node_modules`，云端安装依赖。

## 实际部署

2026-10-10 11:37:32 CST，执行以下单函数命令，CLI 返回“云函数部署成功”，进程退出码 0：

```sh
cd tools/moderator-v1-2-transaction-probe
tcb fn deploy moderatorV12TxProbe -e cloudbase-5gz26l7717d976f6 --dir .
```

部署后只读函数列表出现该函数（函数 ID `lam-il7jpo23`，状态“部署完成”，运行时 `Nodejs18.15`）。只读 `tcb fn detail moderatorV12TxProbe -e cloudbase-5gz26l7717d976f6` 显示：目标环境匹配、入口 `index.main`、超时 30 秒、无触发器、自动安装依赖 `TRUE`，环境变量 `BM_TX_PROBE_ALLOWED_ENV_ID=cloudbase-5gz26l7717d976f6` 与 `BM_TX_PROBE_ENABLE_WRITE=no`。云端详情中的源码包含 `READ_ONLY_DEPLOYMENT=true` 和对 `action:'run'` 的代码级拒绝。详情显示代码大小 7,430,177 B；实际上传归档及云端依赖安装的完整文件清单未单独取得。

## 唯一云端调用及结果

仅执行默认空事件：

```sh
tcb fn invoke moderatorV12TxProbe -e cloudbase-5gz26l7717d976f6 --params '{}'
```

CLI 文本显示“调用成功”且进程退出码 0，**但函数返回的是失败**：`errorCode:-1`、`statusCode:430`、`user code exception caught`，请求 ID `76a3e57b-4c16-4d30-af7d-01b48b7ead3e`。可信调用日志定位到 `checkedEnvironment` 的 [index.js:54](../tools/moderator-v1-2-transaction-probe/index.js)，抛出 `probe environment denied; no database initialized`；运行报告耗时 2 ms。这个位置在 `cloud.init()` 和 `cloud.database()` 之前，故该次调用按实际执行路径没有初始化数据库句柄，也没有数据库读写。未调用 `action:'run'`，未查询哨兵或执行事务。

失败发生于 `checkedEnvironment` 的第一组条件，现有错误消息没有区分 `TCB_ENV`、配置变量、事件参数或附加拒绝变量中的哪一项触发；**实际 `TCB_ENV` 值、`getWXContext().ENV`、`process.version` 和云端 `wx-server-sdk` 版本均未取得，不能推测。**云端详情的运行时配置为 `Nodejs18.15`，调用栈位于 Node 18 runtime；这不等于拿到了 `process.version`。默认入口没有返回 `writeEnabled:false`，所以只读验收不通过。

## 后续边界

- **结论 B：部署成功，默认只读入口待修复和重新验收。**环境校验的具体失败条件需先通过本地代码与日志分析确定，再另行批准必要的探针修复和重新部署。本轮不得自动重试、覆盖或删除现有探针。
- 代码级禁写及云端环境变量禁写均已核实；真实写入禁用未通过云端 `action:'run'` 测试，本轮严格禁止该调用。未创建或修改集合、未修改 `adminAction`、其他业务函数、小程序配置或数据库，也未提交 Git。
- 事务能力、哨兵、真实 SDK 版本和云端函数调用时可信环境信息仍未验收；不能据本次部署结果进入任免接口开发或 V1-3。

## 云端环境校验失败诊断（只读，2026-10-10）

### 实际证据与准确定位

1. 唯一调用的请求 ID 为 `76a3e57b-4c16-4d30-af7d-01b48b7ead3e`。CLI 调用回显和函数日志给出 `errorCode:-1`、`statusCode:430`、`Error: probe environment denied; no database initialized`，堆栈首帧为 `checkedEnvironment` 的 [index.js:54](../tools/moderator-v1-2-transaction-probe/index.js)。本轮以 `tcb fn log moderatorV12TxProbe --envId cloudbase-5gz26l7717d976f6 --reqId <该请求 ID>` 只读查询，CLI 返回“无调用日志”；因此没有获得比原调用回显更细的变量值或异常记录。
2. 第 54 行是 [index.js:49](../tools/moderator-v1-2-transaction-probe/index.js)～53 的**第一组条件**抛错。`cloud.init({env:...})` 在第 58 行，`getWXContext()` 在第 59 行，数据库句柄在第 210 行。本次调用没有走到后三者，故**不是 SDK 初始化异常，也不是 SDK 上下文 `ENV` 为空或不匹配造成的这次错误**。函数依赖在模块加载时已成功 `require('wx-server-sdk')`，否则堆栈不会进入 `checkedEnvironment`；这不证明云端包版本。
3. 请求是明确的空对象 `{}`，所以事件不是 `null`、非对象，也没有不匹配的 `expectedEnvId` 或 `envId`。剩余可能触发第一组条件的是：`process.env.TCB_ENV` 缺失、为空或与白名单不符；`BM_TX_PROBE_ALLOWED_ENV_ID` 在运行时缺失、为空或不符；或 `runtimeEnv === process.env.BM_TX_PROBE_DENY_ENV_ID`。源码在两个值都未定义时也会使最后一项为真。**现有日志没有输出这些变量的实际状态，不能将其中任何一种写成已确认根因。**

### 云端配置与 SDK 行为依据

- 本轮仅执行 `tcb fn detail moderatorV12TxProbe --envId cloudbase-5gz26l7717d976f6`。实际详情：环境 `cloudbase-5gz26l7717d976f6`、状态“部署完成”、运行时 `Nodejs18.15`、入口 `index.main`、超时 30 秒、无触发器、自动安装依赖 `TRUE`；配置环境变量为 `BM_TX_PROBE_ALLOWED_ENV_ID=cloudbase-5gz26l7717d976f6`、`BM_TX_PROBE_ENABLE_WRITE=no`，最后修改时间 `2026-10-10 11:37:32`。云端详情显示部署的源码包含 `READ_ONLY_DEPLOYMENT=true`。这证明**配置项**，不能单凭配置详情证明 `process.env.TCB_ENV` 或自定义变量在请求进程中的实际值。
- [CloudBase 官方资源集成文档](https://docs.cloudbase.net/cloud-function/resource-integration/cloudbase)称云函数环境可用 `TCB_ENV` 获取环境 ID；[官方环境变量文档](https://docs.cloudbase.net/cloud-function/function-configuration/env)称配置的变量可由 `process.env` 读取。这是产品文档的一般行为依据，**不是对本次 CLI 调用实际注入值的观测**。
- 本地固定安装的 `wx-server-sdk` 4.0.2 在 [index.d.ts:115](../tools/moderator-v1-2-transaction-probe/node_modules/wx-server-sdk/index.d.ts) 将 `WXContext.ENV` 声明为可选；其 [index.js:2970](../tools/moderator-v1-2-transaction-probe/node_modules/wx-server-sdk/index.js) 实现先检查 `WX_CONTEXT_KEYS`，没有该变量就返回空对象；存在时才以 `process.env.TCB_ENV || process.env.SCF_NAMESPACE` 赋值 `ENV`。[CloudBase 官方实例复用说明](https://docs.cloudbase.net/cloud-function/instance)还提示 `getWXContext()` 的微信身份数据只宜在小程序调用来源下信任。**本次调用尚未执行 `getWXContext()`，且 CLI 调用是否提供 `WX_CONTEXT_KEYS` 未核实；不能保证 `ENV` 一定存在。**

### 最小修复建议与待核实项

1. 另行批准后才修改探针：在仍保持 `READ_ONLY_DEPLOYMENT=true`、`BM_TX_PROBE_ENABLE_WRITE=no`、固定环境 ID 和默认零数据库操作的前提下，将第一组条件的失败原因拆成**非敏感分类码**（例如运行时环境缺失、空值、与白名单不符；配置环境缺失、空值、与白名单不符；附加拒绝值命中），避免返回密钥或完整环境变量。附加拒绝条件仅在 `BM_TX_PROBE_DENY_ENV_ID` 为非空字符串时才生效，避免两个 `undefined` 比较误拒。
2. 若证实 `TCB_ENV` 在该调用来源下不提供，再研究 [CloudBase Node SDK 环境信息接口](https://docs.cloudbase.net/api-reference/server/node-sdk/env)从服务端 `context` 解析可信 `namespace`，或经证实的平台注入字段；必须要求可信来源明确等于唯一测试环境，来源冲突或无法取得时安全失败。不能以 `event.envId`、默认环境或 `DYNAMIC_CURRENT_ENV` 替代可信校验。`getWXContext().ENV` 可作为有值时的附加一致性检查，但不应把它在 CLI 来源下必有当作未经验证的前提。
3. 上述任一源码修复都**需要重新部署该独立探针**并再次仅用空事件验收；本轮没有修改代码、云端配置或函数版本，也没有重新部署或再次调用。由于当前函数已存在，下一次部署属于覆盖同名探针，必须取得新的明确授权，不能沿用首次创建授权。
4. 尚未确认：本次实际 `TCB_ENV` 的存在和值、自定义变量在请求进程中的值、`BM_TX_PROBE_DENY_ENV_ID` 的运行时状态、SDK 上下文 `ENV`、云端安装的 `wx-server-sdk` 版本、`process.version`、以及 CLI 日志查询为何返回空。只读入口结论保持 **B**；写入与事务仍禁止。

## 环境校验本地最小修复（未部署，2026-10-10）

- 原始条件把 `runtimeEnv === process.env.BM_TX_PROBE_DENY_ENV_ID` 直接放进合并判断；当两者均为 `undefined` 时，比较结果为真，会在环境缺失时给出笼统错误。合并判断也无法区分 `TCB_ENV` 缺失、空白、值不符或允许环境配置异常。此前云端调用究竟由哪一项触发，仍然**没有实际变量证据**。
- 本地 [index.js](../tools/moderator-v1-2-transaction-probe/index.js) 现在按顺序分类并拒绝：`TCB_ENV_MISSING`（未定义）、`TCB_ENV_EMPTY`（空串或全空白）、`TCB_ENV_MISMATCH`（非唯一测试环境）、`ENV_CONFIG_MISSING`（服务端允许环境配置未定义或空白）、`ENV_CONFIG_MISMATCH`（配置不是唯一测试环境）。附加拒绝变量仅在它是非空字符串时比较，命中返回 `ENV_DENIED`；两个 `undefined` 不再误命中，缺失的 `TCB_ENV` 仍首先返回 `TCB_ENV_MISSING`，绝不放行。
- 客户端事件不合法或声称其他环境分别返回 `REQUEST_ENV_INVALID`、`REQUEST_ENV_MISMATCH`，不能替代可信 `TCB_ENV`。SDK 初始化异常、上下文调用异常、上下文缺少 `ENV` 和 `ENV` 不匹配分别返回 `SDK_INIT_ERROR`、`SDK_CONTEXT_ERROR`、`SDK_ENV_MISSING`、`SDK_ENV_MISMATCH`。错误对象的 message/code **只有固定分类码**，不拼接实际环境 ID、Token、密钥或 SDK 原始异常。
- 所有运行时环境与配置检查仍先于 `cloud.init()` 和 `cloud.database()`。唯一允许环境 ID、固定环境初始化、`READ_ONLY_DEPLOYMENT=true`、部署配置 `BM_TX_PROBE_ENABLE_WRITE=no` 以及专用集合限制均保持不变。即使本地模拟将写入环境变量设为 `yes` 且传入完整 `action:'run'` 参数，代码仍在创建数据库句柄前拒绝。
- [模拟安全门槛测试](../tests/moderator-v1-2-transaction-probe-guard.test.js)新增空白 `TCB_ENV`、两个未定义值比较、附加拒绝环境、SDK 环境不匹配等场景；缺失、空串、空白、错误和正确 `TCB_ENV`，服务端配置缺失/不匹配、伪造请求、禁写均在允许与拒绝路径检查。失败时模拟数据库初始化、读、写均为零。`node --check tools/moderator-v1-2-transaction-probe/index.js` 通过；Node 18.20.4 执行 `node --test tests/*.test.js` **102 项通过、0 失败**；`git diff --check` 通过。
- **这些只是本地修复，云端仍运行上一版。**当前云端只读验收结论保持 **B**。要取得真实失败分类并重新验收，必须另行批准覆盖部署现有 `moderatorV12TxProbe`，部署后只调用默认空事件；本轮没有部署、调用云函数、读写数据库或执行事务。覆盖部署前应再次只读确认函数身份与环境，并确认仍为代码级禁写版本；如果云端返回 `TCB_ENV_MISSING`、`TCB_ENV_EMPTY` 或 SDK 环境分类码，不能为通过验收而关闭白名单或信任事件参数。
