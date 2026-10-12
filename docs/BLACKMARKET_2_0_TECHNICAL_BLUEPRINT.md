# 黑市 2.0 二开技术实施矩阵（Batch H1 草案）

> **2026-10-08 执行口径：**本轮最终开发指令已取消“旧业务关联数据迁移和长期 `_id` 兼容层”要求。新普通帖、派单、互动和管理授权关联永久 `userId`；`users._id` 仅定位文档。下文旧兼容矩阵仍是 H1 时点盘点，不代表当前新增写入规则。周边暂缓开发；当前实现边界见 [第一阶段报告](BLACKMARKET_2_0_PHASE1_COMPLETION_REPORT.md)。

本文件是**设计位置与兼容约束**，不批准实现。以 [PROJECT](../PROJECT.md)、[核心架构契约](CORE_ARCHITECTURE_CONTRACT.md)、[数据字典](ARCHITECTURE_DATA_DICTIONARY.md)、[二开指南](SECONDARY_DEVELOPMENT_GUIDE.md) 及 [A](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md)～[G](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md) 为依据；具体产品选择在 [决策清单](BLACKMARKET_2_0_PRODUCT_DECISIONS.md) 通过前均为建议。没有真实云端索引、权限、性能或部署证据时，不能把本地图纸当成线上现状。

## 1. 不可破坏的数据与调用契约

1. **身份**：`users.userId` 是永久新业务 ID；`users._id` 是文档 ID；`_openid` 只做微信认证映射。`admin_roles.userId`、`user_restrictions.userId` 等当前实际存旧 `users._id`，`ss.ss_xx.lzid` 也是旧作者 ID。新角色/互动字段必须显式说明 ID 类型并兼容旧记录，不能在旧字段无标记混写。[契约§1](CORE_ARCHITECTURE_CONTRACT.md)、[G§4](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md)
2. **学校**：`homeSchoolId` 属用户身份，`currentSchoolId` 属会话，顶层 `ss.schoolId`/周边 `schoolId` 属内容和治理；`users.schoolId`、`ss_xx.schoolId` 是旧镜像。外部分享可设浏览学校，内部跳转只按内容学校读，均不改身份学校。缺学校不猜 `tjarts`。[契约§2](CORE_ARCHITECTURE_CONTRACT.md)
3. **内容与互动**：普通帖和派单共用一份 `ss` 文档；大学圈未来仅增加分发作用域，原 `_id`、`schoolId`、评论、点赞、收藏、投票、通知关联不复制。保留 `ss_xx.huifunr/Mazhu/dianzanid/orderdetail` 旧数据读法，迁移只按功能单批审批。[契约§3](CORE_ARCHITECTURE_CONTRACT.md)、[E§4](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md)
4. **权限**：Page 只决定展示/入口；Service 统一缓存与调用；云函数通过可信微信上下文定位操作者、服务端记录决定内容学校与角色、对受限字段作投影。公开直读可在真实集合规则允许时保留，但不通过客户端 `.field()` 充当保密措施。[契约§4-5](CORE_ARCHITECTURE_CONTRACT.md)、[G§5](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md)
5. **性能和通知**：一页内容一次读取、点赞收藏批量状态、学校维度缓存、保持分页/旧 UI；保留 `user_notification_signals` watch + `login.getUserUpdates` + 前台补偿。任何优化先采真实冷/热数据，不预设云函数或直读必然更快。[契约§5](CORE_ARCHITECTURE_CONTRACT.md)、[C§4](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md)

## 2. 按功能域的技术实施矩阵

“新增模块/数据”均为**候选**，需先确认产品规则、真实云端记录和数据契约；没有必要时不新增集合/云函数。

| 功能域 | 现有复用代码 | 最小调整/可能新增位置 | 数据影响、身份/权限及旧版兼容 | 关键验收 |
|---|---|---|---|---|
| 账号、注册和主页 | `app`, `user-service`, `login`, `getphone`, `pages/my/set`, `pages/my/wd`; `users` | 恢复/换号需可信绑定 API 与申请页；资料最小补齐；公开主页字段白名单 | 不换永久 `userId`；旧 `_id/_openid` 映射保留；手机号仅受信流程处理。是否增映射/审核集合待绑定方式确定 | 同微信/换机/旧号失效/账号冲突；资料最小暴露、旧发布记录 [A§2,8](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md) |
| 多校目录、切校、分享 | `school-service`, `school-context-service`, `school-selector-service`, `plate2-lifecycle`, `login/getPublicContent/publishPost`; `schools` | 校记录规范键及配置读取最小统一；身份换校审批另做；新增校流程需 HQ 授权 | `home/current/content.schoolId` 分离，保留学校名兼容但新关联用稳定 ID；`preparing` 可正常进入 | A/B/preparing 首次选、切、外/内部跨校、冷启动、内容/权限不串校 [A§3,8](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md) |
| 发布与草稿 | `pages/post`, `post-service`, `post-draft-service`, `publishPost`, `checkStr/checkImg`; `ss/users/VoteOption` | `publishPost` 用输入白名单/服务端内部状态；明确同步审核；失败重试保持幂等；不拆 `ss` | 新帖顶层校、服务端作者、旧 `ss_xx` 镜像、`users.wenzhang`；新用户 ID 不替换旧 `lzid` | 恶意嵌套字段拒绝，普通帖/派单/图/GIF/投票/草稿/跨校发布均正常 [B§2,7](DEEP_DIVE_B_CONTENT_LIFECYCLE.md) |
| 帖子列表/详情/编辑/删除 | `index/plate1/plate2`, `content-list-service`, `post-list-service`, `post-service`, `getPublicContent`, `delete`; `ss` | 编辑锁原校、作者删除语义经产品确认；公开读取方式在权限+性能实测后选择 | 旧文档缺新字段显式降级；作者以服务端身份，详情受限字段只给授权者；`users.wenzhang` 保留 | 分页、排序、图片、评论预览、旧内容、作者/访客/跨校与删除记录 [B§2](DEEP_DIVE_B_CONTENT_LIFECYCLE.md)、[E§2](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md) |
| 派单两态与联系 | `post-service`, `ordernotice`, `delete.toggleOrder`, `getPublicContent`; `ss.orderdetail` | 服务端判真实派单/单一接单人、作者重开状态及可信联系字段；状态历史若产品要求另设计 | 旧 `takeorder/takeorderid` 保留；作者/当前接单人可见履约私密字段；重开旧接单人失权 | 伪 `postType/liuyan/userId` 拒绝、双人竞单、重开、联系人权限和旧派单 [B§3,7](DEEP_DIVE_B_CONTENT_LIFECYCLE.md) |
| 评论/回复/点赞收藏/投票 | `comment-service`, `vote-service`, `fbpl/fbzbpj/dianzan/VoteOption`; `ss/tianmeizhoubian/VoteRecord/users` | 父评论/接收者与资料从服务端树/用户来；旧票入口去重策略；未来唯一性逐项转永久 `userId` | 保留 `huifunr/Mazhu/dianzanid`、旧票 OpenID；新唯一参与者按 `userId`，`identityId` 不可多次互动 | 正常、跨校、陈旧父评论、重复点击/并发、失败回滚、通知信号 [C§2,5](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| 消息/通知 | `message-service`, `login.getUserUpdates`, 通知函数助手；`users.message/dzmessage/user_notification_signals` | 管理动作事件矩阵；服务号未来增加可信绑定+渠道投递，避免页面分别发通知 | 信号只关联本人永久 `userId`，站内旧消息结构保留；学校从目标内容取；外部渠道不能直接复用小程序 OpenID | 双账号实时/角标/卡片/已读/前台补偿/失败补偿，其他用户信号不可读写 [C§4-5](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| 搜索、板块、热门、置顶 | `plate1/plate4/zuiretiezi/index`, `post-list-service`, `getPublicContent/getSearchSuggestions/getTagPostCount`; `ss/searchLogs` | 搜索学校归属修正；按产品对象分类扩展；人工置顶另立运营语义，旧浏览数前五清楚命名 | 搜索/板块新记录带校；旧 `choosetitle` 可读；公开列表/索引据实测决定 | 本校结果、跨校隔离、重复分页、时间倒序、热词归属、旧热门不抢主 Feed [E§2,5](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md) |
| 大学圈（V1 预留） | `ss.schoolId`, `publishPost/getPublicContent`, 现有互动和通知 | 未来单份原帖加分发标志或关系（择一），新增 scope/入口 Page 与服务端资格判定 | 原校不变、同一内容 ID/互动；旧无标志默认本校；学校管理员只治原校、HQ 全局 | 同帖两流无复制、隐藏立即双流失效、来源校展示、派单资格经产品确认 [E§4](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md) |
| HQ/校园/主持人治理 | `admin-service`, `adminAction`, 管理页；`admin_roles/admin_logs/user_restrictions/appeals` | 新授权按 `role+schoolId+permission` 服务端校验；小主持人全校板块轻治理，重点板块只分工；HQ 最终任免，校内紧急冻结和申诉；两类主持人月度自动考核与最小竞选 | 旧 `admin_roles.userId=users._id` 显式适配，新授权用永久 `userId`；旧 `glids` 不自动映射；HQ 全局处罚、校园仅本校；考核失标保权直到 HQ 决定 | A/B 校允许与拒绝、旧全局冻结收口、各社区写入口阻断、申诉回避、自动续任/观察/竞选幂等、日志可追溯 [H3 设计](BLACKMARKET_2_0_ADMIN_DESIGN.md) |
| 举报、AI、样本 | `jubao/jubaoplus`, `adminAction`, `checkStr/checkImg`; `ss/admin_logs/moderation_requests` | 必要同步安全检服务端守卫；未来异步 AI 任务、结构化结果、人审待办、样本库候选 | AI 不自动永久封禁；以 `contentId+schoolId+version` 去重；原校治理/HQ 复核，申诉留证 | 绕过客户端审核拒绝、高风险待办、重试无重复、误判申诉、人工审计 [D§3,5](DEEP_DIVE_D_ADMIN_MODERATION.md) |
| 公告/广告/轮播/群/学校开放 | `config-service`, `home-service`, `school-service`, `login.getClientConfig`; `system/lunbotu3/schools` | 校级配置和 HQ 管理动作；群/申请、开校清单；广告对象仅在批准时设计 | 按 `schoolId` 作用域，新校缺素材明确降级；旧 `schooltype`/天美素材继续可读；HQ 内容校园不可改 | 新校/筹备校无串配置、过期广告不显示、开校权限与日志、旧轮播正常 [F§2-6](DEEP_DIVE_F_OPERATIONS_AND_CONFIG.md) |
| 周边旧功能 | `tools/plate-zhoubian/post-zhoubian`, `getPublicContent/publishPost`; `tianmeizhoubian/lunbotu3` | 固定天美查询与文案按学校配置；附件权限核验 | 商家主动公开联系与派单私密联系分开；保留旧周边字段/内容 | A/B 周边列表/详情/编辑、公开联系、附件双账号测试 [F§2,7](DEEP_DIVE_F_OPERATIONS_AND_CONFIG.md) |

## 3. 新字段/集合的门槛

只有在功能批次批准后，才根据表中的对象补字段或集合。每个候选必须提交：字段类型/默认/空值/旧数据缺字段行为、读写者、校范围、鉴权、索引证据、清理/回滚策略。已知候选包括账号绑定/换校申请、角色任期/板块范围、运营配置/筹备申请、大学圈分发字段、异步 AI 任务/样本、通知跨端事件和 KPI 原始事件；这些均**未在当前库确认存在，也未获建表批准**。不得因为未来可能需要而先建通用平台。[A§8](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md)、[D§4-5](DEEP_DIVE_D_ADMIN_MODERATION.md)、[G§8](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md)。

## 4. 每批实现的审查门槛

对每条改动固定核对 Page → Service → 云函数/安全直读 → 集合 → 通知/管理；发布写入、列表投影、详情投影、编辑回填、旧缺字段、学校/身份/权限、缓存失效、索引和测试。最小独立提交且可回退；真实云端未验证项单列。线上权限规则和索引必须从控制台取证，不由 `.field()`、Git 提交或本地测试推断。[二开指南](SECONDARY_DEVELOPMENT_GUIDE.md)、[G§7-9](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md)。
