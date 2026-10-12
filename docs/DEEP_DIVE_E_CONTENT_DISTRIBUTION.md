# 黑市 2.0 深度盘点 Batch E：内容展示、分发与搜索

> 2026-10-08；Inspect + Document + Plan。依据当前工作区实际代码、`PROJECT.md`、架构契约、Batch A–D 及 Phase 3 文档，旧版以 `legacy-baseline` 对照。本文不代表真实云端权限、索引或真机性能已验证；本轮仅新增文档。

## 1. 概览与状态

普通帖子与派单仍共用 `ss`。当前主要列表由页面 → `home-service`/`post-list-service` → `content-list-service` → `getPublicContent.list` → `ss` 或 `tianmeizhoubian`；详情经 `post-service.getPost` → `getPublicContent.detail`。新接口按内容学校、状态、分页和白名单处理，每页批量计算点赞/收藏状态，不产生逐卡请求（`miniprogram/services/content-list-service.js:9-27`；`cloudfunctions/getPublicContent/index.js:224-303`）。这保留旧版页面的展示和分页框架，但云函数调用与旧版客户端直读链路不同；**没有同条件真机数据，不能断言新旧谁更快**（`docs/PHASE3_BATCH2A_PERFORMANCE.md:8-21`）。

`PROJECT.md:325-336` 的大学圈是未来跨校分发入口，V1 未上线。一条内容只保留一份，原始 `schoolId` 和原有评论、点赞、收藏、通知关系不变；不能把大学圈当虚拟学校，也不为其复制 `ss` 文档。

## 2. 逐入口实际查询链路

| 入口与状态 | 页面 → Service → 数据；查询/排序/分页 | 返回与展示、证据 |
| --- | --- | --- |
| 首页帖子（已实现） | `pages/index/index.js:522-608` → `home-service.getPosts({orderMode:0})` → `content-list-service.list('home')` → `getPublicContent.list` → `ss`。按 `schoolId`、可见状态、举报数≤19、`sstype != true`，旧 `orderdetail.openlocationtitle != '111'`；`time` 降序、`_id` 破同分，`skip`，20 条。 | `publicPost` 白名单含图片、评论预览、派单摘要及当前用户点赞/收藏；页面 `love()` 后 `setData`，追加页只处理新增评论预览（`getPublicContent/index.js:44-85,99-122,281-298`）。 |
| 首页派单（已实现） | 同一首页切换 `orderMode != 0`，同一 `ss`、同一接口；旧标记 `orderdetail.openlocationtitle != ''`，`time > since`，20 条时间倒序（`home-service.js:41-52`，`getPublicContent/index.js:52-59`）。 | 派单列表公开摘要含价格与 `takeorder`，不含私密联系方式/详细位置；详情授权另走服务端（`getPublicContent/index.js:102-121,166-178`）。实际类型判断仍依赖旧标记，`postType` 不是该列表的唯一筛选键。 |
| 板块列表（已实现） | `pages/plate1/plate1.js:199-266` → `post-list-service.queryPosts('board')` → `ss`；精确匹配 `ss_xx.choosetitle`，学校/状态过滤，按 `time` 或 `dianzannb` 倒序，`skip/limit=20`（`getPublicContent/index.js:60-66,86-98`）。 | 沿用旧板块字符串与卡片交互；当前页面按当前学校取数，不是跨校板块。 |
| 标签筛选/计数（部分实现） | 页面 `plate4`/板块入口使用旧 `choosetitle`；`post-list-service.getTagPostCounts` → `getTagPostCount` 对每个标签做总数/正常/举报 **3 次 count**（`post-list-service.js:33-41`；`getTagPostCount/index.js:26-57`）。 | 当前“标签”更像旧板块名统计，未见独立 2.0 标签关系或正式标签筛选契约；多标签时查询数线性增长。 |
| “全局搜索”（已实现但本校范围） | `pages/plate4/plate4.js:566-671` → `post-list-service.queryPosts('globalSearch')` → `getPublicContent` → `ss`；`schoolId=currentSchoolId`，在正文 `ss_xx.nr` 或嵌入评论 `huifunr.wbnr` 上大小写不敏感正则，按时间倒序，首次 `skip=0/limit=20`（`getPublicContent/index.js:265-274`）。 | 名称“全局”是页面全站入口，**当前并不跨校**，也未覆盖目标的标题、标签、用户昵称。搜后另调用 `login.recordSearch` 写历史/日志；结果查询与日志写入未串行等待。 |
| 板块内搜索（已实现） | `pages/plate1/plate1.js:29-82` → `post-list-service.queryPosts('boardSearch')` → `ss`；板块精确值 + 正文正则 + 学校/状态，时间倒序，首批 20（`getPublicContent/index.js:60-66`）。 | 搜索结果在板块页显示；尚需真机核实搜索态触底是否继续按关键词分页，不能仅凭普通列表 `onReachBottom` 断言已完整翻页。 |
| 热门（旧页保留） | `pages/zuiretiezi/zuiretiezi.js:306-345` 并发发起点赞前五与评论数列表 → `post-list-service.queryPosts('hot')` → `ss`。点赞榜按 `dianzannb`，主榜按 `huifunb`，有周时间/高评论模式与 `skip/limit`（`getPublicContent/index.js:67-72,86-98`）。 | 独立旧页可复用，`PROJECT.md:374-389` 的 V1 首页主流仍应时间倒序，不能把热门页等同推荐主 Feed。 |
| 首页所谓“置顶”（已实现热门摘要，非人工置顶） | `utils/index-home.js:27-33` → `home-service.getPinnedPosts` → `getPublicContent` 的 `pinned` → `ss`；`ss_xx.look` 浏览量倒序，5 条，举报数≤9；置顶路径使用字段投影（`getPublicContent/index.js:44-49,86-98,275-290`）。 | 页面展示在首页上方，但代码无手工置顶位/过期/总部优先级；`sort:'likes'` 仅符合入参约束，真实排序是 `look`。Batch 10 投影仍需真实云性能验证。 |
| 轮播/板块配置（已实现旧配置） | `utils/index-home.js:34-41` → `home-service.getBannerConfig` → 客户端直读 `lunbotu3`，同时 `home-service.getSystemConfig` → `config-service`/`login.getClientConfig` 缓存 5 分钟（`home-service.js:27-40`，`config-service.js:1-32`）。 | 首页使用 `schooltype=app.currentSchool.name` 及学校过滤；`system.lunbotu/choosetile` 提供其他内容。学校 ID 与中文名称混用，新增学校须核对轮播记录。周边发布页仍固定“天津美术学院”查轮播（`post-zhoubian.js:944`）。 |
| 周边信息流（已实现） | `pages/tools/tools.js:144-206` → `post-list-service.queryAround` → `content-list-service('around')` → `getPublicContent` → `tianmeizhoubian`；学校+状态+`checked`+`zilei/type`，综合/评分/评论/时间排序，`_id` 作稳定次序，20 条 `skip` 页（`getPublicContent/index.js:86-98,254-263`）。 | 页面按分类 tab 维护 `listData/pagination`，返回 `publicAround` 白名单；周边详情 `plate-zhoubian.js:268-` → `post-service.getPost` → `getPublicContent.detail`，商家公开联系与派单受限字段分开处理（`getPublicContent/index.js:123-135,181-200`）。 |
| 分享详情（已实现） | `plate2.onShareAppMessage:886`、`plate-zhoubian.onShareAppMessage:1304-1316` 生成 `contentId/postId + schoolId`；`utils/util.js:291-320` 路由；`utils/plate2-lifecycle.js:9-21` 和周边详情 `:90-100` 外部分享设浏览校，内部消息/收藏不切校 → `post-service.getPost` → `getPublicContent.detail` 验证目标学校/状态。 | 无学校参数显示“内容学校无法确定”，不猜 `tjarts`；详情按服务端身份投影。`util.getPostTargetUrl` 在调用方漏 `schoolId` 时会填**当前浏览校**，跨校内部入口应逐一传内容校，否则会误路由后被详情拒绝。 |

## 3. 多院校隔离与缓存

`content-list-service.list` 默认从 `app.getCurrentSchoolId()` 注入学校，`getPublicContent.list` 校验 `schools` 中 `active/preparing`，并按顶层 `schoolId` 过滤；`detail` 要求 URL 学校与内容顶层学校完全相等（`content-list-service.js:3-13`，`getPublicContent/index.js:18-34,203-221,226-279`）。因此当前云函数返回链路在代码上不会把 A 校顶层内容当 B 校返回。缺顶层学校的旧测试内容不会自动归天美。`preparing` 与 `active` 同样可进入与读取；无差别过滤（`school-service.js:22-40`）。新增学校原则上不必改列表页面，但须建有效 `schools` 记录并配置轮播/板块内容；实际云目录和权限待验证。

主动切校经学校选择页调用 `school-context-service.set`，清 `app.zuiress_xx1/zilei` 等学校缓存和已知本地缓存键、通知订阅者，随后 `reLaunch` 目标页（`school-selector.js:46-66`，`school-context-service.js:9-12,51-106`）。这条主路径可避免旧首页数组留在 B 校。外部分享设目标校；消息/收藏内部打开跨校内容应只读目标校，不改变全局 `currentSchoolId`（`plate2-lifecycle.js:9-21`）。**潜在竞态**：首页 `index.onLoad` 发起目录刷新，同时立即 `jiazai`（`index.js:136-143,220-225`）；普通首次无校会被服务端拒绝后跳选校，分享目标校在目录加载前的 pending 状态由 SchoolContext 处理。页面级列表 `ss_xx` 与周边 `listData` 是内存状态，若存在不经 `reLaunch` 的切校入口，应核验是否重置；仓库主选择器路径会重建首页。

## 4. 大学圈最小技术方案（未实施）

| 问题 | 最小建议、代码落点与前提 |
| --- | --- |
| `ss` 加字段是否足够？ | **可先用原 `ss` 顶层可见范围字段**，例如布尔或枚举表示“同步到大学圈”；具体名称/默认值须产品确认。`publishPost/index.js:86-100,148-184` 服务端白名单确定写入，旧无字段视为仅本校；无需复制帖子、派单集合或互动数组。若以后需要每校差异化分发状态再考虑独立关系集合，不提前建。 |
| 是否新 scope？ | `getPublicContent` 现有 `SCOPES/SCOPE_SORTS/ssWhere/list` 可加明确的跨校分发 scope；`content-list-service`、`post-list-service` 接新入口，Page 尽量复用卡片。**该 scope 不以 `currentSchoolId` 作内容归属过滤**，而按已获分发资格的单一内容记录查，结果必须保留每条原始 `schoolId`。入口是否在 V1 之后上线遵 `PROJECT.md:325-336`。 |
| 跨校查询安全 | 列表服务端验证分发标志、可见状态、审核状态及原学校状态；返回每条 `schoolId`，点击详情仍以该内容原校校验。普通校列表继续 `{schoolId:current}`。未来禁校/关闭校的旧分发内容是否仍可见需产品决定。 |
| 互动与通知 | 两个入口引用同一 `_id`，仍调用现有评论/点赞/收藏/投票和通知，参数显式带原 `schoolId`；不可从大学圈入口推断一个虚拟学校。评论与互动不复制，计数自然一致（`getPublicContent/index.js:99-121,137-158`；`docs/DEEP_DIVE_C_INTERACTIONS_AND_NOTIFICATIONS.md:9-34`）。 |
| 删除、隐藏、审核 | `adminAction` 治理单一 `ss` 文档；现有本校和未来大学圈查询都必须使用同一状态条件，故一次隐藏/软删可从两处消失（`adminAction/index.js:369-411`，`getPublicContent/index.js:42-50`）。权限始终按内容原校 `schoolId` 授予，大学圈入口不赋予异校主持人治理权；HQ 可全局处理。 |
| 学校展示 | 大学圈卡片需显示原学校名/状态；列表已有 `schoolId`，可复用已加载的学校目录作映射，不逐卡查学校，未知校需明确降级文案。界面样式和文案待产品确认。 |
| 搜索与派单 | 跨校搜索日后可另设范围参数或 scope，不能把现有 `globalSearch` 误当跨校搜索。普通帖与派单可分别授予分发资格；建议首批资格由产品决定，派单含位置/履约及本校供需，默认不自动跨校；不改变 `ss` 共用结构。 |

## 5. 搜索、热词、性能与索引风险

- **搜索语义差距**：当前 `globalSearch` 只搜本校正文和评论，`boardSearch` 只搜板块内正文；目标还含标题、板块、标签、用户昵称与分类 Tab（`PROJECT.md:706-737`；`getPublicContent/index.js:60-66,265-274`）。应先定对象与范围，逐对象接入，避免一次把全校/跨校无索引正则查询铺开。
- **热词学校错位（代码可触发）**：页面搜索 `plate4.js:627-646` 对当前浏览校查询；`login.recordSearch:257-275` 却以 `getActorSchoolId(user)` 写 `searchLogs.schoolId`，即身份校。A 校学生浏览 B 校并搜索时结果来自 B，日志/热词记到 A；首页热词按当前校聚合（`home-service.js:15-21`），建议未来日志用实际搜索范围校、服务端验证来源，不用身份校推断。
- **历史/建议**：用户最近搜索存 `users.search`，日志存 `searchLogs`；`getSearchSuggestions` 按日志前缀聚合并以请求学校过滤（`getSearchSuggestions/index.js:18-69`），首页热词通过客户端 `searchLogs.aggregate` 直读（`utils/index-home.js:13-17`）。`aggregateSearchKeywords` 汇总到 `search_keywords`，未见其作为当前前端热词主读路径（`aggregateSearchKeywords/index.js:15-70`）。现有历史可复用，但日志集合客户端权限与聚合性能待云端核验。
- **计数开销**：`getTagPostCount` 每标签三次 count，50 标签上限可触发大量查询；`getPublicContent.list` 每次先验学校、再可选查当前用户、后查列表，`pinned` 有字段投影，普通列表仍读取完整匹配文档后映射白名单（`getPublicContent/index.js:18-43,224-298`）。热门页有两个列表请求；首页内容、置顶、配置、热词、人数分别请求，当前多为并行，不应为统一架构串行化或逐卡查状态。
- **分页与索引**：现有 `skip` 上限 10000，稳定排序附 `_id`，但动态列表在翻页时若新内容/计数改变，`skip` 仍可能出现重复或漏项；需相同样本实测。候选索引按现有实际 where+orderBy 组合评估：`ss.schoolId + time/_id`、板块+时间/点赞、热门计数、周边 `schoolId + checked + zilei + type + sort`，以及搜索日志 `schoolId + timestamp/searchText`；正则全文搜索是否能有效用普通索引、学校状态查询开销均需云端执行计划/样本确认，**不在本轮建索引**。大学圈跨校 scope 若采用分发字段，需另评估 `distributionFlag + status + time/_id` 等索引，不能只沿用 `schoolId` 前缀索引。
- **直读边界**：旧版 `home-service/post-list-service` 直接读 `ss`，见 `legacy-baseline`；当前 `home-service` 仍直读 `lunbotu3/searchLogs/users.count`（`home-service.js:11-38`），列表与详情经云函数。公开列表未来可在真实云规则证明不会暴露同集合中派单受限字段后评估 Service 直读；详情受限联系方式/位置必须维持服务端授权。仅前端 `.field()` 不能替代数据库字段访问规则（`docs/PHASE3_ARCHITECTURE_RESTORE_REVIEW.md:7-30`）。
- **真实性能待测**：同设备/账号/A、B、preparing 校及相同数据，记录首页首屏、切校、翻页、热门双请求、搜索、详情的冷/热耗时、云函数/DB 请求数、响应字节和索引；按 `docs/PHASE3_BATCH2A_PERFORMANCE.md:10-40`。仓库无真实云端耗时与字节基线，不写速度提升比例。

## 6. 复用与扩展清单

| 能力 | 分类、修改位置（仅方案） | 字段/权限/兼容风险与验收 |
| --- | --- | --- |
| 本校帖子/派单/板块/热门/周边 | **直接复用**页面、`home-service/post-list-service/content-list-service`、`getPublicContent`、`ss` 共用模型；按现有校筛选和卡片投影。 | A/B/preparing 校隔离、20 条翻页、点赞收藏状态、派单摘要、返回详情测试；不把首页改推荐流。 |
| 内容学校与切校 | **小幅扩展** `school-context-service`、各页面列表状态：逐入口核实切校刷新和 URL 学校。 | `currentSchoolId` 只决定本校查询；`content.schoolId` 决定详情/治理。旧内容缺校不猜天美。 |
| 搜索范围/对象 | **需要调整** `plate4`、`plate1`、`post-list-service`、`getPublicContent`；补标题/板块/标签/用户对象时按独立接口/投影设计。 | `searchLogs.schoolId` 取实际搜索范围；旧日志若已错校只作为测试数据处理；跨校搜索需权限、学校状态和结果学校标签。测 A 用户浏览 B、搜索记录/热词归 B。 |
| 人工置顶与运营轮播 | **需要新增/小幅扩展** 管理配置动作、`home-service`、列表排序。 | 真置顶需学校/HQ 作用域、期限、状态/优先级、审计；旧“浏览量前五”可保留为热门摘要但不能冒名运营置顶。轮播旧 `lunbotu3` 学校名/ID 混用需兼容。 |
| 大学圈分发 | **未来新增** 单 `ss` 内容的分发字段、`publishPost` 服务端写入、`getPublicContent` 新 scope、Service/入口 Page。 | 原 `schoolId` 不变，旧无标志内容仅本校；互动/通知共用；原校治理、HQ 全局。需产品决定帖子与派单资格、展示/排序与学校状态策略。 |
| 索引/性能 | **待云端确认** 云数据库索引与权限、真实请求链路，保留批量状态和并行加载。 | 不为预期加速先改权限或引入缓存系统；按真实数据验证候选索引、深页与搜索正则。 |

## 7. 建议开发依赖顺序与产品确认

**顺序**：E0 核实真实数据、权限、索引及性能基线 → E1 修正搜索日志学校语义和跨校路由遗漏（独立回归） → E2 明确搜索对象/范围并分批扩展，保持本校默认 → E3 确定运营置顶/公告配置权限后实现 → E4 在身份、治理和分发资格契约稳定后实现大学圈单记录 scope → E5 有足够真实样本再评估推荐或直读路径。各阶段单独提交、可按模块回退，不迁移 `ss` 或重写页面。

**需产品负责人确认**：

1. 大学圈是否首期只允许普通帖，派单能否主动同步？老内容是否可补开启/关闭分发、由谁批准？
2. 学校暂停/关闭、帖子被举报/待审时，大学圈可见性如何处理？原校与 HQ 的治理优先级如何显示？
3. 大学圈排序先只用时间倒序，还是要运营精选？是否需要每校曝光平衡？V1 仍不做推荐主 Feed。
4. “置顶”指人工运营位、热门摘要，还是两者并存？HQ 与学校置顶位、有效期及冲突优先级如何定？
5. 搜索首批是否覆盖标题、正文、评论、板块、标签和用户昵称全部对象？跨校搜索开放时，结果按学校分组还是统一混排？
6. 轮播、板块配置在无该校记录时是否隐藏，或允许总部通用内容回退？`preparing` 学校是否同样展示。
