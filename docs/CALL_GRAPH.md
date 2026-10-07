# Phase 0 调用关系与核心链路

静态扫描说明：动态函数名、变量集合名以及间接封装调用需结合运行时验证。`cloud-call.js` 使用动态 `name`。

## 云函数入口、集合和直接调用方

| 云函数 | 集合字面量 | 直接调用方（含封装） |
|---|---|---|
| `AiNews` | `ssss` | 未检出静态直接调用/定时或间接入口 |
| `VoteOption` | `VoteOption`, `VoteRecord`, `ss`, `user_restrictions`, `users` | `miniprogram/services/vote-service.js` |
| `adminAction` | `admin_logs`, `admin_roles`, `appeals`, `moderation_requests`, `system`, `user_restrictions`, `users` | `miniprogram/services/admin-service.js` |
| `aggregateSearchKeywords` | `searchLogs`, `search_keywords` | 未检出静态直接调用/定时或间接入口 |
| `checkImg` | 动态/无字面量 | `miniprogram/utils/plate2-images.js`, `miniprogram/pages/post-zhoubian/post-zhoubian.js`, `miniprogram/services/comment-service.js` |
| `checkStr` | 动态/无字面量 | `miniprogram/pages/post-zhoubian/post-zhoubian.js`, `miniprogram/services/comment-service.js` |
| `checknotice` | `system`, `users` | 未检出静态直接调用/定时或间接入口 |
| `delete` | `system`, `user_restrictions`, `users` | `miniprogram/pages/plate3/plate3.js`, `miniprogram/services/post-service.js`, `miniprogram/services/comment-service.js` |
| `dianzan` | `ss`, `user_restrictions`, `users` | `miniprogram/pages/tools/tools.js`, `miniprogram/services/post-service.js`, `miniprogram/services/comment-service.js` |
| `fbpl` | `user_restrictions`, `users` | `miniprogram/services/comment-service.js` |
| `fbzbpj` | `tianmeizhoubian`, `user_restrictions`, `users` | `miniprogram/services/comment-service.js` |
| `getSearchSuggestions` | `searchLogs` | `miniprogram/services/post-list-service.js` |
| `getTagPostCount` | `ss` | `miniprogram/services/post-list-service.js` |
| `getnewlines` | `fetch_states`, `work_queue` | 未检出静态直接调用/定时或间接入口 |
| `getphone` | `users` | `miniprogram/pages/my/set/set.js` |
| `getworkmessage` | `ss`, `system`, `users`, `work_queue` | `miniprogram/services/post-service.js`, `miniprogram/services/work-service.js` |
| `jubao` | `user_restrictions`, `users` | `miniprogram/services/post-service.js` |
| `jubaoplus` | `system`, `users` | `miniprogram/pages/tools/tools.js`, `miniprogram/services/post-service.js` |
| `login` | `schools`, `searchLogs`, `users` | `miniprogram/app.js`, `miniprogram/pages/message/dianzan/dianzan.js`, `miniprogram/pages/message/xiaoxi/xiaoxi.js`, `miniprogram/pages/my/wd/wd.js`, `miniprogram/pages/my/set/set.js`, `miniprogram/pages/index/index.js`, `miniprogram/pages/post-zhoubian/post-zhoubian.js`, `miniprogram/services/user-service.js` |
| `look` | `tianmeizhoubian` | `miniprogram/services/post-service.js` |
| `ordernotice` | `user_restrictions`, `users` | `miniprogram/services/post-service.js` |
| `publishPost` | `VoteOption`, `schools`, `ss`, `tianmeizhoubian`, `user_restrictions`, `users` | `miniprogram/services/post-service.js` |
| `update_post_status` | `system`, `tianmeizhoubian`, `users` | 未检出静态直接调用/定时或间接入口 |

## 前端直接云数据库位置
- `miniprogram/app.js`：307
- `miniprogram/pages/my/about/about.js`：1
- `miniprogram/pages/my/set/set.js`：1
- `miniprogram/pages/post-zhoubian/post-zhoubian.js`：7
- `miniprogram/pages/tools/tools.js`：2
- `miniprogram/services/home-service.js`：1
- `miniprogram/services/post-list-service.js`：1
- `miniprogram/services/post-service.js`：6
- `miniprogram/services/school-service.js`：16
- `miniprogram/services/user-service.js`：5
- `miniprogram/services/work-service.js`：1

## 核心业务链路（源码静态重建）
| 操作 | 前端入口 / 服务 | 云函数 / 集合 |
|---|---|---|
| 发帖/派单发布 | `pages/post/post.js`、`services/post-service.js` | `publishPost` → `users`、`ss`、`VoteOption`；周边内容走 `tianmeizhoubian` |
| 展示/详情 | `pages/index/index.js`、`services/home-service.js`、`post-list-service.js`、`pages/plate2/plate2.js` | 前端读取 `ss`；学校过滤由 `school-query-policy.js` 处理 |
| 评论/回复 | `pages/plate2/plate2.js`、`utils/plate2-comments.js`、`services/comment-service.js` | `fbpl` → `ss.ss_xx.huifunr`、`users` 通知字段 |
| 举报 | `pages/plate2/plate2.js`、`services/post-service.js` | `jubao`/`jubaoplus` → 帖子举报字段；管理 `adminAction` 查看/处理 |
| 删除/撤回 | `pages/plate2/plate2.js`、`services/post-service.js`、`comment-service.js` | `delete` → `ss`/`tianmeizhoubian`、`users`；管理 `adminAction` 可审核/隐藏 |
| 派单接单/重开 | `pages/plate2/plate2.js`、`utils/plate2-management.js` | `ordernotice`/`delete`，`ss.ss_xx.orderdetail` |
| 点赞/收藏 | `post-service.js`、`comment-service.js`、`utils/plate2-interactions.js` | `dianzan` → `ss`、`users` |
| 投票 | `vote-service.js`、`utils/plate2-vote.js` | `VoteOption` → `VoteOption`、`VoteRecord`、`ss` |
| 消息 | `pages/message/*`、`message-service.js`、`user-service.js` | `users` 内嵌消息字段、`checknotice`/`ordernotice` 等 |
| 管理/申诉 | `pages/admin-governance`、`audit-list`、`my/appeal`、`admin-service.js` | `adminAction` → `admin_roles`、`admin_logs`、`user_restrictions`、`appeals`、`moderation_requests` |

### 帖子全程定位
发布 `post.js → post-service.js → publishPost → ss`；展示 `index.js → home/post-list-service.js → ss`，详情 `plate2.js → post-service.js → ss`；评论 `plate2-comments.js → comment-service.js → fbpl → ss.ss_xx.huifunr/users`；举报 `post-service.js → jubao/jubaoplus → ss`；删除 `post-service.js → delete → ss/users`。管理审核另走 `admin-service.js → adminAction → ss/admin_logs`。

### 云函数之间
源码中多数云函数直接访问集合与微信消息 API；未检出稳定的函数对函数调用主链。`getworkmessage` 可由定时/手动触发，静态前端调用不一定覆盖部署触发器。

## 动态集合参数与写入核对
- `adminAction` 的 `collectionName` 在帖子治理路径选择 `ss` / `tianmeizhoubian`，同时写 `admin_logs`、角色、限制、申诉和治理请求。
- `delete`、`dianzan`、`jubao`、`ordernotice` 根据类型选择帖子集合；`jubaoplus` 以 `event.type` 作为集合名，需专项核实白名单。
- `fbpl` / `fbzbpj` 的 `ku` 指向 `ss` / `tianmeizhoubian`；评论直接写入帖子内嵌数组，并更新 `users` 的通知数据。
- `publishPost` 写 `ss` 或 `tianmeizhoubian`，投票帖同时写 `VoteOption`，并更新 `users` 发布列表。
- `getworkmessage` 从 `work_queue` 消费后写 `ss`；`getnewlines` 写 `work_queue` 与 `fetch_states`。这条外部内容链路不应自动继承到 2.0。
- `look` 的 `target.collection` 为动态选择；需要结合函数内映射核验。

## 权限判断分布
- `adminAction`：由微信上下文找 `users`，读 `admin_roles` / `system.glids`，执行角色、权限、学校范围判断；高权限变更写 `admin_logs`。
- `publishPost`、`fbpl`、`dianzan`、`VoteOption`、`jubao`、`ordernotice` 等各自查询 `user_restrictions`；判断逻辑分散。
- `delete` 仍单独依赖 `system.glids` 判断管理员，作者判断依赖 `ss_xx.lzid`。
- 前端的按钮显隐和派单字段显隐仅是展示层；云端数据库安全规则未随源码提供，无法据此证明敏感字段已受保护。
