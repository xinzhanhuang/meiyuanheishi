# 黑市 2.0 功能矩阵（Batch H1 草案）

口径：以用户实际场景计 **45 项**；“已实现”只表示当前源码有完整可追踪的旧功能链路，**不表示线上/真机验收通过**；“部分实现”表示现有能力可复用但未达到 `PROJECT.md` 2.0 目标；“未实现”表示未找到目标功能链；“待核实”表示源码不足以判断线上功能。旧版功能存在不自动成为 2.0 已批准范围。依据：[全项目盘点](FULL_PROJECT_INVENTORY.md)、[A](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md)～[G](DEEP_DIVE_G_INFRASTRUCTURE_AND_DEPLOYMENT.md)、[产品基线](../PROJECT.md)。下表每行的“位置”同时给出代码入口和主集合；功能模块的细项调用链见相应 Batch 文档。

| # | 用户场景/功能 | 状态；二开方式 | 位置：Page → Service → 云函数/集合 | 依赖；负责人决策；主要验收 |
|---|---|---|---|---|
| U1 | 静默登录、首次获得永久账号 | 已实现；直接复用并核云端 | `app.js` → `user-service` → `login`/`users` | `users.userId` 唯一索引待复核；无需新增注册 UI；首次、重复、冲突登录同 ID [A§2](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md) |
| U2 | 补全昵称、头像、手机号、学校、专业 | 部分实现；扩展 | `pages/my/set` → `user-service`/`getphone`,`login` → `users` | 定首次评论/发帖门槛及各校专业；注册后资料保持 [A§2](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md) |
| U3 | 换手机号、找回、注销 | 未实现；新增 | 未来账号页/`user-service`/可信账号 API；`users` | 需定证明/旧号不可用/注销再建号；`userId` 保持不变 [A§9](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md) |
| U4 | 我的/公开主页与个人发布记录 | 部分实现；扩展 | `pages/my/wd`,`checkuser` → `user-service`,`post-service` → `login/getPublicContent`；`users.wenzhang` | 公开字段及马甲主页待定；旧记录正常，最近 50 条不误作累计总数 [盘点#14,21](FULL_PROJECT_INVENTORY.md) |
| S1 | 首次选择学校、目录查询 | 已实现；直接复用并核云端 | `school-selector` → `school-selector-service`,`school-service` → `schools` | `active/preparing` 均可选；无学校不默认天美 [A§3](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md) |
| S2 | 主动切换浏览学校/最近浏览 | 已实现；直接复用 | `school-selector` → `school-context-service`；本地 `currentSchoolId` | 不改 `homeSchoolId`；A/B 列表缓存隔离 [A§3](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md) |
| S3 | 跨校分享/消息/收藏进入内容 | 部分实现；验证及小修 | `plate2`/分享路由 → `plate2-lifecycle`,`post-service` → `getPublicContent`；`ss` | 外部分享可切浏览校，内部跳转不切；冷启动、返回路径真机待验 [A§3](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md) |
| S4 | 更换身份学校 | 未实现；新增 | 未来申请页/可信审批 API；`users.homeSchoolId` | 已有注册校不可随意改；证明/审批规则待定 [A§9](DEEP_DIVE_A_IDENTITY_AND_SCHOOLS.md) |
| S5 | 筹备学校浏览、注册、发布、评论 | 部分实现；扩展 | `school-selector`, `login`,`publishPost`,`getPublicContent`,`fbpl`；`schools/ss` | 基础读写可用，筹备群/申请入口未做；A/B/preparing 回归 [F§5](DEEP_DIVE_F_OPERATIONS_AND_CONFIG.md) |
| S6 | 新建学校、审批开校 | 未实现；新增 | 未来校园管理页/服务端授权动作；`schools` | 总部角色、开校清单待定；审计、状态切换、无默认校 [F§5](DEEP_DIVE_F_OPERATIONS_AND_CONFIG.md) |
| P1 | 发布普通帖子/跨校发布 | 已实现；修复边界 | `pages/post` → `post-service` → `publishPost`；`ss`,`users` | 服务端字段白名单 P0；`schoolId`=目标校；发布/旧内容回归 [B§2](DEEP_DIVE_B_CONTENT_LIFECYCLE.md) |
| P2 | 草稿、图片/GIF、发布前安全检查 | 部分实现；扩展 | `pages/post` → `post-service`,`post-draft-service` → `checkStr/checkImg`,`publishPost`；本地/云存储 | 草稿可复用；服务端审核底线待定；上传失败可恢复 [盘点#13,15,24](FULL_PROJECT_INVENTORY.md) |
| P3 | 帖子编辑、作者删除、我的发布 | 部分实现；修复/扩展 | `plate2`,`my/wd` → `post-service` → `delete/getPublicContent`；`ss/users.wenzhang` | 物理/软删规则待定；编辑不能改校；摘要同步 [B§2](DEEP_DIVE_B_CONTENT_LIFECYCLE.md) |
| P4 | 帖子首页/板块/详情/分享 | 已实现；复用并回归 | `index`,`plate1`,`plate2` → `content-list-service`,`post-service` → `getPublicContent`；`ss` | 分页、排序、图片、评论预览、跨校参数 [E§2](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md) |
| P5 | 匿名发帖 | 部分实现；扩展 | `pages/post`,`plate2` → `post-service`/`publishPost`；`ss_xx.niming` | 匿名与未来马甲展示、管理追溯需分别定义 [B§2](DEEP_DIVE_B_CONTENT_LIFECYCLE.md) |
| P6 | 主身份与最多两个马甲 | 未实现；新增 | 未来身份选择 Service/API；`users`/待设计身份记录 | V1 目标；派单只能主身份，互动唯一性按 `userId` [PROJECT§4](../PROJECT.md) |
| D1 | 发布派单、查看公开卡片 | 已实现；修复边界 | `pages/post`,`index`,`plate2` → `post-service`,`content-list-service` → `publishPost/getPublicContent`；`ss.orderdetail` | 共 `ss`；公开/受限字段按目标区分 [B§3](DEEP_DIVE_B_CONTENT_LIFECYCLE.md) |
| D2 | 接单、查看授权联系信息 | 部分实现；修复 | `plate2` → `post-service` → `ordernotice/getPublicContent`；`ss/users` | P0 校验真实派单/可信接单者；作者/当前接单人可见，访客拒绝 [B§3](DEEP_DIVE_B_CONTENT_LIFECYCLE.md) |
| D3 | 重新开放派单/旧接单人失权 | 部分实现；修复与实测 | `plate2` → `post-service` → `delete/getPublicContent`；`ss.orderdetail` | “结束/恢复”语义待定；重新请求立即失权 [B§3](DEEP_DIVE_B_CONTENT_LIFECYCLE.md) |
| D4 | 派单完成/取消/评价 | 未实现；暂缓 | 当前 `toggleOrder` 仅布尔状态；`ss` | `PROJECT.md` V1 不做完成评价，不把旧“结束”误写成完成 [B§3](DEEP_DIVE_B_CONTENT_LIFECYCLE.md) |
| I1 | 评论、回复、周边评价与 @ | 部分实现；修复/扩展 | `plate2`,`plate-zhoubian` → `comment-service` → `fbpl/fbzbpj`；`ss/tianmeizhoubian/users` | P0 父评论/身份来源；正常评论、跨校回复、通知 [C§2](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| I2 | 点赞与取消 | 已实现；扩展 | `plate2`/卡片 → `post-service`/`comment-service` → `dianzan`；`ss/users` | 旧数组兼容、未来按 `userId` 唯一；乐观回滚 [C§2](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| I3 | 收藏/马住与取消 | 已实现；扩展 | `plate2`,`my` → `post-service` → `dianzan`；`ss.ss_xx.Mazhu/users` | `Mazhu` 非马甲；评论通知接收者不丢 [C§2](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| I4 | 投票与记录 | 部分实现；修复/扩展 | `plate2` → `vote-service` → `VoteOption`；`VoteOption/VoteRecord/ss` | legacyVote 重复风险；旧 OpenID 记录兼容、同人只投一次 [C§2](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| I5 | 举报并获处理结果 | 部分实现；扩展 | `plate2` → `post-service` → `jubao/jubaoplus/adminAction`；`ss/users/admin_logs` | 处理通知、校内/总部边界待定；重复举报与跨校拒绝 [C§2](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| N1 | 评论/点赞/接单实时通知、卡片、角标 | 部分实现；验证 | `app`,`message-service` → `login.getUserUpdates` + `user_notification_signals` watch；`users.message/dzmessage` | 本人只读信号规则与双账号真机待核；前台同步、失败补偿 [C§4](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| N2 | 消息列表、已读及分类中心 | 部分实现；扩展 | 消息页 → `message-service`,`user-service` → `login`；`users.message/dzmessage` | 删除即已读/保留历史待定；旧通知不丢 [C§4](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| N3 | 服务号通知 | 未实现；暂缓/预留 | 未来事件投递与可信账号绑定；当前 `login/message-service` 可复用触发点 | 仅底层预留已获产品基线；首批事件/同意/频率待定 [PROJECT§30](../PROJECT.md)、[C§5](DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md) |
| B1 | 浏览板块与标签 | 部分实现；扩展 | `plate1`,`plate4` → `post-list-service` → `getPublicContent/getTagPostCount`；`ss.ss_xx.choosetitle` | 旧板块可复用；正式校级/总部配置和标签语义待定 [E§2](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md) |
| B2 | 申请/创建/管理板块标签 | 未实现；新增 | 未来校园管理页/授权 API；配置待设计 | HQ/大/小主持人动作表待定；A 校不得改 B 校 [F§4](DEEP_DIVE_F_OPERATIONS_AND_CONFIG.md) |
| F1 | 本校首页信息流/帖子派单切换 | 已实现；扩展 | `index` → `home-service`,`content-list-service` → `getPublicContent`；`ss/lunbotu3` | 旧体验复用；2.0 目标时间倒序；冷/热首屏实测 [E§2](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md) |
| F2 | 搜索、建议词和热词 | 部分实现；扩展 | `plate4` → `post-list-service`,`home-service` → `getPublicContent/getSearchSuggestions/login`；`ss/searchLogs` | 搜索对象/跨校范围待定；浏览校日志归属需修 [E§5](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md) |
| F3 | 热门旧页与人工置顶 | 部分实现；暂缓/扩展 | `zuiretiezi`,`index` → `content-list-service` → `getPublicContent`；`ss` | 旧浏览数前五并非人工置顶；V1 不做推荐主 Feed [E§5](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md) |
| F4 | 大学圈跨校信息流 | 未实现；暂缓 | 未来 Feed Page/Service + `publishPost/getPublicContent`；仍用同一 `ss` 文档 | V1 仅预留；普通帖/派单资格待定；原校治理与互动共用 [E§4](DEEP_DIVE_E_CONTENT_DISTRIBUTION.md) |
| F5 | 周边/商家信息浏览与发布 | 已实现（旧功能）；待核实范围 | `tools`,`plate-zhoubian`,`post-zhoubian` → `post-service` → `getPublicContent/publishPost`；`tianmeizhoubian` | 是否纳入核心 2.0、公开联系与附件权限待定 [盘点#10](FULL_PROJECT_INVENTORY.md) |
| M1 | 总部管理员治理/授权/审计 | 部分实现；扩展 | 管理页 → `admin-service` → `adminAction`；`admin_roles/admin_logs/system` | 混合角色本地已修待部署；旧 glids 路径核查 [D§2](DEEP_DIVE_D_ADMIN_MODERATION.md) |
| M2 | 学校主理人管本校内容/团队/配置 | 未实现；新增于旧管理基础 | 未来校园管理页 → `admin-service`/`adminAction`；`admin_roles/ss/schools` | 新角色身份契约、学校作用域、任期；不能把旧 school_admin 直接等同 [D§4](DEEP_DIVE_D_ADMIN_MODERATION.md) |
| M3 | 小主持人参与本校全部板块轻治理 | 未实现；新增 | 未来校园管理页/`adminAction`；授权记录、`ss` | 重点板块仅分工，不形成硬权限边界；不能直接冻结/封禁 [H3 权限矩阵](BLACKMARKET_2_0_ADMIN_PERMISSION_MATRIX.md) |
| M4 | 主持人申请、总部任免、月度任期和最小竞选 | 未实现；新增 | 未来申请/审核页与授权 API；申请/任期/考核/竞选记录待设计 | HQ 最终任免；达标自动续任本人，首次失标观察，连续两月失标保权并开放竞选；复杂投票后置 [H3 设计](BLACKMARKET_2_0_ADMIN_DESIGN.md) |
| M5 | 两类主持人月度自动考核与运营数据 | 未实现；新增 | 未来校园管理页/可信贡献事实与考核任务；`admin_logs/ss` 可作部分来源 | 指标按角色分别可配置，不预设固定阈值，不把点击量直接当绩效；结算幂等、全程留痕 [H3 设计](BLACKMARKET_2_0_ADMIN_DESIGN.md) |
| G1 | 举报审核、隐藏/处罚/申诉 | 部分实现；扩展 | `admin-governance`,`audit-list`,`my/appeal` → `admin-service` → `adminAction`；治理集合 | 旧路径并存；学校治理/HQ 全局处罚、通知及审计 [D§3](DEEP_DIVE_D_ADMIN_MODERATION.md) |
| G2 | AI 辅助审核及样本库 | 未实现；新增 | 未来异步审核任务/管理待办；复用 `publishPost/adminAction` 接点 | 旧 `AiNews` 非审核；同步底线/失败/人工复核待定 [D§5](DEEP_DIVE_D_ADMIN_MODERATION.md) |
| O1 | 公告、轮播、广告展示 | 部分实现；扩展 | `index`,`about`,`post-zhoubian` → `config-service`,`home-service` → `login.getClientConfig`/直读；`system/lunbotu3` | 旧配置可复用；HQ/校园作用域、广告属未来能力 [F§2](DEEP_DIVE_F_OPERATIONS_AND_CONFIG.md) |
| O2 | 校园群、客服与反馈入口 | 部分实现；扩展 | `about`,`set` 等 → `config-service`；`system/schools` | 天美文案/单值配置，新校降级与负责人待定 [F§2](DEEP_DIVE_F_OPERATIONS_AND_CONFIG.md) |
| O3 | 筹备群、主持人申请、开校清单 | 未实现；新增 | 未来学校主页/校园管理/总部审批；`schools` 与待设计申请记录 | preparing 基础可复用，入群与审批未实现 [F§5](DEEP_DIVE_F_OPERATIONS_AND_CONFIG.md) |

## 汇总与使用约束

按上表 45 项统计：**已实现 10、部分实现 21、未实现 14、待核实状态 0**；“待核实范围/云端”附在相应条目，不能将源码状态视为上线状态。二开方式同一条目可能先修复后扩展；推荐开发次序见[路线草案](BLACKMARKET_2_0_IMPLEMENTATION_ROADMAP.md)。`D4` 明确为 V1 暂缓项目，不应计入 V1 待交付功能。大学圈正式上线也属后续，V1 仅保留单文档/原学校归属的扩展边界。企业微信群推送未在 `PROJECT.md` 明确成为 V1 功能，不纳入已批准清单；是否新增需负责人决定。[全项目盘点#30](FULL_PROJECT_INVENTORY.md)。
