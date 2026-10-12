# 黑市 2.0 第一阶段基础工程执行报告

日期：2026-10-08。分支：`migration/2.0-foundation`；开始时 HEAD：`ca7f758`。本轮没有提交、推送、部署或修改线上数据库。开始时已有多份未跟踪的规划文档和 `tests/legacy-user-regression.test.js`，均保留；其中测试与两份设计文档按本轮指令作了增量修改。

## 结论

**B：本地基础工程完成，云端集成待验收。** 本轮已处理报告列出的三项本地身份与权限边界：仍在使用的 `tj` 留言新写入、草稿身份键、旧总部入口的客户端绕过。旧云端版本、真实定时触发、数据库权限、真机与双账号体验仍未核实；B 不表示线上验收通过。下文旧进度表保留执行过程，文末“最终本地验收”覆盖其旧结论。

## 七项任务进度（前轮快照）

| 任务 | 本轮代码结果 | 状态与剩余工作 |
| --- | --- | --- |
| 1 永久用户身份 | 复用 `login/identity.js` 的服务端建号、并发去重与已有唯一性测试；普通 `ss` 新写入的作者、评论者、点赞/马住、投票记录、接单人、举报人改用可信 OpenID 查得的 `users.userId`。`users._id` 只用于更新用户文档和旧 `system.glids` 映射。新 `admin_roles` 授权写 `target.userId`，读取同查新旧授权。 | **部分完成。** `tj` 留言及暂缓的周边分支仍按旧标识；尚未对所有管理、通知、个人主页和旧云函数入口完成逐条身份验收。云端 `users.userId` 唯一索引与部署版本本轮未核实。 |
| 2 多学校基础 | 复用 `school-context-service`、`school-selector-service`、`login` 的首次选校和 `homeSchoolId` 绑定规则，以及 `active/preparing` 可进入的既有实现；未改学校字段或目录。 | **本地继承，集成待验。** 学校目录真实数据、状态及权限规则未在云端核实。 |
| 3 内容归属与隔离 | 普通内容发布仍以显式目标学校经服务端校验后写 `ss.schoolId`；评论、回复、点赞、收藏、投票、接单、删除和举报以服务端目标内容学校核对请求。Service 对缺少内容学校的操作直接报错，不猜当前浏览学校。派单接单在事务内复核学校、类型和作者。 | **部分完成。** 若某些旧内部跳转未携带内容学校，详情可能无法打开；所有入口及真机分享路径仍需逐一核对。 |
| 4 旧版功能兼容 | 保留 `ss` 中帖子与派单共存、派单未接单/已接单两态、`users.wenzhang` 记录、原有 UI、通知卡片及实时监听。新普通内容参与者数组、计数和接单状态由服务端初始化，防止客户端伪造。旧直写投票计数协议返回升级错误；当前小程序 `vote-service` 使用事务版协议。 | **本地模拟通过，真机待验。** 搜索、筛选、热门、列表缓存、消息和旧页面交互未获设备实测；旧客户端投票协议已失效，需确认仅当前小程序版本进入验收。 |
| 5 管理员权限底座 | `adminAction` 从可信 OpenID 读取用户；新授权存永久 `userId`，读授权兼容旧文档 ID；按目标学校选取角色。旧 `system.glids` 只作为旧总部通道。移除旧 `school_admin` 的全局 `emergencyFreeze` 权限。 | **部分完成。** 管理操作的完整允许/拒绝矩阵及所有历史管理入口尚未云端双账号核验；新主持人 grant、任免、校内冻结不在本阶段。 |
| 6 自动化测试 | 调整现有身份与详情测试夹具，使新 `userId` 参与者值与文档 ID 分离；补充内容操作缺学校拒绝、旧投票计数拒绝、可信点赞通知资料与校管不能全局冻结断言。 | **本地通过。** 执行 `node --test tests/*.test.js`：12 个测试文件通过，0 个失败；对本轮修改的 JS 及新增测试执行 `node --check`：22 个文件通过；`git diff --check` 通过。模拟测试不能替代真实 CloudBase 事务和规则验证。 |
| 7 阶段集成验收 | 完成上述本地回归与语法检查；记录部署和设备待验项。 | **未完成。** 没有部署、真机、真实云数据库、双账号 A/B/preparing、并发接单或云端权限测试，故不具备完整验收条件。 |

## 实际修改文件

- 云函数：`publishPost/index.js`、`getPublicContent/index.js`、`fbpl/index.js`、`dianzan/index.js`、`VoteOption/index.js`、`ordernotice/index.js`、`delete/index.js`、`jubao/index.js`、`adminAction/index.js`。
- 小程序：`services/post-service.js`，`pages/index/index.js`、`pages/plate1/plate1.js`、`pages/plate2/plate2.js`、`pages/plate4/plate4.js`、`pages/zuiretiezi/zuiretiezi.js`，`utils/plate2-comments.js`、`utils/plate2-interactions.js`。
- 测试：`tests/admin-mixed-school-roles.test.js`、`tests/get-public-content-pinned-projection.test.js`、`tests/phase3-batch2b-content-lists.test.js`、`tests/phase3-batch2c-content-detail.test.js`；补充了原本未跟踪的 `tests/legacy-user-regression.test.js`。
- 文档：`docs/CORE_ARCHITECTURE_CONTRACT.md`、`docs/ARCHITECTURE_DATA_DICTIONARY.md`；给原本未跟踪的 `docs/BLACKMARKET_2_0_H4_DEVELOPMENT_TASKS.md` 与 `docs/BLACKMARKET_2_0_TECHNICAL_BLUEPRINT.md` 增加本轮身份口径覆盖说明；新增本报告。
- 删除文件：无。周边专属文件和页面未修改，数据库集合及字段名未改。

## 数据契约和兼容边界

当前小程序经 `login` 使用可信微信 OpenID 定位 users 文档；新用户取得服务端生成且唯一的永久 `userId`。新普通帖和派单保留 `ss_xx.lzid` 等原字段名，但新写入值是 `userId`。`ss_xx.dianzanid/Mazhu/huifunr[].plrid/orderdetail.takeorderid/jubao[0]/VoteRecord.voterId` 的新值同样使用 `userId`。这不代表历史数据已回填。`users._id` 继续供 `users.doc()` 更新资料、通知和文章记录；`_openid` 只供服务端查当前操作者。暂缓的周边分支维持旧值语义，不能将其与 `ss` 的新值混用。

`homeSchoolId` 仍在 users，`currentSchoolId` 仍在会话与本地缓存，内容 `schoolId` 仍在 `ss` 顶层并镜像到 `ss_xx.schoolId`。`preparing` 与 `active` 都可进入。本轮未修改学校数据、索引或权限规则。

## 已知风险与待办（前轮快照）

1. **P0 — 集成未验证。** 本地 mock 无法证明部署后的身份唯一索引、集合权限、事务并发和实时通知正确；云端版本与本地是否一致仍未知。
2. **P0 — 全链路身份覆盖未闭合。** 仍需逐个审查旧管理、通知、个人主页和其他云函数入口使用的 `_id`、`_openid`，确认是否属于技术文档定位、暂缓周边/旧留言，还是普通 `ss` 的遗漏。不能仅因核心路径测试通过便称全部业务引用已统一。
3. **P1 — 缺少内容学校的旧内部链接。** 部分列表或个人页仍借当前浏览学校补分享参数；跨校内部跳转需按内容自身 `schoolId` 核对。当前详情接口会校验真实学校，错误参数不会读出其他学校内容，但可能打不开目标内容。
4. **P1 — 旧投票客户端协议。** 为防止客户端直写记录后重复计数，旧 `VoteOption` 计数入口现返回 `VOTE_CLIENT_UPGRADE_REQUIRED`。当前 `vote-service` 用事务版；需在真机确认没有旧页面调用旧协议。
5. **P1 — 旧管理入口。** `system.glids` 仅保留旧总部语义；其他旧管理云函数和页面入口需逐项做总部/校管/普通用户允许与拒绝测试。不可把本轮 `adminAction` 改动视作完整 RBAC 上线。
6. **P1 — 原消息和列表体验。** 本轮未改监听、通知卡片、角标、首页查询和周边专属功能，但尚无真实设备回归证据。

## 云端与设备待验证清单

部署前需检查本轮九个云函数的依赖与当前线上版本；本报告不是部署授权。使用两个真实测试账号和 A、B、preparing 三校完成：重复登录和唯一 `userId`、跨校发帖及互动、作者/普通用户权限、评论与马住通知、双账号实时角标、派单同时接单仅一人成功、重新开放后的权限、投票唯一性、校管 A/B 隔离、HQ 专属全局处罚、学校目录权限和集合规则。记录真机首屏与详情请求数、耗时及失败日志；无数据前不宣称性能提升。

## 回滚方式

本轮没有提交或部署。回滚时先保存当前差异和原有未跟踪工作，再按模块审阅并撤销对应文件差异：身份写入（`publishPost/fbpl/dianzan/VoteOption/ordernotice/jubao/delete`）、读取与页面（`getPublicContent/post-service` 及页面）、管理（`adminAction`）、测试与文档分别处理。不得对整个工作区执行硬重置；原有未跟踪文件属于现有工作，不能删除。云端尚无本轮版本，不涉及云端回滚。

## 下一步建议

先关闭上述 P0/P1 的本地覆盖缺口，再在独立测试云环境部署上述九个云函数并完成双账号、真机与权限规则验收；达到 B 所需的“本地基础工程完成”证据后，再评估第二阶段本地开发。正式进入第二阶段前必须满足第一阶段完整集成验收标准。

## 遗留问题收尾记录（上轮快照）

上轮结论为 C。当时已关闭已定位的普通内容客户端身份参数、若干跨校内部链接和 `adminAction` 旧文档 ID 授权查询缺口；但三项本地问题仍待本轮处理。上文“七项任务进度”记录的是更早一轮结果。

### 已关闭或收窄

1. **普通内容身份参数：** 帖子详情评论点赞、帖子点赞与举报，以及首页、板块、热门、搜索列表的点赞参数改为永久 `userId`。普通 `ss` 的服务端写入继续通过可信 OpenID 解析操作者。`jubaoplus` 普通帖子分支按作者 `userId` 找到 users 文档，再以 `_id` 定位文档更新；周边分支不变。
2. **管理员身份：** `adminAction` 的角色查询和目标用户查询仅以 `users.userId` 关联；用户列表只返回永久 `userId` 给管理页面，管理操作据此传参。历史 `admin_roles.userId = users._id` 不再形成业务兼容授权。旧 `system.glids` 仍只作为总部入口，校级角色不能经其获得权限。旧 `checknotice` 未发现当前小程序调用，列为待淘汰入口；`delete`、`jubaoplus`、`getworkmessage` 的有效旧入口继续执行服务端总部校验，校级角色不继承其权限。周边专属 `update_post_status` 未修改。
3. **跨校详情：** 首页、板块、热门、搜索、派单列表、个人发布记录、收藏、消息、审核列表和工作管理入口已核对或补齐目标内容 `schoolId`；普通内容链接构造不再用当前浏览学校兜底。推荐帖与登录回跳也携带内容学校；旧参数缺失时提示“内容学校无法确定”。详情云函数仍核对请求学校与数据库真实归属。周边路径保持原有行为。
4. **测试：** 新增 `tests/phase1-school-routing.test.js` 验证 B 校链接不被 A 校浏览上下文覆盖及周边兼容；新增 `tests/phase1-legacy-admin-gates.test.js` 验证旧总部治理入口拒绝普通用户和校级用户；扩展 `tests/admin-mixed-school-roles.test.js` 验证旧文档 ID 角色不再授权，永久 `userId` 角色仍可用。现有 `content-school-service`、`legacy-user-regression`、Phase 1～3 测试仍覆盖评论、投票调用协议、点赞收藏、跨校拒绝和派单重复接单的本地模拟。

### 仍存在的关键问题

1. **P0，本地覆盖未完全闭合：** `fbpl` 的旧 `tj` 留言分支、`post-draft-service` 的旧草稿键、旧管理 `system.glids` 仍使用文档 ID。前两者分别涉及旧留言和已保存草稿兼容；本轮未在不改变旧版行为的前提下彻底消除其旧身份语义。周边专属代码按产品决定暂缓。不能将其宣称为全工程 `userId` 覆盖完成。
2. **P1，设备与云端待验：** 旧投票客户端协议已拒绝，当前 `vote-service` 使用新版事务协议，但尚未通过真机核对全部页面调用；派单并发接单、重新开放后的状态、双账号实时通知、跨校详情和旧客户端旧消息均无真实云端测试记录。当前本地测试通过不能替代这些验收。
3. **P1，管理员真实权限待验：** 服务端新授权和校级范围的本地模拟通过；旧总部入口已做静态核对和局部拒绝测试，但 `system.glids`、`admin_roles`、学校状态与线上数据库规则及部署版本均未核实。本轮不部署或改变线上权限。

### 文件、验证与边界

本次增量修改：`cloudfunctions/adminAction/index.js`、`cloudfunctions/jubaoplus/index.js`；`miniprogram/app.js`、`miniprogram/services/post-service.js`、`miniprogram/utils/util.js`、`plate2-lifecycle.js`、`plate2-interactions.js`、`plate2-management.js`；首页、板块、搜索、热门、帖子详情、消息、个人页、审核和管理页面的相关 JS，及 `Bgd_control.wxml`；扩展 `tests/admin-mixed-school-roles.test.js`，新增上述两份测试。其他在本报告前文列出的文件属于第一轮基础工程，未作本轮无关重构。

执行 `node --test tests/*.test.js`：**14 个测试文件全部通过，0 失败**。对全部已跟踪且修改的 JS 以及本轮新测试执行 `node --check`，通过；`git diff --check` 通过。本轮未修改周边专属页面、集合、云端权限或真实数据，未部署，未提交或推送 Git，未删除原有未跟踪文件。

## 最终本地验收（2026-10-08）

### 三项遗留问题

| 问题 | 实际处理 | 本地结论 |
| --- | --- | --- |
| 旧 `tj` 留言身份 | `plate2-lifecycle` 的 `liuyan=true` 仍会进入 `tj` 详情，`plate2` 经 `comment-service` 调 `fbpl`，因此并非废弃功能。`fbpl` 新评论/回复的 `plrid`、限制检查使用可信微信上下文解析的永久 `userId`；仅在读取现有 `tj` 楼主或旧评论接收者时，局部解析历史 users 文档 ID 以保留通知。`delete` 允许新 `tj` 评论按 `userId` 自删，旧评论仍可按原作者文档 ID 鉴权。不回填旧留言。自评／自回复成功时 `fbpl` 明确返回成功。 | 本地已处理，真实旧数据与通知待双账号验收。 |
| 草稿身份 | `post-draft-service` 的新键使用 `userId + 当前学校 + 内容类型`；缺少已确认的 `userId` 或学校时不读写本地存储。旧 `_id` 键不读取、不覆盖、不迁移。`post-service` 的同步转发及发布页保存、读取、清理调用保持原状。 | 本地已处理；跨账号、跨校、不同内容类型和身份未就绪有自动化测试。 |
| 旧总部权限 | 新 `adminAction` 授权只用 `users.userId`；旧 `system.glids` 继续作为受可信 OpenID 查得的 users 文档 ID 验证的**总部兼容入口**，不授予校级角色。有效旧入口 `delete`、`jubaoplus`、`getworkmessage` 仍受服务端总部校验；`checknotice` 无当前小程序调用，保留受保护入口。发现 `getworkmessage` 空参数可绕过原手动调用判断后，改为所有客户端调用先校验总部；仅无微信用户 OpenID 且匹配配置中定时触发名称的事件可走定时路径。周边专属 `update_post_status` 未改。 | 普通用户和校级用户不能走旧总部入口的本地拒绝测试通过；真实定时事件格式及云端部署待验。 |

### 实际修改文件与测试

本轮修改 `cloudfunctions/fbpl/index.js`、`cloudfunctions/delete/index.js`、`cloudfunctions/getworkmessage/index.js`、`miniprogram/services/post-draft-service.js`、`tests/post-draft-service.test.js`、`tests/legacy-user-regression.test.js`、`tests/admin-mixed-school-roles.test.js`、`tests/phase1-legacy-admin-gates.test.js` 和本报告。`tests/legacy-user-regression.test.js` 增加 `tj` 留言新身份、历史楼主通知和 `userId` 处罚检查；管理员测试增加校级授权拒绝、永久总部授权及旧入口空参数拒绝；草稿测试改为新键及身份未就绪隔离。此前未提交的代码、测试和文档均保留。

执行 `node --test tests/*.test.js`：**14 个测试文件通过，0 失败**。对修改的 JavaScript 文件执行 `node --check`：通过。`git diff --check`：通过。本地模拟覆盖普通帖子、派单、评论、点赞、收藏、投票服务协议、通知写入、跨校路由及权限边界；不能替代真实 CloudBase 事务与数据库规则。未修改周边专属页面或云函数、线上数据库和权限；未部署、提交或推送 Git。

### 剩余问题与云端验收

本轮未发现阻止 B 结论的**已确认本地 P0/P1 缺陷**。保留的历史 `system.glids` 及 `tj` 旧数据读取只服务于现有总部能力和未迁移留言，不作为新版授权或新业务写入身份。`checknotice` 仍保留旧受保护接口，后续需在云端确认没有外部调用后再决定淘汰；本阶段不删除。

云端和设备仍须验证：部署版本与本地差异、`users.userId` 唯一索引、学校目录及集合安全规则、真实定时任务事件格式、`tj` 旧留言回复/通知、草稿登录冷启动恢复、A/B/preparing 学校跨校互动、普通/校级/HQ 三类账号权限、投票事务、派单重复与并发接单及重新开放、双账号实时通知和旧周边功能。若云端定时事件格式不同，应在部署前调整定时入口校验，不得临时开放客户端调用。此清单属于 **B → 完整云端集成验收**，当前均未声称通过。

## 云端增量部署与详情页冷启动修复（2026-10-09）

本节记录上述本地验收之后的进展；前文“未部署”是当时的历史快照。根据负责人“先只部署，不做写入测试”的指令，本次只部署必要云函数并回读代码，**未调用写入业务接口，未修改数据库或权限规则，未进行真机和双账号测试**。结论仍为 **B：本地基础工程完成，云端集成待验收**，不能调整为 A。

- 环境：微信开发者工具当前 AppID 为 `wx46b1315e54c4e3b6`，可访问云环境 `cloudbase-5gz26l7717d976f6`。本地配置指向同一环境。开发者工具命令行不提供集合、索引和安全规则的读取能力，故 `users.userId` 唯一索引以及 `schools`、`admin_roles`、`user_notification_signals`、`VoteRecord` 集合实际状态和 `users/ss/tianmeizhoubian/user_notification_signals` 权限规则均标记为**未核实**。
- 部署前逐项比较了云端函数包与本地源码、依赖声明。云端 `login` 源码仍缺当前客户端依赖的用户更新、配置和通知接口，因此纳入必要部署范围。部署采用微信开发者工具的单文件增量上传，未整体覆盖依赖包、运行时和其他函数；部署前的云端源码与依赖副本保存在本机 `/private/tmp/blackmarket-phase1-cloud-snapshots/`，供本次会话回查。
- 已部署并从云端重新下载核对 `index.js` 完全一致的 12 个函数：`login`、`getPublicContent`、`publishPost`、`fbpl`、`dianzan`、`VoteOption`、`ordernotice`、`delete`、`jubao`、`jubaoplus`、`adminAction`、`getworkmessage`。其中 `login/fbpl/dianzan/ordernotice/jubao/jubaoplus` 的 `notification-signal.js` 亦已单独上传并回读一致。部署后全部函数状态为 `Active`，运行时显示 `Nodejs16.13`、超时 3 秒。此结果仅证明代码文件与函数状态，不证明业务调用、环境变量、触发器或数据库规则正常。
- 微信开发者工具出现详情页冷启动异常：`plate2-lifecycle.js` 对尚未初始化的旧管理员 ID 列表调用 `indexOf`。本地仅增加数组存在性判断；列表未就绪时按普通用户显示并继续加载，原有列表存在时保持既有显示判断。新增 `tests/plate2-lifecycle-cold-start.test.js` 覆盖两种情况。**这项小程序端修复尚未提交小程序版本或经过真机验证**，不涉及云函数再次部署。
- 本地执行 `node --test tests/*.test.js`：15 个测试文件通过，0 失败；修改文件 `node --check` 与 `git diff --check` 通过。保留其他未提交工作，未提交或推送 Git。

下一步云端验收仍需由有权限的控制台核实集合、唯一索引和安全规则，并在负责人允许写入测试后验证真实 `userId`、A/B/preparing 学校隔离、管理员允许/拒绝矩阵、投票事务、派单并发、定时触发及双账号实时通知。真机还需验证详情页冷启动、发帖与互动、分享跳转、派单操作和 UI 回滚。上述项目未完成前维持 B。

## 单账号云端验收记录（2026-10-09）

负责人随后授权执行所有单账号可做的测试。通过微信开发者工具自动化接口，使用当前模拟器中的真实微信身份调用已部署云函数并操作页面；该证据是**开发者工具模拟器与真实 CloudBase 的单账号结果**，不是两部真机或双账号结果。测试用临时工具及结果保存在本机 `/private/tmp/blackmarket-single-account-*.js`、`/private/tmp/blackmarket-single-account-*.json`，未加入工程依赖或 Git。

### 已通过

1. 登录：`login.getCurrentUser` 连续两次返回同一非空 `userId`；普通用户视图不含 `_openid` 与手机号。`getUserUpdates` 可读取当前账号的白名单消息视图，不含 `_openid`。本项不能代替 `users.userId` 唯一索引核验。
2. 学校与列表：当前账号 `homeSchoolId=currentSchoolId=tjarts`；目录在本次会话仅有 `tjarts:active`。首页普通帖、派单、置顶及两种热门排序接口成功；普通帖列表当时返回 3 条，派单列表 0 条。错误学校请求被详情和点赞接口拒绝，点赞返回 `SCHOOL_MISMATCH`。
3. 页面：自动化模拟器从首页进入带显式 `schoolId=tjarts` 的现有帖子详情，再返回首页，页面路径和内容学校正确。负责人另已在微信开发者工具中确认先前的详情页冷启动报错消失、页面能打开。
4. 普通帖：带唯一测试标记发布成功；用同一 `requestId` 重试返回原帖子且 `duplicate=true`；详情识别当前账号为作者并保留真实 `schoolId`。点赞后取消，详情状态恢复未点赞；本人收藏自己的帖子得到 `SELF_POST`。普通帖伪装派单接单得到 `NOT_ORDER`。
5. 评论：在测试帖发表评论并回复自己的评论，详情中均可见；客户端伪造的评论者 ID 被服务端实际 `userId` 覆盖。单账号自评无法验证另一账号收到通知卡片。
6. 投票：新测试投票帖生成两项选项；当前账号首次投票成功，再次投票得到 `ALREADY_VOTED`。这验证了单账号顺序提交，不代表多账号并发事务已验收。
7. 派单：测试派单发布成功；作者接自己的派单得到 `INVALID_RECIPIENT`；作者手动标记已接单、重新开放后详情回到未接单，仍保持两态。其他人接单和并发争抢尚未验证。
8. 搜索与板块：临时测试帖可由全局搜索、板块列表、板块内搜索查到；删除后个人 `users.wenzhang` 中不再保留四条测试帖记录，首页和搜索也不再展示测试内容。一个非本人现有帖子完成收藏再取消，状态恢复。
9. 管理入口：当前账号的 `adminAction.getContext` 未获管理员角色，`listAdminRoles` 被拒绝。此结果不能代替学校管理员与总部管理员的允许／拒绝矩阵。

本轮共创建四条有唯一标记的测试内容（普通帖、投票帖、派单、搜索帖），随后均通过作者删除接口删除；个人发布记录同步清理。投票相关 `VoteOption/VoteRecord` 的服务端级关联清理没有独立核实，删除函数源码只显式删除 `ss` 与 `users.wenzhang`，后续应检查是否留有孤立测试记录。客户端读查询返回 0 条，不能据此断定后台不存在记录。

### 明确阻塞和待测

- **已确认云端缺项：** 当前账号的客户端读取 `user_notification_signals/{userId}` 返回 `-502005 ResourceNotFound: Db or Table not exist: user_notification_signals`。本地 `message-service` 监听已启动，但此集合不存在，实时通知不能记为通过。`login` 在初始化该信号失败时按设计继续登录，故前述登录与发帖测试仍可通过。需建立集合并配置“客户端仅可读／监听自己的信号、不得直接写入”的安全规则后，再做双账号通知验收；本轮未擅自创建集合或放宽权限。
- **环境条件不足：** 当前目录仅见 `tjarts:active`，没有可用的 B 校或 preparing 校，故真实切校、A/B 隔离、跨校分享／通知跳转和 preparing 行为待测。只有一个账号，无法验证评论/点赞通知接收、当前接单人隐私、派单并发、校管跨校权限及 HQ 专属操作。
- **仍未核实：** `users.userId` 唯一索引、数据库完整安全规则、`getworkmessage` 的真实定时触发、云函数环境变量配置和完整真机交互。模拟器云函数调用成功不能证明这些配置正确。阶段结论继续保持 **B**，不能调整为 A。
