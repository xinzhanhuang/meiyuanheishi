# 黑市 2.0 主持人 V1-1 本地验收

> **只读验收；未修改业务代码、测试、数据库、索引或云端。** 依据 `PROJECT.md`、[V1 开发计划](BLACKMARKET_2_0_MODERATOR_V1_DEVELOPMENT_PLAN.md)、[核心架构契约](CORE_ARCHITECTURE_CONTRACT.md)、当前 `adminAction` 和两份管理员测试。工作区原有大量未提交修改；本次 `git diff` 是相对当前 HEAD 的**累计差异**，其中永久 `userId`、限制/申诉等变化早于 V1-1，不能全部归因于本批。

## 1. 结论

**B：需要先修复本地问题；同时 C：云端验证尚未完成。当前不建议将 V1-1 判为可直接进入 V1-2。** 本地没有发现仅凭新版 `hq_admin/big_host/small_host` 授权就能调用旧管理写动作的路径，但新版“权限底座”目前只做到角色识别和上下文摘要，尚无可复用的新版动作授权判断。旧 `system.glids` 总部上下文还被新增的角色查询引入了额外依赖，需先恢复其原有独立性或证明该依赖始终可用。真实云端索引、权限规则和 SDK 分页行为均未核实。

验收口径：本地修复并通过针对性测试后可以复评为“可开始 V1-2 的本地开发”；真实云端权限/索引/部署验收仍须单独完成，不能用 mock 测试替代。

## 2. 已核查的实际实现

| 检查项 | 结论与证据 | 证明等级 |
| --- | --- | --- |
| 可信身份 | `main` 用 `cloud.getWXContext().OPENID`，`readActor` 以 `users._openid` 查用户，再取 `actor.userId`；客户端 `event.userId/role` 不参与授予（`cloudfunctions/adminAction/index.js:126-128,380-390`）。 | 静态 + 本地 mock；真实微信上下文待云端验收 |
| 新旧记录隔离 | 新记录须 `schemaVersion===2`、`subjectIdType==='userId'`、合法角色、`active===true`；旧 `readRole` 只取三种旧角色且排除 v2（`:142-152,173-187`）。新版独有账号只能通过 `getContext`；其他旧动作在 `:412` 被拒绝。 | 静态 + 测试 `moderator-v1-role-foundation.test.js:44-76` |
| 多校混合 | 新版按每条 `schoolId` 分组，A 大+B 小独立返回；同校两条有效记录全部不展示，HQ 两条有效记录不承认（`:154-170`）。旧 `roleForSchool` 仍按目标校选择旧角色（`:111-123`）。 | 静态 + 测试 `:50-65,94-115` 与旧角色矩阵测试 `admin-mixed-school-roles.test.js:45-59` |
| 总部并存 | `hq_admin` 只令 `v2.isHqAdmin=true`，不会变成旧 `super_admin`；旧动作仍由旧 `role` 判（`:398-412`）。同人同时有**真实旧** `super_admin` 时旧权限保留，这是既有授权，不是 v2 扩权。 | 静态 + 测试 `moderator-v1-role-foundation.test.js:67-92` |
| 无效/过期/撤权 | `active=false` 查询即排除；`revokedAt` 非空、未到 `startsAt`、已到 `expiresAt`、错误角色/身份类型/学校形态均被排除（`:131-152`）。下一次请求重读记录，无进程内授权缓存（`:380-390`）。 | 静态 + 顺序 mock 测试 `:94-126`；并发/真实云端未测 |
| 旧角色 | `system.glids` 仍先于 `admin_roles` 判旧 `super_admin`；旧三角色原 `ROLE_PERMISSIONS`、`scopeError` 路径可用（`:9-21,101-123,173-200`）。**但**累计 Git 差异中旧 `school_admin` 的 `emergencyFreeze` 权限已被移除，故不能据当前测试声称与 Git 基线逐项完全相同；该改动非本次 V1-1 引入，需以第一阶段已批准规则核对。 | 静态 + 旧角色矩阵；真实旧账号未测 |
| 分页 | 角色查询从旧 `.limit(10)` 改为每页 100 条、`_id` 升序、`skip` 翻页（`:131-140`）；mock 的 115 条用例通过（`moderator-v1-role-foundation.test.js:118-126`）。 | 本地 mock；云端索引、SDK 页边界、并发变化未测 |

当前 `getContext` 对仅有新角色的账号返回顶层 `role`、`schoolIds`、`permissions:[]` 和 `v2:{isHqAdmin,schools,selectedSchoolId,selectedRole,permissions:[]}`（`adminAction/index.js:396-410`）。对同时有旧角色的账号，顶层旧字段仍按旧角色计算，v2 信息独立附加；这是兼容而非合并授权。`currentSchoolId` 仅作为客户端请求的目标校提示，服务端依据数据库 grant 判校；仅有新校级角色且请求未授权学校会返回 `SCHOOL_SCOPE_DENIED`（`:397-404`）。

本轮只读运行：`node --test tests/admin-mixed-school-roles.test.js tests/moderator-v1-role-foundation.test.js` 通过；`node --check cloudfunctions/adminAction/index.js` 与 `git diff --check` 通过。上述测试使用内存模拟数据库（`moderator-v1-role-foundation.test.js:10-35`），并未验证 CloudBase 查询、权限规则或部署版本。本轮未重新运行全项目测试，不能把上一轮“16 个测试文件通过”写作本轮新增证据。

## 3. 发现的问题与最小修复建议

| 等级 | 文件位置、触发条件 | 影响 | 最小修复建议 |
| --- | --- | --- | --- |
| **P1／本地阻塞** | `adminAction/index.js:101-123,154-170,396-412`：新版上下文中 `permissions` 永远为空，`roleForSchool/scopeError` 只认识旧角色。 | V1-1 的“按 `role+schoolId+permission` 判断”和可供工作台使用的权限摘要尚未形成；V1-2 若直接沿用旧 `scopeError`，新版 HQ/校级角色会被拒绝；若只凭上下文角色字符串自行放权又可能越权。 | 增一个**独立于旧动作表**的 v2 权限/作用域判定函数和明确的 V1-1 安全权限摘要，仅允许上下文级能力；后续批次再逐项加入任免/治理动作。测试 A 大/B 小允许与拒绝、HQ 并存、旧角色不能调用 v2 能力。不要把新版角色加入旧 `ROLE_PERMISSIONS`。 |
| **P1／本地回归风险** | `adminAction/index.js:389-390,396-410`：旧 `system.glids` 账号调用 `getContext` 时，现先执行 `readActiveRoleRecords`；旧逻辑本可在 `readRole` 中直接命中 `glids` 而不查 `admin_roles`。旧测试已将期望查询数从 0 改 1（`admin-mixed-school-roles.test.js:86-94`）。 | `admin_roles` 集合不可访问、查询索引缺失或读失败，会让原本可用的旧总部管理入口返回 `INTERNAL_ERROR`。还增加一次角色查询。 | 先判可信 `glids` 旧角色，在其 `getContext` 必需信息可得时保留原查询独立性；若要同时返回 v2 摘要，失败应只影响可选 v2 字段，不影响旧 HQ 授权。补模拟 `admin_roles` 查询失败的旧 HQ 回归测试。 |
| **P1／本地边界** | `adminAction/index.js:142-152,154-170`：新校级 grant 只验证 `schoolId` 为非空非 `*` 字符串，没有查询 `schools` 证明学校存在且状态允许。测试用字符串 `preparing` 作为 ID（`moderator-v1-role-foundation.test.js:118-124`），没有真实 `schools.status='preparing'` 数据。 | 错误学校 ID 会显示为授权校；若未来同名学校创建，旧错误 grant 可能随之生效。不能把该测试写作“筹备学校真实有效性”证明。 | 在 V1-2 授权写入时校验学校目录；V1-1 若要求上下文只展示真实有效学校，则以批量/缓存方式核真实目录，并接受 `active/preparing`。至少补真实学校记录/状态的集成测试；不据客户端校名判断。 |
| **P1／云端前置** | `adminAction/index.js:131-140` 的 `where(userId,active).orderBy(_id).skip(offset).limit(100)`。仓库无 `admin_roles` 索引导出或线上规则证据（`docs/BLACKMARKET_2_0_H4_0_BASELINE_REPORT.md:28`）。 | 云端若要求复合索引，查询会失败；偏移分页逐页多查询，账号授权很多时成本和延迟随页数增加。角色列表在分页期间变动可能造成漏读/重复；mock 只是静态数组，未测边界 100/200 或并发。 | 上线前只读查看真实索引及查询计划、用测试环境验证 100/101/200 条和分页间撤权；必要时改用稳定游标/按 `userId` 范围读取或数据库支持的确定分页。不要仅把上限调大。 |
| **P2／后续任免批次须处理** | `adminAction/index.js:681-703` 的旧 `deactivateAdminRole` 只检查调用者旧 `super_admin`、目标 ID 存在，未限制目标为旧角色。 | 旧总部账号可通过旧角色 ID 接口撤销 v2 grant；不导致校级越权，但绕过未来 v2 任免的专门校验/日志语义。 | V1-2 增新任免动作时明确限制旧撤销接口仅处理旧角色，v2 grant 由新 HQ-only 动作按校/角色/版本撤销；补日志和测试。 |
| **P2／测试证据不足** | `moderator-v1-role-foundation.test.js:17-23,94-126` 的模拟查询没有真实排序/索引行为，且只测 115 条；`admin-mixed-school-roles.test.js:45-59` 的主要旧校级矩阵直接调用 `_private.scopeError`。 | 本地测试无法证明 CloudBase 的排序分页、真实撤权竞态或所有旧写动作端到端仍正常。 | 增 100/101/200 条、重复记录跨页、旧 HQ 查询故障、真实入口允许/拒绝测试；云端再用双账号和真实授权记录验证。 |

**边界补充**：同人旧 `school_admin` A + 新 `big_host` B 时，旧动作只看旧授权；`getContext` 顶层字段也只返回旧学校，v2 字段含 B（`adminAction/index.js:406-410`）。不会自动把 A 的旧权限扩到 B，但现有页面若只读顶层字段无法选择 B，这是 V1-4 工作台接入前的预期限制，不应误报为 B 校主持人功能已可用。

## 4. 索引、规则与部署前置检查

**建议核实而非已存在事实：**`admin_roles` 至少需要支持按 `(userId,active)` 查当前用户有效记录，并验证 `_id` 升序分页是否可用、是否需复合索引；未来 V1-2 的“同人同校至多一条有效 v2 校级授权”还需唯一性/事务方案，V1-1 当前仅在读取时拒绝重复，不阻止重复写入。`users.userId` 唯一索引此前有用户验证记录，但**当前目标云环境**状态未在本轮核实。`system.system01.glids` 真实名单、`admin_roles` 新旧记录样本与字段类型均未读取。

数据库权限应确保客户端不能直接新增、修改或停用 `admin_roles`，不能改 `system.glids`，不能通过客户端写 `users.userId/_openid` 建立伪造身份；普通用户不应读取其他管理员授权记录。仅受信云函数能读角色并写审计。云函数实际运行权限、集合规则和小程序端是否存在客户端直写入口须在云端核对；仓库没有可证明当前线上规则的导出文件。部署前还应确认 `adminAction` 运行时 SDK 对复合筛选与 `orderBy('_id')/skip` 的支持、云函数依赖与当前部署版本、测试/正式环境 ID、旧 HQ/校管回归账号与回退包。**本轮不创建索引、不修改规则、不部署。**

## 5. 复评门槛

1. 修复 §3 两项本地阻塞：形成可复用的 v2 作用域/权限函数，并让旧 `glids` 上下文在 v2 角色读取失败时仍可用；补相应允许/拒绝测试。
2. 明确校级授权学校的存在/状态校验落在 V1-1 读取还是 V1-2 写入，并将 `preparing` 测试改为有真实目录语义的验证。
3. 核实云端 `admin_roles` 查询索引、规则和分页行为；用真实环境测试旧 HQ、旧校管、普通用户以及 A 大+B 小、HQ+校级、撤权后重进的管理上下文。云端未通过之前只可称本地授权底座，不得称安全上线。

本报告仅新增此验收文档；没有进入 V1-2 开发。
