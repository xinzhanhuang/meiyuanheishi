# Phase 3 Batch 2-A：公开内容读取字段契约

状态：静态源码审计完成；真实云数据样本、集合权限与双账号验证待完成。本批只定义契约，不修改读取代码、集合、云函数或 UI。

## 来源与内容类型

| 集合 | 判别方式 | 实际形态 |
|---|---|---|
| `ss` 普通帖子 | 新记录 `postType=post`；旧卡片常以 `ss_xx.orderdetail.openlocationtitle` 为空区分 | 顶层 `_id/schoolId/time/status/moderationStatus/authorId/authorSchoolId/postType/voteOption/votepeopleNumber`；正文、作者展示、图片、评论、点赞等在 `ss_xx`。活动可能有 `postType=activity`、`isActivity/isover`，仍按普通内容展示。 |
| `ss` 派单 | 新记录 `postType=order`，旧逻辑按 `ss_xx.orderdetail.openlocationtitle` 非空识别 | 与普通帖子共用 `ss_xx`，另含 `orderdetail` 的标题、酬金、状态、详细位置和双方联系方式。不得因两类内容同集合而共用完整文档响应。 |
| `tianmeizhoubian` | 顶层 `postType=zhoubian`；`ss_xx.zilei` 为 0 店铺、1 资料、2 课程，`ss_xx.type` 为子类 | `ss_xx` 包含 `zbtitle/nr/tp/lianxi/weizhi/latitude/longitude/link/fujian/remark_num/checked` 及互动字段。编辑页还读取原记录。 |

`publishPost` 把 `schoolId` 写在顶层和 `ss_xx.schoolId`，作者旧文档 ID 仍在 `ss_xx.lzid`；`tianmeizhoubian` 新发布先写 `checked=false`。旧记录可能缺顶层新字段，服务端读取须按已确认的学校字段处理，缺学校不得猜测 `tjarts`。本批不改任何存储结构。

## 分类约定

- **公开（P）**：允许普通用户读取，但仍须校验学校、内容可见状态及周边审核状态。
- **当前用户派生（S）**：只返回服务端按可信微信身份计算的 `liked/bookmarked` 等布尔值，不返回全体用户 ID 数组。
- **内部（I）**：查询、旧业务关联或治理所需，原则上不放入公开响应；旧页面依赖需在 B/C 批适配。
- **受限（R）**：仅服务端确认当前操作者是该派单发布者或**当前**接单人后返回，重新开放后原接单人立即失权。
- **分类待核（Q）**：周边内容现有页面明确公开展示的商家联系/位置/附件字段，需按内容类型和产品意图确认，不能套用派单权限，也不能无条件公开。

客户端字段投影和页面隐藏均不构成权限控制。以下是**响应白名单**，不是数据库字段删除方案；未列字段默认不返回。

## 五种响应白名单

下表使用当前页面所需的旧字段路径描述响应形状，B/C 实施时可由 Service 做轻量适配，不要求改 WXML。

| 响应 | 可返回字段 | 不能随文档返回的字段 |
|---|---|---|
| 首页列表（`ss`） | P：`_id, schoolId, postType, time, authorSchoolId, ss_xx.schoolId/authorSchoolId, firsttime, nr, tp, tuswiper, userphoto, username, gender, zhuanye, niming1, choosetitle, isover, look, dianzannb, huifunb`；派单卡片另含 `orderdetail.openlocationtitle/ordertitle/jg/takeorder`；投票卡片含 `voteOption` 的公开选项与必要计数；只取**至多前三条**评论预览的 `name/wbnr/tp/pldianzannb`；S：`liked`、必要时 `bookmarked`。置顶列表是更小的 `_id/schoolId/nr/look` 摘要。 | `_openid`、完整 `dianzanid/Mazhu`、举报人数组、完整评论树、派单私密字段。 |
| 帖子列表（板块、搜索、热帖，含周边列表） | `ss` 复用首页普通帖摘要及相应排序计数；搜索保留 `choosetitle`。周边列表 P：`_id/schoolId/time/postType, ss_xx.zilei/type/checked/zbtitle/jg/tp/fujian` 的公开文件名、`remark_num/int/percent/dianzannb`；店铺卡片的 `weizhi` 为 Q。S：`liked`。 | 完整正文以外的管理字段、参与者 ID 数组、周边 `lianxi/latitude/longitude/link/fujian.fileID` 在完成 Q 分类前不进入列表。 |
| 派单列表 | P：首页摘要中的身份展示、正文、图片与评论预览，加 `orderdetail.openlocationtitle/ordertitle/jg/takeorder`；S：`liked/bookmarked`。 | `orderdetail.lianxi/weixin/starPOINT/endPOINT/takeorderphone/takeorderid` 及任何能间接推断详细位置或联系方式的字段。 |
| 帖子详情 | P：`_id/schoolId/postType/time/authorSchoolId`，公开作者展示、`ss_xx.nr/tp/tuswiper/choosetitle/isover/firsttime/look/dianzannb/huifunb`，完整**公开评论及回复展示字段**（如 ID、作者显示名、内容、图片、时间、点赞数和回复关联），`voteOption/votepeopleNumber/isEnd`、举报总数 `jubao[1]`；S：`liked/bookmarked`，投票状态继续由现有投票接口取得。旧 `lzid` 若页面仍用来跳转作者主页，可在兼容期返回，但不能作为授权凭证。 | `_openid`、完整 `dianzanid/Mazhu`、`jubao[0]`、评论点赞者 ID 数组、内部审核或处罚资料。 |
| 派单详情 | 帖子详情的必要公开字段，加 P：`orderdetail.openlocationtitle/ordertitle/jg/takeorder`；R：`orderdetail.starPOINT/endPOINT/lianxi/weixin/takeorderphone/takeordername`，仅双方可见。旧 `takeorderid` 由服务端用于判权；若现有页面跳转仍需该值，C 批应优先改为服务端派生 `isCurrentTaker`，不把它当授权凭证。 | 对普通访客及原接单人：所有 R 字段；对所有普通读取：完整内部参与者、举报者、权限判断资料。 |

周边详情虽不在上述五种指定响应中，C 批必须单列 `zilei=0/1/2` 的 Q 字段核定：当前页面显示 `lianxi`、`weizhi/latitude/longitude`、`link`、`fujian`。店铺公开营业位置与派单履约地址语义不同；资料附件 `fileID` 还需确认下载授权。未经确认不能以完整 `ss_xx` 下发。

## 页面字段依赖与兼容要求

| 使用处 | 当前依赖 | B/C 批保留方式 |
|---|---|---|
| `index/index`、`components/post-item` | 作者展示、跨校标签、正文、完整图片/轮播、前 3 条评论预览、投票选项、计数、派单标题/酬金/接单状态、`love` | 同批返回摘要与 `liked`，Service 适配现有卡片字段；`tp2.loaded` 是本地加载状态，不入数据库响应。首页两种列表的现有页面缓存继续使用。 |
| `plate1/plate4/zuiretiezi` | 相同卡片字段、学校、排序计数；`love()` 从 `dianzanid` 求值；部分跳转传 `_openid/lzid/takeorderid` | 批量计算 `liked`；核对跳转只用内容 ID 与学校，旧作者文档 ID 仅在确实需要公开主页入口时短期兼容。 |
| `tools/tools` | 每页 20 条、封面 `tp[0]`、标题/价格、店铺地址、附件名称、评分与点赞数 | 保持分页、排序、封面与评分；Q 字段先核定，再确定公开响应。 |
| `plate2`、`utils/plate2-data` | 完整评论/回复、图片、投票、点赞/收藏状态、举报计数、派单状态及联系方式 | 评论展示字段保留，参与者 ID 数组改为服务端派生布尔值；派单 R 字段按身份返回，现有 WXML 条件可因字段缺失而隐藏。 |
| `plate-zhoubian` | 周边正文、附件、联系/位置、评分、评论、点赞；详情和编辑共用记录 | 普通详情与本人编辑读取分开授权；公开 Q 字段先核定。 |
| `post-zhoubian` 编辑入口 | 页面直接读取原 `tianmeizhoubian` 文档 | C 批由 Service 取得经服务端确认的本人编辑视图，不将编辑字段混入普通详情。 |
| `plate3`、`my/wd` | `users.wenzhang` 摘要的 `id/postId/schoolId/type/nr/zbtitle/tp/time/weigui/zilei`；`message/dzmessage` 长度作未读数 | **不拆除** `users.wenzhang` 或原文章数量/发布记录；`publishPost`、`delete` 对摘要的写入保持。Batch 1 消息监听、通知卡片、角标保持原样。 |

源码中未发现独立的“历史发文总数”字段；当前文章记录由 `users.wenzhang` 提供，`publishPost` 最多保留最近 50 条。因此现有页面若显示其长度，含义是**当前保留的记录数**，不能未经另行设计称为累计发文总数。本批不改变这一旧功能。

### 必须先解决的旧调用依赖

- `plate2` 当前把整个 `ss_xx.Mazhu` 传给 `fbpl` 决定评论通知对象。C 批若停止返回该内部数组，须让云函数从可信帖子读取通知对象；只改变通知对象来源，不改评论结构或通知 UI。此依赖未解决前不能切断数组以免丢通知。
- `love()`、详情点赞/收藏状态依赖完整 `dianzanid/Mazhu`；B/C 批需在**每页一次**服务端读取中对已取出的帖子批量计算状态，不能每张卡片另调云函数。
- `plate2` 派单编辑依赖本人 `lianxi/weixin`；C 批的作者授权响应必须保留这些输入值。发布者与当前接单人的判断必须读服务端帖子及可信微信操作者，不能信任分享参数中的 `lzid/takeorderid`。

## B/C 批边界与安全规则

**Batch 2-B（列表）**：新增公开内容读取云函数的分页列表入口；收口 `home-service`、`post-list-service` 与 `tools` 列表直读；保留原排序、分页与页面缓存，不改 UI、数据模型、发布/评论/派单写入。返回上述摘要及当前用户状态。首页置顶、板块、搜索、周边列表逐条对照验收。可先实现 `ss`，再实施周边 Q 字段核定后的列表。

**Batch 2-C（详情）**：同一读取入口增加详情、本人编辑视图和派单受限字段授权；收口 `post-service.getPost` 与周边编辑直读。同步处理上述 `Mazhu` 通知对象来源依赖，避免评论通知退化。不得顺带重构帖子、派单、评论模型或 `_id/lzid`。消息监听与 UI 不动。

线上数据库规则待核查：`ss`、`tianmeizhoubian` 均混有普通用户不应直接拿到的字段。B/C 部署前须确认普通客户端**不能绕过读取 API 取得完整文档**，写入仍限受信云函数，管理读权限按角色和学校隔离。规则必须在云开发控制台用两个账号测试；前端 `.field()` 不是保密边界。本批不调整线上权限。
