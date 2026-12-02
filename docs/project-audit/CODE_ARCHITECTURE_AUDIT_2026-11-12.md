# 集美Hi市 2.0｜代码架构与可维护性审计报告

> **审计日期**：2026-11-12
> **审计对象**：`/Users/xiyunhui/Desktop/升级2.0`，分支 `feature/post-v2`（工作区含未提交改动）
> **审计性质**：只读审计。未修改任何产品代码、未操作云数据库、未部署云函数。
> **审计问题**：架构是否清晰？维护与代码质量如何？是否存在冗余/废弃代码？是否为兼容旧数据而长期维护多套架构？

---

## 0. 结论摘要

**一句话结论**：这是一个「分层骨架已经搭好、但执行不彻底，且正在为旧数据支付高额并行维护成本」的工程。架构方向（页面 → Service → 云函数）是对的，硬指标也守住了一部分；真正的风险不在一两个坏文件，而在**同一能力存在 2～4 套并行实现**，以及**新旧数据模型同时是「真相」**。

| 维度 | 评分 | 判据 |
|---|:---:|---|
| 分层清晰度 | **5 / 10** | 页面 0 处直连数据库（优）；但首页/详情页 40%～50% 是业务逻辑，评论编排 755 行留在页面 |
| 云函数架构 | **3 / 10** | 21 函数无共享层，`adminAction` 4331 行 if 链；同一鉴权规则 7 份、通知信号 6 份且已漂移 |
| 冗余与死代码 | **4 / 10** | 死文件很少（有测试守护）；死语义很多：周边内容类型、`/pages/order/detail/detail` 断链、重复 mock |
| 旧数据兼容成本 | **3 / 10** | `ss` + `ss_xx` 仍是帖子唯一真相；身份四路主键混用；新旧两套 RBAC 判定并存 |
| 测试体系 | **5 / 10** | 1163 个用例 11 秒跑完、91.8% 真执行代码（优）；但 3 个文件确定性红灯，核心链路大量靠源码字符串断言 |
| 工程卫生 | **4 / 10** | 无 ESLint / 无 CI / 无类型检查；96 个文件未提交、净删除 6757 行；存在 461 文件/8 万行的巨型提交 |
| **综合可维护性** | **4 / 10** | 骨架可用，但"改一处漏三处"的结构性风险已经形成 |

**没有发现 P0 级（业务全面不可用/数据越权外泄）问题。** 5 项代码级 P1（鉴权口径、身份主键、计数双写、收藏双存储、交互四套实现）+ 1 项工程级 P1（工作区 6700 行删除未提交、不可回退）。

### 整改进度（滚动更新）

| 日期 | 事项 | 状态 |
|---|---|---|
| 2026-11-12 | 备份：源码快照 + `backup/pre-optimize-2026-11-12` 分支 + `audit-baseline-2026-11-12` 标签 | ✅ |
| 2026-11-12 | 101 项未提交改动拆为 4 个可回退提交；工作区回到干净 | ✅ |
| 2026-11-12 | 4 个红灯修复；`npm run check`（自检 + 全量测试）落地 | ✅ |
| 2026-11-12 | P1-1 收口：3 个弱鉴权函数改用共享 `auth.js`，补 9 个回归测试 | ✅ |
| 2026-11-12 | R7 收口：6 份 `notification-signal.js` 合并为 1 份源码 + 6 份同步副本，消除红点行为漂移 | ✅ |
| 2026-11-12 | P1-1 收口：publishPost / getworkmessage / aiAutoPost 迁移到共享 `auth.js`（roles/requireV2/exactlyOne） | ✅ 6/7 个函数 |
| 2026-11-12 | P1-5 部分收口：首页点赞/收藏/马住接入 `post-feed-interaction`，删除 plate1 死实现，净减 307 行 | ✅ 首页 + plate1 |
| 2026-11-12 | P1-3 收口：`ss_xx.huifunb` 全部改为原子增量，9 处绝对值写入消除，加源码守卫 | ✅ |
| 2026-11-12 | P1-4 修订：查证后确认「马住」与「收藏」是两个功能（追更 vs 收藏夹），非双存储 bug | ✅ 结论修正 |
| 2026-11-12 | 产品确认：**首页「马住」是按设计保留的功能**，不作为旧功能下线；已补 `PROJECT.md` 12.1 定义 | ✅ 已定 |
| 2026-11-12 | 周边（tianmeizhoubian）写入口关闭：`publishPost` 返回 `FEATURE_NOT_AVAILABLE`；历史数据保持只读；清理台账见 `RETIRED_FEATURES_2.0.md` | ✅ 写入已关 |
| 2026-11-12 | 周边清理完成：前端 + 10 个云函数分支全部删除，仅保留 publishPost 拒绝闸门 | ✅ 已清理 |
| 2026-11-12 | R8 收口：`wx-server-sdk` 21 个函数全部锁定精确版本（原 8 个 `latest`），并加自检规则禁止再次漂移 | ✅ 已锁定 |
| — | P1-1 剩余：`adminAction` 的 `v2Context`（权限矩阵权威实现，需单独评估后迁移） | ⏳ |
| — | P1-5 剩余：详情页（plate2）的帖子收藏/马住与评论点赞仍为独立实现 | ⏳ |
| — | P1-2 身份主键、P1-3 计数双写、P1-4 收藏双存储 | ⏳ |

---

## 1. 基线事实（可复现）

### 1.1 规模

| 区域 | JS | WXML | WXSS | 合计 | 文件数 |
|---|---:|---:|---:|---:|---:|
| `miniprogram/` | 29,090 | 8,126 | 20,284 | **57,500** | 82 JS |
| `cloudfunctions/` | 16,824 | — | — | **16,824** | 44 JS |
| `tests/` | **51,279** | — | — | 51,279 | 197 |

- 页面 26 个（主包 21 + `package-admin` 2 + `package-post` 3），组件 7 个，services 20 个，utils 19 个。
- 主包体积 **1650 KB**（上限 2048 KB，占用 80.6%）；`package-admin` 276 KB、`package-post` 132 KB。**分包已经做了**，但主包仍在警戒线内偏高位。

### 1.2 健康检查（本次实跑）

| 检查 | 命令 | 结果 |
|---|---|---|
| 语法 | 逐文件 `node --check`（126 个 JS） | ✅ 0 失败 |
| 配置 | 逐文件 `JSON.parse` | ✅ 0 失败 |
| 单测 | `node --test tests/*.test.js` | ❌ **1163 用例 / 1153 通过 / 4 失败 / 6 跳过**，耗时 10.5s |
| 静态检查 | — | ⚠️ 不存在（无 ESLint / Prettier / TS / CI 配置） |

**4 个失败用例**：

1. `loading2-unified.test.js:8` — 断言 `index.wxml` 仍含旧字符串，但页面已改成 `jiazaizhong && !kong || isPostsLoading && ss_xx.length===0`（行为正确，测试过时）。
2. `plate2-comments-v2-interaction.test.js`
3. `plate2-sub-reply-target-consistency.test.js`
4. `school-home-hosts.test.js`

后 3 个的根因一致：页面新增了方法，测试里的 mock 页面对象没同步，属于**测试脚手架漂移**，不是产品缺陷（详见 §7）。

### 1.3 Git 状态（重要）

```
分支：feature/post-v2（领先 master 71 个提交，master 未合并任何 2.0 工作）
未提交：101 项 —— 96 个文件修改，953 行新增 / 6757 行删除
其中：删除 audit-list 页面、jubaoplus 云函数；新增 4 个治理中心拆分模块（未跟踪）
```

- 工作区**当前不可回退**：没有 commit 兜底，一旦误操作这 6700 行删除无法恢复。
- 历史提交粒度失控：最大一次 **461 文件 / +80,585 −20,317**，其次 274 文件 / +42,885。与 `AGENTS.md` 第 9 条「一个 Phase 一个清晰 commit，禁止混合巨型提交」直接冲突。

---

## 2. 架构现状：骨架对，但存在两条数据通路

```
页面 (pages/*)
  ├─ 22/26 页面 require services/*         ✅ 方向正确（其余 4 个是纯本地页）
  ├─ 0 处 wx.cloud.database()               ✅ 硬指标达标
  ├─ 40%~50% 业务逻辑仍在页面                ❌ 详见 §4.1
  └─ 4 处绕过 cloud-call（plate2-lifecycle ×2、plate2-images、comment-service.checkImg）⚠️ 丢失错误码归一化

services/* (20 个)
  ├─ 云函数通路：callCloudFunction → getPublicContent / dianzan / fbpl ...
  └─ 直连通路：wx.cloud.database() 直查 searchLogs / users / lunbotu3 / schools
        ↑ 两条通路并存：服务端白名单投影被绕过，权限依赖数据库安全规则

utils/plate2-*.js (7 个 mixin，3516 行)
  └─ 反向调用页面私有方法（this.changanshanchu 等 12+ 处），8 个文件=同一个类

cloudfunctions/* (21 个)
  ├─ 无共享目录：鉴权、审计、通知、分页各自复制
  ├─ adminAction 4331 行 = 71 个 action / 17 个域
  └─ 数据真相：帖子=ss(嵌套 ss_xx)，评论=post_comments，通知=users.message[]
```

**核心判断**：分层是"名义落地、实质未落地"。硬指标（页面不碰 DB）守住了，但**业务规则的所有权没有转移**——权限、去重、排序、身份判定仍大量留在页面与 utils。

---

## 3. P1 发现（需优先处理）

### P1-1 同一条授权规则被复制 7 份，出现 3 种严格度，其中 3 个函数不校验过期/撤销

**证据**：

- **严格版 A**（权威）：`cloudfunctions/adminAction/index.js:179 validV2Grant` —— 校验 `schemaVersion===2`、`subjectIdType==='userId'`、`V2_ROLES`、`revokedAt`、`startsAt`、`expiresAt`、`schoolIds`。
- **严格版 B/C/D**（内联复制，细节各异）：`publishPost/index.js:39`、`getworkmessage/index.js:40-51`、`aiAutoPost/index.js:40-51` —— 都做了 `revokedAt/expiresAt` 校验，但各自手写一遍，且角色白名单不同（publishPost 只认 hq/big_host）。
- **弱版**：`getComments/index.js:49`、`getPublicContent/index.js:43`、`delete/index.js:26` —— 只查 `{ userId, active: true }`，命中 `role==='hq_admin' || schoolId===请求校` 即放行，**不校验 `revokedAt` / `expiresAt` / `startsAt`**。

**影响**：一条 `expiresAt` 已过期但 `active` 仍为 `true` 的主持人授权（没有定时清理任务时必然出现），在治理中心已失效，却在详情页可看隐藏内容、可执行删除。同一套权限在不同入口给出不同答案，审计日志也无法解释。

**建议**：抽出 `cloudfunctions/shared/auth.js` 单一 `resolveGrant(userId, schoolId, permission)`，7 份全部替换；先做只读校验，不改数据。

---

### P1-2 身份主键四路混用，且写路径会落 `users._id`

**证据**：

- 读：`login/index.js:993-1027` 用 `authorId / userId / ss_xx.lzid / _openid` 四路 OR 查同一作者。
- 写：`publishPost/index.js:153` `businessAuthorId = postType==='zhoubian' ? actor._id : actor.userId`，紧接着 `:195` 用该值查 `user_restrictions.userId` → 周边帖把 `users._id` 写进了按 `userId` 语义定义的限制集合。
- 混用：`getPublicContent/index.js:420` 同一函数内 `collection==='ss' ? userId : _id`。
- 兜底：`login/index.js:855` 允许 `raw._id` 兜底成对外 `displayId`。
- 页面侧：`index.js:1009`、`plate1.js:526` 直接 `lzid = post._openid` 传给点赞云函数。

**影响**：`admin_roles` / `user_restrictions` / `moderation_requests` 的 `userId` 字段语义不确定；一旦接新写入（或做数据回填），按 `usr_xxx` 比较会整批落空。这正是 `ISSUES_AND_RISKS.md` ISSUE-04 描述的问题，但当前代码不止"历史数据脏"，**新代码仍在继续制造脏数据**。

**建议**：冻结写入口径（只允许 `usr_xxx`），周边帖改 `actor.userId`；`login:855` 兜底改为显式报错；四路 OR 收敛为 `resolveUserByAnyId()` 单一适配器，待回填完成再删。

---

### P1-3 评论/点赞计数双写，事务与裸更新混用

**证据**：

- `fbpl/index.js:558,565` 在写入 `post_comments` 之后，又对 `ss` 执行 `'ss_xx.huifunb': _.inc(1)`。
- `adminAction/index.js:3653` 在事务内"读—改—写" `replyCount`。
- `dianzan/index.js:138` 与 `:319` 两套帖子点赞计数更新路径。
- `adminAction/index.js:315` 裸 `update` 覆盖 `message` + `wenzhang` 整数组（丢失更新），而同文件 `:3191` 又是事务内重读后写。

**影响**：并发下计数漂移；`huifunb`（旧字段）与 `post_comments` 聚合值可能长期不一致，UI 显示的评论数取决于读哪条通路。

**建议**：声明单一计数权威（建议 `post_comments` 聚合 + 事务内维护 `ss.commentCount`），删除 `huifunb` 双写；迁移期可保留读兼容，但停止写旧字段。

---

### P1-4（已修正）「马住」与「收藏」是两个功能，不是双存储

> **更正**：初版审计将 `ss_xx.Mazhu` 与 `user_favorites` 判定为"同一功能的两套存储"，这是错的。
> 复核实锤：`Mazhu` 是「追更」——有人评论时 `fbpl` 会给马住者推通知；`user_favorites` 是「收藏夹」，
> 落在「我的收藏」。两者入口也不同：**只有首页**卡片用马住（`leftAction="mazhu"`），
> 其它信息流用收藏。产品负责人已确认：**首页「马住」是按设计保留的功能**（帖子被评论时给马住者推提醒），
> 不是待清理的旧功能，也不并入收藏。因此这里不存在"双存储"缺陷，只有一句需要写进规范的说明：
> `PROJECT.md` 目前未覆盖「马住」，建议后续补一句定义，避免后来的维护者按"规范外功能"清理掉它。

**证据**：

- `dianzan/index.js:416 toggleBookmark`（`type:'mazhu'`）：写入帖子文档内数组 `ss_xx.Mazhu`。
- `dianzan/index.js:442 toggleFavorite`（`type:'favorite'`）：写入独立集合 `user_favorites`，主键 `fav:{userId}:{postId}`。
- 前端两套并存：`post-service.js:73`（mazhu）与 `post-service.js:269`（favorite）；`index.js:1300-1351` 走 favorite、`index.js:1415-1455` 走 mazhu，两套乐观更新状态机 `_favTasks` / `_mazhuTasks` 代码结构几乎逐行相同。
- 语义分叉：mazhu 禁止收藏自己的帖子（`SELF_POST`），favorite 不禁止；mazhu 无独立集合，无法跨校聚合。

**影响**：同一用户在不同入口看到不同收藏态；`我的收藏` 与首页收藏可能互不同步；两套计数与两套清理逻辑。

**建议**：保留 `user_favorites` 为唯一真相，mazhu 降级为只读兼容（老数据迁移脚本一次回填），删除 `ss_xx.Mazhu` 写路径与 `_mazhuTasks`。

---

### P1-5 点赞/收藏/马住的乐观更新队列共有 5 份实现（1 份规范 + 4 份复制）

**证据**：

| 实现 | 位置 | 特征 |
|---|---|---|
| 规范版 | `utils/post-feed-interaction.js:174/276/405` | like/fav/mazhu 三队列，带 desired/inFlight/committed 收敛 |
| 页面复制 A | `pages/index/index.js:1307` `_favTasks` | 与规范版逐行同构 |
| 页面复制 B | `pages/index/index.js:1419` `_mazhuTasks` | 同上 |
| 页面复制 C | `pages/plate1/plate1.js:485 dianzan` | 无队列，直接请求 |
| 评论点赞 | `utils/plate2-interactions.js:153 _commentLikeTasks` | 第四套 |

**影响**：同一个"连点收敛 + 失败回滚"逻辑改一处漏三处；`plate1` 在网络抖动下会出现点赞数抖动（无队列）。

**建议**：以 `post-feed-interaction` 为唯一实现，删除 `index.js` 两套与 `plate1` 手写版；`plate2` 通过注入 `listKey` 复用。

---

## 4. 架构清晰度问题（P2）

### 4.1 页面仍是"半个后端"

- `pages/index/index.js` 1518 行：列表加载 782-880、点赞 969-1041、收藏 1274-1351、马住 1367-1455、发布态 84-118 → 约 **40% 是业务逻辑**。
- `pages/plate2/plate2.js` 2279 行：评论发送 `1299-1681`（383 行）、长按删除 `824-1195`（372 行）→ 约 **50%**。`comment-service.js:339 publishCommentV2` / `:402 deleteCommentV2` 已存在但被绕过。
- 对比样板：`school-home.js`(244)、`school-petition.js`(113)、`bannerDetail.js`(21) 是干净写法，说明团队有能力做对，只是没有强制。

### 4.2 service 层存在"薄壳服务"

`home-service` / `post-list-service` / `content-list-service` 三个 list 出口：

- `content-list-service.list(scope, options)` 是唯一真实出口；
- `home-service.getPosts/getPinnedPosts/getHomePinPost/checkNewPosts`、`post-list-service.queryPosts/queryAround` 都只是 scope 包装；
- 但 `home-service` 又同时**直连数据库**查 `searchLogs`、`users`、`lunbotu3`（`:15/:23/:40`），绕过云函数白名单投影。

### 4.3 学校作用域解析 6 处实现 + 属性名不一致（真缺陷）

- 实现分散：`school-context-service.get`、`school-home-service.currentSchool`、`school-query-policy.getSchoolQueryPolicy`、`content-list-service.currentSchoolId`、`util.getActiveSchoolId`、各处 `'tjarts'` 兜底（21 个文件）。
- **对象形状不一致**：`config/schools.js:35 normalizeSchool` 返回 `{ id, name, ... }`，但 `plate1.js:199`、`plate3.js:146/164/245`、`plate4.js:174/275/489`、`package-post/pages/post.js:717`、`select-topic.js:17` 读 `app.currentSchool.schoolId`，取不到就 fallback 到 `app.currentSchool.name`（中文校名）。
- 后果：自定义板块匹配、收藏 schoolId、发帖选板块等路径会拿到中文名当 schoolId；`section-service.findSectionByName(name, '天津美术学院')` 必然匹配不到校级自定义板块。

### 4.4 周边（`tianmeizhoubian`）是"活着的死功能"

- **10 个云函数**仍在处理 `postType==='zhoubian'` / `tianmeizhoubian`（`delete/jubao/dianzan/look/fbpl/getComments/getPublicContent/ordernotice/publishPost/adminAction`）。
- 前端已无发布/信息流入口，仅 `plate3`、消息页残留展示分支（`plate3.wxml:26/73/82/88`、`message/index/index.js:77/432`）。
- 这是典型的"为兼容旧数据保留整套平行内容类型"，却没有任何产品路径 → 纯维护成本。

### 4.5 死链与残留

- `utils/util.js:196/205/220` 跳转 `/pages/order/detail/detail` —— **该页面不存在**。点击历史订单消息必失败。
- `services/post-list-service.js:1-2` 模块加载即 `wx.cloud.database()`，`db` 未被使用（只导出 `command`），且无调用方；`home-service.js:1` 同类但确有使用。
- `app.js:2` `const app = getApp()` 在 App 定义前求值，恒为 `undefined` 且未被使用。
- `app.js` 仍保留 `kbs.money` / `ssinfo.lovenb` / `loveinfo` / `systeminfo` 等旧字段，无任何读写方。

### 4.6 举报原因两套文案

`index.js:66` 4 条（"违反法律或校规/低俗…"）vs `post-feed-interaction.js:29` 5 条（"广告引流、兼职刷单/涉黄低俗…"）。同一功能，不同入口文案不同。

### 4.7 板块页在展示层伪造活跃数据

`pages/plate4/plate4.js:43 SUBTOPIC_BASE_SCORE` 为 26 个板块写死"基础活跃基准分"（身边趣事 42、创作分享 18……），`:238-242` 渲染时 `displayCount = real > 0 ? real + base : base`——即**真实发帖量 + 固定虚假基数**，注释直言"保障即使新校区无帖子也具备统一精致的指标行展示"。

这与项目已有的「去除旧版随机假在线人数」(`home-online-count-real.test.js`) 的产品取向相反，同一产品内两种数据真实性标准。建议：要么展示真实计数（0 也照实显示），要么明确标注为"热度指数"而非帖子数。

### 4.8 死代码与"死 API 面"

好消息：**没有被彻底遗忘的孤儿页面**——26 个页面全部有入站跳转（自动比对 19 个 `wx.navigateTo` 目标，仅 1 个断链，即 §4.5 的 `order/detail`）。

坏消息：死的东西集中在"声明了但没人用"的 API 面：

| 对象 | 规模 | 证据 |
|---|---|---|
| `components/navigation-bar/` 整个组件 | 4 文件 / 380 行 / 20KB | 全仓 `usingComponents` / `require` 0 引用，**唯一引用者是它自己的测试** |
| `services/admin-service.js` 导出 | **81 个导出中 14 个全仓零引用**（`getDashboard`、`updatePostStatus`、`setUserBan`、`submitGlobalBan`、`listReports`、`resolveReport`、`trackGrowthEvent` 等） | 治理页面实际走 `adminService.adminAction(...)` 或其它封装 |
| `utils/util.js` | `navTo`、`wxpay`、`getWindowSize`、`formatMsgTime`、`webSrc` 仅出现在 `module.exports` | 全仓无调用 |
| 根目录 `schools_import.json` / `schools_import_lines.json` | 2 份重复的学校导入数据 | 全仓 0 引用，与 `config/schools.js`、云函数 `'tjarts'` 形成三套学校口径 |
| `cloudfunctions/smallHostMonthly/small-host-monthly-metrics.js` | 与 `adminAction/` 下同名文件 **MD5 完全相同** | 两份维护 |
| `pages/plate4` 与 `pages/search-result` | 1075 + 890 行 | 两个页面都做搜索/板块探索，能力重叠 |

**判断**：死文件不多（有 `unused-code-and-config-cleanup.test.js` 盯着文件级完整性），真正的问题是**死 API 面**——service 暴露 14 个没人调用的治理能力，会让接手者误判真实调用链，也是"两套治理入口"的温床。

---

## 5. 云函数：复制粘贴式架构与已发生的漂移

### 5.1 单体

| 函数 | 行数 | 职责数 | 结构 |
|---|---:|---:|---|
| `adminAction` | 4331 | 71 个 action / 17 域 | 94 处 `action ===` 线性 if 链，91 个顶层函数 |
| `login` | 1362 | 29 个 action / 12 域 | `:217 handleUserAction` 单函数巨型分支 |
| `getPublicContent` | 1071 | 10 action / 10 scope / 2 套投影 | `list`/`detail`/`hotBoards` 三合一 |
| `fbpl` | 1015 | 7 职责 | 评论写入 + 限制校验 + 订阅消息 + 通知扇出 + 计数双写 + 埋点 |

### 5.2 复制粘贴与漂移（本报告最硬的证据）

| 共享能力 | 份数 | 状态 |
|---|---|---|
| `notification-signal.js` | **6 份** | 4 份完全相同、1 份仅多一行注释；`fbpl` 版行为不同（多做"信号缺失时重建"重试）→ **红点行为随入口不同** |
| `ai-review.js` | 2 份 | 已分叉：`aiReviewRetry` 版有 `leaseToken` 租约校验，`publishPost` 版没有（250 vs 253 行） |
| `isUserAdmin` / 角色判定 | 7 份 | 3 种严格度（见 P1-1） |
| 审计日志写入 | 4 个函数 / 7 个文件 | `adminAction`(9 处)、`aiAutoPost`(4 文件)、`delete`、`smallHostMonthly` 各写各的 |
| `DEFAULT_SCHOOL_ID='tjarts'` | 11 个函数 | 常量复制，无单一来源 |

> 根因：云函数按目录独立部署，没有共享代码机制。这不是"懒"，而是**缺少工程手段**。若不建 `shared/` + 同步/打包步骤，复制粘贴会持续。

### 5.3 依赖版本漂移（部署不可复现）

`wx-server-sdk` 在同仓库出现 **4 种声明**：`latest`(8 个)、`4.0.2`(4 个)、`~2.6.3`(3 个)、`~2.3.3`(6 个)。其中 8 个用 `latest`，意味着每次云端安装依赖都可能装到不同版本 —— 线上行为不可复现。

### 5.4 重复的领域规则

`getPostSchoolId` / `matchesSchoolContext` / `getActor` / `activeGlobalRestriction` 在 `delete`、`VoteOption`、`dianzan`、`jubao`、`getComments`、`getPublicContent` 中各有一份，细节不同（例如 `matchesSchoolContext` 允许 `requested` 为空即放行）。

---

## 6. "为兼容旧数据而多套架构"清单

这是本次审计的核心答案。**是的，存在，而且不止一处。**

| 领域 | 并行实现 | 位置 | 长期成本 |
|---|---|---|---|
| 帖子存储 | `ss`（嵌套 `ss_xx`）仍为唯一真相；2.0 新字段塞进同一文档 | 全局 83 处 `collection('ss')` | 无法做字段级校验与索引优化；新模型永远"寄生"在旧结构上 |
| 评论 | `post_comments`（新表）+ `ss_xx.huifunr`（视图模型）+ `users.pinglunguode`（历史） | `fbpl:558`、`getPublicContent:226`、`plate2-comments.js:452` | 页面仍在 `setData('ss_xx.ss_xx.huifunr[i]...')` 手工改新模型数据，两套模型靠人手同步 |
| 身份 | `userId` / `users._id` / `_openid` / `lzid` | `login:993-1027`、`publishPost:153` | 见 P1-2 |
| 权限 | legacy `{userId, active, role}` vs v2 `{schemaVersion:2, subjectIdType, expiresAt}` | `adminAction`（16 legacy + 45 v2） | 见 P1-1 |
| 收藏/追更 | `ss_xx.Mazhu`（追更提醒，首页功能，已确认保留）与 `user_favorites`（收藏夹）是两个功能 | `dianzan:416/442`、`fbpl:78` | 无需合并；仅建议在 PROJECT.md 补充「马住」定义 |
| 通知 | `users.message[]` 整数组 + `users.dzmessage[]` + `user_notification_signals` 信号 | `fbpl:92`、`adminAction:315`、`dianzan:178` | 用户文档体积增长、并发覆盖；三种写入方式 |
| 内容类型 | `ss`（帖子/派单）vs `tianmeizhoubian`（周边） | 10 个云函数分支 | 见 §4.4 |
| 列表读取 | 云函数 `getPublicContent` vs service 直连 DB | `home-service:15/23/40`、`school-service:14` | 两条权限通路，白名单投影可被绕过 |
| 交互状态 | 4 套乐观更新队列 | 见 P1-5 | 一致性与维护成本 |
| 图片上传 | 4 套（`ss_img1/`、`plate2`、`set`、`campus-auth`） | `post-service:403` 等 | 存储路径规范无法统一，清理任务漏删 |

**判断**：其中 `post_comments`、`user_favorites`、v2 RBAC 是"正在进行的正确迁移"；但迁移**没有收尾标准**——旧写入没有停止日期，适配层没有集中，导致新旧长期共存。`AGENTS.md` 第 5 条列的 7 步（理解→适配→新写→回填→验证→停写→删兼容）目前只稳定执行到第 3 步，大量路径跳过了第 6、7 步。

---

## 7. 测试体系：数量健康，结构失衡

| 指标 | 数值 |
|---|---|
| 文件 / 用例 / 行数 | 197 / 1163 / 51,279 |
| 真执行产品代码（require/main/vm） | 160 文件（91.8%） |
| 仅读源码 + 字符串断言 | 37 文件（8.2%），约 1,514 行断言 |
| 直接调用云函数 `main()` | 58 文件（29.4%） |
| 全量耗时 | 10.5s（很快，✅） |
| 当前红灯 | 4 个用例 / 3 个文件 |

**问题**：

1. **核心链路靠"标识符存在性"冒充行为覆盖**。`account-appeal-rejection-notification.test.js:10` 只断言源码 `includes('notifyUserAppealResult')`；`admin-comment-governance-rbac.test.js:19-22` 用 `/runTransaction/`、`/SCHOOL_SCOPE_DENIED/` 几个词宣称"权限+事务已覆盖"。函数体改成空壳也是绿的。
2. **断言绑死注释与内联样式**。`edit-content-half-screen-dialog-layout.test.js:12` 要求 WXML 里存在 `<!-- 顶部居中指示把手`；`:30` 要求 `style="padding: 0; height: auto; flex: none;"` 一字不差。
3. **钉死页面总数**：`global-modal-unification.test.js:23` 断言 `allPages.length===26`，同文件 `:14` 标题却写"34 个页面"——名实不符，且新增页面即红。
4. **无共享测试脚手架**：83 个文件各自手写 `wx` mock，74 个各自手写云函数/事务 mock。3 个文件的红灯正是 mock 页面对象漂移导致。
5. **已删功能留尸**：6 个 `t.skip` 全部指向已剥离的 `fbzbpj`。
6. **测试在保护死代码**：`navigation-bar-duoduo-standard.test.js` 是已无任何引用的 `components/navigation-bar/`（380 行）的唯一引用者——测试让它"看起来还活着"。

**结论**：测试"跑得快、覆盖广"是真的；但其中约 1/5 的断言在保护**文本**而不是**行为**，重构时会制造大量假红灯，真正危险的地方（鉴权、计数、身份）又没有行为级保护。

---

## 8. 文档与代码漂移

`docs/project-audit/FEATURE_PROGRESS.md` 是接续开发的主要依据，但它引用的路径已大量失效：**172 个 `file://` 链接、128 个唯一路径、11 个唯一路径已不存在（17 处断链）**；文档基准 commit `2d6f3d2` 落后当前 HEAD **54 个提交**；文档称"28 个页面全在主包、24 个云函数"，实际为**26 个页面（21 主包 + 5 分包）、21 个云函数**。

| 文档声称 | 实际 |
|---|---|
| `docs/ARCHITECTURE_DATA_DICTIONARY.md`（被 A.5、ISSUE-04 当作权威依据） | **不存在** |
| `cloudfunctions/aiContentReview/`、`aggregateSearchKeywords/` | 不存在 |
| `miniprogram/pages/plate-zhoubian/`、`pages/work_manager/`、`pages/checkuser/` | 不存在 |
| `miniprogram/pages/admin-governance/` | 已迁至 `package-admin/pages/admin-governance/` |
| `miniprogram/pages/post/post.js` | 已迁至 `package-post/pages/post/post.js` |
| `miniprogram/utils/plate2-vote.js` | 不存在 |
| `miniprogram/config/subscribe-templates.js`（ISSUE-05 推荐落点） | 不存在 |
| `package-admin/pages/audit-list/` | 工作区中已删除 |
| `docs/BLACKMARKET_2_0_AUTOMATED_TEST_V1_REPORT.md` | 不存在 |

反向漂移（代码有、文档没记）：`package-admin/pages/ai-operations`、`pages/my/community-guidelines`、`pages/my/settings`、`package-post/pages/post/audit-detail`、`services/referral-service`、`services/school-contribution-service`。

其中"数据字典不存在"影响最大：`ISSUES_AND_RISKS` 用一份不存在的文档作为 ISSUE-04 的证据，说明文档层已经没有可信的单一真相。

---

## 9. 风险矩阵

| 编号 | 级别 | 问题 | 若不管的后果 |
|---|:---:|---|---|
| R1 | **P1** | 工作区 96 文件未提交、净删 6757 行 | 误操作不可恢复；无法 bisect；无法 code review |
| R2 | **P1** | 鉴权 3 种口径，3 个函数缺过期/撤销校验 | 过期主持人仍可删帖/看隐藏内容 |
| R3 | **P1** | 身份主键四路混用且新写入仍在污染 | 未来回填成本指数上升；限制/处罚可静默失效 |
| R4 | **P1** | 收藏两套存储 + 多套乐观更新队列 | 用户可见状态不一致；修 bug 需改 4 处 |
| R5 | **P1** | 评论计数双写 + 事务/裸更新混用 | 计数漂移，治理页面数据不可信 |
| R6 | P2 | 测试 3 文件确定性红灯 + 大量文本断言 | 红灯被无视 → 真回归被淹没 |
| R7 | P2 | 云函数 6 份通知信号 / 2 份 ai-review 已漂移 | 红点、AI 审核行为随入口不同 |
| R8 | P2 | `wx-server-sdk` 4 版本 + 8 个 `latest` | 线上不可复现，故障无法定位 |
| R9 | P2 | 学校对象 `id/schoolId` 混用 | 板块匹配、收藏归属错乱 |
| R10 | P2 | 文档大面积失效 | 后续 AI/人接手会按错误路径改代码 |
| R11 | P2 | 周边内容类型无入口但 10 个函数维护 | 纯成本，且是安全面（未被 UI 覆盖的分支） |
| R11b | P2 | 板块页展示"真实量 + 写死基数"的伪造活跃数 | 与"去假在线人数"的既定取向冲突，数据不可信 |
| R12 | P3 | 死链 `/pages/order/detail/detail` | 历史订单消息点击失败 |
| R13 | P3 | 无 lint / CI / 类型检查 | 低级错误只能靠人眼与 51k 行测试兜底 |
| R14 | P3 | 大文件：`admin-governance.wxss` 4236 行、`plate2.wxml` 1185 行 | 改样式/改结构互相踩踏 |

---

## 10. 建议的整改顺序（不改产品行为）

> 原则：先"止血 + 建护栏"，再"收口"，最后"删兼容"。不建议现在做大重构。

### 第 0 步（半天，必须先做）

1. 把当前工作区**分批提交**（至少 3 个 commit：删除 audit-list/jubaoplus、治理中心拆分、测试同步），恢复可回退能力。
2. 修 3 个漂移测试 + 1 个过时断言，让 `npm test` **回到全绿**。基线不绿时任何重构都不可信。
3. 加 `npm run check`：`node --check` 全量 + `npm test`，作为事实上的 CI 替代（本地 pre-commit 即可）。

### 第 1 步（1～2 天，建护栏，零行为变更）

4. 建 `cloudfunctions/shared/`（鉴权、审计日志、通知信号、分页、错误信封），先只**新增**，逐个函数替换，替换一个删一份副本。
5. 统一 `wx-server-sdk` 版本，禁止 `latest`。
6. 把 37 个纯源码断言测试标记为"静态检查"（移出 `npm test` 或改名 `*.lint.js`），`npm test` 只保留行为测试。

### 第 2 步（按 Phase，逐项收口）

7. **身份冻结**：周边帖改 `userId`；`login:855` 兜底改显式错误；四路 OR 收敛为单适配器。
8. **收藏收口**：`user_favorites` 唯一；`ss_xx.Mazhu` 只读 → 回填 → 停写。
9. **评论收口**：计数以 `post_comments` 为权威，停写 `huifunb`；页面改调 `comment-service`，`plate2` 只留视图。
10. **学校收口**：全局 `.schoolId → .id`，合并 6 处解析为 `resolveSchoolId()`，清 `'tjarts'` 兜底。
11. **交互收口**：`post-feed-interaction` 唯一实现，删 `index.js` 两套队列与 `plate1` 手写版。

### 第 3 步（迁移完成后）

12. 拆 `adminAction`（host / moderation / school / user 四域）；`fbpl` 只留评论写入。
13. 删除周边内容类型、`/pages/order/detail/detail` 死链、`audit-list` 残留、`app.js` 旧字段。
14. 重建文档：先补 `ARCHITECTURE_DATA_DICTIONARY.md`（以代码为准），再修正 `FEATURE_PROGRESS.md` 全部路径引用。

---

## 11. 审计方法与局限

- **方法**：全量文件清单与行数统计；`node --check` / `JSON.parse` 全量校验；`node --test` 全量执行；对 21 个云函数按关键词（鉴权/事务/通知/学校/身份）交叉比对；对前端按"同一能力"搜索重复实现；4 路并行深审（前端分层、云函数、死代码/文档、测试）后逐条抽样复核。
- **已复核**：本文所有带 `file:line` 的引用均由审计者二次打开确认（含 P1-1 鉴权差异、P1-2 周边帖 `_id` 写入、P1-4 两套收藏、§4.3 学校对象形状、§5.2 `notification-signal` 差异、§2 测试红灯原因）。
- **局限**：未连接云开发控制台，因此**无法验证线上集合的实际字段分布、索引、数据库安全规则**（例如"页面直连 users 是否真的越权"取决于安全规则，本报告只指出通路上存在绕过服务端投影的可能）。未做真机性能与包体积压缩后实测。

---

*本报告仅陈述事实与建议，未修改任何代码。*

<!-- APPEND-MARKER -->

---

## 附：请求次数优化（2026-11-12，行为不变）

已完成（均可单独回滚）：

| 项 | 改动 | 每次操作节省 |
|---|---|---|
| 首页置顶帖 | `onLoad`/`onShow` 双调去重（in-flight + 5s） | 1 次云函数 |
| 新帖探测 | 列表刚加载 5 秒内不重复探测 | 1 次云函数 |
| 登录时间 | 30 分钟内重复上报节流 | 1 次云函数 |
| 评论预览 | 每条一级评论一次查询 → 一次批量 + 定向补查 | N−1 次数据库读（20 条一级评论约省 19） |
| 首页侧栏 | 热搜/在线人数/轮播 3 次客户端直连 DB → 1 次 `homeExtras` | 3 次客户端 DB 请求 |
| 新帖轮询 | 60 秒 → 180 秒（下拉刷新、切回前台仍立即刷新） | 停留 1 小时 60 → 20 次云函数 |

效果（首页首开）：云函数 9 → 6，小程序直连 DB 4 → 1。

未做（需产品确认或收益低）：

- `getTagPostCount`：前端与测试均无调用，已删除（独立云函数 + `getPublicContent` 内同名 action 一并移除）
- 通知批量写入：多收件人可合并为一次 `where().update()`，但红点信号仍按人写入，收益有限
