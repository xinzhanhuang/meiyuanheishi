# 梅院黑市 2.0｜Codex 分阶段施工与验收计划

> 本文配合根目录 `PROJECT.md` 和 `AGENTS.md` 使用。
> 核心方法：检测 → 方案 → 小步实施 → 验证 → 回归 → 再进入下一阶段。

## Phase 0｜基线与完整性检测（禁止改业务代码）

### 目的
确认旧黑市真正完整的工程边界，建立以后每次改造的比较基准。

### Codex 要检查
1. 小程序前端全部 pages/components/services/utils/config。
2. 全部 cloudfunctions：入口、依赖、调用方、访问的集合、写入字段、权限判断。
3. 所有 `.md`、配置文件和历史说明。
4. `app.json` 路由、分包、tabBar。
5. 所有数据库集合名称。
6. `_openid/openid/_id/lzid/phone/schoolId/mainSchoolId/currentSchoolId` 全部引用。
7. 页面直接 `wx.cloud.database()` 的位置。
8. 云函数调用关系。
9. 管理员/审核/举报/申诉/限制用户逻辑。
10. 发帖、派单、评论、点赞、收藏、投票、消息完整链路。

### 必须生成
- `docs/BASELINE_AUDIT.md`
- `docs/CALL_GRAPH.md`
- `docs/LEGACY_DATA_MAP.md`
- `docs/LEGACY_REFERENCE.md`

### 禁止
本 Phase 不修改业务行为、不改数据库、不重构 UI。

### 验收
能回答“一个帖子从发布到展示、评论、举报、删除分别经过哪些文件/云函数/集合”。

---

## Phase 1｜身份体系专项改造

### 目标
建立稳定 `userId`，把 OpenID 降级为认证映射，同时保持老用户、老帖子、老评论可识别。

### 先检测
- login
- user-service
- app.js 用户初始化
- `_openid/openid/lzid` 所有调用
- 发帖/评论/点赞/收藏/投票/派单/管理函数中的作者判断

### 设计
目标概念：
- users
- auth identities
- user identities

允许初期在现有集合上兼容实现，不要求立即拆集合。

### 迁移原则
新业务写 `userId`；历史字段继续读；通过兼容层解析历史作者；禁止全局替换。

### 验收场景
- 老用户登录仍是原账号
- 新用户获得稳定 userId
- 老帖子作者仍正确
- 新帖子记录 userId
- 点赞/收藏等不因马甲/微信字段变化产生重复
- 管理端不泄露 OpenID

---

## Phase 2｜SchoolContext 2.0

### 目标
正式区分：
- homeSchoolId
- currentSchoolId
- content.schoolId

### 基于现有
优先改造而非删除：
- school-context-service
- school-query-policy
- school-selector-service
- school-service

### 重点场景
A 校用户：
1. 切到 B 校浏览。
2. 在 B 校发布。
3. 内容属于 B。
4. 作者仍属于 A。
5. B 管理员治理。
6. 从收藏/消息进入 B 内容后不错误切换 currentSchoolId。
7. 外部分享进入 B 内容能正常浏览。
8. preparing 学校可浏览、注册、发布、评论。

### 验收
必须至少用 A/B/preparing 三所测试学校跑完整矩阵。

---

## Phase 3｜数据访问层收敛

### 目标
逐步消除页面直接数据库操作。

### 目标链路
Page → Service → Cloud API/Repository → Cloud Function/DB

### 方法
不一次迁完。之后每改一个模块，同时收敛该模块的数据访问。

### 验收
新增业务不得继续在页面中新增散落数据库查询。

---

## Phase 4｜首页 2.0

### 产品目标
- 学校切换
- 搜索
- 帖子/派单同页切换
- 5–8 个板块入口
- 可选公告/活动
- 严格时间倒序
- Bottom Nav：首页｜消息｜＋｜我的
- ＋：发帖子 / 发派单

### 不做
- 热榜主 Feed
- 推荐算法主 Feed
- 攒局

### 验收
跨校、分页、返回、发布后刷新均正确。

---

## Phase 5｜普通帖子 2.0

### 目标
保留黑市业务基础，UI/交互可参考朵朵。

发布：
- 当前身份
- 发布学校
- 正文
- 图片/GIF
- 板块
- 标签
- 投票
- 发布

不强制标题。

### Feed
采用较轻排版，同时保留黑市清晰卡片边界和 2–3 条评论预览。

### 验收
发布、编辑、删除、图片、GIF、投票、板块、标签、身份均可回归测试。

---

## Phase 6｜派单保守升级

### 原则
不重新发明派单。

### 保留
旧黑市成熟发布/详情/接单交互。

### 改造
- userId
- schoolId
- publisherUserId
- acceptorUserId
- 服务端敏感字段授权
- 状态统一为 open / accepted
- reopen 后旧接单者立即失去敏感信息权限

### 不做
完成、评价、支付、退款、平台资金。

### 验收
旧核心派单路径不退化。

---

## Phase 7｜评论与回复

### 目标
两级展示：
Post → Comment → Reply

支持：
- 文本
- 图片/GIF
- 回复
- @
- 点赞
- 举报

作者使用 userId + identityId。

删除父评论后可保留子回复并显示“该评论已删除”。

---

## Phase 8｜互动统一

点赞、收藏、投票、举报等唯一行为按 `userId`。

核心约束：
`userId + targetType + targetId + actionType`

切换马甲不得重复投票/点赞。

---

## Phase 9｜马甲

### 规则
- 主身份 1
- 马甲最多 2
- 发帖/评论/回复可用
- 派单不可用
- 互动唯一性仍按 userId
- 校园主持人不可反查
- HQ 在治理场景可追溯

先做数据和权限，再做 UI。

---

## Phase 10｜消息中心

UI 三类：
- 互动消息
- 派单消息
- 系统消息

底层使用细粒度 notificationType。
所有可跳转通知记录 target、schoolId、route source。

验收跨校消息返回路径。

---

## Phase 11｜板块与标签

从固定 plate 页面逐步迁移为数据驱动 boards/tags。

总部官方板块不可被校园删除。
校园可有本地板块。
首页只显示精选 5–8 个。

不要一次删除历史 plate 页面。

---

## Phase 12｜搜索

默认 currentSchool。
搜索：
- 综合
- 帖子
- 派单
- 板块
- 标签
- 用户

V1 不做 AI 搜索。

---

## Phase 13｜我的与公开主页

我的包括：
资料、学校、专业、我的帖子、我的派单、收藏、历史、马甲、账号安全、申诉、设置、管理入口。

公开主页不得泄露手机、联系方式、收藏、历史、主身份与马甲关联。

---

## Phase 14｜RBAC

目标角色：
- user
- small_host
- big_host
- hq_admin

从现有 admin_roles/adminAction 演化，逐步淘汰 glids/isAdmin 类旧判断。

服务端统一按 role + permission + schoolId 授权。

---

## Phase 15｜主持人与校园管理中心

小主持人：内容发现、推荐、活动协作、举报、贡献数据。
大主持人：校园内容治理、板块、公告、群、活动、团队、学校数据/config。
总部：学校、主持人、全局治理、申诉、AI、样本库、全局配置、日志。

统一待办入口。

---

## Phase 16｜举报、处罚、申诉、审计

统一 Moderation Domain。
所有高权限动作自动记录 operator、role、school、action、target、reason、before/after、time。

治理权默认跟内容 schoolId。
严重/跨校问题升级总部。

---

## Phase 17｜AI 审核

同步只保留必要硬安全检查。
其余使用发布后异步风险分析。
AI 输出结构化风险，不直接永久封禁或做最终申诉裁决。

---

## Phase 18｜垃圾样本库

global/school 两种作用域。
规则 + 指纹 + 语义相似度 + AI。
初期高相似进入人工审核，支持软隐藏、恢复和日志。

---

## Phase 19｜数据与增长归因

记录：
schoolId、operatorId、campaignId、shareId、postId、source。

关注：
打开 → 注册 → 有效行为 → 留存。

V1 不做普通用户积分拉新体系。

---

# 每阶段统一验收门槛

进入下一 Phase 前必须：
1. 当前任务对应 PROJECT.md。
2. 构建/语法无新增错误。
3. 原有关键路径没有未经批准的退化。
4. 新旧数据兼容。
5. 涉及权限的逻辑已服务端校验。
6. 涉及学校的数据通过跨校测试。
7. 已记录数据库/云函数变化。
8. 文档同步。
9. Git 可独立回滚。
10. Codex 给出明确测试结果与残余风险。

# 第一条给 Codex 的指令

将完整旧黑市工程、`PROJECT.md`、本文件和 `AGENTS.md` 放在同一主工程中后，先发送：

> 阅读根目录 PROJECT.md、AGENTS.md 和 docs/CODEX_PHASES.md。现在只执行 Phase 0：基线与完整性检测。禁止修改任何业务代码、数据库结构和 UI。请完整审计小程序前端、cloudfunctions、历史 MD、数据集合引用、云函数调用关系、用户身份字段、学校字段、管理员权限和核心业务链路，并按 Phase 0 要求生成四份 docs 文档。完成后停止，等待我确认，不要进入 Phase 1。
