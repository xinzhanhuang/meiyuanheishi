# 黑市 2.0 多校内容归属与社区操作接口审计

日期：2026-10-08。**只读源码审计，未改业务代码、数据库、云函数或权限，未部署、未提交。**依据为 [PROJECT.md §3.4、§5、§19](../PROJECT.md)、[H4 任务拆解](BLACKMARKET_2_0_H4_DEVELOPMENT_TASKS.md)、[H4-0 基线](BLACKMARKET_2_0_H4_0_BASELINE_REPORT.md) 和 [旧功能回归测试](../tests/legacy-user-regression.test.js)。下述“已确认”均指当前本地源码；云端版本及真实权限仍未核实。

## 1. 判断基准与结论

- `homeSchoolId` 是人的学校；`currentSchoolId` 是浏览上下文；**内容顶层 `schoolId` 是帖子/派单/周边归属与治理范围**。旧 `ss_xx.schoolId` 仅作已有数据镜像兼容。跨校内容操作应携带目标内容的学校；云函数按数据库实际内容核对，不能用浏览学校替代。[PROJECT §3.4、§5](../PROJECT.md)
- 本地代码中，发帖从锁定的发布学校送云端并验证 `active/preparing`；评论、回复、点赞、收藏、投票、接单、编辑/删除、举报多数在写入前读取目标文档学校，缺校拒绝、显式不符拒绝。**但大多数服务端匹配函数允许客户端省略 `schoolId` 后按实际内容继续操作**，所以“客户端必须明确给校”尚非统一服务端契约。[`dianzan:10–18`](../cloudfunctions/dianzan/index.js)、[`fbpl:82–107`](../cloudfunctions/fbpl/index.js)
- 最大实际问题集中于：周边编辑可因请求参数改写内容学校；部分列表点赞/内部跳转依赖浏览学校；旧 `system.glids` 管理/删评论路径不按目标校授权；旧限制检查有的按内容校、有的只看全局限制。后两项与 H4 主持人权限和校内冻结上线直接相关。[`publishPost:117–127`](../cloudfunctions/publishPost/index.js)、[`post-service:48–83`](../miniprogram/services/post-service.js)、[`delete:21–29,119–145`](../cloudfunctions/delete/index.js)

## 2. 逐操作调用链与内容学校校验

| 操作 | 页面 → Service 传校 | 云函数如何确定实际学校及写入 | 结论/兼容边界 |
|---|---|---|---|
| 普通帖/派单发布 | [`post/post.js:524`](../miniprogram/pages/post/post.js) 进入页时锁 `publishSchoolId=app.getCurrentSchoolId()`；[`post-service:85–90`](../miniprogram/services/post-service.js) 缺校拒绝；`runPublishTask` 提交显式 `schoolId` | [`publishPost:56–99`](../cloudfunctions/publishPost/index.js) 用可信 OpenID 找作者，向 `schools` 校验请求学校为 `active/preparing`，写顶层和 `ss_xx.schoolId`；`authorSchoolId` 单独从用户取得；普通帖与派单同写 `ss` | **当前浏览学校仅作为发布时选定目标，进入页后锁定；不得改用 `homeSchoolId` 或默认 `tjarts`。**旧帖子/派单字段及 `users.wenzhang` 发布记录应保留。[`publishPost:148–185`](../cloudfunctions/publishPost/index.js) |
| 周边发布/编辑 | [`post-zhoubian.js:742–768,844`](../miniprogram/pages/post-zhoubian/post-zhoubian.js) 新发用当前浏览校，编辑优先页面传来的 `schoolId`；仍走 `post-service.publishPost` | 新发同样校验 `schools`；编辑先按 `editId` 读 `tianmeizhoubian` 并验作者，随后用请求构造的 `commonFields.schoolId` 覆写旧文档，[`publishPost:117–127`](../cloudfunctions/publishPost/index.js) | **P0：编辑没有锁定数据库中的原始学校**，可把已有周边内容转到另一有效学校。服务端编辑时对比原始 `schoolId`/旧镜像与请求，保持原归属；只改校验/写入学校字段，不改旧编辑表单和 UI。 |
| 普通帖评论/回复 | [`plate2-comments:80`](../miniprogram/utils/plate2-comments.js) 从详情 `this.data.schoolId` 经 [`comment-service:15–22`](../miniprogram/services/comment-service.js) 送 `fbpl`；消息/分享入口由 [`plate2-lifecycle:9–15`](../miniprogram/utils/plate2-lifecycle.js) 取链接内容校 | [`fbpl:75–109`](../cloudfunctions/fbpl/index.js) 按 `ssid` 读 `ss` 或旧 `tj`，顶层优先、旧镜像其次；缺校拒绝，请求校不符拒绝，重写评论自身 `schoolId`，并以实际校检查限制、写通知链接 | 服务端不把浏览校当内容校；旧 `liuyan/tj` 分支保留。回复目标仍依赖旧评论树/`pd`；父项缺失的通知准确性需另批验证，不因本轮重构评论模型。 |
| 周边评论/回复/评分 | [`plate-zhoubian-comments:24`](../miniprogram/utils/plate-zhoubian-comments.js) 和 [`plate-zhoubian.js:938`](../miniprogram/pages/plate-zhoubian/plate-zhoubian.js) 送详情学校；[`comment-service:24–41`](../miniprogram/services/comment-service.js) 缺校拒绝 | [`fbzbpj:35–53,92–124`](../cloudfunctions/fbzbpj/index.js) 读目标周边/旧留言，实际学校优先，缺校或显式不符拒绝；评分路径也读目标文档 | 归属校校验存在；**校内冻结限制只看全局 `*`**，不是未来本校冻结所需行为。旧周边评价/通知和 `tj` 兼容应保留。 |
| 帖子/评论点赞 | 详情 [`plate2-interactions:48,168`](../miniprogram/utils/plate2-interactions.js) 显式传详情学校；周边详情同理；首页/板块/搜索/热门列表 [`index:737`](../miniprogram/pages/index/index.js)、[`plate1:519`](../miniprogram/pages/plate1/plate1.js)、[`plate4:972`](../miniprogram/pages/plate4/plate4.js)、[`zuiretiezi:620`](../miniprogram/pages/zuiretiezi/zuiretiezi.js) **未传行记录学校**，由 [`post-service:75–79`](../miniprogram/services/post-service.js) 填当前浏览校 | [`dianzan:45–70,122–152`](../cloudfunctions/dianzan/index.js) 在事务中读 `ss/tianmeizhoubian` 真实学校，缺校/显式不符拒绝；参与者用旧 `users._id` 数组，成功点赞后通知用实际校 | **P1 体验风险**：跨校列表/缓存行若与当前浏览校不同，服务端拒绝但列表先乐观变更，部分页面未回滚。最小改为列表传该行 `schoolId` 并校验返回/失败回滚；不改点赞计数/通知旧结构。 |
| 收藏/马住 | [`plate2-interactions:128`](../miniprogram/utils/plate2-interactions.js) 传详情校；[`post-service:69–74`](../miniprogram/services/post-service.js) 显式校缺失时退回当前浏览校 | [`dianzan:184–201`](../cloudfunctions/dianzan/index.js) 事务读 `ss`，按实际学校校验；自己帖子拒绝，`Mazhu` 按旧 `users._id` 切换 | **P1**：内部跨校入口若漏校，退回当前校会使收藏失败；应由调用方必传内容校，并逐步去掉该 Service 兜底。保留旧马住唯一性和评论通知关系。 |
| 投票/查票 | [`plate2-vote:9–15`](../miniprogram/utils/plate2-vote.js) 与 [`plate2-data:32`](../miniprogram/utils/plate2-data.js) 用详情校；[`vote-service`](../miniprogram/services/vote-service.js) 缺校拒绝，提交 `actionVersion:2` | [`VoteOption:55–68,72–129`](../cloudfunctions/VoteOption/index.js) 读 `ss`、选项与票记录，按实际校验证；旧客户端 `actionVersion!==2` 进入 [`legacyVote:32–49`](../cloudfunctions/VoteOption/index.js)，也读真实帖子校但只增计数 | 新链路校隔离明确；**P1 旧协议风险**：legacyVote 不走新版投票记录/唯一性事务，且允许省略请求学校，可能重复计数。先核对旧客户端是否仍在用及线上规则，再做协议兼容收口；不删旧 `VoteRecord` 或把 OpenID 记录直接改成永久 ID。 |
| 派单接单 | [`plate2.js:476`](../miniprogram/pages/plate2/plate2.js)、[`plate-zhoubian.js:1733`](../miniprogram/pages/plate-zhoubian/plate-zhoubian.js) 传详情校；[`post-service:80–83`](../miniprogram/services/post-service.js) 缺校时退回当前浏览校 | [`ordernotice:41–49,78–91`](../cloudfunctions/ordernotice/index.js) 由客户端 `liuyan/postType` 选集合，读取目标文档实际学校并核对；事务内二次查 `takeorder`，写接单人旧 `_id` 和通知实际学校 | **P1**：集合由客户端参数选且未再次核实内容确为派单；可对错误内容尝试接单。最小校验真实类型/旧 `orderdetail.openlocationtitle`，保留 `ss`/周边/旧留言选择和未接单→已接单两态。缺校 Service 兜底应随显式校链路收口。 |
| 取消接单、作者手动设已接单、重新开放 | [`plate2-management:126–142`](../miniprogram/utils/plate2-management.js)、[`plate-zhoubian.js:1667–1690`](../miniprogram/pages/plate-zhoubian/plate-zhoubian.js) 的 `toggleOrder` 显式送详情校；页面保持旧两态按钮 | [`delete:43–59,86–96`](../cloudfunctions/delete/index.js) 读真实文档校并核对；仅旧作者或 `system.glids` 管理员可改；恢复未接单时清接单 ID/电话；云函数可按请求 `takeorder` 设置两态 | **保持旧交互与两态，不增加第三状态。**P1：`system.glids` 全局管理员例外与未来校级主持人权限必须分离；新校内冻结不能只靠全局检查。接单人的取消权限以当前页面/旧服务端规则为准，未从此接口发现独立“接单人取消”动作，需真机核对旧实际路径。 |
| 帖子编辑/删除、评论/回复删除 | [`plate2.js:299,669`](../miniprogram/pages/plate2/plate2.js)、[`plate2-management:170`](../miniprogram/utils/plate2-management.js)、周边详情等显式传详情校；`comment-service.deleteComment` 缺校拒绝 | [`delete:43–109,130–190`](../cloudfunctions/delete/index.js) 读真实文档校核对；内容作者/旧总部管理员可编辑删帖，评论自身/内容作者/旧总部管理员可删评论；删帖同步旧 `users.wenzhang` | 校校验存在。**P1**：`delete.isAdmin()` 只认 `system.glids`，与将来主持人角色体系分离；旧 ID/文章记录必须保留。当前限制检查只看全局冻结且旧管理员绕过，不能直接承接 H3 本校“只能浏览”。 |
| 举报/管理员举报处理 | [`plate2-management:77`](../miniprogram/utils/plate2-management.js) 与周边页传详情校；[`post-service:59–67`](../miniprogram/services/post-service.js) 默认加当前浏览校，显式参数覆盖 | [`jubao:39–66`](../cloudfunctions/jubao/index.js) 事务读目标 `ss/周边` 真正学校并核对，使用可信操作者旧 `_id` 防重复；[`jubaoplus:21–48`](../cloudfunctions/jubaoplus/index.js) 仅旧 `system.glids` 全局管理员，读目标校核对，但未按学校角色授权 | 普通举报旧计数/通知保留。**P1**：`jubaoplus` 不能直接作为新校园主持人接口；若未来复用，必须由服务端按内容校和角色动作授权，不能只靠页面隐藏按钮。 |

## 3. 按风险等级的最小修复建议

### P0：已确认的归属/权限正确性问题，相关功能扩展前处理

1. **周边编辑可改变已有内容所属学校。**`cloudfunctions/publishPost/index.js` 的 `resolveActiveSchoolId` 先验证请求校，编辑分支仅验作者，更新时直接带入请求的 `commonFields.schoolId`（行 83、117–127）。建议编辑时先从旧文档取顶层/旧镜像学校，显式不符拒绝，并保留原 `schoolId` 与 `ss_xx.schoolId`；测试 A 校作者伪传 B 校、A/B/preparing 正常编辑、旧缺字段记录。不得改新发跨校发布规则。
2. **旧全局管理员通道不可直接授给校园主持人。**`delete/index.js:21–29,57,120,129` 与 `jubaoplus/index.js:21–48` 使用 `system.glids` 全局权限；`adminAction` 当前跨校角色判断另有目标校校验。H4-1～H4-4 必须明确新角色不能经旧名单/页面路径获得跨校删除或举报处置。保留旧 HQ 路径，按目标内容学校另建/接入校级服务端授权；A 校管理 B 校拒绝、HQ 允许。

### P1：明确的跨校体验或未来校内处罚风险，按对应操作批次最小收口

1. **列表点赞从浏览校补校**：四个列表调用点未传行 `schoolId`，`post-service.toggleLike` 用 `app.getCurrentSchoolId()`。服务端能拒绝不符，故不是已证实跨校写入越权；但跨校/旧缓存行可能点赞失败、乐观计数不同步。仅从目标卡片传真实行校，失败回滚；不新增网络请求或改旧计数协议。
2. **内部跳转缺校被包装为浏览校**：[`util.getPostTargetUrl:304–318`](../miniprogram/utils/util.js) 的 `target.schoolId || getActiveSchoolId()` 用于首页、搜索、热门、板块、个人发布、管理等若干入口；消息页优先传消息校。跨校个人记录/管理/消息旧数据缺校时，链接可能标错 A 校，详情服务端 [`getPublicContent:205–224`](../cloudfunctions/getPublicContent/index.js) 会拒绝 B 内容，导致打不开。逐入口从卡片/消息实际内容取校；无法可靠取得时明确提示，不猜浏览校；保留外部分享进入 B 后切浏览校、内部跳转不切校的规则。
3. **部分 Service 对跨校互动的浏览校兜底**：[`post-service:69–83`](../miniprogram/services/post-service.js) 的收藏/点赞/接单/举报/管理 API 缺显式校时回退当前校；详情现有调用多传校，但旧入口或新跨校混合列表易漏。先补调用方显式内容校并做 A 浏览、B 内容的允许/拒绝测试，再收紧 Service；保留旧方法签名和页面交互。
4. **校内冻结尚不能覆盖社区操作**：`publishPost/fbpl` 查本校范围，`fbzbpj/dianzan/VoteOption/ordernotice/delete/jubao` 等只认全局限制（见 [H4-0 §4](BLACKMARKET_2_0_H4_0_BASELINE_REPORT.md)）。H4-5～8 按服务端读取的真实内容学校逐入口补限制，通知/申诉/登录例外保留；全入口通过前不得启用新校内冻结。旧 `emergency_freeze` 全局记录沿原语义读取，不批量迁移。
5. **投票旧协议与派单类型校验**：`VoteOption.legacyVote` 有真实学校检查，但缺新版唯一性；`ordernotice` 有学校检查，但集合/类型由请求控制。各自做最小兼容校验与双账号并发回归，不能借学校收口重做投票或派单模型。

### P2：合理的历史兼容或仅待云端验证

- 云函数的 `DEFAULT_SCHOOL_ID='tjarts'` 常量在上述几个文件可见，但所查匹配函数实际使用数据库字段且缺校拒绝；**本轮未找到这些常量成为有效归属兜底的调用**。不因常量存在就声称仍将未知校写为天津美院。[`dianzan:7–18`](../cloudfunctions/dianzan/index.js)
- `fbpl/fbzbpj/delete` 保留旧 `tj/liuyan` 和 `ss_xx.schoolId` 读取；`users._id` 仍用于旧评论/点赞/马住/接单/举报关联。这是兼容合同，新功能另用永久 `userId`，不全局替换、不迁移旧数据。
- 真实云函数版本、数据库读写规则、`schools` 文档形态及旧内容缺顶层学校的数量均**未核实**；当前本地代码校验不能证明线上可被普通账号调用/绕过或旧数据实际受影响。[H4-0 §2](BLACKMARKET_2_0_H4_0_BASELINE_REPORT.md)

## 4. 回归与验证清单（本轮未执行线上写入）

1. A 校浏览时操作 B 校帖子：详情评论/回复、点赞/取消、收藏/取消、投票、举报、派单接单/重开均使用 B 的真实 `schoolId`；错误标 A 时服务端拒绝且页面状态回滚。A、B 与 `preparing` 校分别测。
2. 发布页进入时锁目标校；切浏览校不改变已锁目标。服务端仅写请求明确且允许的学校，`homeSchoolId` 不变；周边编辑伪改学校必须拒绝。
3. 派单仅两态：首次接单成功、重复/并发接单拒绝、作者手动已接单与恢复未接单、恢复后旧接单人重新读取私密字段拒绝；保留旧通知和联系方式展示条件。
4. 首页/板块/搜索/热门列表与消息、收藏、个人发布进入 B 内容时，链接带 B 校；内部跳转后浏览校仍为 A，外部分享落地才可把浏览校设 B。缺校旧记录提示无法确定，不猜 `tjarts`。
5. 校内冻结未来启用前：A 校所有社区写入拒绝，B 校正常；登录、浏览、处罚通知、申诉和必要账号安全可用。普通用户、旧 HQ、A/B 混合主持人逐动作允许/拒绝，防旧 `glids` 通路扩权。
6. 已有无云测试覆盖部分学校传参、发帖记录、点赞/马住切换和一次接单，[本地回归文件](../tests/legacy-user-regression.test.js)；**页面真实乐观回滚、云端权限、并发、通知、旧数据样本和部署版本仍待真机/云端核实**。

## 5. 保留旧版行为的界线

保留普通帖与派单同属 `ss`、派单“未接单/已接单”两态、作者手动调整/恢复、旧评论树和通知卡片、点赞/马住数组及 `users.wenzhang`、旧 `tj` 留言兼容、旧 `_id` 业务数据读取。学校收口只修正**目标内容归属传递与服务端授权**，不改变按钮/UI、计数含义、接单联系方式显示规则或新增第三状态。新增主持人权限与永久 `userId` 使用按 H4 独立批次推进，不在本审计中实施。
