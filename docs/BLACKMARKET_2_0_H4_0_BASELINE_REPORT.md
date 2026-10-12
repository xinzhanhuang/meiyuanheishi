# 黑市 2.0 H4-0 只读基线报告

核查日期：2026-10-08。范围遵循 [H4 任务 H4-0](BLACKMARKET_2_0_H4_DEVELOPMENT_TASKS.md)：仅阅读工作区、配置及可用云端元数据，并运行本地模拟测试。**未改业务代码、数据库、云函数或权限；未部署、未提交；未运行线上写入测试。**“源码确认”仅代表当前工作区，不代表已部署云端。

## 1. 已确认的本地事实

| 项目 | 核查结果与证据 |
|---|---|
| Git | 当前分支 `migration/2.0-foundation`；HEAD `ca7f758 architecture-batch10: project pinned list fields`。此前依次为 `3c87187`（评论/投票学校）、`a3722f3`（分享冷启动）、`c061dca`（混合校角色）、`d8c2e72`（发布补建）、`cdc4126`（草稿提取）。检查时工作区有 H1～H4 设计/盘点文档等大量**未跟踪文件**；业务代码无已跟踪改动。本报告亦为新增未跟踪文件。不能把未跟踪文档当作 Git 基线的一部分。 |
| 小程序环境 | [app.js:13](../miniprogram/app.js) 按 [cloud-env.js:1](../miniprogram/config/cloud-env.js) 的 AppID 映射初始化云环境；[project.config.json](../project.config.json) 指向 `miniprogram/` 和 `cloudfunctions/`，当前 AppID 为 `wx46b1315e54c4e3b6`，本地映射到 `cloudbase-5gz26l7717d976f6`。这证明本地配置，**不证明实际运行账号或云端版本**。 |
| 云函数本地代码 | `adminAction` 使用 `cloud.DYNAMIC_CURRENT_ENV`；[角色读取:124–142](../cloudfunctions/adminAction/index.js) 从可信 OpenID 找 `users`，优先 `system.system01.glids`，否则按 `admin_roles.userId=users._id` 查询；[逐校授权:109–155](../cloudfunctions/adminAction/index.js) 保留混合校角色，并按目标校选有效角色。源码已含 `c061dca` 修复，云端部署**未核实**。 |
| 数据集合 | 源码引用约 20 个集合，见下表。**仅确认代码引用及字段使用，不能确认线上集合存在、文档量或真实数据值。**仓库未找到数据库安全规则或索引导出文件。[Batch G 清单](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md)须作为待云端复核的线索。 |
| 本地测试 | `tests/` 下 11 个 `*.test.js` 文件，采用 Node 内置 `node:test` 和云 SDK 模拟。[跨校角色测试](../tests/admin-mixed-school-roles.test.js)覆盖单校、混合校和旧 `glids`。执行 `node --test tests/*.test.js`：11 个测试文件均通过、0 失败；单独执行跨校角色文件：4 个子测试通过。仅为本地模拟，不等于真机、云端规则或部署验收。Node 为 v16.18.1。 |
| 部署工具 | 本机有 CloudBase CLI 2.1.11 和微信项目配置；仓库未见统一部署脚本或云函数部署版本清单。只读执行 `tcb env list` 返回“无有效身份信息”，因此本次**无法读取云端元数据**，未登录、未部署。[Batch G 部署分析](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md) |

### 源码可证实的集合契约；线上状态均未核实

| 集合 | 核心字段或关系 | 本地主要入口 |
|---|---|---|
| `users` | `_id` 旧文档标识、`_openid` 微信映射、永久 `userId`、`homeSchoolId` 与旧 `schoolId`、个人文章/消息数组 | [login](../cloudfunctions/login/index.js)、[adminAction](../cloudfunctions/adminAction/index.js) |
| `ss` | 普通帖与派单共用；顶层 `schoolId`、旧镜像 `ss_xx.schoolId`、作者 `ss_xx.lzid`、评论/互动/派单状态 | [publishPost](../cloudfunctions/publishPost/index.js)、[getPublicContent](../cloudfunctions/getPublicContent/index.js)、互动函数 |
| `tianmeizhoubian` | 周边内容、分类/附件/联系与位置字段 | [getPublicContent](../cloudfunctions/getPublicContent/index.js)、[fbzbpj](../cloudfunctions/fbzbpj/index.js) |
| `schools`, `system`, `lunbotu3` | 学校目录 `active/preparing`、系统配置及旧 `glids`、轮播/广告 | [school-service](../miniprogram/services/school-service.js)、[adminAction](../cloudfunctions/adminAction/index.js)、[home-service](../miniprogram/services/home-service.js) |
| `admin_roles`, `admin_logs`, `user_restrictions`, `moderation_requests`, `appeals` | 旧角色的 `userId=users._id`、审计 `actorId`、限制 `scopeSchoolId/type/expiresAt`、申请与申诉 | [adminAction](../cloudfunctions/adminAction/index.js) |
| `user_notification_signals`, `VoteOption`, `VoteRecord` | 信号文档键为永久 `userId`；投票记录仍有旧 OpenID 关联 | [message-service:67](../miniprogram/services/message-service.js)、[VoteOption](../cloudfunctions/VoteOption/index.js) |
| `searchLogs`, `search_keywords`, `work_queue`, `fetch_states`, `ssss`, `tj` | 搜索统计、旧抓取/AI 新闻/留言兼容路径 | [login](../cloudfunctions/login/index.js)、`getSearchSuggestions/aggregateSearchKeywords/getnewlines/AiNews` 及旧动态集合路径；详见 [Batch G §2](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md) |

**索引：**仓库没有线上索引清单。此前用户报告 `users.userId` 唯一索引曾建立并验证；**本次当前环境索引状态未核实**。其余任何候选索引均不能写成“已建”。**权限规则：**仓库没有当前线上集合权限导出；`users/ss/tianmeizhoubian/user_notification_signals` 的跨账号读写规则均未核实。

## 2. 本地与云端差异

| 核对项 | 本地已确认 | 云端 |
|---|---|---|
| `adminAction` 混合校角色修复 | `c061dca` 已在源码，[roleForSchool](../cloudfunctions/adminAction/index.js) 按目标校取角色 | **未核实**：是否部署、何时部署、运行时和依赖版本 |
| `getPublicContent` 置顶字段投影 | `ca7f758` 已在源码；本地快照测试存在 | **未核实**：是否部署及真实查询/返回性能 |
| `login`、实时通知信号 | 源码有 `users.userId` 和信号 `watch()`，[message-service:67](../miniprogram/services/message-service.js) | **未核实**：函数版本、集合实际存在、本人只读/客户端禁写规则及真机实时表现 |
| 角色、限制与审计数据 | 本地仅有字段契约和模拟数据 | **未核实**：`system.glids` 实值、旧角色数量、有效冻结/申诉记录、线上索引与规则 |
| 定时触发/测试环境 | 部分函数本地 `config.json` 有触发配置线索；AppID 映射两环境 | **未核实**：触发器是否启用、测试/正式数据是否隔离、备份及可用回滚包 |

因 CLI 无有效身份信息，**无法判断本地与云端是否真的存在版本差异**；上表“差异”仅列本地已知与云端未知，不能解释成已发生部署落后。

## 3. 旧功能继承清单与依赖

| 旧功能 | 当前主要链路 | H4 回归重点 |
|---|---|---|
| 登录、注册、学校绑定/切换 | [app.js](../miniprogram/app.js) → `user-service`/学校 Service → `login` → `users/schools` | 老测试用户补 `userId`、A/B/preparing 校、分享跨校但不改 `homeSchoolId` |
| 首页/板块/搜索/热门/周边 | [home-service](../miniprogram/services/home-service.js)、[post-list-service](../miniprogram/services/post-list-service.js) 等 → 客户端数据库/现有读取 API → `ss/tianmeizhoubian/system/lunbotu3` | 分页、排序、校缓存、置顶、公开字段与旧直读权限；不得凭本地测试判断速度 |
| 发帖、草稿、编辑、删除 | 页面 → [post-service](../miniprogram/services/post-service.js) → `publishPost/delete` → `ss/tianmeizhoubian/users.wenzhang` | 图/GIF、投票、草稿键、内容学校锁定、文章记录、旧作者 ID |
| 派单两态与联系方式 | 派单页/Service → `ss`、`ordernotice/delete` 与详情读取 | 接单/取消/重开、作者和当前接单人权限；普通访客不能误取受限字段 |
| 评论、回复、点赞、收藏、投票、举报 | 页面/互动 Service → `fbpl/fbzbpj/dianzan/VoteOption/jubao` 等 → `ss`、旧参与者数组/投票记录/通知 | 跨校分享后按**内容学校**写入；旧 ID 数组兼容、重复提交和失败恢复 |
| 消息、角标、实时卡片 | [message-service](../miniprogram/services/message-service.js) `watch()` → `login.getUserUpdates`；通知写函数更新用户消息/信号 | 前后台恢复、双账号隔离、通知失败补偿；不开放完整 `users` 读取 |
| 旧管理 | [admin-service](../miniprogram/services/admin-service.js) → [adminAction](../cloudfunctions/adminAction/index.js) → `system/admin_roles/admin_logs/user_restrictions/appeals`；管理页面 `Bgd_control/checkuser/audit-list/admin-governance` | HQ/单校/混合校允许和拒绝、旧 `glids`、日志、旧冻结/申诉；新主持人不自动继承旧角色 |

这些是**源码入口及拟继承范围**，不是本次真机功能通过声明。

## 4. 权限、冻结与数据兼容风险

1. **已确认源码冲突：旧学校管理员能发起全局冻结。** [权限表:9–19](../cloudfunctions/adminAction/index.js) 给 `school_admin` `emergencyFreeze`；[执行:462–496](../cloudfunctions/adminAction/index.js) 用证据帖校验权限，却写 `scopeSchoolId='*'`、`expiresAt=now+24h`。按源码结果，该限制是跨校全局的，不符合 H3 已确认的“最长 24 小时仅本校、只禁社区互动”。云端是否部署或有实际冻结记录**未核实**。
2. **已确认源码覆盖不一：**`publishPost/fbpl` 检查学校范围；`fbzbpj/dianzan/VoteOption/ordernotice/delete/jubao` 等只识别 `*` 或无学校的全局冻结，[各函数 `user_restrictions` 查询](../cloudfunctions/ordernotice/index.js)。新本校冻结尚不能直接启用；H4-5～8 必须形成完整写入口及申诉闸门。收藏、马住等不同 action 的完整清单仍须在对应批次逐一核实。
3. **已确认身份兼容风险：**[adminAction:124–142,476](../cloudfunctions/adminAction/index.js) 的旧 `admin_roles.userId/user_restrictions.userId` 为 `users._id`；新 H3 授权拟用永久 `users.userId`。若混写，会造成误授权或限制失效。旧 `system.glids` 可直接赋全局 `super_admin`，真实名单**未核实**。
4. **逐校授权仅可证明本地源码和模拟测试：**[roleForSchool:109–155](../cloudfunctions/adminAction/index.js) 已避免把 A 校高级角色直接扩到 B 校，且本地测试覆盖；云端版本、真实授权记录及 `preparing` 校仍**未核实**。
5. **数据库读取规则未知：**客户端仍有公开内容直读、学校目录直读及通知信号 `watch()`。如果云端允许读完整 `users` 或派单受限字段，云函数白名单不能阻止绕过；若收紧过度，则旧列表、周边或通知可能退化。先核实规则，不擅自改权限。[Batch G §2,7](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md)
6. **审计与申诉现状不等于 H3 目标：**旧 [processAppeal:546–565](../cloudfunctions/adminAction/index.js) 仅 `super_admin` 可处理，未实现本校大主持人处理、执行人回避与处罚自动通知的 H3 完整闭环；现有日志用旧 `actorId`。旧行为继续兼容，不能误写成新规则已上线。

## 5. H4-1 开发前必须解决/取得的事实

1. 获得**只读**云端访问或由负责人导出：实际环境 ID/版本、`adminAction/login/getPublicContent` 等函数代码版本/运行时、`system.glids` 脱敏核对、`admin_roles` 脱敏样本及角色范围、集合与索引/权限规则。CLI 当前未登录；不通过猜测补齐。
2. 核对两账号 A/B 与 HQ/旧校管在实际环境的**只读权限和管理上下文**；任何会写线上数据的授权/冻结测试移至隔离环境或后续获批批次。确认 `admin_roles.userId` 样本确为 `users._id`，并记录旧 `system.glids` 的迁移/保留边界。
3. 保存当前云函数包、数据库规则/索引快照和可用回滚点；明确测试环境与正式环境是否隔离。没有这些证据时，H4-1 可做本地实现规划，但不能宣称具备安全部署验收条件。
4. 冻结链路的逐 action 写入口表与申诉例外应在 H4-5～8 实施前完成；它**不要求**在 H4-1 身份授权底座中顺带改所有用户云函数。

## 6. H4-0 验收结论

**本地代码、Git、配置与模拟测试基线已建立；完整 H4-0 验收未达到。** H4-0 明确要求的云端版本、真实集合/索引/权限、双账号真机允许/拒绝、实时通知以及可回退云端包，本次因无有效云端身份和无线上配置导出而全部标记**未核实**。不据此进入 H4-1。待只读云端事实与隔离环境回归补齐后，再更新本报告的验收状态。
