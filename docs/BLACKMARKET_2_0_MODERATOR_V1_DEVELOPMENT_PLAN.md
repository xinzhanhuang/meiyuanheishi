# 黑市 2.0 主持人系统 V1 最小开发计划

> **计划，未实施。** 依据负责人本轮确认的 MVP 范围、`PROJECT.md` 第 17～20 节、主持人第 1～4 轮研究文档和当前源码。本文不改变既有产品规则。真实云端集合、索引、权限和部署版本仍待核实。V1 只做三级角色、总部直接任免、现有管理入口复用及基础内容治理；第 4 轮 A 的月考核和竞选设计保留为未来资料，不列为本次实现或验收。

## 1. V1 边界与现状

| 能力 | 当前源码事实 | V1 判断 |
| --- | --- | --- |
| 可信操作者、旧校级授权 | `adminAction.readActor/readRole` 从微信上下文 OpenID 定位 users，再以永久 `userId` 查 `admin_roles`；`system.glids` 旧总部优先入口仍在（`cloudfunctions/adminAction/index.js:124-143,338-350`）。`roleForSchool/scopeError` 按学校和动作判断，跨校混合旧角色已有处理（`:104-156`）。 | **直接复用身份查找与逐校授权思路，少量扩展**新角色；不能把旧 `school_admin/school_moderator` 改名后当新主持人。 |
| 总部任免 | 旧 `createAdminRole/deactivateAdminRole` 限 `super_admin`，使用 `admin_roles`、事务写 `admin_logs`；仅授旧校级角色（`:627-649`）。 | **少量扩展** HQ-only 主持人授/撤动作；新角色每校单独记录。旧动作保持原语义。 |
| 内容审核、隐藏、软删、举报 | 服务端先读取目标内容真实学校再 `scopeError`；审核/隐藏/软删和举报结果写日志（`:370-441`）。软删将状态置 `deleted`，并非物理删（`:393-409`）。 | **复用**普通 `ss` 管理链路；给 `big_host` 精确授权本校审核、隐藏、软删、举报处理。小主持人不能调用最终处置动作。 |
| 小主持人轻治理 | 当前 `school_moderator` 可直接 `reviewPost/hidePost/resolveReport`（`:16-19`）；无新 `small_host` 轻治理动作或角色。 | **必须新增**最少一个服务端“提交处理建议/标记可疑”动作及本人/本校必要摘要；不能继承旧 `school_moderator` 权限。 |
| 页面与入口 | `Bgd_control` 依据 `getAdminContext` 和权限卡片显示入口（`miniprogram/pages/Bgd_control/Bgd_control.js:6-15`）；`audit-list` 复用待审列表/审核/软删交互（`audit-list.js:14-54,114-132`）；`admin-governance` 已有旧授权/日志页（`admin-governance.js:1-9`）；`my/wd` 仍看 `app.glids` 显示管理入口（`miniprogram/pages/my/wd/wd.js:46-75`）。 | **小幅调整**入口与选校、权限卡片；HQ 任免复用治理页交互；小主持人只显示轻治理入口。按钮隐藏不能代替云端授权。 |
| 管理列表隐私 | `listPendingPosts` 读 `ss` 和 `tianmeizhoubian` 完整文档，再递归 `safe()` 仅剔 `_openid/phone/mobile`（`adminAction/index.js:60-69,323-333`）。 | **必须收紧新角色视图**：`small_host` 只收到普通帖必要摘要，不返回 `ss_xx.orderdetail` 中私密联系/位置、用户完整记录和参与者数组。旧总部/旧页响应不可直接用于小主持人。 |
| 旧总部通道 | `system.glids` 在 `adminAction.readRole` 中产生旧 `super_admin`，`delete/jubaoplus/getworkmessage/update_post_status/checknotice` 等旧函数也查该列表（见各函数）。 | **保持旧 HQ 功能但隔离**：新校级角色绝不能写入 `glids`、伪装 `super_admin` 或获得旧 HQ 入口。V1 新 `hq_admin` 是否接入所有旧 HQ 接口须先厘清，见 §5。 |

**周边边界**：当前 `adminAction.POST_COLLECTIONS=['ss','tianmeizhoubian']`（`:20`），共用接口存在周边分支。V1 不改周边专属代码；新主持人动作仅面向 `ss`，复用代码时应保证旧周边路径结果不变，并用回归测试保护。`work_manager` 同时涉及旧采集/发布审核和相关管理能力（`miniprogram/pages/work_manager/work_manager.js:62-99,170-194`），V1 不把它默认开放给新校级角色。

## 2. V1 权限与授权数据契约

`admin_roles` 继续是**唯一新角色授权集合**；不创建 `admin_grants_v2`。新记录建议显式 `schemaVersion:2, subjectIdType:'userId', userId, role:'hq_admin'|'big_host'|'small_host', schoolId`（校级必填且只对应一校；HQ 使用明确全局标记）、`active, createdAt, createdBy, revokedAt?, revokedBy?, reason?, version`。沿用旧 `schoolIds[]` 记录和旧角色语义供旧页面继续运行；**不在同一新记录混合多个学校或无标记混用身份 ID**。同一用户 A 校大主持人+B 校小主持人是两条独立生效记录。建议由服务端查询有效授权并按目标学校选角色；超过现行 `.limit(10)` 的多校情况需要可靠分页/按校查询，不能静默漏授权（`adminAction/index.js:137`）。真实数据库唯一索引和数据兼容事实在开发前核实；若缺可用部分唯一索引，用事务、确定性授权键或版本条件避免同校重复有效授权。

V1 动作建议矩阵：

| 动作 | HQ | `big_host` | `small_host` | 目标校/数据要求 |
| --- | --- | --- | --- | --- |
| 管理入口、必要待办 | 全平台 | 授权学校 | 授权学校轻摘要 | 服务端返回逐校有效角色；页面可切授权校 |
| 普通帖审核/隐藏/软删、举报最终处理 | 可 | 本校可 | 不可 | 查 `ss` 真实 `schoolId` 后授权、事务日志；软删不物理删除 |
| 提交内容处理建议/标记可疑 | 可 | 本校可 | 本校可 | 只写建议与理由，不改内容最终状态；必要字段白名单 |
| 主持人任命/撤销 | 仅总部 | 不可 | 不可 | 永久 `userId`、确定学校、理由、去重和审计 |
| 用户处罚、冻结、申诉处理 | 旧 HQ 能力按原权限继续；**新主持人 V1 均不新增** | 不授新冻结/处罚 | 不可 | 旧校级角色原行为另行隔离，不因 v2 授权继承 |

`big_host` 的权限仅作用于**普通 `ss` 目标学校**，不得通过客户端传入 `currentSchoolId` 改变真实归属。`small_host` 不能通过 `listPendingPosts/safe()` 得到完整帖子对象，不得查看 `users.phone`、派单私人联系方式、详细位置或内部用户数组；其轻摘要接口必须服务端白名单。是否允许小主持人查看普通派单的审核摘要，需要先定字段契约；在确定前按最小范围只显示普通帖轻摘要，不把派单私密字段放入 V1 列表。V1 不给大主持人物理删除通道，旧 `delete` 云函数的 HQ/作者路径不作为大主持人能力。[第 3 轮设计 §1、§2](BLACKMARKET_2_0_MODERATOR_WORKBENCH_APPOINTMENT_DESIGN.md)

## 3. 页面、Service、云函数与集合的最小落点

| 层 | 直接复用 | V1 最小修改/新增 |
| --- | --- | --- |
| 页面 | `Bgd_control` 管理首页、`audit-list` 审核列表、`admin-governance` HQ 授权交互（文件路径见 §1） | 修改现有入口和卡片的权限映射，授权校切换；HQ 角色表加新角色任免入口；小主持人可复用 `audit-list` 的列表结构但只能看轻摘要和“提交建议”控件，避免旧审核按钮与数据源。若旧页难以安全限制，则增一个最小轻治理页，不新建完整后台。 |
| Service | `miniprogram/services/admin-service.js:7-43` 统一调用 `adminAction` | 增 v2 上下文/授撤/轻建议包装；旧方法签名维持；学校 ID 是请求定位，不是授权凭据。 |
| 云函数 | `cloudfunctions/adminAction/index.js` 的可信身份、逐校判断、事务日志和旧内容管理动作 | 在该函数增 v2 角色解析、上下文、HQ-only 授撤、`ss` 轻列表/建议；对新角色精确开放现有普通帖治理动作。**不新增云函数**。旧 action 与新 v2 action 显式分路，不用 `super_admin` 字符串替换 `hq_admin`。 |
| 集合 | `users`, `schools`, `ss`, `admin_roles`, `admin_logs` | V1 **不需新增集合**。新授权记录写 `admin_roles`；轻建议若需持久化，可用现有 `admin_logs` 明确 `action=submitModerationAdvice`、目标和建议状态，不把日志伪装成已执行的处置。若产品要求建议待办/指派/状态流转，现有日志不足，应单独确认后再设计集合，非 V1 默许扩张。 |

页面是否分包：V1 先沿用 `miniprogram/app.json:8,21-24` 现有页面注册位置；不因架构整齐新增分包或独立管理员小程序。页面 UI 尽量保留原布局，新增按钮/文案仅为角色功能所需。

## 4. 4 个独立开发批次

每批单独测试、回归与可回退代码变更；不并行改多个高耦合链路。每批上线前验证云端权限规则，不能以客户端隐藏按钮代替安全边界。

| 批次 | 输入与最小修改范围 | 自动化测试 | 验收与回退 |
| --- | --- | --- | --- |
| V1-1 授权底座 | 在 `adminAction` 增新角色记录识别、逐校权限判定和 `getContext` 多校上下文；保留旧角色及 `system.glids` 路径。扩 `tests/admin-mixed-school-roles.test.js` 或新测试。 | 同人 A 大+B 小、同校单角色、HQ+校级并存、撤权后拒绝、普通人拒绝、旧 `super_admin`/旧校管不变、伪造 `userId/schoolId` 拒绝、>10 角色不漏、preparing 有效校。 | 新角色只获得其授权学校动作，旧页面仍可进入；回退新增 v2 解析及新测试，已存在新记录保持不活跃/不可被旧逻辑误读，不能删库。 |
| V1-2 HQ 直接任免 | 扩 `adminAction` HQ-only `appointHost/revokeHost/listHostRoles` 及 `admin-service`，复用 `admin-governance` 页授权列表/确认对话。 | 普通/大小主持人及旧校管均不得任免；HQ 正常任/撤、重复提交、重复有效授权、错误学校/角色、跨校只撤指定授权、撤权即时生效；`admin_logs` 有理由和操作者永久 ID。 | HQ 可直接任免 A/B 不同角色且旧授权入口功能不退化；回退新页面入口和新 action，但上线后已任命的 grant 必须先由 HQ 受控停用，不能只回退代码让权限悬空。 |
| V1-3 基础内容治理 | `adminAction` 对 `ss` 的 `reviewPost/hidePost/softDeletePost/resolveReport` 加新角色精确授权；新增小主持人轻摘要/建议（可复用日志）；`audit-list`/管理首页按权限显示。 | A 大不能操作 B 帖，B 小不能执行审核/隐藏/软删/处罚；伪造 schoolId 不生效；大主持人软删留文档；小主持人响应无联系/位置/参与者数组；旧 HQ/旧校管及周边响应回归。 | HQ/大主持人治理本校普通内容、小主持人提交建议；举报原链路不回归；回退新增 v2 路由和菜单，既有 `ss` 状态修改通过已记录的管理操作恢复，不删除证据。 |
| V1-4 工作台集成验收 | 复用 `Bgd_control` 管理入口，完善同人多校切换、撤权后页面失效和最少角色说明；全量回归。 | 页面 Service 模拟测试覆盖 HQ/大/小/无角色及多校；运行 `node --test tests/*.test.js`、修改 JS 的 `node --check`、`git diff --check`。 | 本地通过后再做云端真机双账号：A/B/preparing 校、HQ 授撤、已打开页面撤权、普通帖审核/举报、隐私字段、旧总部与周边回归；云端未测不得写“已上线”。回退页面/Service 新入口，云端函数回退须与授权数据状态协调。 |

V1-1 是推荐首批：先保证新旧授权不会混权，后续页面和任免才有可信基础。每批测试都要包含允许与拒绝两侧，并检查网络请求数不因逐条内容新增云函数调用；普通列表、通知及用户功能不作为 V1 改造对象。

## 5. 开发前必须解决或核实的阻塞点

1. **HQ 身份与旧入口衔接**：现行 `readRole` 先看 `system.glids`，而 `delete/jubaoplus/getworkmessage/update_post_status/checknotice` 等旧函数单独看 `glids`。须核实哪些账号仍有效、哪些总部操作必须在 V1 新 `hq_admin` 页面继续可用；`hq_admin` 仅接入 `adminAction` 不能自动拥有这些旧函数能力。推荐 V1 保持旧 `glids` HQ 入口不变，只给经核实的总部账号建立新 HQ grant；旧入口严禁向校级角色映射。若要求纯新 HQ 账号执行全部旧总部操作，必须先逐函数列出最小可信服务端适配与测试，不能简单加 `glids` 或开放校级权限。
2. **旧校管兼容范围**：旧 `school_admin/school_moderator` 仍有独立权限表，其中 `school_moderator` 能直接审核/隐藏，`school_admin` 有用户限制权限（`adminAction/index.js:8-19`）。V1 不能自动转成大/小主持人；是否继续保留这些旧账号的现有动作，应以实际有效账号及负责人确认的过渡范围为准。新增主持人不得通过旧管理页或 Service 别名调用到旧角色动作。
3. **隐私与周边共用接口**：`listPendingPosts` 返回完整对象经黑名单处理，不适合小主持人；必须先做 `ss` 白名单视图。由于共用接口读 `tianmeizhoubian`，V1 应将新角色普通帖路径与旧周边路径明确分路，不改周边专属代码；线上数据库权限未核实，云端验收前不能宣称安全。
4. **授权唯一性与撤权并发**：当前 `readRole` `.limit(10)`，`createAdminRole` 未限制同校重复有效记录（`adminAction/index.js:137,627-649`）。须确认真实 `admin_roles` 数据、索引以及 CloudBase 事务支持；新角色任免必须有幂等键/版本或唯一约束，撤销后下次请求即时失效。
5. **学校有效性与页面切校**：当前管理 Service 默认传当前浏览校（`admin-service.js:3-7`），但授权必须用明确目标校/真实内容校；HQ 和跨校主持人的工作台要选择**已授权学校**，而不是据浏览校推权限。真实 `schools` 数据与 `active/preparing` 状态、ID 形式需云端核实。

## 6. 明确暂缓与完成定义

V1 不建 `host_terms/host_applications/host_assessments/host_elections/host_election_votes`，不做申请、推荐、任职历史、月考核、自动续任、观察期、竞选、投票、校内 24 小时冻结、新处罚/申诉、AI 审核、大学圈、`users.wenzhang` 重构；不修改周边专属代码。第 3、4 轮相关文档作为未来设计参考，不能作为 V1 既成能力。[第 4 轮 A 设计](BLACKMARKET_2_0_MODERATOR_ASSESSMENT_ELECTION_DESIGN.md)

**V1 本地完成**：三种新角色按永久 `userId` 生效，同人多校独立，HQ 可审计地任撤，大小主持人仅按授权校获得相应普通内容能力，小主持人无私密字段和最终处罚，旧管理能力及用户功能自动化回归通过。**云端完成**另需真实环境核查规则/索引、部署版本、真机和多账号权限测试；本计划不声称这些已经完成。
