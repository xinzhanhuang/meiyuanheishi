# 黑市 2.0 主持人研究第 4 轮 A：月度考核与竞选机制

> **设计稿，未实施。** 本轮仅依据本地文档与源码研究；未查询真实云端集合、索引或权限规则。`host_terms`、`host_applications` 是第 3 轮建议的数据结构，当前小程序/云函数源码没有使用这些集合；本文提及的其他 `host_*` 集合也均非已存在事实。本轮不改代码、数据、云函数、权限，不部署、不提交。

## 1. 依据、现状与边界

`PROJECT.md:770-799` 规定新校先招募约 5 名小主持人，从真实运营表现中产生大主持人，不能以首次拉票决定；7–14 天观察、30 天试任、约 3 个月任期只是可调参考。`PROJECT.md:1114-1173` 要观察有效用户和真实社区行为，前期不急于复杂评分；`PROJECT.md:1505-1517` 将主持人角色列入 P1、竞选/换届列入 P2。已确认的月度考核与连续不达标后的职位竞争规则见 [H3 主设计](BLACKMARKET_2_0_ADMIN_DESIGN.md) §1；本文以该已确认规则为约束，但完整投票页面与换届仍须按 P2 单独批准。

第 3 轮建议以 `admin_roles` 为唯一长期有效授权源，用 `host_terms` 保存任职历史、`host_applications` 保存申请/推荐；不建立并行 `admin_grants_v2`。[第 3 轮 §2、§7](BLACKMARKET_2_0_MODERATOR_WORKBENCH_APPOINTMENT_DESIGN.md) 是设计，并非当前落地。现行 `adminAction.readActor/readRole` 以可信 OpenID 查询 `users`、以永久 `actor.userId` 查询 `admin_roles`，但仅识别旧 `super_admin/school_admin/school_moderator`；旧 HQ `system.glids` 仍单独生效（`cloudfunctions/adminAction/index.js:124-143`）。现行角色授权与撤销仅由 `super_admin` 走 `createAdminRole/deactivateAdminRole`，并写 `admin_logs`（同文件 `:627-649`）；没有自动考核/竞选动作。源码全局检索 `host_terms|host_applications|host_assessments|host_assessment_rules|host_elections|host_election_votes` 无运行时代码引用。真实云端数据需另行核实。

考核对象是**一段任职**，键为 `termId + userId + schoolId + role + assessmentMonth`。同一人在 A 校大主持人、B 校小主持人的两段任职分别计算。内容和管理贡献以事实发生时的 `content.schoolId` / `admin_logs.schoolId` 归校，不能用 `homeSchoolId` 或 `currentSchoolId` 代替。[核心契约 §1–3](CORE_ARCHITECTURE_CONTRACT.md)；`adminAction.logData` 记录操作人、角色、学校、动作、前后值和时间（`adminAction/index.js:197-213`）。

## 2. 月度考核业务规则与周期

| 状态/条件 | 已确认处理 | 授权影响 |
| --- | --- | --- |
| 当月达标 | 自动续任一个月；若此前在观察期则恢复正常 | 保留现有授权，更新任职期限/状态，不创建重复 grant |
| 首次不达标 | 进入一个月留任观察期 | **不撤权** |
| 观察期再次不达标 | 开放该校该职位竞争 | 现任者继续合法任职、保留权限 |
| 竞争结束 | 总部决定续任或更换；无合适继任者可让原人继续履职 | 只有总部正式决定才能撤旧授权、开新授权 |

**建议**按自然月结算，以学校运营时区统一定义月界（当前项目使用中国校园场景，可建议 `Asia/Shanghai`，须负责人确认）；结算读取上月完整区间 `[月初, 下月月初)`，时间以服务端写入为准。每次结果冻结 `ruleVersion`、数据截止时间和证据快照，晚到/更正走总部复核记录，不悄悄重写旧结论。连续不达标以**同一 `termId` 连续两个可考核月份**为准，免考月份不自动算不达标。

首次任职不足一个月、试任期与任期名义截止日需明规则。**建议**不足完整月仅生成“部分月/不判定”记录，下一完整月开始正式考核；总部可按版本化规则选择按有效任职天数折算，但不得默认当月失败。`PROJECT.md:793-799` 的试任和约 3 个月任期不能硬编码为自动失权；第 3 轮已明确考核/竞选期间授权持续有效（[第 3 轮 §6](BLACKMARKET_2_0_MODERATOR_WORKBENCH_APPOINTMENT_DESIGN.md)）。学校暂停运营、没有足够可比数据、云端统计故障时标记 `deferred/exempt/pendingReview`，不得自动降级；具体免考资格由总部规则配置。

## 3. 指标候选、来源及可统计性

阈值、权重、异常比例和合格条件均由总部按角色、规则版本配置；本设计**不规定分数或数量**。建议少量可核验证据加人工复核，避免把总量等同质量。

| 候选指标 | 小/大主持人 | 当前事实来源及代码依据 | 自动化程度与局限 |
| --- | --- | --- | --- |
| 有效原创帖/派单、内容质量 | 两者可用；大主持人可看团队质量 | `ss` 顶层 `authorId/schoolId/createdAt/status` 和 `ss_xx.checked`，发布服务端写入（`cloudfunctions/publishPost/index.js:56-100,152-180`） | 可按校、月份筛选候选内容；审核状态、软删、违规需剔除/复核，不能只数发布次数。不得用 `users.wenzhang`，它是个人展示记录（同文件 `:185-200`）。 |
| 真实评论与有效互动 | 两者 | `ss.ss_xx.huifunr` 嵌入评论/回复（`cloudfunctions/fbpl/index.js:106-150,306-310`）；点赞 `dianzanid`、收藏 `Mazhu` 在 `cloudfunctions/dianzan/index.js:54-79,197-212`；内容投票在 `VoteRecord`（`cloudfunctions/VoteOption/index.js:78-135`） | 嵌入树可提候选时间/身份，但删除、覆盖影响历史；点赞/收藏是**当前开关状态**，不能据此重建某月新增量；投票记录是内容投票，不能等同主持人竞选投票。 |
| 内容巡查、审核、举报处理、运营协作 | 大主持人看实际完成的管理动作；小主持人未来看其可授权的建议/推荐 | `admin_logs` 有 `actorId/actorRole/action/schoolId/createdAt`（`adminAction/index.js:197-213`）；审核/软删/举报处理写日志（`:370-441`） | 已记录动作可自动筛选，但“点击次数”不能代表质量；小主持人建议/活动贡献当前尚无可靠统一记录，需未来服务端可信事件或人工核准。 |
| 有效拉新、活跃度、板块建设、活动执行 | 两类按职责分别配置 | `PROJECT.md:1114-1173` 规划；现有 `users.logintime` 是最近登录摘要（`adminAction/index.js:303-320`） | 现有记录不足以准确计算月留存、归因或有效活动；不得以客户端自报、`users.wenzhang` 或单一最新登录时间计分。先人工证据审核，未来有可信归因事件再自动化。 |

大主持人指标关注本校内容健康、真实活跃、举报/复核响应、团队协作；小主持人侧重本人有效内容、问题发现、建议质量和运营参与。这是**候选指标类别**，非已批准阈值。参与者身份统一用永久 `userId`；不得把马甲、OpenID、users 文档 ID 当独立计数人。[核心契约 §1](CORE_ARCHITECTURE_CONTRACT.md)。

**防刷建议**：按服务端事实去重，排除自赞自评、重复开关、同一参与者集中互刷和已判违规的无效行为；异常群组只标记人工复核，不能未经产品规则自动处罚。候选帖若在结算时已隐藏/软删/驳回，不计“有效内容”；结算后发现违规应生成更正版本与审计记录，是否追溯改变续任结果由总部裁决。软删仍保留内容记录（`adminAction/index.js:391-409`），作者自行物理删除可能使现存文档无法完整还原月度贡献，因此长期准确考核需可信事件/证据快照，不能仅凭当下 `ss` 数组倒推历史。

## 4. 考核状态机、任职关联与幂等

```text
active ──达标──> active（续一个月）
active ──首次不达标──> observation（保权）
observation ──达标──> active（恢复并续任）
observation ──再次不达标──> competition_open（保权）
competition_open ──总部确认原人留任──> active/继续观察（具体规则待定）
competition_open ──总部任命继任者──> 旧 term 结束 + 旧 grant 撤销；新 term/grant 生效
任意状态 ──总部有效撤职──> revoked（后续自动任务只记录跳过，绝不重新授权）
```

建议 `host_assessments` 对 `(termId, assessmentMonth)` 建唯一约束，保存 `schoolId, role, userId, ruleVersion, windowStart/windowEnd, dataCutoff, metricsSnapshot, evidenceRefs, result(pass/fail/deferred/exempt), previousState, nextState, decidedAt, jobRunId, reviewedByUserId?, revision, reason`。一个月一个“有效结果”；更正用 `revision/supersedes` 保留历史。建议 `host_terms` 存当前 `assessmentState`、连续不达标次数、`nextReviewMonth`、任职有效期和最近 `assessmentId`，但权限判定仍实时查询 `admin_roles`；冗余状态更新必须与考核结果同事务。总部撤职先于月结算时，以最新 grant/term 版本拒绝自动续任。对观察期/竞争期开权不做额外 grant，避免权限重复。

定时任务建议在月结后触发，按 `(termId, month, ruleVersion)` 形成确定性任务键；事务里先核有效授权、term 版本、已有 assessment，再写结果、term 状态与 `admin_logs`。定时器重复、人工重跑、网络超时均返回既有结果，不二次延长任期或开放多个竞争。若统计中断，仅保留 `pending` 并重试，**不**先改权限；分批游标记录进度，允许 HQ 按原键补跑与查看失败清单。现行 `adminAction.alreadyDone` 以 `requestId+actorId` 去重（`:190-195`），可借鉴，不直接照搬为月份唯一键。现有 `getworkmessage` 的定时入口不属于考核；新增任务必须校验平台调度来源或仅部署端调用，不能信任客户端伪造 `Type:Timer`。

## 5. 竞选：首次招募与连续不达标

### A. 新学校首次招募

复用第 3 轮建议的 `host_applications`：用户申请或大主持人推荐 → 资格和本校真实参与证据核对 → 总部审核 → 任命若干小主持人 → 观察实际运营 → 总部决定大主持人。`PROJECT.md:788-799` 明确**初始大主持人不靠先拉票**。因此初次招募可以有候选展示和征集意见，但默认不启用有决定力的选票；是否设置咨询性投票待负责人确认。总部直接任命也必须有决策来源与审计。

### B. 连续两个可考核月不达标

第二次失败的事务仅将职位标记 `competition_open`，产生唯一 `host_elections` 记录；现任仍在 `admin_roles` active。发布职位与申请期限 → 候选人申请/提名 → HQ 资格审核 → 合格候选人展示 → 可选咨询性投票 → 汇总证据/票数 → HQ 最终决定保留或更换 → 交接 → 任免通知和日志。候选人退出则退出展示及后续投票；已投票的处理规则待定，但不得自动转投。无合格候选人或 HQ 未决定时，现任继续履职，不因窗口截止自动失权。HQ 需能暂停、延长或取消流程并留痕。竞选窗口、候选资格、展示字段和票权均待负责人批准，不能从 `homeSchoolId` 或当前浏览校自行推导。

**投票不产生授权**。若未来开启投票，使用单独的 `host_election_votes`，由可信 OpenID→永久 `userId` 识别投票人，服务端验证选民资格、目标学校、窗口、候选人资格及唯一投票；以 `(electionId,voterUserId)` 唯一索引/事务防重放，并按 `electionId` 汇总。选票不可通过普通内容 `VoteOption/VoteRecord` 混用（其协议绑定 `ss` 帖子和 `voteItemId`，`VoteOption/index.js:78-135`）。票数是总部决策材料，不能触发 `admin_roles` 写入。票数公开范围、是否匿名、改票/弃权与异常票处理均待确认。大主持人不得通过票数或推荐自行授予主持人角色。

总部确认更换时，建议在同一受控事务里验证目标学校、候选资格、当前 term/grant 版本，结束旧 `host_terms`、撤销旧 `admin_roles`，创建新 grant/term，更新 election 决议并写 `admin_logs`；通知异步补偿。交接清单可含待处理举报、公告/社群运营资料的交接确认，但不得开放派单私人联系方式或非必要个人资料。原主持人若同时任其他学校/角色，只撤该校该角色相关 grant；若 HQ 决定留任，关闭该竞争并记录理由，当前权限保持。竞选中途 HQ 撤职，旧 grant 即时失效，流程转 HQ 处理，不允许月结任务复活它。

## 6. 数据结构与索引建议（均未创建）

| 集合 | 复用/必要性 | 核心字段、索引与权限建议 |
| --- | --- | --- |
| `users`, `ss`, `admin_roles`, `admin_logs` | 现有。`users` 仅主体/通知，`ss` 是内容事实，`admin_roles` 是**唯一生效授权源**，`admin_logs` 记高权决策。 | 新关联一律永久 `userId`；按内容原始 `schoolId`。`ss(schoolId,authorId,createdAt)`、`admin_logs(schoolId,actorId,createdAt)` 为建议索引，真实线上索引未核实。 |
| `host_terms`, `host_applications` | 第 3 轮建议新增，当前未实现；前者保存独立任职历史，后者复用申请/推荐/候选来源。 | `host_terms(userId,schoolId,role,startAt,endAt,status,grantId,assessmentState,version)`；`host_applications(applicantUserId,schoolId,desiredRole,source,status,electionId?)`。索引见第 3 轮 §7；新增 `electionId,status` 仅在需要竞选候选查询时考虑。 |
| `host_assessment_rules` | 建议新增。总部可版本化配置两类角色指标与阈值；不应写死云函数或复用 `system.glids`。 | `scopeSchoolId?`（若产品允许校级例外）、`role,version,effectiveFrom,effectiveTo,metricDefinitions,thresholds,antiAbusePolicy,approvedByUserId,createdAt`；唯一 `(role,scopeSchoolId,version)`，按生效期查。仅 HQ 写、主持人可读适用规则摘要。是否允许分校例外待定。 |
| `host_assessments` | 建议新增。月度结论/证据/复核必须可追溯，`admin_logs` 单条日志不适合承载完整结果。 | 见 §4；唯一 `(termId,assessmentMonth)` 的有效结果或确定性 ID；`(schoolId,assessmentMonth,result)` 供 HQ 待办。服务端写，本人读本人必要字段，HQ 全读。 |
| `host_elections` | 若落地“连续不达标后开放职位竞争”，建议新增最小流程记录；首次招募若只申请/审核可暂不用它。 | `schoolId,role,incumbentTermId,sourceAssessmentId,kind,stage,opensAt,closesAt,candidateApplicationIds,decision,decidedByUserId,version,createdAt`；唯一有效 `(schoolId,role,incumbentTermId,sourceAssessmentId)`，按 `(schoolId,stage,opensAt)` 查。HQ 独占写最终决策。 |
| `host_election_votes` | **仅在负责人批准实际竞选投票后新增**。P1 最小职位竞争可先申请/HQ 甄选；避免为 P2 提前建空集合。 | `electionId,schoolId,voterUserId,candidateApplicationId,castAt,eligibilitySnapshotVersion`；唯一 `(electionId,voterUserId)`，服务端独占写和汇总；公共页面只看批准的汇总。 |
| `host_contribution_events` | 暂不默认新增。若人工运营、删除前互动等无法从 `ss/admin_logs` 重建且被批准为硬性指标，再按最小可信事件范围增加。 | 必须由业务服务端写 `eventId,userId,schoolId,role,sourceType,sourceId,occurredAt,validity` 并去重；不要客户端自报或复制所有互动。 |

现有 `adminAction` 的 `ss` 审核、举报、日志，以及 `publishPost/fbpl/dianzan/VoteOption` 的事实数据可作候选证据，但当前代码不产生完整“有效运营行为”事件。仓库未发现可证明真实云端已建上述索引或集合的配置；设计不能视为上线状态。

## 7. 建议接口与定时任务

优先扩展第 3 轮拟议的服务端管理边界，不为每个页面新建云函数。接口名仅建议：`v2.getMyAssessment`、`v2.listAssessments`（HQ/本校按必要摘要）、`v2.getAssessmentEvidence`、`v2.reviewAssessment`（HQ）、`v2.listAssessmentRules`、`v2.updateAssessmentRules`（HQ 审批且版本化）、`v2.openCompetition`（仅月度失败事务或 HQ 已授权人工补救）、`v2.listElections/getElection`、`v2.submitElectionApplication/withdrawElectionApplication`、`v2.reviewCandidate`（HQ）、`v2.recordElectionDecision`（HQ）。实际投票若批准，再增 `v2.castElectionVote/getElectionTally`，**不可**复用普通内容投票接口。相关现有扩展点：`adminAction.readRole/scopeError`（`cloudfunctions/adminAction/index.js:124-161`）、`appendLog/alreadyDone`（`:190-213`）、`createAdminRole/deactivateAdminRole`（`:627-649`）。新动作必须用真实学校与永久 `userId`，区分旧角色和新角色。

月结建议独立的受信任调度入口（或复用同一管理云函数的**仅服务端可触发**内部路径），按校/任职分页结算，写 `host_assessments/host_terms/admin_logs` 并在必要时建竞争记录。调度失败重跑、逐条幂等、状态核验、失败告警与 HQ 手动补跑入口是最低要求；不能把定时任务时间表当唯一保障。通知在主事务成功后写 `users.message`（现行消息正文存储；`cloudfunctions/fbpl/index.js:164-193` 等），再更新 `user_notification_signals` 轻量信号，失败记录待补偿，不能回滚已确认任职结果；信号集合/权限的真实云端状态未核实。[核心契约 §5](CORE_ARCHITECTURE_CONTRACT.md)。考核结果、规则变更、候选资格、HQ 决议和授撤权均记 `admin_logs`，包含请求键、作用学校、actor、前后值和证据引用，避免把私密审核资料放进普通通知。

## 8. 异常与安全边界

| 场景 | 建议处理 |
| --- | --- |
| 定时任务重复/超时 | 唯一月份键 + term 版本 + 事务；重复仅回读既有结论；未提交则补跑。 |
| 统计不一致/数据被删除 | 保存来源、截止点与证据摘要；标 `pendingReview`；人工更正另建版本/日志，不默默改已通知结论。 |
| 互刷/机器票/重复投票 | 可信 `userId`、唯一约束、资格快照、异常聚类与人工复核；不靠前端按钮限制。 |
| 跨校/同人多角色 | 独立 `termId + schoolId + role`，按事件原始校归属；无 A 校权限外溢到 B 校。 |
| HQ 撤职或角色调整 | 每次结算/投票/最终决定重查 active grant 和 term 版本；撤职立即失效，任务不得重开授权。 |
| 学校暂停/筹备 | `preparing` 是可正常使用的学校状态（核心契约 §2），不得自动免考；真正暂停运营、低样本或政策变化走 HQ 配置/复核。 |
| 候选人退出/无合格人/HQ 长期未决定 | 标记退出与理由；原授权保持，HQ 待办/超时提醒；不自动赋予下一名或撤现任。 |
| 通知失败 | 决策与日志为准，记录失败并补发；不重复任免。 |

所有考核与投票资料按最小字段返回。普通用户只能看经批准的候选展示，不可读取投票人、手机号、派单私人联系/位置或管理证据原文。新 `host_*` 客户端不得直接写，服务端从可信微信上下文解析操作者；校级角色不可编辑规则、裁决本人考核或任命主持人。最终任免只由总部授权接口执行。[第 2 轮权限设计](BLACKMARKET_2_0_MODERATOR_ROLE_PERMISSION_DESIGN.md)；[第 3 轮 §6](BLACKMARKET_2_0_MODERATOR_WORKBENCH_APPOINTMENT_DESIGN.md)。

## 9. 待负责人确认的产品问题

1. **考核月份与首次不足月**：采用哪个运营时区；试任、部分月、学校真正停运或低样本月是免考、顺延还是按天折算？
2. **总部规则配置范围**：大/小主持人哪些指标进入硬性达标，哪些仅人工参考；阈值是否全平台统一或允许分校/学校阶段差异；删除/后续违规是否追溯改判？
3. **连续失败后的职位竞争 P1 边界**：P1 是否只开放申请、HQ 甄选及保留/更换决策，而完整投票/换届留 P2？此项需协调 `PROJECT.md:1505-1517` 与 H3 已确认的“开放竞争”。
4. **若实施投票**：选民以哪种学校资格界定、候选资格与展示范围、投票窗口、匿名/公开、改票/弃权、异常票复核和票数权重；初次招募是否完全不投票（推荐遵守 `PROJECT.md:788-799`，按表现产生大主持人）。
5. **总部决定留任后的状态**：直接恢复正常任职、继续观察或按新任期试任；无继任者时下一次考核如何衔接；HQ 长期未裁决时是否需要指定代理（不得默认为自动授权）。

## 10. 推荐的最小实现顺序与验收

1. 先完成第 3 轮的永久 `userId` 新角色授权、`host_terms`/申请、HQ 任免事务及审计；真实云端索引/规则和通知信号须独立核实。现有 `admin_roles` 旧角色不自动提升。
2. 建立版本化考核规则与月度结果，先取可核验 `ss/admin_logs` 指标和人工核准证据；避免过早复杂 KPI 或全量事件流。对正常、首次失败、观察期恢复、二次失败做状态与保权测试，重复跑同月结果必须一致。
3. 开通连续失败后的最小职位竞争记录、候选申请与 HQ 决议；首次新校仍先招募/观察，不用初始拉票选大主持人。验证无候选、候选退出、HQ 未决、撤职并发、A/B 校与多角色隔离。
4. 只有负责人确定票权和 P2 范围后，开发独立竞选投票与展示；票数永不直接改 `admin_roles`。上线前真云端测试唯一索引、事务并发、调度重跑、通知补偿、权限规则及双账号跨校场景。

**本轮结论**：当前技术底座可复用 `ss` 内容事实、`admin_logs` 管理动作、`admin_roles` 授权与旧通知机制，但缺任职期、可信月度考核结果与竞选流程。只凭现存 `ss` 当前互动数组无法完整重建历史月度真实互动；因此第一版应采用少量可信自动指标 + 可审计人工核准，按学校/角色/任职期幂等结算。所有集合、接口和索引均是设计建议，未经开发与云端验证。
