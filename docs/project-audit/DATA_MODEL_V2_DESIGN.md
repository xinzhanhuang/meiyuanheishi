# 集美Hi市 2.0｜目标数据模型设计（Draft for Review）

> **状态**：设计草案，**未实施任何代码改动**。
> **前提**：全新项目，线上无历史数据、无旧版客户端；因此不需要双向迁移脚本，
> 只需保证"分阶段切换期间应用仍可运行"。
> **原则**：以当前在跑的最新功能为准（发帖、派单、评论 V2、投票、马住、收藏、举报、
> 治理、申诉、通知、多校园、RBAC），不为不存在的旧数据保留兼容分支。
>
> 生成日期：2026-11-12

---

## 1. 现状问题清单

| # | 问题 | 证据 |
|---|---|---|
| 1 | 帖子集合叫 `ss`，业务字段嵌在 `ss_xx.ss_xx`，页面里 200+ 处 `ss_xx.ss_xx.xxx` | `getPublicContent` / `plate2` |
| 2 | 旧字段名：`lzid`(作者)、`dianzanid`(点赞数组)、`Mazhu`(马住数组)、`huifunb`(评论数)、`jubao`(举报数组/计数)、`zbtitle`/`zilei`/`sstype`/`niming1` | 全仓 78/27/18/124/75 处 |
| 3 | 双主键：`users` 文档 `_id` 与业务 `userId` 并存，历史代码用 `_id` 兜底 | `login`、`dianzan`、`delete` |
| 4 | 通知塞在 `users.message[]` / `users.dzmessage[]` 内嵌数组，三处写入方（fbpl / adminAction / dianzan） | `users` 文档体积随使用膨胀 |
| 5 | 计数内嵌在帖子文档（`dianzannb` / `huifunb` / `look`），并发已改为原子 inc，但字段散落 | `comment-count.js` |
| 6 | 举报既存数组（`ss_xx.jubao = [reporters, count]`）又有独立 `comment_reports`，语义不统一 | `jubao` / `comment-governance` |
| 7 | 轮播图集合名 `lunbotu3`、系统配置 `system/system01`，命名无规范 | `home-service`、`login` |

---

## 2. 目标集合

```
posts               帖子（普通帖 / 派单）
users               用户（_id = userId）
user_masks          马甲（1 主 + 2 马甲）
post_comments       评论（一级 / 二级）
post_reactions      互动（点赞 / 收藏 / 马住 统一）
post_reports        举报（帖子 / 评论 / 用户 统一）
notifications       站内通知
notification_signals 红点信号（保留现有设计）
admin_roles         授权（仅 v2 schema）
admin_logs          审计日志
schools             学校
appeals             申诉
moderation_requests 总部审批（封禁/解冻）
host_applications / campus_auth / host_assessments / spam_samples / growth_events / search_logs / announcements / banners
```

> 保留但建议改名：`lunbotu3` → `banners`，`searchLogs` → `search_logs`，
> `post_comments` → `comments`（可选，改名成本低但会牵动 200+ 处引用，建议与本次一起定）。

---

## 3. 核心 schema

### 3.1 `posts`

```jsonc
{
  "_id": "pst_xxx",                  // 业务 ID，建议 pst_ 前缀
  "schoolId": "tjarts",              // 内容所属学校（治理权归属）
  "authorSchoolId": "tjarts",        // 作者身份学校（跨校标识用）
  "authorId": "81501870",            // 业务 userId，永远不写 _id / openid
  "identityId": "81501870",          // 主身份为 userId；马甲为 mask id
  "isMask": false,
  "type": "post",                    // post | order | activity
  "status": "active",                // active | hidden | deleted
  "moderation": {
    "status": "active",              // active | pending_review | hidden | deleted
    "reason": "",
    "source": "",                    // report_threshold | admin | ai
    "moderatedAt": 0,
    "moderatorId": "",
    "restoredAt": 0
  },
  "content": {
    "title": "",                     // 派单标题 / 帖子可空
    "text": "正文",
    "images": ["cloud://..."],
    "swiper": false,                 // 是否轮播展示（原 tuswiper）
    "section": "二手闲置",            // 原 choosetitle
    "tags": ["考研"],
    "anonymousLabel": ""             // 原 niming1 的展示名
  },
  "order": {                         // 仅 type=order
    "reward": 20,
    "locationTitle": "一教大厅",
    "latitude": 0,
    "longitude": 0,
    "contact": { "phone": "", "wechat": "" },   // 仅发单/接单方可见
    "taken": false,
    "takerId": "",
    "completed": false,
    "closed": false
  },
  "vote": {                          // 仅投票帖
    "type": 1,                       // 1 单选 / 2 多选
    "duration": 86400,
    "endAt": 0,
    "amount": 0,
    "options": [{ "text": "A", "image": "", "amount": 0 }]
  },
  "stats": {
    "likes": 0,
    "favorites": 0,
    "follows": 0,                    // 原「马住」数
    "comments": 0,
    "views": 0,
    "shares": 0
  },
  "pinnedCommentId": "",
  "aiReview": { "status": "", "reviewedAt": 0, "contentDigest": "" },
  "createdAt": 0,
  "updatedAt": 0
}
```

要点：
- 字段平铺，**不再有 `ss_xx` 嵌套**；`content` / `order` / `vote` / `stats` 四个子对象有明确边界。
- 敏感联系只落在 `order.contact`，由服务端按"发单人或接单人"白名单投影。
- 计数放 `stats`，写入统一走事务 + `_.inc`。

### 3.2 `users`

```jsonc
{
  "_id": "81501870",                 // 直接等于 userId，消灭双主键
  "userId": "81501870",              // 冗余一份，便于查询与阅读
  "openid": "oXXXX",                 // 登录映射（唯一索引）
  "unionid": "",
  "phone": "",
  "homeSchoolId": "tjarts",
  "registrationCompleted": true,
  "profile": {
    "nickname": "", "avatar": "", "gender": "", "major": "", "mbti": "",
    "hometown": "", "showPersonalInfo": true, "showIdOnProfile": true
  },
  "ban": false,
  "allow": true,
  "lastLoginAt": 0,
  "createdAt": 0,
  "updatedAt": 0
}
```

删除：`message[]` / `dzmessage[]` / `wenzhang[]` / `pinglunguode[]` / `lookhistory[]` / `search[]` / `ssinfo` 相关内嵌数组
（分别迁到 `notifications` / `user_actions` / `search_logs`）。

### 3.3 `post_comments`

保留现有 V2 设计，仅统一命名：

```jsonc
{
  "_id": "cmt_xxx",
  "postId": "pst_xxx",
  "schoolId": "tjarts",
  "level": 1,                        // 1 一级 / 2 二级
  "rootId": "",                      // 二级指向一级
  "replyToId": "",                   // 二级指向被回复的二级
  "authorId": "81501870",
  "identityId": "",
  "isMask": false,
  "content": "",
  "images": [],
  "likeCount": 0,
  "replyCount": 0,
  "status": "normal",                // normal | deleted_by_user | banned_by_admin
  "clientToken": "",                 // 幂等
  "payloadFingerprint": "",          // 防重复
  "createdAt": 0,
  "updatedAt": 0
}
```

### 3.4 `post_reactions`（合并点赞/收藏/马住）

```jsonc
{
  "_id": "like:81501870:pst_xxx",    // `${type}:${userId}:${postId}`，天然幂等
  "type": "like",                    // like | favorite | follow(原马住)
  "userId": "81501870",
  "postId": "pst_xxx",
  "schoolId": "tjarts",
  "createdAt": 0
}
```

收益：
- 三种互动一套模型，`_id` 即唯一约束，不需要 `dianzanid`/`Mazhu` 数组；
- 查询"我赞过的"与"谁赞了这个帖子"都走索引，不再扫数组；
- 原「马住」的追更通知 = 查 `type='follow'` 的接收者。

### 3.5 `notifications`

```jsonc
{
  "_id": "ntf_xxx",
  "userId": "81501870",              // 收件人
  "type": "comment_reply",           // like | comment | reply | order | system | moderation ...
  "category": "interactive",         // interactive | order | system
  "title": "",
  "body": "",
  "postId": "",
  "commentId": "",
  "actorId": "",
  "schoolId": "",
  "read": false,
  "createdAt": 0
}
```

红点继续用 `notification_signals/{userId}` 的 `version` 自增（现有实现合理）。

### 3.6 `post_reports`

```jsonc
{
  "_id": "rpt_xxx",
  "targetType": "post",              // post | comment | user
  "targetId": "",
  "postId": "",
  "schoolId": "tjarts",
  "reporterId": "81501870",
  "reasons": ["广告引流"],
  "detail": "",
  "status": "pending",               // pending | resolved | dismissed
  "handledBy": "",
  "handledAt": 0,
  "createdAt": 0
}
```

帖子上的 `jubao` 数组与计数由"聚合查询 + 事务阈值通知"替代；阈值不自动封禁（保持现有产品规则）。

---

## 4. 索引设计

| 集合 | 索引 | 用途 |
|---|---|---|
| `posts` | `(schoolId, status, moderation.status, createdAt desc)` | 首页/板块列表 |
| `posts` | `(schoolId, content.section, createdAt desc)` | 板块筛选 |
| `posts` | `(authorId, createdAt desc)` | 我的发布 / 公开主页 |
| `posts` | `(schoolId, stats.likes desc)` | 最热排序 |
| `posts` | `(schoolId, type, order.taken)` | 派单列表 |
| `post_comments` | `(postId, level, status, createdAt desc)` | 评论分页 |
| `post_comments` | `(rootId, createdAt asc)` | 二级回复 |
| `post_reactions` | `_id` 唯一 + `(userId, type, createdAt desc)` + `(postId, type)` | 互动查询 |
| `notifications` | `(userId, read, createdAt desc)` | 消息中心 |
| `users` | `(openid)` 唯一 + `(phone)` + `(homeSchoolId)` | 登录 / 找用户 |
| `admin_roles` | `(userId, active)` + `(schoolId, role)` | 鉴权 |
| `post_reports` | `(schoolId, status, createdAt desc)` | 举报工作台 |
| `search_logs` | `(schoolId, createdAt desc)` | 热搜聚合 |

---

## 5. 字段映射（旧 → 新）

| 旧 | 新 |
|---|---|
| `ss_xx.ss_xx.nr` | `content.text` |
| `ss_xx.ss_xx.tp` | `content.images` |
| `ss_xx.ss_xx.choosetitle` | `content.section` |
| `ss_xx.ss_xx.lzid` | `authorId` |
| `ss_xx.ss_xx.identityId` | `identityId` |
| `ss_xx.ss_xx.dianzanid[]` | `post_reactions(type=like)` |
| `ss_xx.ss_xx.Mazhu[]` | `post_reactions(type=follow)` |
| `ss_xx.ss_xx.dianzannb` | `stats.likes` |
| `ss_xx.ss_xx.huifunb` | `stats.comments` |
| `ss_xx.ss_xx.look` | `stats.views` |
| `ss_xx.ss_xx.sharenb` | `stats.shares` |
| `ss_xx.ss_xx.jubao` | `post_reports` |
| `ss_xx.ss_xx.isover` | `order.completed` |
| `ss_xx.orderdetail.openlocationtitle` | `order.locationTitle` |
| `ss_xx.orderdetail.jg` | `order.reward` |
| `ss_xx.orderdetail.lianxi/weixin/phone` | `order.contact` |
| `ss_xx.orderdetail.takeorder/takeorderid` | `order.taken/takerId` |
| `ss.weigui` / `ss.status` | `status` / `moderation.status` |
| `users.message[]` / `dzmessage[]` | `notifications` |
| `users.wenzhang[]` | 由 `posts(authorId)` 查询替代 |
| `users._id` | 直接使用 `userId` |

---

## 6. 分阶段实施计划

> 每阶段结束应用都必须可运行、可回滚。

### P0 设计定稿（本文档评审）
- 确认集合名、字段名、索引；
- 确认「马住」正式命名（建议 `follow`，注释保留"马住/追更"）；
- 确认是否顺便把 `post_comments` 改名 `comments`。

### P1 基础层（不改业务读写）
- 新增 `posts` / `post_reactions` / `notifications` 集合与索引；
- 写 `db/` 访问层骨架（`post-repo.js` / `user-repo.js` / `interaction-repo.js`），
  先只被测试使用；
- 输出 schema 校验函数（写入前断言字段类型）。

### P2 写入双轨（应用仍读旧）
- 发帖：同时写 `ss` 与 `posts`；
- 互动：写 `post_reactions`，同时保留旧数组（只写不读）；
- 评论：已有 `post_comments`，仅字段改名映射；
- 通知：写 `notifications`，同时写 `users.message[]`（只写不读）。
- 出口：新旧数据一致性校验脚本（抽样比对计数）。

### P3 读切换（按模块灰度）
- `getPublicContent` / `getComments` / 消息中心逐步切到新集合；
- 每切一个模块，跑一次回归清单；
- 旧字段只读兼容保留。

### P4 停写旧字段
- 删除 `ss` 写入、`users.message[]` 写入、`dianzanid`/`Mazhu` 数组写入；
- 旧集合保留只读一个版本周期。

### P5 清理
- 删除 `ss` 集合与所有 `ss_xx` 适配代码、`normalizePost` 旧字段兜底；
- 删除 `lzid`/`dianzanid`/`Mazhu`/`huifunb` 引用；
- 文档与数据字典同步。

> 由于没有历史数据，P2–P4 可以选择压缩为一次发布（big-bang）。但建议至少保留
> P2 的双写观察期 1~2 天，便于发现字段遗漏。

---

## 7. 风险与回归清单

| 风险 | 缓解 |
|---|---|
| 字段遗漏导致功能丢失（如派单联系方式投影） | P2 双写后跑"新旧响应 diff"脚本，按权限角色各跑一遍 |
| 计数漂移 | 新模型计数全部走事务 + `_.inc`，上线前跑并发脚本 |
| 通知丢失 | 双写期间对比 `notifications` 与 `users.message[]` 条数 |
| 权限口径变化 | 复用 `scripts/cloud-shared/auth.js`，不另写判定 |
| 前端大范围改动 | P3 只切服务端投影，前端字段名通过 `post-adapter.js` 保持旧名，最后一次性改 |

---

## 8. 工作量估算（单人）

| 阶段 | 内容 | 估算 |
|---|---|---|
| P0 | 评审定稿 | 0.5 天 |
| P1 | 集合 + 访问层 + 校验 | 1.5 天 |
| P2 | 双写 + 一致性脚本 | 2 天 |
| P3 | 读切换（6 个模块） | 3 天 |
| P4 | 停写旧字段 | 1 天 |
| P5 | 清理 + 文档 | 1 天 |
| 合计 | | **约 9 个工作日** |

---

## 9. 待你决策的 4 个问题

1. 集合名用 `posts` 还是保留 `ss`？（建议 `posts`）
2. 「马住」字段英文名用 `follow` 还是 `mazhu`？（建议 `follow`，中文注释保留）
3. `post_comments` 是否一并改名 `comments`？（建议改，成本低）
4. P2–P4 是否接受压缩为一次发布（无历史数据，可 big-bang）？
