# 梅院黑市 2.0｜旧项目改造审计与实施计划

> 基准：`PROJECT.md`（当前最新版）  
> 改造策略：**以旧黑市为母体渐进式重构，不从零重写**  
> 目标：在尽量保留已验证业务与交互的前提下，把旧项目升级为 PROJECT.md 定义的多校园、可运营、可治理、可继续迁移的 2.0。

---

## 0. 执行结论

### 0.1 总体判断

旧黑市**适合继续改，不建议推倒重写**。

按当前上传源码评估：

- 产品改造难度：**中等偏高**
- 工程改造难度：**中等偏高**
- 如果云函数源码、数据库结构和现网数据都能拿到：约 **6.5/10**
- 如果缺失云函数源码，只能重新实现后端：会上升到约 **8/10**
- 从空项目完全重写：约 **8.5～9/10**

旧项目不是“完全不可维护的老代码”。它已经存在一批非常有价值的过渡层：

- `services/school-context-service.js`
- `services/school-query-policy.js`
- `services/school-selector-service.js`
- `services/admin-service.js`
- `services/post-service.js`
- `services/comment-service.js`
- `services/message-service.js`
- `services/user-service.js`

这说明项目已经开始向“学校上下文、Service 层、权限服务、统一发布”等方向迁移。2.0 应该沿这条路线继续，而不是重新造一套。

---

# 1. 本次源码审计范围

本次分析的是当前提供的旧黑市 `miniprogram.zip`。

### 已确认

- 总文件约：319
- 小程序客户端目录完整度较高
- `app.js / app.json`
- `pages/`
- `components/`
- `services/`
- `utils/`
- `config/`
- 图片与样式资源

### 当前包中没有看到

- `cloudfunctions/` 云函数源码目录
- 完整数据库 schema / migration
- 后端部署脚本
- 云函数依赖定义
- 服务号相关代码

但客户端明确调用了大量云函数，例如：

- `login`
- `publishPost`
- `fbpl`
- `fbzbpj`
- `dianzan`
- `delete`
- `jubao`
- `jubaoplus`
- `ordernotice`
- `VoteOption`
- `getworkmessage`
- `adminAction`
- `look`
- `checkStr`
- `checkImg`

**因此：开始正式改造前，第一优先级是确认旧项目云函数源码是否还在。**

如果云函数实际在另一个目录/仓库/微信开发者工具项目中，应全部补进 Codex 工作区。

---

# 2. 关于旧项目里的 MD

当前上传的这个 ZIP 中实际只发现一份：

`pages/index/components/home-add-tips/README.md`

所以，如果你本地看到“很多 MD”，说明：

1. 当前上传 ZIP 不是完整开发目录；或
2. 那些 MD 在项目根目录、云函数目录、Codex/Claude 工作目录中，但没有被打进这个 ZIP。

正式交给 Codex 前不要删除旧 MD。

建议：

```text
reference/legacy-docs/
```

统一保存，并在 `AGENTS.md` 中规定：

> PROJECT.md > 2.0 docs > AGENTS.md 工程规则 > 旧 MD > 旧代码注释。

旧 MD 只作为历史背景，不能覆盖当前需求。

---

# 3. 旧项目现状判断

## 3.1 值得保留的部分

### A. 多校园过渡基础

现有：

- `school-context-service`
- `school-query-policy`
- `school-selector-service`
- `school-service`
- `config/schools.js`
- `currentSchoolId`
- `schoolId` 查询隔离

这些不是废代码，应该继续演化。

尤其 `school-query-policy.js` 已经有：

- 默认学校兼容旧数据
- 非默认学校严格 schoolId 隔离
- 统一学校查询策略
- 软删除/隐藏内容过滤

这非常适合作为数据迁移期的兼容层。

### B. Service 层雏形

已经把一部分数据库/云函数调用从页面抽到了：

```text
services/
```

这是正确方向。

2.0 不应该退回页面直接操作数据库，而应该进一步把所有页面的数据操作收敛进 Service/API 层。

### C. 派单业务

旧黑市派单是最应该继承的模块。

包括：

- 发布
- 类型
- 联系方式
- 位置
- 接单
- 派单状态
- 通知
- 详情
- 修改
- 相关评论/互动

业务逻辑保留，数据结构和权限逐步升级。

### D. 内容治理基础

已经存在：

- 内容审核
- 用户限制
- 举报
- 申诉
- 管理员角色
- 操作日志接口
- 全局封禁申请概念
- 管理后台页面

这些都与 PROJECT.md 的方向一致。

不要推倒。

### E. 发帖基础能力

已经存在：

- 正文
- 图片
- 投票
- 板块/类型
- 匿名历史逻辑
- 草稿
- 内容安全检查
- 图片上传
- 编辑
- 发布幂等 requestId 雏形

这些可以继续复用。

---

# 4. 必须重构的核心问题

## 4.1 用户身份：最高优先级

当前仍同时存在：

- `_openid`
- `_id`
- `openid`
- `userInfo`
- `schoolId`

并且部分页面仍直接用 `_openid` 判断作者或用户。

2.0 必须统一成：

```text
userId       永久业务用户 ID
identityId   当前发言身份（主身份/马甲）
openid       微信小程序登录映射
unionid      可选跨应用映射
phone        主要认证与恢复依据
```

原则：

> 业务代码以后不得把 OpenID 当用户主键。

这是整个改造最关键的一步。

---

## 4.2 学校模型需要从“一个 schoolId”升级为三个概念

现有代码已经有：

```text
currentSchoolId
schoolId
mainSchoolId
```

这是好消息。

但需要正式统一语义：

```text
homeSchoolId
用户身份所属学校

currentSchoolId
当前正在浏览的学校

content.schoolId
内容实际所属学校
```

必须禁止页面自己猜。

所有业务都从统一 SchoolContext 获取。

---

## 4.3 页面代码过重

目前明显存在大型页面：

- `plate-zhoubian.js` 约 2600+ 行
- `post-zhoubian.js` 约 1300+ 行
- `plate2.js` 约 1300+ 行
- `plate4.js` 约 1200+ 行
- `post.js` 约 1000+ 行
- `index.js` 约 900+ 行

不能在这些页面上无限继续叠 2.0 功能。

原则：

> 保留页面外观与业务结果，但逐步抽 Service / Component / Domain helper。

不是一次性重写，而是“碰到哪个模块，拆哪个模块”。

---

## 4.4 数据结构历史包袱较重

目前仍可见：

```text
ss
ss_xx
huifunr
dianzanid
Mazhu
jubao
orderdetail
lzid
```

这是第一代黑市的数据模型。

短期不能暴力换库，否则风险很高。

建议：

### 第一阶段

保持旧数据可读。

### 第二阶段

在 Service 层建立标准 DTO：

```text
Post
Comment
Dispatch
User
Identity
School
Notification
```

页面只认标准对象。

### 第三阶段

逐步迁移数据库集合。

这样以后换 MySQL/PostgreSQL 时也不会再次重写页面。

---

# 5. 模块改造评级

| 模块 | 当前基础 | 处理方式 | 难度 |
|---|---|---|---:|
| 项目启动/云开发 | 已有 | 保留整理 | ★★ |
| 首页 | 已有 | 较大改造 | ★★★ |
| 普通帖子 | 已有 | 保留能力、重做结构/UI | ★★★ |
| 派单 | 成熟 | 重点保留、升级权限 | ★★★ |
| 评论 | 已有 | 重构数据/两级回复 | ★★★★ |
| 点赞 | 已有 | userId 化 | ★★★ |
| 收藏 | 已有 | userId 化 | ★★★ |
| 投票 | 已有 | userId 化 | ★★★ |
| 图片/GIF | 已有 | 保留并整理 | ★★ |
| 多校园 | 已有雏形 | 深化 | ★★★★ |
| 学校切换 | 已有 | 扩展 preparing | ★★★ |
| 搜索 | 已有 | 重组 | ★★★ |
| 消息 | 已有 | 重构为三类事件 | ★★★★ |
| 用户主页 | 部分 | 扩展 | ★★★ |
| 马甲 | 无正式体系 | 新增 | ★★★★ |
| 主持人 | 部分管理员基础 | 新增角色体系 | ★★★★ |
| RBAC | 已有雏形 | 系统化 | ★★★★ |
| 举报 | 已有 | 升级 | ★★★ |
| 申诉 | 已有 | 升级 | ★★★ |
| 审计日志 | 有接口迹象 | 完善 | ★★★ |
| AI 审核 | 部分安全检查 | 新增异步体系 | ★★★★ |
| 垃圾样本库 | 无完整体系 | 新增 | ★★★★ |
| 增长归因 | 无完整体系 | 新增 | ★★★ |
| 大学圈 | 不做 V1 | 仅留字段 | ★ |
| 广告 | 不做核心 | 仅留接口 | ★ |
| Web Admin | 暂不做 | 不开发 | - |
| 私聊 | 不做 | 删除/禁止新增 | - |

---

# 6. 推荐的最终工程结构

不要现在一次性搬完。

目标结构：

```text
meiyuanheishi/
├── PROJECT.md
├── AGENTS.md
├── README.md
│
├── docs/
│   ├── MIGRATION_PLAN.md
│   ├── DATABASE.md
│   ├── PERMISSIONS.md
│   ├── ROUTES.md
│   ├── API_CONTRACTS.md
│   └── LEGACY_REFERENCE.md
│
├── miniprogram/
│   ├── app.js
│   ├── app.json
│   ├── pages/
│   ├── components/
│   ├── services/
│   ├── domain/
│   ├── utils/
│   ├── config/
│   └── assets/
│
├── cloudfunctions/
│
└── reference/
    └── duoduo/
```

注意：

**旧黑市不是放 reference。旧黑市本身就是主工程。**

朵朵才是 reference。

---

# 7. 改造总原则

## 原则 1：始终保持项目可运行

每个阶段结束：

```text
能启动
能登录
能浏览
能发帖
核心旧功能没有被无意破坏
```

禁止一次改几十个模块再测试。

## 原则 2：先基础设施，再 UI

正确顺序：

```text
身份
↓
学校上下文
↓
权限
↓
数据访问层
↓
业务模块
↓
UI
```

不能反过来。

## 原则 3：旧数据先兼容，再迁移

不要第一天就把：

```text
ss_xx.nr
```

全改成：

```text
post.content
```

应该先由 Adapter 转换。

## 原则 4：服务端授权

前端：

```text
决定显示什么按钮
```

后端：

```text
决定用户有没有权执行
```

绝不能只靠前端隐藏按钮实现权限。

## 原则 5：一次只让 Codex 做一个可验收任务

禁止：

> 根据 PROJECT.md 把项目升级到 2.0。

推荐：

> 本任务只建立 UserIdentityService，不修改页面 UI，不修改派单业务。

---

# 8. 正式实施阶段

# Phase 0｜冻结旧版 + 建立安全基线

### 目标

先保证“改坏了可以回来”。

### 工作

1. Git 建立基线 tag：

```text
legacy-baseline
```

2. 创建：

```text
feature/2.0-foundation
```

3. 保存当前云开发环境信息。

4. 导出数据库集合结构和必要测试数据。

5. 确认全部云函数源码。

6. 禁止 Codex 大范围格式化旧代码。

### 验收

旧项目能正常：

- 启动
- 浏览首页
- 发帖
- 发派单
- 评论
- 点赞
- 收藏
- 接单
- 消息
- 我的
- 管理入口

**任何一项当前本来就坏，要先记录，不要求 Phase 0 修。**

---

# Phase 1｜建立 Codex 开发护栏

新增：

```text
AGENTS.md
docs/LEGACY_REFERENCE.md
docs/MIGRATION_PLAN.md
```

AGENTS.md 必须明确：

### 信息优先级

```text
PROJECT.md
>
docs/ 2.0 文档
>
AGENTS.md 工程约束
>
旧项目历史 MD
>
旧代码注释
>
朵朵参考代码
```

### 禁止事项

Codex 不得：

- 擅自重写整个项目
- 擅自删除旧页面
- 擅自改变数据库集合
- 擅自改派单交互
- 擅自添加 PROJECT.md 未定义产品
- 把朵朵代码直接复制进产品
- 用 OpenID 作为新的业务主键
- 在页面中新写直接 DB 查询
- 绕过 Service 层
- 一次修改多个无关模块

### 每次任务必须输出

```text
修改文件
修改原因
兼容影响
数据库影响
测试方法
未解决问题
```

---

# Phase 2｜用户身份地基

这是第一项真正开发任务。

## 新模型

### users

```text
_id / userId
phone
profile
homeSchoolId
registrationStatus
status
createdAt
updatedAt
```

### user_identities

```text
identityId
userId
type: main | mask
nickname
avatar
status
createdAt
```

### auth_identities

概念：

```text
userId
provider: wechat_miniprogram
openid
unionid?
appId
```

如果前期不想拆三个集合，也至少必须在业务层抽象成这三个概念。

## 兼容策略

旧：

```text
_openid
lzid
```

暂时保留读取。

新写入必须逐步增加：

```text
authorUserId
authorIdentityId
```

### 验收

- 老用户不丢失
- 老帖子仍能识别作者
- 新用户有永久 userId
- OpenID 变化不影响业务引用
- 页面不再新增 `_openid` 业务依赖

---

# Phase 3｜学校上下文 2.0

现有 school service 不推倒。

升级为：

```text
SchoolContext
├── homeSchoolId
├── currentSchoolId
├── contentSchoolId
└── routeSource
```

## 学校状态

产品层：

```text
preparing
active
```

## 必须实现

- 首次选学校
- 我的学校
- 最近浏览
- 搜索学校
- 切换浏览学校
- preparing 可进入
- preparing 可发帖
- preparing 可评论
- preparing 可申请主持人
- 外部分享进入其他学校
- 收藏进入其他学校
- 消息进入其他学校
- 返回路径不乱

### 关键规则

```text
身份跟人走
收藏跟人走
内容跟学校走
治理权跟内容学校走
```

### 验收

用 A/B 两所测试学校：

- A 用户浏览 B
- A 用户在 B 发帖
- 内容归 B
- 作者身份仍显示 A
- B 管理员可治理
- A 管理员无权因为作者来自 A 而删除 B 内容
- 从收藏进入 B 内容后返回收藏
- currentSchoolId 不被错误修改

---

# Phase 4｜统一数据访问层

这是降低未来维护成本的关键阶段。

页面以后禁止：

```javascript
wx.cloud.database()
```

目标：

```text
Page
↓
Service
↓
Repository / Cloud API
↓
Cloud Function / Database
```

建议逐步建立：

```text
services/
  auth-service.js
  user-service.js
  identity-service.js
  school-service.js
  post-service.js
  dispatch-service.js
  comment-service.js
  interaction-service.js
  notification-service.js
  board-service.js
  search-service.js
  moderation-service.js
  admin-service.js
```

不要求一次完成。

每改一个业务模块时迁移对应调用。

---

# Phase 5｜首页 2.0

旧首页不直接重写全部逻辑。

目标结构：

```text
学校切换
搜索
帖子 / 派单
板块快捷入口
可选公告
内容流
底部：
首页｜消息｜＋｜我的
```

删除 V1 核心路径中的：

- 热帖入口依赖
- 推荐算法依赖
- 在线人数作为核心展示
- 复杂榜单

排序：

```text
发布时间 DESC
```

### 首页 Feed

统一展示接口：

```text
contentType = post | dispatch
```

但数据库可以暂时不统一。

### 验收

- 帖子/派单切换稳定
- 切学校刷新正确
- 无跨校数据泄漏
- 分页正确
- 返回后保留合理位置
- 发布后能看到新内容

---

# Phase 6｜普通帖子 2.0

普通帖子 UI/体验参考朵朵，但业务仍建立在黑市上。

### 发布

目标：

```text
身份
发布学校
正文
图片/GIF
板块
标签
投票
发布
```

不强制标题。

支持：

- 主身份
- 马甲
- 编辑
- 删除
- 草稿

### Feed Card

保留黑市的：

- 清晰内容边界
- 评论预览

吸收朵朵的：

- 更轻排版
- 图片组织
- 身份展示

---

# Phase 7｜派单保守升级

这是明确的“保护区”。

原则：

> 先保证旧派单体验不退化，再改数据和权限。

### 保留

- 原发布逻辑
- 主要字段
- 接单
- 联系方式
- 位置
- 状态
- 通知

### 新增/修正

```text
schoolId
publisherUserId
acceptorUserId
status
acceptedAt
reopenedAt
```

状态 V1：

```text
open
accepted
```

不做：

```text
completed
reviewed
payment
refund
```

### 敏感字段

联系方式和敏感位置：

**不能只在 WXML 隐藏。**

后端返回数据前判断：

```text
publisherUserId == currentUserId
OR
acceptorUserId == currentUserId
```

否则不返回。

重新开放后：

```text
旧 acceptor 立即失去敏感字段访问权
```

### 马甲

派单禁止使用马甲。

---

# Phase 8｜评论系统重构

目标：

```text
Post
 └ Comment
    └ Reply
```

前端两层显示。

支持：

- 文本
- 图片
- GIF
- 回复
- @
- 点赞
- 举报

作者字段统一：

```text
authorUserId
authorIdentityId
```

删除：

前端可显示：

```text
该评论已删除
```

子回复保留。

后台保留审计记录。

---

# Phase 9｜互动统一 userId

点赞、收藏、投票、举报等全部以：

```text
userId
```

做唯一约束。

不能以：

```text
identityId
```

做唯一约束。

因此用户切马甲也不能重复点赞/投票。

建议数据库逻辑唯一键概念：

```text
userId + targetType + targetId + actionType
```

---

# Phase 10｜马甲系统

新增：

```text
IdentityService
```

规则：

```text
1 主身份
最多 2 马甲
```

可用于：

- 发帖
- 评论
- 回复

不可用于：

- 派单

管理端：

普通用户和校园主持人不应看到：

```text
mask -> main user
```

总部在严重治理场景可追溯。

---

# Phase 11｜消息中心

把旧：

```text
message
dzmessage
```

逐步抽象成统一通知事件。

UI 三类：

```text
互动消息
派单消息
系统消息
```

底层事件可以更细：

```text
comment_created
reply_created
mentioned
post_liked
dispatch_accepted
dispatch_reopened
moderation_action
appeal_result
system_notice
...
```

每条消息必须有：

```text
targetType
targetId
schoolId
routeSource=message
```

这样才能正确跨校跳转和返回。

---

# Phase 12｜板块与标签

不要继续依赖固定：

```text
plate1
plate2
plate3
plate4
```

页面命名。

建立正式数据：

### boards

```text
boardId
schoolScope
name
description
rules
status
sort
createdBy
```

### tags

```text
tagId
schoolId
name
creatorUserId
status
```

旧 plate 页面先做 Adapter。

后续再合并为通用：

```text
pages/board/detail
```

---

# Phase 13｜搜索

目标：

```text
综合
帖子
派单
板块
标签
用户
```

默认：

```text
currentSchoolId
```

V1 不做 AI 搜索。

旧 `plate4` 中搜索逻辑可以参考，但不应继续承载所有搜索功能。

---

# Phase 14｜“我的”与公开主页

我的：

- 资料
- homeSchool
- 专业
- 主持人身份
- 我的帖子
- 我的派单
- 收藏
- 浏览历史
- 马甲
- 学校身份
- 换手机号
- 申诉
- 设置
- 管理中心

公开主页：

只显示允许公开的数据。

绝不暴露：

- 手机
- 联系方式
- 收藏
- 浏览历史
- 马甲与主身份关联

---

# Phase 15｜RBAC / 主持人体系

不要继续使用简单：

```text
isAdmin
```

目标：

```text
Role
Permission
RoleAssignment
```

角色至少：

```text
user
small_host
big_host
hq_admin
```

权限必须有学校作用域。

例如：

```text
content.review
board.manage
notice.manage
activity.manage
host.review
report.handle
school.config
audit.view
```

### 服务端统一校验

```text
can(userId, permission, schoolId)
```

不能散落在页面里。

---

# Phase 16｜校园管理中心

继续利用现有：

- `Bgd_control`
- `audit-list`
- `admin-governance`
- `work_manager`
- `checkuser`

但逐步改成角色驱动。

### 小主持人

只显示：

- 推荐
- 活动协作
- 举报
- 自己贡献

### 大主持人

增加：

- 校园内容治理
- 板块
- 公告
- 群配置
- 活动
- 团队
- 学校数据

### 总部

增加：

- 学校
- 主持人
- 全局治理
- 申诉
- AI
- 样本库
- 全局配置
- 审计日志

---

# Phase 17｜举报 / 处罚 / 申诉 / 审计

建立统一 Moderation Domain。

### report

```text
reportId
reporterUserId
schoolId
targetType
targetId
reason
description
evidence
source
status
```

### moderation_action

```text
actionId
operatorUserId
operatorRole
schoolId
action
target
reason
before
after
createdAt
```

### appeal

关联具体处罚。

### 所有高权限操作自动写日志

管理员不能手动决定“这次要不要记录”。

---

# Phase 18｜AI 审核

最后接。

不要让 AI 成为发帖主流程的强依赖。

两层：

### 必要同步检查

平台要求的硬安全能力。

### 异步风险分析

发布后：

```text
内容
↓
AI
↓
risk score / category
↓
风险队列
↓
人工处理
```

AI 默认不能：

```text
永久封号
最终申诉裁决
不可逆删除
```

---

# Phase 19｜垃圾样本库

建立：

```text
SpamSample
```

范围：

```text
global
school
```

检测：

```text
规则
指纹
语义相似度
AI
```

初期高相似：

```text
进入审核
```

不要直接永久删除。

---

# Phase 20｜数据与增长归因

统一事件：

```text
shareId
campaignId
operatorId
schoolId
postId
source
```

重点不是“拉了多少人”，而是：

```text
打开
→ 注册
→ 有效行为
→ 留存
```

V1 不做普通用户积分邀请体系。

---

# 9. 哪些旧页面应该怎么处理

## 保留并改造

```text
pages/index/
pages/post/
pages/plate2/
pages/message/
pages/my/
pages/school-selector/
pages/Bgd_control/
pages/audit-list/
pages/admin-governance/
pages/checkuser/
```

## 作为过渡页，最终合并

```text
plate1
plate3
plate4
plate-zhoubian
zuiretiezi
```

具体是否删除必须在确认业务映射后进行。

## V1 降级

```text
zuiretiezi
```

因为 PROJECT.md 已确定 V1：

> 不做热榜/推荐主 Feed。

代码可以保留，不进入核心导航。

---

# 10. 数据迁移策略

绝对不建议一次性迁库。

采用“双读/兼容读 + 新写标准字段”。

例如旧帖子：

```text
ss_xx.lzid
```

新：

```text
authorUserId
```

读取：

```text
authorUserId ?? legacy.ss_xx.lzid
```

等所有历史数据完成 backfill 后，再移除兼容。

### 每个字段迁移都经过

```text
新增字段
↓
兼容读取
↓
新写入
↓
历史回填
↓
统计缺失
↓
确认 100%
↓
停止旧字段写入
↓
最终删除旧兼容
```

---

# 11. Codex 最适合的工作方式

## 错误方式

```text
请阅读 PROJECT.md，然后把整个项目改成 2.0。
```

## 正确方式

每次给 Codex 一个“小施工包”。

例如第一单：

```text
任务：审计用户身份体系。

先不要修改代码。

阅读：
PROJECT.md 第 3 节
app.js
services/user-service.js
所有使用 _openid/openid/lzid 的代码

输出：
1. 当前身份数据流
2. 所有 _openid 依赖点
3. userId 迁移方案
4. 需要修改的文件
5. 兼容旧用户的方法
6. 风险
7. 测试用例

禁止：
- 修改 UI
- 修改派单
- 删除旧字段
- 重写整个 app.js
```

确认方案后再发第二单：

```text
只实施刚才确认的 Phase 1。
```

这样 Codex 的质量会明显高于“一句话做整个项目”。

---

# 12. 推荐 Git 分支策略

```text
main
  稳定可运行

migration/2.0-foundation
  基础设施

feature/user-identity
feature/school-context
feature/home-v2
feature/post-v2
feature/dispatch-v2
feature/comment-v2
feature/identity-mask
feature/notification-v2
feature/rbac
feature/moderation
```

每阶段通过验收再合并。

---

# 13. 测试矩阵

每个核心模块至少测：

### 用户

```text
未注册
已注册
小主持人
大主持人
总部
受限制用户
```

### 学校

```text
本校
外校
筹备校
```

### 入口

```text
首页
搜索
收藏
消息
用户主页
外部分享
```

### 内容

```text
普通帖子
派单
评论
回复
```

特别测试：

```text
A 校用户
→ 浏览 B 校
→ 发布 B 校帖子
→ B 校管理员处理
→ 从消息进入
→ 返回消息
```

这是 2.0 最容易出错、也是最重要的场景之一。

---

# 14. 改造顺序：不可随意调整

建议严格按：

```text
0. 备份/云函数/数据库确认
1. AGENTS.md + 文档规则
2. userId 身份体系
3. SchoolContext
4. 数据访问层
5. 首页
6. 普通帖子
7. 派单
8. 评论
9. 点赞/收藏/投票
10. 马甲
11. 消息
12. 板块/标签
13. 搜索
14. 我的/主页
15. RBAC
16. 主持人/管理中心
17. 举报/申诉/日志
18. AI
19. 垃圾样本库
20. 数据/增长
```

不要先做马甲。

不要先做 AI。

不要先重新画所有页面。

不要先统一整个数据库。

---

# 15. P0 上线边界

真正第一版能投入校园使用，只要求：

```text
用户身份稳定
学校切换正确
学校隔离正确
首页
普通帖子
发布
详情
评论
点赞
收藏
派单
接单
消息
我的
搜索
板块
基础举报
```

P0 完成以后已经是一款可以正常使用的校园社区。

之后再进入运营系统增强。

---

# 16. 风险排序

## R1：云函数源码缺失

最高风险。

客户端大量关键业务依赖云函数。

**正式施工前必须解决。**

## R2：旧数据库结构与线上数据

如果线上已有用户和内容，不能直接换 schema。

必须兼容迁移。

## R3：OpenID 依赖

旧页面仍大量使用 `_openid`。

不能简单全文替换。

需要身份兼容层。

## R4：大页面

大型 JS 页面容易被 Codex 越改越乱。

必须小步拆分。

## R5：学校权限泄漏

多校以后任何漏掉 schoolId 的查询都可能造成跨校数据泄漏。

必须 Service + Server 双层约束。

## R6：派单敏感数据

联系方式不能只靠前端判断隐藏。

必须服务端过滤。

## R7：Codex 过度重构

这是实际开发过程中很大的风险。

必须用 AGENTS.md + 小任务 + Git 控制。

---

# 17. 时间/工作量判断

不建议用“几天做完”衡量。

按工程量可粗略看成：

### 基础地基
中大型

### 用户侧 P0
中大型

### 多校园
中型偏大

### 管理/治理
大型

### AI/运营增强
中型

但是旧黑市已经替我们完成了大量：

```text
页面验证
派单业务验证
发帖基础
评论基础
微信云开发接入
上传
内容安全
通知基础
管理基础
学校上下文雏形
```

因此继续改旧项目的价值非常高。

---

# 18. 下一步必须先做什么

正式让 Codex 修改代码之前，只做三件事。

## 1. 找齐完整旧项目

尤其：

```text
cloudfunctions/
```

以及你所说的那些旧 `.md`。

## 2. 创建 AGENTS.md

把 Codex 的施工纪律锁死。

## 3. 做“身份体系专项审计”

不要马上写代码。

先完整找出：

```text
_openid
openid
_id
lzid
phone
schoolId
mainSchoolId
```

之间目前到底是什么关系。

然后才开始第一刀。

---

# 19. 最终建议

**黑市 2.0 应采用“渐进式现代化”，而不是“重写”。**

旧项目负责提供：

```text
已经跑通过的业务
+
已经验证的交互
+
历史数据兼容
```

PROJECT.md 负责定义：

```text
2.0 最终产品形态
```

新的 Service / Domain / RBAC / Identity / SchoolContext 负责：

```text
把旧系统逐渐变成可长期维护的新系统
```

整个过程中始终保持：

> 今天改完的版本，今天就应该仍然能打开和使用。

这是本项目比“让 Codex 重新生成一套小程序”成功率高得多的路线。
