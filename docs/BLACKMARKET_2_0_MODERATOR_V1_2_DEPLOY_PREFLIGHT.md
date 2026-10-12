# V1-2 独立事务探针部署配置与前检

更新日期：2026-10-10。**最终前检结论：A，可以申请仅部署独立探针用于只读验证。**本轮已完成依赖安装，并在用户完成 CLI 授权后只读取得指定测试环境的完整函数列表；未部署、未运行探针，也未执行数据库读写或事务。

## 1. 唯一部署对象

| 项目 | 固定配置 |
| --- | --- |
| 云函数名称 | `moderatorV12TxProbe`。本地 `cloudfunctions/` 无同名业务目录；指定测试环境的本轮完整只读列表中也无同名函数。 |
| 源码目录 | [tools/moderator-v1-2-transaction-probe/](../tools/moderator-v1-2-transaction-probe/)，与 `project.config.json` 的业务云函数根目录 `cloudfunctions/` 分离。部署时必须明确传入此目录。 |
| 入口 | [index.js](../tools/moderator-v1-2-transaction-probe/index.js) 的 `exports.main`；[独立配置](../tools/moderator-v1-2-transaction-probe/cloudbaserc.json)固定 `handler: index.main`、`type: Event`、无触发器。 |
| 目标环境 | 仅 `cloudbase-5gz26l7717d976f6`；配置与部署命令都显式指定。正式环境尚未创建。 |
| 运行时 | `Nodejs18.15`，超时 30 秒。此为**拟部署配置**，不是当前云端已运行事实。 |
| SDK | [package.json](../tools/moderator-v1-2-transaction-probe/package.json) 精确指定 `wx-server-sdk: 4.0.2`；[package-lock.json](../tools/moderator-v1-2-transaction-probe/package-lock.json) 锁定直接及 102 个传递依赖条目。首次部署配置 `BM_TX_PROBE_ENABLE_WRITE=no`。 |

## 2. 官方依据与本机 CLI 核对

- [CloudBase 单函数部署文档](https://docs.cloudbase.net/cli-v1/functions/deploy)给出 `tcb fn deploy <functionName>`、显式环境 `-e` 和独立源码目录 `--dir`；`--all` 或省略函数名可能批量部署，不能用于本探针。本机 `tcb fn deploy --help`（CLI 2.1.11）也列出 `-e, --envId`、`--dir` 和单函数名称参数。
- [CloudBase 函数配置文档](https://docs.cloudbase.net/cli-v1/functions/configs)支持 `cloudbaserc.json` 中的 `name`、`dir`、`handler`、`runtime`、`timeout`、`ignore`、`installDependency`、`envVariables` 和 `triggers`；`Nodejs18.15` 在[运行时列表](https://docs.cloudbase.net/cli-v1/functions/configs)中。配置文件供 CLI 读取，`ignore` 控制上传文件，`installDependency:true` 表示云端安装 Node 依赖。入口与依赖清单同目录，符合[云函数快速开始](https://docs.cloudbase.net/cloud-function/quick-start)的目录结构。
- [微信 `wx-server-sdk` 官方仓库](https://github.com/wechat-miniprogram/wx-server-sdk)列出 4.0.2，且事务 API 自 1.7.0 起提供。以前保存的 SDK 4.0.2 包副本声明 `@cloudbase/node-sdk 3.17.2`，其 `engines.node >=12`；因此选择 Node 18 属于静态兼容判断。**当前云端 `adminAction` 的实际 SDK 版本尚未核实，本探针的真实安装/事务行为也未验证。**
- 锁文件最初从本地旧云函数包副本生成。本轮将其中 102 条无法解析的腾讯镜像下载地址有意改为对应的官方 npm 地址；逐项对比确认版本、完整性校验值及其他包元数据未变。使用本机 Node 18.20.4、npm 10.7.0 和临时 npm 缓存运行 `npm ci --ignore-scripts`，成功安装 102 个锁定包，实际 `wx-server-sdk` 为 4.0.2。该本地结果不能证明云端安装或事务行为。

## 3. 部署命令：仅供后续批准后使用，当前禁止执行

先在控制台或只读函数列表中确认测试环境里不存在同名 `moderatorV12TxProbe`，核对当前 CLI 账号指向已确认的测试环境，再在探针目录执行：

```sh
cd tools/moderator-v1-2-transaction-probe
tcb fn deploy moderatorV12TxProbe -e cloudbase-5gz26l7717d976f6 --dir .
```

配置文件也仅含该函数，且其 `envId` 为同一测试 ID。命令明确指定**函数名、环境和目录**；不使用 `--all`、`--force` 或跳过确认的 `--yes`。若 CLI 提示已有同名函数或目标环境不一致，必须取消，不能覆盖。本轮本地安装成功，未执行部署命令。不得将探针复制进 `adminAction`，不得部署其他业务函数或小程序版本。

## 4. 安全门槛及只读验收

1. [探针入口](../tools/moderator-v1-2-transaction-probe/index.js)先核对运行时 `TCB_ENV`、服务端允许环境变量和 SDK `getWXContext().ENV`，均须等于唯一测试 ID；SDK 以固定 ID 初始化，不使用 `DYNAMIC_CURRENT_ENV`。默认空事件通过后直接返回 `writeEnabled:false`，不创建数据库句柄。缺失可信环境时拒绝。
2. 写入路径仍要求 `action:'run'`、请求 `expectedEnvId`、`BM_TX_PROBE_ENABLE_WRITE=yes`、确认字串、合法 `txprobe_...` 记录前缀、专用集合及固定哨兵。首次部署配置写入开关为 `no`，即使误传完整写入事件也须在数据库初始化前被拒绝。
3. 探针仅引用 `moderator_tx_probe`，没有创建/删除集合、自动清理或访问 `admin_roles`、`admin_logs`、`users`、`schools`、`system` 的代码。源码顶层只有入口、配置和依赖锁文件；本地 `node_modules` 已完整安装，配置新增 `ignore` 排除其上传，同时保留 `installDependency:true` 让云端按锁文件安装。实际 CLI 归档尚未生成，最终上传清单仍需部署前核对。
4. 获批部署后，先**只读**核对云端函数名称、所属环境、Node 运行时、超时、环境变量以及实际安装的 SDK 版本；再调用空事件，核对 `cloudEnv`、`sdkVersion`、`nodeVersion`、`writeEnabled:false`。错误环境请求和缺写入确认只做拒绝路径检查，严禁完整写入事件。
5. 默认 dry-run 不读哨兵。`moderator_tx_probe/txprobe_guard_sentinel` 的存在和内容只能用控制台或受限只读查询另行核实；若无安全只读方式，标记待核实，不能用写入入口探测。

## 5. 权限、覆盖风险与回滚

部署操作者需要测试环境的云函数创建/配置与元数据查看权限；只读验收需要调用该独立函数的权限。独立探针不需业务集合权限，后续事务写入另需专用集合权限与负责人单独批准。**同名函数在本轮测试环境函数列表中不存在；实际云端 `TCB_ENV`、SDK 安装和运行时仍待部署后只读核实**，不能由本地配置假定已经满足。部署前应再次确认目标环境及名称，避免核验后新建的同名函数被覆盖。

部署不会主动调用 `exports.main`；源码顶层仅加载 SDK 和定义常量/函数，没有数据库或事务操作，配置无定时触发器。部署平台行为仍需按实际日志复核。若需撤回，只在确认目标环境和函数名完全匹配、且该函数确由本次新建后删除**该探针函数**；不得回滚或删除 `adminAction`、其他函数或任何数据库记录。保留部署前函数列表和配置快照作为回滚依据。

## 6. 本地验证与结论

本轮用 Node 18.20.4 执行完整 `node --test tests/*.test.js`：**100 项通过、0 项失败**；探针语法检查、配置安全断言与 `git diff --check` 均通过。配置与锁文件变更仅限独立探针。

CloudBase CLI 版本 2.1.11。初次执行 `tcb fn list -e cloudbase-5gz26l7717d976f6 -l 100 -o 0` 时提示无有效身份。用户随后自行完成 CLI 授权；在允许读取 CLI 身份的执行环境中重试同一命令成功，返回 **71 个函数**，数量小于请求上限 100，列表中**没有 `moderatorV12TxProbe`**。仅查询了指定测试环境，没有查询其他环境或代输账号密码、密钥。函数列表仅证明查询时不存在同名函数，部署前需重新核对。

本轮网络排查：终端默认 Node 16.18.1、npm 8.19.2，用户当前 registry 为 `https://registry.npmmirror.com/`；默认 sandbox 中官方源与锁文件原腾讯镜像都无法解析。获准的网络检查表明官方 npm 源可访问，腾讯镜像仍 `ENOTFOUND`；未发现 macOS 系统代理配置。用户 `~/.npm` 缓存校验因部分文件权限不符报 `EPERM`，所以安装改用独立临时缓存，未更改全局 npm 设置。第一次以命令行参数切换官方源仍失败，因为旧锁文件路径被错误拼成 `registry.npmjs.org/npm/...`。将 102 条 `resolved` 地址规范化后，在独立探针目录使用 Node 18.20.4、npm 10.7.0 执行 `npm ci --ignore-scripts --registry=https://registry.npmjs.org/ --cache=/private/tmp/blackmarket-moderator-probe-npm-cache --no-audit --no-fund`，**成功安装 102 个包**。锁文件未被安装命令再次修改；逐包比对 102 个安装版本均与锁文件一致，`wx-server-sdk` 实际版本为 **4.0.2**，未执行安装脚本或升级依赖。

准备部署的源码顶层文件为 `cloudbaserc.json`（534 B）、`index.js`（11,442 B）、`package.json`（192 B）、`package-lock.json`（41,230 B），合计约 53 KiB。本地已安装的 `node_modules` 有 5,812 个文件，探针整个目录约 41 MiB；配置 `ignore` 排除 `node_modules/**`、Git 元数据、`.env*`、私钥类文件，由云端按锁文件安装。源码目录未发现 `.env`、私钥、测试报告或 Git 元数据；依赖中匹配 `metadata-secret.js/.ts` 的文件是 SDK 源码文件名，未发现私钥类文件。**未生成 CLI 实际上传归档**，无法仅凭目录大小断言最终上传字节数。官方[CloudBase 系统限制](https://cloud.tencent.com/document/product/876/47177)列出 CLI/SDK/控制台方式单函数代码体积 50 MB；本地完整目录 41 MiB 低于该数，但仍应以最终归档和云端安装结果为准。静态配置仍是唯一测试环境、单函数、`Nodejs18.15`、`index.main`、无触发器、写入开关 `no`，入口默认不创建数据库句柄。

**结论：A，可以申请独立探针部署，批准范围仍仅限部署后只读验证。**本轮同名函数查询、依赖安装和本地包检查已通过。实际 CLI 归档、云端依赖安装、`TCB_ENV` 与运行时仍须在获批部署时复核；若部署前同名函数已经出现，立即停止，不能覆盖。未修改 `adminAction`、业务函数或数据库，未部署、未执行事务、未提交 Git，不能进入 V1-3。
