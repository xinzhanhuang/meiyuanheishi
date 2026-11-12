# 全新项目视角的清理清单（GREENFIELD CLEANUP）

> **前提**：本项目为全新项目，线上无历史数据、无旧版客户端。
> 因此**不需要为旧数据/旧功能保留兼容层**，判断标准只有一条：
> **以当前真正在跑的最新功能为准，其余一律可以删或重写。**
>
> 生成日期：2026-11-12。已完成项见文末。

---

## 0. 判断标准

| 类别 | 处理原则 |
|---|---|
| 零引用死代码 | 直接删 |
| 旧功能残留（无入口/无创建路径） | 产品确认后删 |
| 同一功能多套实现 | 保留最新那套，删其余 |
| 旧数据模型（字段名/嵌套/双主键） | 定新 schema 后一次性重写，**不要再加适配层** |

---

## A. 零风险死代码（不需要产品确认，可直接删）

| # | 对象 | 规模 | 证据 | 备注 |
|---|---|---|---|---|
| A1 | `miniprogram/components/navigation-bar/` | 4 文件 / 380 行 / 20KB | 全仓 `usingComponents` 与 `require` 均 0 引用 | ✅ 已删（含 2 个只为它存在的测试断言） |
| A2 | `services/admin-service.js` 的 14 个导出 | ~40 行 | ✅ 已删 | `getDashboard`、`updatePostStatus`、`setUserBan`、`submitGlobalBan`、`listReports`、`resolveReport`、`trackGrowthEvent` 等全仓零调用 | 治理页实际走 `adminAction(...)`，这些是早期封装残留 |
| A3 | 根目录 `schools_import.json` / `schools_import_lines.json` | 2 文件 | 全仓 0 引用 | ✅ 已删；学校数据由 `config/schools.js` + 云端 `schools` 集合承载 |
| A4 | 6 个 `t.skip` 测试 | ~30 行 | 全部指向已删除的 `fbzbpj` 云函数 | ✅ 已删（skip 数从 6 → 0） |
| A5 | `utils/util.js` 的 legacy REST 层 | **已删 252 行** | `API: 'http://localhost:3336/api/'`、`http/post/get/login/cancel/wxpay/navTo/formatMsgTime/toQueryString` 均无外部调用 | 2026-11-12 完成 |

---

## B. 旧功能残留（需你确认后删）

| # | 功能 | 位置 | 判断依据 | 建议 |
|---|---|---|---|---|
| B1 | **留言（`tj` 集合）** | `plate2` 的 `liuyan` 分支、`ordernotice` 的 `event.liuyan`、`utils.getPostTarget` 的 `tj` 兜底 | 前端无任何"发留言"入口 | ✅ 已下线（2026-11-12） |
| B2 | **公众号文章抓取** | `cloudfunctions/getworkmessage`（axios + cheerio）+ 每日 12:00 定时器 | 往 `ss` 写入假作者的文章 | ✅ 已删除（2026-11-12），连带移除 axios/cheerio 与唯一死调用方 |
| B3 | **板块探索页** | `pages/plate4`（1075 行） | 与 `plate1`（板块列表）、`search-result`（搜索）职责重叠，仅 2 处入口 | 确认哪个是主入口，保留一个 |
| B4 | **热榜页** | `pages/zuiretiezi`（约 400 行） | 仅从首页热榜模块进入 | 确认是否在 V1 规划内 |
| B5 | **身份三路兼容** | `_id` / `_openid` 作为业务 ID 的兜底比较（已收敛到 `scripts/cloud-shared/identity.js`） | 新用户全部有 `userId`，`_openid` 只应出现在登录映射 | 新数据只写 `userId`，读侧兼容可逐步删 |

> 注：`马住`（首页追更）已确认为正式功能，**不在此列**。

---

## C. 同一功能多套实现（整合）

| # | 能力 | 现状 | 整合方案 | 可减代码 |
|---|---|---|---|---|
| C1 | **首页「更多」菜单/举报弹窗** | `utils/index-more.js` 自建一套；`components/post-more-modal` 被 plate1 / user-home / search-result 使用 | ✅ 首页已改用组件（2026-11-12）：WXML 内联块 127→31 行；`index-more.js` 的 handler 仍被组件事件复用，暂不删除 | −96 行 |
| C2 | **投票** | `ss.vote`（新）+ `ss.voteOption`（旧字段，仍在双写）+ `VoteOption` 集合 + `VoteRecord` 集合 | ✅ 已收口（2026-11-12）：只保留 `ss.vote` + `VoteRecord`，删除 `voteOption` 双写与 `VoteOption` 集合读写，以及旧直写计数分支 | −120 行 + 1 个集合 |
| C3 | **列表出口** | `home-service` / `post-list-service` 都是 `content-list-service.list` 的薄壳 | ✅ 已合并 `post-list-service` 进 `content-list-service`；`home-service` 仅保留首页专属数据 | ~110 行 |
| C4 | **搜索/找内容页** | `search-result`（890 行）与 `plate4`（1075 行） | 见 B3，保留一个 | ~890 行 |
| C5 | **站内通知写入** | `fbpl` push 单条 / `adminAction` 整数组覆盖 / `dianzan` 写 `dzmessage` | 收敛为 `notifyUser()` 单一入口 | ~100 行 |
| C6 | **详情页交互** | `plate2-interactions` 手写 280 行 | 给 mixin 加单帖模式 | 已评估：**收益低、暂不做** |
| C7 | **举报原因文案** | `index.js` 4 条 vs `post-feed-interaction.js` 5 条 | 统一到一处 | ~20 行 |

---

## D. 旧数据模型税（需要单独立项，不要边改边加适配）

这是最大的一块，也是"全新项目"最该定死的东西。当前代码里仍然带着旧黑市的字段名与嵌套结构：

| # | 问题 | 规模 | 说明 |
|---|---|---|---|
| D1 | 帖子集合名 `ss` + 双层嵌套 `ss_xx.ss_xx` | 209 处 `ss_xx.ss_xx` 引用；84 处 `collection('ss')` | 新项目应叫 `posts`，字段平铺（`authorId` / `content` / `images` …） |
| D2 | 旧字段名 `lzid` / `dianzanid` / `Mazhu` / `huifunr` / `jubao` / `weigui` / `zbtitle` / `zilei` | 78 / 27 / 18 / 124 / 75 处 | 建议改为 `authorId` / `likedBy` / `followedBy` / `comments` / `reports` / `violated` / `title` / `category` |
| D3 | `users` 双主键（文档 `_id` vs 业务 `userId`） | 全仓 | 新项目应直接用 `userId` 作文档 `_id`，消灭两套主键 |
| D4 | 通知存在 `users.message[]` 内嵌数组 | 3 套写入方 | 应独立 `notifications` 集合 + `user_notification_signals` 已存在 |
| D5 | 计数字段内嵌（`ss_xx.dianzannb` 等） | 多处 | 已做原子化；若重建 schema，改为顶层 `stats` 对象 |
| D6 | `admin_roles` 的 legacy 分支（无 `schemaVersion` 的记录、`scopeSchoolId`） | `adminAction` / `identity.js` | 新项目只应有 v2 grant，legacy 分支可删 |

> D 类不建议现在动：它等于重写数据层，必须先有明确的 schema 设计评审。

---

## E. 测试与工程卫生

| # | 问题 | 建议 |
|---|---|---|
| E1 | "读源码 + 字符串断言"测试混在 `npm test` | ✅ 已完成（2026-11-12）：40 个文件改名为 `*.static.js`；`npm test` 只跑行为测试（1050 用例），`npm run test:static` 跑静态断言（130 用例），`npm run check` 两套都跑 |
| E2 | 无共享测试脚手架（83 个文件各自手写 `wx` mock） | 抽 `tests/helpers/wx-mock.js`，降低 mock 漂移 |
| E3 | 无 ESLint | 至少加 `no-unused-vars` / `no-undef`，能自动抓到 A 类死代码 |
| E4 | 无 CI | `npm run check` 已具备，挂到提交前或 GitHub Action 即可 |

---

## F. 建议执行顺序

1. **A 类全清**（半天，零风险）：navigation-bar、admin-service 死导出、根目录 schools_import、skip 测试。
2. **C1 首页更多菜单统一**（1 天，纯前端，可减 ~500 行，需真机验一次）。
3. **B1/B2 确认后删除**（留言、文章抓取），需要你拍板。
4. **C2 投票收口**（1 天，涉及数据写入，需一起改云端与前端）。
5. **D 类单独立项**（数据层重写，先出 schema 设计，不与其他改动混合）。

---

## G. 已完成（避免重复劳动）

- 周边（`tianmeizhoubian`）整条链路：前端 + 10 个云函数分支全删，仅留 `publishPost` 拒绝闸门。
- `wx-server-sdk` 21 个函数锁定精确版本，并加自检规则。
- 鉴权：7 份判定收敛为 `scripts/cloud-shared/auth.js`。
- 通知信号：6 份收敛为 1 份。
- 评论计数：9 处绝对值写入改为原子增量。
- 身份判定：4 处手写三路比较收敛为 `scripts/cloud-shared/identity.js`。
- 前端交互：首页/plate1 接入共享 mixin（净减 307 行）。
- `utils/util.js`：删除 legacy REST 层（252 行）。
- 测试基线：4 红灯 → 0；新增 `npm run check`。


---

## H. 本轮明确未做（需要授权或真机验证）

| 项 | 为什么没做 |
|---|---|
| **B3 板块探索页删除** | 用户可见页面，删掉会改变现有体验；需要产品明确"这个页面不要了" |
| **B4 热榜页删除** | 同上，且首页有入口 |
| **D 数据模型重写**（`ss`→`posts`、字段平铺、双主键） | 等于重写数据层，必须先出 schema 设计评审；不适合无人值守时批量改 |
| **C1 之后的视觉核对** | 组件替换已完成，但圆角/动画需在开发者工具里看一眼 |
| **C6 plate2 交互收口** | 已评估收益低于风险，暂缓 |

## I. 已完成汇总（截至 2026-11-12）

- A 类死代码：navigation-bar 组件、admin-service 14 个死导出、根目录学校 JSON、6 个 skip 测试
- B1 留言（tj）：前端与云端全链路下线
- B2 getworkmessage：文章抓取任务整体删除
- C1 首页「更多」菜单：改用 `post-more-modal` 组件（净减 96 行 WXML）
- C2 投票：删除 `VoteOption` 集合模型与 `voteOption` 双写
- C3 列表服务：`post-list-service` 合并进 `content-list-service`
- E1 测试分型：40 个静态断言测试与行为测试分离
- 额外：`utils/util.js` legacy REST 层（252 行）、`wx-server-sdk` 版本锁定、测试依赖的模拟器入库
- **adminAction 拆分**（2026-11-12）：4381 行单文件拆为 11 个文件，逻辑零改动：
  `index.js`(11) 入口 / `router.js`(1177) 分发与异常兜底 / `permissions.js`(50) 角色校验名单 /
  `private.js`(33) 测试可见出口 / `base.js`(43) / `shared.js`(808) / `managers.js`(50) /
  `host.js`(1040) / `moderation.js`(338) / `user.js`(665) / `ops.js`(353)
