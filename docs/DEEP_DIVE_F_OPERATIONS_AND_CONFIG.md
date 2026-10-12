# 黑市 2.0 深度盘点 Batch F：运营配置与学校开放

> 2026-10-08；Inspect + Document + Plan。以当前工作区代码为实现依据，以 `PROJECT.md` 为目标。未取得云端配置样本、权限规则及真机记录，本文的“可用”只表示源码存在对应链路。本轮不修改业务代码、数据库、云函数或权限。

## 1. 总览：现有配置不是统一校园运营后台

当前有三类运营数据：`system/system01` 提供旧版全局 `about/tpcheck/ADcheck/lunbotu/lunbotutool` 等；`lunbotu3` 提供带 `schoolId` 和旧 `schooltype` 条件的首页轮播、板块及周边分类配置；`schools` 提供学校目录与 `active/preparing` 状态（`cloudfunctions/login/index.js:103-110,183-194`；`miniprogram/services/home-service.js:26-39`；`school-service.js:22-40`）。这些读取与展示能力可复用，但尚未发现按总部/学校/板块角色管理运营配置的 Page→Service→云函数写入路径。`adminAction` 目前主要处理角色和内容治理，不能将其存在理解为学校运营后台已完成（`cloudfunctions/adminAction/index.js:8-24,345-649`）。

## 2. 现有运营能力逐项调用链

| 项目、状态 | 页面 → Service → 云函数/数据库 → 字段 → 展示 | 权限和兼容判断 |
| --- | --- | --- |
| 系统/学校公告：**规划为主** | 首页预留公告/活动区域是 `PROJECT.md:355-371` 目标；当前 `index.wxml:68-105,159-190` 展示轮播与热帖，`config-service` 白名单不含公告实体。`AiNews/index.js:11-28` 抓天美官网新闻/通知到旧内容用途，**不是学校公告管理**。 | 未见校园公告发布、有效期、审批、站内通知或按学校公告对象；旧轮播中的宣传图不能等同已实现公告。 |
| 首页广告与轮播：**展示已实现、治理未实现** | `pages/index/index.js:160-191` → `home-service.getSystemConfig` → `config-service.getClientConfig` → `login.getClientConfig` → `system.system.ADcheck/lunbotu/lunbotutool`；`utils/index-home.js:27-41` → `home-service.getBannerConfig(app.currentSchool.name)` → 客户端直读 `lunbotu3` 的 `schoolId + schooltype` → `bannerList1/choosetile/zilei`。首页 WXML 在上方和第 5/15/25…卡位展示（`index.wxml:68-84,159-175`）。 | 旧全局开关/素材和校级素材并存，展示功能可复用。没有服务端广告对象授权、投放有效期、曝光统计与 HQ/校园优先级。`getClientConfig` 只下发白名单并用 5 分钟缓存（`login/index.js:103-110`；`config-service.js:3-31`）。 |
| 板块及标签：**旧配置可用，正式模型未实现** | `utils/index-home.js:34-41` 从 `lunbotu3.choosetile` 生成首页板块入口，`zilei` 供周边 `pages/tools/tools.js:49-65` 分类 tab；帖子用 `ss_xx.choosetitle` 查询板块，`getTagPostCount` 每标签计数（`post-list-service.js:33-41`；`getTagPostCount/index.js:26-57`）。 | 板块配置与学校素材绑在旧记录，未见学校主理人或小主持人可编辑的服务端入口，也未见独立 2.0 标签定义/审核。 |
| 学校介绍与目录：**部分实现** | `pages/school-selector/school-selector.js:19-66` → `school-selector-service`/`school-service.loadSchoolCatalog` → 客户端读 `schools` 中 `status in(active,preparing)`；`config/schools.js:19-41` 归一 `_id/id/schoolId`、`name/shortName/city/logo/status`；选择页展示名称、城市和筹备标记（`school-selector.wxml:1-17`）。 | 目录能按学校列出且无需每校复制页面；未见目标学校主页中的介绍、运营团队、公告、活动、群入口完整实现（`PROJECT.md:741-766`）。`logo` 字段被归一但选择页未显示。目录失败退本地天美**选项**，不自动设天美。 |
| 微信群/QQ群入口：**旧提示局部存在** | `utils/index-home.js:34-41` 从 `lunbotu3.lunbotu[4].cover` 设 `app.heishiweixin`；帖子/周边详情 `plate2.wxml:261-268`、`plate-zhoubian.wxml:207-214` 若有值显示“加入天美黑市群聊”，点击 `noticet()` 打开旧弹窗（`plate2.js:1164-1169`、`plate-zhoubian.js:632-638`）。`my/about/about.wxml:21-43` 的 QQ 群入口被注释。 | 仅可复用旧引导展示，不是分校群目录、可管理邀请链接或筹备群申请；硬编码“天美”会在其他学校显示错误文案。弹窗具体素材/有效性需真机和数据核实。 |
| 客服与反馈：**客服可用，反馈流程待建** | `pages/my/about/about.js:32-51` → `config-service` → `login.getClientConfig` → `system.about`；WXML 显示助手微信并可复制，另有 `open-type="contact"` 客服按钮（`about.wxml:8-18,54-58`）。设置页也取 `system.about`（`pages/my/set/set.js:320-335`）。 | 旧全局客服入口可直接复用；没有查到按学校客服分流、工单/反馈记录与闭环。`system.about` 的实际键和值需云样本确认，不能猜字段。 |
| 学校筹备/开放/申请：**状态识别部分实现** | `school-service.js:22-40`、`school-selector-service.js:7-29`、`getPublicContent/index.js:18-34`、`publishPost/index.js:11-23` 允许 `preparing/active`；选择页用 `status==='preparing'` 显示“筹备中”。`adminAction` 无 `schools` 创建或状态切换动作。 | `preparing` 是可注册、浏览、发帖/互动的正常校园空间，**不是访问封锁**。筹备群、主持人/内测申请、开校清单、审批与状态变更管理尚未实现；仅标签不能等同整套开校机制。 |
| 活动与推广：**旧内容能力部分实现** | `ss` 内容可用 `ss_xx.isActivity/isover` 表示活动/结束，作者管理经 `post-service.managePost` → `delete.toggleActivity`（`publishPost/index.js:89-100`，`delete/index.js:80-84`，`utils/plate2-management.js:105-120`）；首页轮播可跳内部 `bannerDetail` 或其他小程序（`index/index.js:106-131`）。 | 旧帖子活动标记与横幅推广可复用；没有运营活动对象、审核/报名、投放统计或总部/校园配置权限。`bannerDetail` 仅取标题展示（`bannerDetail.js:1-25`），不是公告详情系统。 |
| 首页推荐/热门摘要/人工置顶：**热门摘要可用，人工置顶未实现** | `utils/index-home.js:27-33` → `home-service.getPinnedPosts` → `getPublicContent.pinned`：`ss_xx.look` 浏览量倒序 5 条（`getPublicContent/index.js:86-98,275-290`），首页标题“全校热帖”（`index.wxml:85-105`）。 | 这是热门摘要，非运营手工置顶；没有置顶位、优先级/有效期、管理员操作。V1 首页主流仍按发布时间倒序（`PROJECT.md:374-389`）。 |
| 商家与周边：**旧列表/详情可用** | `pages/tools/tools.js:144-206` → `post-list-service.queryAround` → `getPublicContent.around` → `tianmeizhoubian`，按 `schoolId/zilei/type/checked` 与排序分页；店铺/资料/课程表单在 `post-zhoubian.wxml:85-125`，详情 `getPublicContent.detailAround:181-200` 展示公开商家联系方式/地址。 | 可复用商家内容展示，不等同商家入驻、广告订单或交易；`post-zhoubian.js:944` 仍写死“天津美术学院”读取轮播，新增学校的该页素材会错校。 |

上述各项目前**主要是读/展示**，配置修改若直接在云控制台进行不属于已经实现的产品管理功能；数据库权限和真实素材值尚未核实。`checknotice` 的旧微信统一消息是管理员通知发送，不是发布全校公告（`cloudfunctions/checknotice/index.js:84-114`）。

## 3. 多院校配置现状、缺失与降级

| 配置 | 当前代码可承载 | 建议最小扩展与来源选择（仅方案） |
| --- | --- | --- |
| 学校名称、简称、Logo、城市、状态 | `schools` 已读取 `name/shortName/logo/city/status`，其中 Logo 当前目录 UI 未用（`config/schools.js:19-41`）。 | 继续用 `schools` 管稳定校级元信息；介绍/公开客服等少量校级元数据可评估同记录扩字段，前提是所有字段都适合公开读。HQ 校验写入和审计后才能开放管理。 |
| 学校开放状态 | `schools.status` 仅 `active/preparing` 被目录和读写接口接受。 | 状态含义由 HQ 决定；若未来“关闭”需另定状态和读取/旧内容策略，不能通过把 `preparing` 当关闭实现。 |
| 学校公告、群、运营负责人 | 当前无正式对象/管理接口；旧群引导和旧 `about` 是单值展示。 | 若需多条、定时或审核，优先独立运营内容记录或小型配置对象并按 `schoolId` 查询；不要把动态公告/群凭证塞进公开 `schools` 目录。具体集合/字段待产品定。负责人权限以服务端角色记录为准，公开展示可另存经审定的摘要。 |
| 校园板块与轮播 | `lunbotu3` 已有 `schoolId` + 中文 `schooltype`，存 `choosetile/zilei/lunbotu`，首页按名称+ID查（`home-service.js:34-39`）。 | 近期可沿用旧记录并保持兼容；新增校须配对稳定 ID 与名称。后续确定 `schoolId` 为主键后由 Service 做兼容映射，不批量改历史内容 `ss_xx.choosetitle`。 |
| 总部公告、广告与通用客服 | `system` 有旧全局横幅/客服；`login.configView` 白名单输出；`config-service` 缓存。 | 纯公开通用配置可继续经白名单下发。正式总部公告/广告需记录来源、投放范围、有效期和审计；可能独立对象，避免在 `system` 大文档里混管理员名单与公开素材。V1 不急建复杂广告平台。 |

**学校名与 ID 混用**：`home-service.getBannerConfig(app.currentSchool.name)` 与 `lunbotu3.schooltype` 使用中文名，同时 `school-query-policy.withSchoolFilter` 加 `schoolId`；更名学校可能查不到素材（`utils/index-home.js:34-41`、`home-service.js:34-39`）。周边发布页完全固定中文“天津美术学院”（`post-zhoubian.js:944`）。目录缺云记录/不可读时，`school-service.localFallback` 只提供本地 `tjarts` 选项；不会把缺校数据归天美，也不会保证新校可见。配置缺失时 `index-home.getBannerList` 返回而不显示该校轮播，`tools.getBannerList` 仅警告，旧页面应保留无素材可浏览的降级；具体 WXML 视觉真机待验。

## 4. 总部、校园、板块权限设计（尚未实施）

复用 `adminAction.readActor/readRole/roleForSchool/scopeError` 的可信微信身份与按目标校授权、`admin_logs` 事务审计（`adminAction/index.js:109-155,193-217`）。当前 `ROLE_PERMISSIONS` 只有内容/用户治理，没有运营配置动作（`adminAction/index.js:8-24`），不能把页面按钮当写权限。

| 操作者 | 可规划的作用域 | 服务端检查重点 |
| --- | --- | --- |
| HQ | 建校/变更状态、HQ 公告/广告、通用客服、跨校运营角色 | 先按可信用户认 `super_admin`，检查对象来源=`hq`，范围可为全平台或明确学校集合，所有变更记日志。旧 `system.glids` 需兼容。 |
| 学校主理人 | 本校公告、群入口、学校广告、授权板块配置 | 以**待改配置原对象**的 `schoolId` 鉴权；不可改总部强制对象或 B 校记录。上传素材/跳转链接也需服务端校验和审计。 |
| 小组主持人 | 仅授权板块/小组内的运营推荐或活动协助 | 学校与真实板块双重范围验证；不能因拥有 `school_moderator` 旧全校审核权限而自动取得校级配置写入权。目标角色/范围尚未实现（`PROJECT.md:770-850,927-956`；`docs/DEEP_DIVE_D_ADMIN_MODERATION.md:19-25`）。 |

客户端继续经 Service 请求，普通用户不应能直接写 `system/lunbotu3/schools` 或未来运营对象；实际云数据库安全规则须另行核实，不能宣称现已安全。`admin_roles.userId` 当前实际关联 `users._id`，未来角色不能在同字段无标记混写永久 `userId`（`adminAction/index.js:124-140,643-649`）。

## 5. 筹备与开放、商业化边界

当前 `preparing` 允许目录展示、注册、读取和发帖，`active` 同样正常使用；代码仅在学校选择页展示“筹备中”（`school-selector.wxml:8`；`login/index.js:25-54`；`publishPost/index.js:11-23`）。`PROJECT.md:231-264` 要筹备群、主持人申请和开校准备，但目前没有对应表单/审批/检查清单。可分步：HQ 创建校记录 → 允许真实内容和互动积累 → 配齐介绍、公告（若要求）、群、运营负责人等被产品定为必需的条目 → HQ 服务端检查并审计 `preparing→active`。**不能把公告/广告强制设为开校硬条件，除非产品确认**；尤其广告在 `PROJECT.md:1177-1194` 属未来能力。

商业化只复用旧横幅位、跳转与周边商家展示：目前未见广告独立对象的 `ownerScope/targetSchoolIds/startAt/endAt`、展示/点击计数、HQ 与校园冲突优先级，`index.wxml:159-175` 的重复插入位也非有审计的投放系统。建议正式广告对象在规则确定后与普通帖子区分，标“广告/推广”，按学校/板块/时间服务端筛选；统计曝光/点击需幂等或去重口径。商家信息仍在 `tianmeizhoubian`，不引入支付、入驻或交易。

## 6. 二开落点、依赖与验收（仅计划）

| 阶段/判断 | 可复用与拟修改/新增模块 | 字段、兼容、权限及验收 |
| --- | --- | --- |
| F0 云端事实核验：**待确认** | 读 `schools/lunbotu3/system` 脱敏样本、索引、云规则；核实旧 QQ/微信入口实际素材。 | 记录 `schoolId/schooltype` 组合、公开白名单、旧 `about` 子字段及无配置降级；不写库。 |
| F1 扩校配置最小收口：**需要调整** | `home-service.getBannerConfig`、`index-home.getBannerList`、`post-zhoubian.js:944`；继续复用现有轮播/板块 UI。 | 以 `schoolId` 为目标并兼容旧 `schooltype`，不用天美固定值；A/B/preparing 同时验轮播、板块、周边，不改内容集合字段。 |
| F2 运营对象与权限：**需要新增** | 在角色产品规则确认后增最小管理 Service/API、复用 `adminAction` 授权/审计，按对象决定继续用现有集合或建独立公告/广告/群对象；不要先造通用平台。 | HQ/本校/板块三层拒绝测试；总部广告不可被校园改，A 不改 B，普通客户端直写拒绝；旧轮播继续可读。 |
| F3 筹备开放：**需要新增** | 学校主页/申请入口、HQ 建校/开校服务端动作及准备清单；复用 `school-service` 目录、`admin_roles` 校范围与消息基础。 | preparing 保持浏览注册发帖，状态切换可审计；无必备项拒绝开放，谁可申请/审批依产品规则；目录失败仍不默选天美。 |
| F4 商业化：**后续/待产品批准** | 复用首页横幅/周边卡片，广告对象、有效期/范围/标识、展示统计独立设计。 | HQ 与校园优先级、过期自动下线、跨校不得串广告；不引入支付/商家入驻。 |

每一步单模块测试并独立回退；不必重写成熟首页、周边或帖子展示。相关前置依赖是 Batch A 学校键/目录、Batch D 角色与板块权限、Batch E 信息流配置位，以及真实云端数据/权限核实。性能需测配置缓存命中、冷启动/切校素材请求与字节量，不能凭代码断言某方案更快。

## 7. 已知风险与产品负责人待确认

**已确认代码差异**：新增校的首页配置仍用学校中文名筛 `schooltype`，周边发布页固定天美；帖/周边详情群文案写死“天美”；`preparing` 仅有选择页状态标签，未有筹备群/申请和开校流程；所谓首页置顶按浏览量取前五（证据分别见 `home-service.js:34-39`、`post-zhoubian.js:944`、`plate2.wxml:261-268`、`school-selector.wxml:8`、`getPublicContent/index.js:86-98`）。**待验证**：线上运营配置实际值、学校素材覆盖率、云端读写规则、外链/小程序跳转能否在真实设备有效、旧客服配置是否全校共用。

需要产品负责人确认：

1. `preparing` 学校的筹备群、主持人申请和内测资格入口由谁维护？哪些开校条目是真正必需，公告/广告是否可为空？
2. 总部公告和校园公告的覆盖、审批、有效期及通知范围如何定？学校关闭后原公告/内容如何显示？
3. HQ 广告与校园广告在同一展示位的优先级、库存与有效期；是否保留现有卡片间插入频率？
4. 每校的客服/群入口是否必须独立，助理微信与平台客服是否同时显示？当前天美群文案如何处理新校无群的情况？
5. 板块配置由大主持人直接生效，还是小主持人推荐、HQ/大主持人审批？旧 `choosetile` 和正式标签如何分工？
6. 首页热门摘要是否继续展示，人工置顶是否另设位；运营活动用普通帖子标记还是独立对象？
