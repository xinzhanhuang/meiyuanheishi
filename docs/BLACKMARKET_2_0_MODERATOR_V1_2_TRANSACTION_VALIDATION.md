# V1-2 主持人授权事务技术验证（只读设计）

> 2026-10-09。仅核实仓库、此前保存的云函数包副本和官方资料；未连接数据库执行事务，未部署。本文的设计不是已通过的并发保证。

## 1. SDK、Node 与运行时事实

| 项目 | 本轮证据 | 结论 |
| --- | --- | --- |
| 依赖声明 | `cloudfunctions/adminAction/package.json:1-8` | `wx-server-sdk: "latest"`，未锁定版本；该函数目录无 `package-lock.json`、无本地 `node_modules`，`npm ls --prefix cloudfunctions/adminAction wx-server-sdk --depth=0` 显示 empty。不能由声明推断下一次部署版本。 |
| 曾部署的依赖副本 | `/private/tmp/blackmarket-phase1-cloud-snapshots/adminAction/node_modules/wx-server-sdk/package.json` 及其 `@cloudbase/node-sdk/package.json` | 此前保存的副本分别为 `wx-server-sdk 4.0.2`、`@cloudbase/node-sdk 3.17.2`，内含 `@cloudbase/database 1.4.3`。这只证明**该次副本**，不能证明当前云端仍相同，亦非本地函数安装。 |
| 本机 Node | `node -v`；`/Users/xiyunhui/.nvm/versions/node/v18.20.4/bin/node -v` | 默认 Node 16.18.1，另有 Node 18.20.4；本地自动化测试此前用 Node 18。 |
| 云端运行时 | `docs/BLACKMARKET_2_0_PHASE1_COMPLETION_REPORT.md:105-107` | 上次部署回读报告记录 `adminAction` 等为 Active、运行时 `Nodejs16.13`、超时 3 秒。**本轮未重新读取云端元数据**，当前运行时与依赖版本待核。`project.config.json` 只指定函数根目录，不指定云函数运行时。 |
| 现有事务使用 | `cloudfunctions/adminAction/index.js` 的 `appendLog` 及多处 `db.runTransaction` | 旧管理操作已有“数据写入 + `admin_logs`”事务调用；并无确定性授权键、同校唯一性或并发任撤实测。 |

其他函数的 `package-lock.json`（如 `getworkmessage`）不能用来认定 `adminAction` 的安装版本。此前保存的包不属于当前仓库，也不能作为部署输入。

## 2. 事务能力证据分层

| 能力 | 官方依据 | 保存副本的源码／本地事实 | 仍需测试云验证 |
| --- | --- | --- | --- |
| `runTransaction`、事务内读写 | [CloudBase 事务文档](https://docs.cloudbase.net/database/transaction)列出服务端事务及 get/add/update/set/delete；[wx-server-sdk 官方仓库](https://github.com/wechat-miniprogram/wx-server-sdk)更新日志写明 1.7.0 加入事务。 | `@cloudbase/database/dist/commonjs/transaction/index.js:66-105` 有 `runTransaction`，`Transaction.collection()` 传递 `transactionId`；`adminAction` 已调用。 | 当前云端实际版本与目标环境支持；超时 3 秒是否足够。 |
| 事务内按 `_id` 创建 | 官方 [CloudBase Node SDK 数据库文档](https://github.com/TencentCloudBase/node-sdk/blob/master/docs/database/database.md)说明事务 `add` 可带 `_id`；现行 [API 示例](https://docs.cloudbase.net/api-reference/webv3-pg/database)展示事务内 `doc(id).create`。不同 SDK 世代，不能混用参数写法。 | 保存副本 `@cloudbase/database/dist/commonjs/document.js:41-63` 的 `create(data)` 把 doc ID 写入 `_id` 并带 `transactionId`；`collection.js:26-57` 的 `add(data)` 也带 `transactionId`。**该副本传原始对象，不是小程序端 `{data}` 包装**。 | 缺文档时 `doc(id).get()` 的表现；相同 `_id` 并发创建是否仅一方提交、错误码为何；当前版本是否同签名。 |
| 更新与审计 | 官方事务文档明确支持事务内更新/新增及原子提交。 | 保存副本 `document.js:121-151` 的 `update(data)` 带 `transactionId`；`adminAction.appendLog()` 当前用事务内 `admin_logs.add({data: values})`，需注意该既有调用与副本原始对象签名是否一致。 | **先确认现有旧事务调用在目标云环境的实际形态**，再决定新接口的调用包装；审计失败是否可靠回滚授权。 |
| 冲突处理、失败回滚 | [CloudBase 冲突说明](https://docs.cloudbase.net/en/error-code/DATABASE_TRANSACTION_CONFLICT)建议捕获冲突并有限次退避重试；[事务文档](https://docs.cloudbase.net/database/transaction)说明失败回滚。 | 保存副本 `transaction/index.js:66-105` 默认 `times=3`，遇 `DATABASE_TRANSACTION_CONFLICT` 递归重试；其他错误尝试 rollback。源码的冲突分支在递归前**未显式调用 rollback**，因此不能仅凭阅读代码断言资源释放与全部并发结果。 | 同校 create/create、create/update、update/update 冲突及超时后的最终提交结果；rollback 与日志原子性。 |

**判定：**API 形态已有较强证据，数据库服务器的唯一性、冲突顺序、提交后超时、错误包装与当前云端版本仍未验证。模拟数据库单元测试只能证明业务分支，不能证明真实事务原子性。

## 3. 推荐的最小授权记录

沿用 `admin_roles`，新增主持人授权仅用 `schemaVersion:2, subjectIdType:'userId'`。建议**一个永久 `userId` + 一个规范化 `schoolId` 对应一个确定性席位文档**；键不包含 `role`，否则同校 `big_host` 与 `small_host` 可各占一键。文档 `_id` 建议为 `host-v2-` 加 `SHA-256(JSON.stringify(['host-v2', userId, schoolId]))` 的小写十六进制值。散列保护文档 ID 不直接暴露原始 ID；仍需核实目标数据库 `_id` 长度与字符限制。

席位字段：`_id, schemaVersion:2, subjectIdType:'userId', userId, schoolId, role:'big_host'|'small_host', active:boolean, version:number, createdAt, createdBy, updatedAt, updatedBy, revokedAt?, revokedBy?, reason?, lastOperationId?`。不写旧 `schoolIds[]`，不通过此接口创建 `hq_admin`；`system.glids` 原样保留。不同学校哈希键不同，可独立授予。权限读取仍必须按可信 OpenID 找 `users.userId`，不得信任请求中的操作者 ID。

首次任命：仅在席位**不存在**时事务内按指定 `_id` 创建；若已存在有效席位，返回“已任命／角色冲突”，不覆盖。撤职：事务内读取同一个席位，验证主体、学校、版本和当前角色，更新为 inactive 并递增版本。撤职后重新任命：在同一席位事务内读取已撤销状态，更新为 active，版本递增；旧任职的前后状态、操作者与原因由 `admin_logs` 保留。V1 不新增 `host_terms`，故日志只能保存授权决策历史，不等同于完整任期历史。**同校角色调整不是任命的隐式覆盖**；V1 应拒绝并要求先撤职、再任命；这两个操作之间会有短暂无授权窗口，若产品要求原子调整，应另设受控动作。

既存 v2 随机 `_id` 或同校重复活跃记录是迁入确定性键的阻塞条件：服务端在操作前检查同一主体同校 v2 记录，发现非规范记录时拒绝并交人工核对，不自动覆盖。检查还须结合云端样本确认；“查无记录再创建”本身不保证并发唯一，真正的并发冲突由**同一 `_id` 唯一性**承担。只读核查若发现该 `_id` 已被旧记录占用，必须拒绝而非改写。SHA-256 碰撞属于理论风险，输入规范、哈希实现和 `_id` 限制仍需验证。

## 4. 推荐事务与幂等协议（待实测）

1. **请求约束**：写入必须有客户端生成并在超时重试中复用的 `requestId`；服务端计算 `operationId = SHA-256(actorUserId + requestId)` 和参数摘要，禁止靠当前旧函数的时间戳回退生成幂等键（见 `adminAction.requestIdOf`）。请求只能指定目标永久 `userId`、学校、主持人角色、原因；操作者由微信上下文解析。
2. **每次事务内重新授权**：验证总部 v2 `hq_admin` 或经服务端验证的旧 `system.glids`；确认目标用户与学校仍有效（学校 `active/preparing`），校级角色及本次具体目标。旧校管、大小主持人不得任免。
3. **同事务读幂等日志和席位**：`admin_logs` 对 `operationId` 使用确定性 `_id`；已有且参数摘要一致，返回原结果；已有但参数摘要不同，拒绝。首次创建日志必须利用指定 `_id` 的唯一性，不能只先查后写。
4. **写席位和审计日志并提交**：事务内按席位版本执行 create/update，再写审计。日志至少含 actor/target 永久 `userId`、学校、动作、前后角色、原因、时间、结果、`requestId`/摘要；不存手机号或 OpenID。任一步失败应使整个事务失败。仅在确认 `wx-server-sdk` 当前版本参数形态与错误处理后写正式代码。
5. **有限重试**：仅 `DATABASE_TRANSACTION_CONFLICT` 等已证实可安全重试错误，重新开始**完整事务**并读取最新状态；使用有上限的退避与抖动。重复 `_id` 需先读已提交席位和日志判断是同请求重试还是另一请求竞争，绝不盲目覆盖；未知错误及审计错误直接失败。
6. **超时不确定性**：客户端收到超时不能假定未提交；以相同 `requestId` 重试或做只读状态查询。若日志和席位状态不一致，暂停新操作并告警人工核查；不得生成第二个 ID 重试。

**重点待证：**保存副本中的 `collection.add`/`doc.create` 使用原始对象，而当前 `adminAction.appendLog` 传 `{data: values}`。在真实 SDK 上执行验证前，不能照抄旧代码声称审计原子性。另需验证事务中查询授权和目标学校是否具有所需一致性；若业务读未处于同一事务，撤权与任命的并发顺序需单独测试。

## 5. 可执行的隔离环境验证步骤

仅在负责人确认的**测试云环境**执行，使用专门测试账号及临时学校、临时授权；不得触碰真实管理员或生产角色。本文不执行下列步骤。

**准备门槛**：记录测试环境 ID、`adminAction` 当前云函数运行时和包内 `wx-server-sdk/@cloudbase/node-sdk/@cloudbase/database` 版本；核查 `admin_roles/admin_logs/users/schools` 集合、权限和索引；确认测试账号有永久 `userId`，由受控测试方式赋测试 HQ 身份；保留测试前只读快照和回滚清单。测试前确认该环境允许写测试数据。

**探针**：在隔离环境用一次性验证函数或临时本地脚本（届时需单独批准）调用目标 SDK 的事务 `doc(id).get/create/update` 与 `admin_logs` 创建；检验 `_id` 自定义、缺文档返回、事务内读取、操作返回的错误码、`runTransaction` 重试次数、故意抛错后的两集合状态。完成后移除探针。只读源码检视不能替代这个试验。

| 场景 | 执行与通过条件 |
| --- | --- |
| 并发双任命 | 对同一 userId+schoolId 同时发送两个不同 requestId（同角色及异角色各测）；最终至多一条活跃席位，只有成功决策的审计日志；失败方冲突/已任命，不覆盖。 |
| 任命与撤职并发 | 从 inactive、active 各起点同时执行；最终席位版本与**已提交日志顺序**一致，无“已撤职却仍可授权”或幽灵撤职；必要时重试后得到确定终态。 |
| 重复任命／超时重试 | 相同 requestId 同参数重复 2 次、并发重复、模拟提交后丢响应；只一笔授权和一笔日志，原结果可查；同 requestId 不同参数拒绝。 |
| 撤职后再任命 | 撤职后同校重新任命可重新激活并递增 version；前次撤职仍在 `admin_logs` 可追溯；旧授权 ID 不变。 |
| 审计写入失败／中途失败 | 故意让日志创建报错、在席位写后抛错；事务结束后授权和日志都维持操作前状态。不得把故意失败当成功。 |
| 多校独立 | A 校任撤与 B 校任撤并行；各校席位互不改变。 |
| 旧记录 | 放入旧 `schemaVersion` 缺失、`schoolIds[]`、旧 `system.glids` 测试样本；新动作不修改它们，不让旧校管进入 HQ 任免。 |
| 撤权即时失效 | 撤职提交后重新以目标账号调用 `getAdminContext` 与授权判断；本校拒绝，另一学校合法授权仍在；已打开页面的客户端缓存不能决定权限。 |

每个试验保存输入 requestId、起止时间、SDK/运行时版本、事务错误码、最终席位和日志脱敏快照。并发至少多轮重复，不能只凭一次成功断言安全。测试结束后按记录清理**测试身份与测试记录**，先检查是否有未完成事务/重试；清理由专门测试流程执行，非本轮任务。

## 6. 尚待人工确认与结论

1. 指定隔离测试云环境及一次性测试账号，确认可写入专门测试数据；本轮未获此条件，也未运行云端事务。
2. 核查**当前** `adminAction` 云端运行时及实际包版本，不能沿用以前的 Nodejs16.13/SDK 4.0.2 记录当作现状。
3. 只读核查 `admin_roles` 中 v2 非规范/重复授权、旧记录 `_id` 与确定性键冲突、`admin_logs` 当前约束和数据库安全规则；测试环境验证自定义 `_id` 与索引。
4. 评估 `adminAction` 现有 3 秒超时是否足以完成受冲突重试的事务；不得在未测耗时下承诺足够。

**结论：可以继续编写任免接口的本地设计和模拟测试，但尚不能宣称并发安全已核实，也不应部署或开放正式写入。**当前写接口继续阻塞，直至测试环境按 §5 验证同一席位并发唯一、审计回滚、幂等与即时撤权，并确认实际 SDK/运行时和数据状况。`listHostGrants` 只读接口不证明任免写入安全。
