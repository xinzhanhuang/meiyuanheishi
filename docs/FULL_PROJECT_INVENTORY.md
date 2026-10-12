# 黑市 2.0 全项目功能盘点

基准：当前工作区 `ca7f758`（2026-10-08）；只做源码和文档静态核对，未连接真实云环境。产品目标以根目录 `PROJECT.md` 为准，旧版用 `legacy-baseline` 核对。下文“实现”指存在可追踪的代码路径，**不代表真机、线上权限或完整产品验收通过**。`部分`指旧能力或 2.0 基础已在，但目标仍缺关键环节；`规划`指产品文档提出而当前未找到实现。旧版情况以 `git show legacy-baseline:<路径>` 与当前源码比对；线上集合是否存在均待核实。

## 架构和数量口径

小程序 `miniprogram/app.json` 注册 23 个页面；`miniprogram/services/` 有 16 个 JS 模块；`cloudfunctions/` 有 24 个云函数目录。UI 主体在首页、板块、帖子/派单详情、周边和“我的”；Page 调用 Service，Service 有云函数、公开集合直读与实时信号三种路径。读内容主要经 `content-list-service → getPublicContent` 与 `post-service → getPublicContent`；写内容经 `post-service → publishPost`。评论、互动、投票、管理各有旧云函数。数据关系见 `ARCHITECTURE_DATA_DICTIONARY.md`，不另行推断线上 schema。

以下以**功能条目**计数：30 项，其中已有对应代码路径 10 项、部分实现 15 项、仅规划/未实现 5 项。分类是静态盘点，不是上线验收结论；明细逐项可复核。

## 功能清单

表中集合只列主集合；“旧”指 `legacy-baseline` 已有同类能力；“2.0”指 `PROJECT.md` 目标是否保留。所有条目的线上数据、权限、索引、真机速度均待核实。

| # | 功能；状态 | 主要位置与数据证据 | 依赖、旧版/2.0、后续工作及风险 |
| --- | --- | --- | --- |
| 1 | 微信登录、静默建号；实现 | `app.js:86,258`、`services/user-service.js:22`、`cloudfunctions/login/index.js`；`users._openid/userId` | 旧版有 OpenID 登录；2.0 保留并扩展永久 ID。新 `userId` 已生成，手机号跨端恢复未做；唯一索引及真实云账号需验。 |
| 2 | 注册资料、学校绑定；部分 | `pages/my/set/set.js`、`login`；`users.phone/userinfo/registrationCompleted/homeSchoolId/schoolId` | 旧版注册存在；2.0 保留。主页字段与首次评论/发帖一次性注册目标需真机核对；换校审核未实现。 |
| 3 | 账号找回/换手机号；规划 | `PROJECT.md:89-105`；当前 `login/getphone` 仅有资料/手机号路径 | 旧版无目标级恢复流程；2.0 需要，须先定认证与风控规则。 |
| 4 | 学校目录与状态；实现 | `services/school-service.js:22-40`、`config/schools.js`；`schools._id/id/schoolId/status` | 旧版单校；2.0 需要。`active/preparing` 均可选；目录写入和真实学校样本待验。 |
| 5 | 浏览学校、跨校分享；部分 | `school-context-service.js:88-130`、`pages/school-selector/school-selector.js:47`、`utils/plate2-lifecycle.js`；本地 `currentSchoolId` | 旧版无完整多校；2.0 需要。分享学校参数与冷启动已修；无参数旧链接可能失效，A/B 真机回退路径待验。 |
| 6 | 首页帖子/派单流、置顶；实现 | `pages/index/index.js`、`services/home-service.js`、`content-list-service.js`、`getPublicContent/index.js:228-278`；`ss` | 旧版有信息流；2.0 保留。当前内容列表经云函数；首屏、冷启动、缓存须实测；产品目标为本校时间倒序。 |
| 7 | 板块/标签导航；部分 | `pages/plate1/plate1.js:59,229`、`post-list-service.js`、`getPublicContent`；`ss_xx.choosetitle` | 旧版板块存在；2.0 保留。学校自定义板块、总部强制板块、正式标签治理未落地。 |
| 8 | 搜索/建议词；部分 | `pages/plate4/plate4.js:627`、`post-list-service.js:25-40`、`getSearchSuggestions`、`getTagPostCount`；`searchLogs/search_keywords/ss` | 旧版搜索存在；2.0 需要帖子/派单/板块/标签/用户分类，当前覆盖与学校隔离需验。`home-service.js:16` 仍直读聚合 `searchLogs`。 |
| 9 | 热门/发现旧入口；实现（旧功能） | `pages/zuiretiezi/zuiretiezi.js:306,323`、`pages/plate4/plate4.js:408`；`ss` | 旧版有；`PROJECT.md:374,58-76` 不把算法热榜作为 V1 主 Feed。保留兼容但产品定位需确认，不等于新首页目标。 |
| 10 | 周边列表、详情、编辑；实现（旧功能） | `pages/tools/tools.js:167`、`pages/plate-zhoubian/plate-zhoubian.js`、`pages/post-zhoubian/post-zhoubian.js`、`getPublicContent`；`tianmeizhoubian` | 旧版有；2.0 是否作为核心保留及商家公开联系边界需产品确认。附件云存储权限待验。 |
| 11 | 发帖与跨校归属；实现 | `pages/post/post.js`、`post-service.js:81-106,214`、`publishPost/index.js:83-100`；`ss.schoolId/postType/authorId/ss_xx` | 旧版有；2.0 保留。服务端校验 `active/preparing`，内容校归目标浏览校；作者仍写旧 `_id`，后续身份演进。 |
| 12 | 派单发布/接单/重新开放；部分 | `post-service.js:78`、`publishPost`、`ordernotice`、`pages/plate2/plate2.js`；`ss_xx.orderdetail` | 旧版成熟能力；2.0 必保留。当前接单人的受限字段由详情云函数投影；真实两账号/重新开放后失权需验。 |
| 13 | 本地草稿；实现 | `post-draft-service.js:1-38`、`post-service.js:10-18`；本地存储 `postDraft` | 旧版有；2.0 保留。草稿键保持兼容，无网络依赖；换账号隔离按现有实现测试。 |
| 14 | 编辑/删除/我的发布；部分 | `post-service.js:29,53`、`getPublicContent` edit、`delete`、`users.wenzhang`、`pages/my/wd/wd.js` | 旧版有；2.0 保留。编辑需作者授权；`wenzhang` 仅最近 50 条摘要，不能当累计总数，删除同步待验。 |
| 15 | 图片/GIF/投票发布；部分 | `post-service.js:152-201`、`pages/post/post.js:704,746`、`publishPost/index.js:160-165`；`ss_xx.tp`、`VoteOption` | 旧版有；2.0 保留。GIF 和附件存储权限待验；投票唯一性仍有旧 OpenID 路径。 |
| 16 | 评论/回复/周边评价；实现（旧结构） | `comment-service.js:14-35`、`fbpl`、`fbzbpj`；`ss_xx.huifunr/huifunb` | 旧版有；2.0 保留并升级。服务端校验学校和真实父评论；两级展示、@、删除后占位等目标未全部核实。 |
| 17 | 点赞/收藏/马住；实现（旧结构） | `post-service.js:68-76`、`dianzan`、`getPublicContent`；`ss_xx.dianzanid/Mazhu` | 旧版有；2.0 保留。`Mazhu` 是收藏及通知参与者，非马甲；唯一性未统一到永久 `userId`。 |
| 18 | 投票；部分 | `vote-service.js:14-25`、`VoteOption/index.js:52-129`；`VoteOption/VoteRecord/ss.votepeopleNumber` | 旧版有；2.0 保留。v2 事务与 legacyVote 并存，旧路径仍按 OpenID，需旧新记录测试。 |
| 19 | 分享/浏览数/举报；部分 | `utils/plate2-share.js`、`post-service.js:44-63`、`look/delete/jubao/jubaoplus`；`ss`、`users.message` | 旧版有；2.0 保留。分享参数须含内容校；举报模型和治理闭环尚未完成。 |
| 20 | 实时通知、消息角标/卡片；部分 | `app.js:98,303-325`、`message-service.js:35-110`、`login.getUserUpdates`；`user_notification_signals/users.message/dzmessage` | 旧版 users watch 有实时体验；2.0 保留。轻量信号 watch 已编码，云规则和双账号实时验收未确认；分类消息中心未完成。 |
| 21 | 我的/公开主页；部分 | `pages/my/wd/wd.js`、`pages/checkuser/checkuser.js`、`user-service`；`users.userinfo/wenzhang` | 旧版有；2.0 保留。公开字段、马甲主页及敏感字段边界需按目标补齐。 |
| 22 | 管理角色/学校权限；部分 | `admin-service.js`、`adminAction/index.js:8-20,109-154,339-665`；`admin_roles/system.glids/admin_logs` | 旧版管理存在；2.0 需要总部/大/小主持人。当前角色 `super_admin/school_admin/school_moderator`，混合学校角色已修，但不等同主持人任期、申请或 KPI。 |
| 23 | 内容审核、处罚、申诉、日志；部分 | `pages/admin-governance`、`audit-list`、`my/appeal`、`adminAction`；`moderation_requests/user_restrictions/appeals/admin_logs` | 旧版部分审核；2.0 要完整闭环。静态代码可见授权与记录，线上角色、通知、审计不可据此宣称验收。 |
| 24 | 文本/图片安全检查；部分 | `post-service.js:152-201`、`checkStr/checkImg`；发布前审核 | 旧版有基础检查；2.0 AI 辅助审核是另一目标。当前未见按内容结构化风险、人工复核和样本库的闭环。 |
| 25 | AI 新闻生成/历史抓取；实现（旧功能） | `AiNews`、`getworkmessage/index.js:195-260`、`getnewlines`；`ssss/work_queue/fetch_states` | 旧版工具能力；**不能**当作 2.0 AI 审核。线上是否使用待验，是否保留需产品确认。 |
| 26 | 公告/轮播/运营配置；部分 | `config-service.js`、`login.getClientConfig`、`home-service.js:37`、`post-zhoubian.js:944`；`system/lunbotu3` | 旧版存在；2.0 需要总部与校园作用域。周边发布页仍固定“天津美术学院”，新增学校需手工适配。 |
| 27 | 校园群/学校主页/筹备申请；规划 | `PROJECT.md:231-264,741-768`；当前仅学校目录与状态基础 | 旧版可能有群入口素材，但未找到 2.0 完整学校主页、筹备群、申请主持人的业务链。需定运营流程。 |
| 28 | 主持人团队/KPI/竞选；规划 | `PROJECT.md:770-925,1138-1176`；当前仅旧管理角色 | 旧版不具目标体系。任期、候选、贡献数据、校园管理中心待设计；不能用 `school_admin` 名称认定已完成。 |
| 29 | 大学圈；规划 | `PROJECT.md:325-338` 指定仅架构预留；当前 `ss.schoolId` 为单校归属 | 旧版无；2.0 后续，V1 不正式上线。须避免将大学圈实现为虚拟学校。 |
| 30 | 服务号/企业微信群推送；规划/待确认 | `PROJECT.md:1392-1408` 明确服务号预留；当前通知链为小程序内 `message-service` | 旧版无完整跨端事件层。服务号是预留而非已实现；企业微信群推送在本次指定文档中未找到明确产品契约，需产品决定。 |

## 技术资产、旧版差异和验证状态

- **集合**：源码可见 `users/ss/tianmeizhoubian/schools/system/user_notification_signals/admin_roles/admin_logs/user_restrictions/moderation_requests/appeals/VoteOption/VoteRecord/searchLogs/search_keywords/lunbotu3/work_queue/fetch_states/ssss`，另有动态 `tj` 留言路径。用途与关键字段见 `ARCHITECTURE_DATA_DICTIONARY.md:5-91`；集合存在、权限、索引和样本仍待云端核实。
- **读取**：legacy-baseline 以客户端数据库读取内容为主；当前列表与详情主要经 `getPublicContent`。学校目录仍由 `school-service` 直读 `schools`，首页 `home-service` 直读 `searchLogs/users.count/lunbotu3`，周边发布页直读 `lunbotu3`，信号 watch 直读本人文档。以 `services/content-list-service.js:10`、`services/home-service.js:16-37`、`pages/post-zhoubian/post-zhoubian.js:944` 为证。不能据调用层数推断速度优劣。
- **云函数**：当前有 `login/getPublicContent/publishPost/adminAction/fbpl/fbzbpj/dianzan/VoteOption/ordernotice/delete/jubao/jubaoplus/look/checkStr/checkImg/checknotice/update_post_status/getSearchSuggestions/getTagPostCount/aggregateSearchKeywords/getphone/getnewlines/getworkmessage/AiNews`。目录存在不等于已部署。
- **真实环境待验**：Phase 1 的登录和唯一索引曾由用户报告云端验证；后续 Phase 2/3 的完整真机、权限规则、双账号通知、学校隔离、性能基线以及当前 HEAD 的置顶字段投影，均不据历史说法推定已通过。`docs/PHASE3_BATCH1_ACCESS.md:28` 也要求单独配置通知信号规则。
