# 梅院黑市 2.0 — 项目全景

## 一、项目定位

**梅院黑市 2.0** 是以天津美术学院为起点的多校园社区系统，核心定位为：

> **校园公开信息社区 + 校园信息集市 + 校园互助/派单 + 分布式校园运营系统**

项目采用**渐进式重构**策略——以现有旧黑市小程序为母体，逐阶段升级到 2.0 架构，而非从零重写。

---

## 二、技术栈

| 层级 | 技术 |
|------|------|
| 前端 | 微信小程序原生（WXML/WXSS/JS） |
| 后端 | 微信云开发（Cloud Functions + Cloud DB） |
| 数据库 | 微信云开发 JSON 文档型数据库 |
| 文件存储 | 微信云开发文件存储 |
| UI 框架 | WeUI（`useExtendedLib`） |

---

## 三、代码规模

| 模块 | 文件/行数 |
|------|-----------|
| 小程序前端（miniprogram/*.js） | ~17,100 行 |
| 云函数（index.js，不含 node_modules） | ~5,000 行 |
| 云函数目录 | 31 个 |
| 页面 | 24 个注册页面（20 个功能目录） |
| 前端 Services | 17 个服务文件（~1,100 行） |
| 前端 Utils | 15 个工具文件 |
| 公共组件 | 2 个（`post-item`、`Tabs`） |
| 设计/规划文档 | ~57 个（docs/ 目录） |

---

## 四、Git 状态与迁移进度

### 分支

| 分支 | 说明 |
|------|------|
| `master` | 旧黑市基线（tag: `legacy-baseline`） |
| `migration/2.0-foundation` ⭐当前 | 2.0 渐进迁移主分支 |

### 已完成的迁移步骤（16 个 commit）

```mermaid
flowchart TD
    A["baseline: legacy blackmarket"] --> B["phase1: stable user identity"]
    B --> C["phase2: school context 2.0"]
    C --> D["phase3-batch1: secure access"]
    D --> E["phase3-batch2a: content read contracts"]
    E --> F["phase3-batch2b: public content lists"]
    F --> G["phase3-batch2c: content detail access"]
    G --> H["docs: core architecture contracts"]
    H --> I["refactor: post draft service"]
    I --> J["architecture-batch5~10: 多轮架构修补"]
```

对应 AGENTS.md 施工顺序（19 个阶段），当前处于：
- ✅ Phase 0: 基线检测
- ✅ Phase 1: 身份体系迁移（`userId` 建立）
- ✅ Phase 2: SchoolContext 2.0
- ✅ Phase 3: 数据访问层收敛（部分完成）
- ⬜ Phase 4~19: 尚未开始

---

## 五、项目结构

```
升级2.0/
├── PROJECT.md              ← 产品需求基线（最高优先级）
├── AGENTS.md               ← 工程施工规则
├── miniprogram/            ← 小程序前端代码
│   ├── app.js / app.json / app.wxss
│   ├── pages/              ← 24 个页面
│   ├── components/         ← 公共组件（post-item）
│   ├── services/           ← 17 个业务服务（2.0 新增层）
│   ├── utils/              ← 15 个工具模块
│   ├── config/             ← 3 个配置文件
│   ├── zujian/             ← 旧公共组件（Tabs）
│   ├── images/             ← 图片资源
│   └── styles/             ← 公共样式
├── cloudfunctions/         ← 31 个云函数
├── docs/                   ← ~57 个设计/审计/迁移文档
├── tools/                  ← 工具脚本
└── tests/                  ← 测试
```

---

## 六、前端页面地图

### 核心页面

| 页面 | 路径 | 用途 | 代码量 |
|------|------|------|--------|
| **首页** | `pages/index/` | 帖子/派单信息流、板块入口、校园切换 | 940 行 |
| **帖子详情** | `pages/plate2/` | 帖子/派单详情、评论、互动 | 1,324 行 |
| **发布** | `pages/post/` | 发帖子 + 发派单 | 1,051 行 |
| **个人中心** | `pages/my/wd/` | 我的主页 | 264 行 |

### TabBar 导航

```
首页 (index) ──── 我的 (wd)
```

> [!NOTE]
> 当前 TabBar 只有 2 项（首页、我的），PROJECT.md 规划为 4 项：**首页 | 消息 | ＋ | 我的**

### 全部页面清单

| 类别 | 页面 |
|------|------|
| 主导航 | `index`（首页）、`my/wd`（我的）|
| 帖子 | `plate1`（板块列表）、`plate2`（详情）、`plate3`（我发布的）、`plate4`（我收藏的）、`zuiretiezi`（最热） |
| 发布 | `post`（发帖/发派单）|
| 消息 | `message/xiaoxi`（回复/系统）、`message/dianzan`（点赞）|
| 多校园 | `school-selector`（选校）、`school-home`（校园主页）|
| 周边 | `tools`（周边列表）、`post-zhoubian`（发布点评）、`plate-zhoubian`（点评详情）|
| 运营管理 | `bannerDetail`、`checkuser`、`work_manager`、`audit-list`、`admin-governance`、`Bgd_control` |
| 设置 | `my/set`（编辑资料）、`my/about`（关于）、`my/appeal`（申诉）|

---

## 七、Service 层架构（2.0 新增）

2.0 迁移的一个核心产出是建立了 `services/` 层，将业务逻辑从页面中抽离：

| 服务 | 职责 |
|------|------|
| `user-service` | 用户登录态、主属学校绑定 |
| `school-context-service` | 当前浏览校园上下文管理与广播 |
| `school-service` | 学校目录加载与降级 |
| `school-selector-service` | 多校园检索与切换 |
| `school-query-policy` | 跨校园数据隔离查询策略 |
| `school-home-service` | 校园主页数据加载 |
| `admin-service` | 主持人权限上下文 |
| `post-service` | 帖子详情、创建、草稿 |
| `post-list-service` | 帖子列表查询适配 |
| `post-draft-service` | 草稿本地持久化 |
| `content-list-service` | 通过云函数聚合获取内容 |
| `comment-service` | 评论发表与管理 |
| `vote-service` | 投票查询与提交 |
| `work-service` | 派单工单管理 |
| `message-service` | 消息白名单过滤与红点 |
| `config-service` | 客户端配置与缓存隔离 |
| `home-service` | 首页热搜与数据聚合 |

---

## 八、云函数清单（24 个实际云函数）

| 云函数 | 职责 | 代码量 |
|--------|------|--------|
| **用户与认证** | | |
| `login` | 身份网关：`ensureUser`/`getCurrentUser`/`updateProfile`/`setMainSchool`/搜索记录/消息管理。含 `identity.js` 生成永久 `userId`（`usr_${32位hex}`） | 323 行 |
| `getphone` | 微信授权手机号解密并绑定到用户 | 小 |
| **内容发布** | | |
| `publishPost` | 2.0 统一发帖入口：强制 `userId` 作为作者 ID，校验学校有效性/封禁/限制，支持 `requestId` 幂等防重发，事务写入 | 209 行 |
| `fbpl` | 普通帖子评论与二级回复，含微信订阅消息推送 | 中 |
| `fbzbpj` | 周边板块评论/评价/评分 | 中 |
| **内容读取** | | |
| `getPublicContent` | **2.0 安全数据出口**：白名单字段投影，派单敏感信息（联系方式/坐标）仅对发帖人/接单人放行，支持 8 种 scope 查询 | 300 行 |
| `look` | 浏览量/下载量递增 | 小 |
| **互动** | | |
| `dianzan` | 点赞/取消、评论点赞、收藏（码住）切换，含封禁检查 | 中 |
| `VoteOption` | 投票：`getVoteState`/投票提交，事务内严格防刷票 | 中 |
| **派单** | | |
| `ordernotice` | 接单核心：事务防抢单、写入接单信息、通知发单人、订阅消息推送 | 中 |
| **管理治理** | | |
| `adminAction` | **最核心管理云函数**（1046 行）：V1/V2 双版本角色鉴权，支持 20+ 个 Action（dashboard/审核/隐藏/软删除/恢复/举报裁决/用户限制/全局封禁申请/申诉/主持人任免/审计日志等） | 1046 行 |
| `delete` | 帖子编辑/删除（硬删除+云存储清理）、评论删除、接单状态管理 | 中 |
| `update_post_status` | 周边内容审核（通过/驳回） | 小 |
| `checknotice` | 旧版管理入口（基于 `system.glids`）：用户列表/封禁/模板消息 | 中 |
| **举报** | | |
| `jubao` | 用户举报：事务防重复，累计 10 次自动软下架，违规 5 次自动封号 | 中 |
| `jubaoplus` | 管理员一键封帖（仅限 `system.glids`） | 小 |
| **搜索** | | |
| `getSearchSuggestions` | 搜索联想补全（按学校隔离，Top 5 热词） | 小 |
| `aggregateSearchKeywords` | 搜索词聚合统计（定时/批量写入 `search_keywords`） | 小 |
| `getTagPostCount` | 板块/标签帖子计数统计 | 小 |
| **审核安全** | | |
| `checkImg` | 微信图片安全检测（`security.imgSecCheck`） | 小 |
| `checkStr` | 微信文字安全检测（`security.msgSecCheck`） | 小 |
| **AI/定时任务** | | |
| `AiNews` | 每天 16:00 爬取天美官网新闻，调用智谱 AI（`glm-4-flash`）生成日报 | 中 |
| `getnewlines` | 每天 23:30 从外部接口抓取艺术招聘公众号推送，写入 `work_queue` | 中 |
| `getworkmessage` | 每天 12:00 消费队列，用 DeepSeek API 提取招聘信息并自动发帖 | 中 |

---

## 九、核心数据模型（2.0 目标）

### 用户模型
```
userId          ← 永久业务 ID（已建立）
├── phone       ← 主要认证基础
├── openid      ← 微信登录映射（不再作为业务主键）
├── unionId     ← 跨应用辅助映射
├── homeSchoolId ← 身份所属学校
└── identities
    ├── main identity
    ├── mask 1 (马甲)
    └── mask 2 (马甲)
```

### 学校模型
```
schoolId
├── status: preparing | active
├── boards (板块)
├── tags (标签)
├── moderators (主持人团队)
├── announcements (公告)
└── config (本地配置)
```

### 内容模型
```
content
├── type: post (帖子) | dispatch (派单)
├── schoolId (内容归属学校)
├── userId + identityId (作者)
├── comments → 两级结构
├── likes / favorites / votes
└── reports (举报)
```

---

## 十、2.0 产品核心能力总览

### V1 要做 ✅

多校园、帖子、派单、板块/标签、图片/GIF/投票、评论/回复/@、点赞/收藏/分享、搜索、消息通知、用户主页、马甲（最多2个）、举报/审核/处罚/申诉、大小主持人、校园管理中心、AI 辅助审核、操作日志、增长归因

### V1 不做 ❌

私聊/IM、陌生人匹配、好友/关注/粉丝、平台支付/余额、商家入驻/电商、热门/推荐算法、积分/VIP、Web 管理后台

---

## 十一、关键架构约束

> [!IMPORTANT]
> 以下是 PROJECT.md 明确的不可推翻的核心决策：

1. **`userId` 是永久业务主键**，不再新增 `_openid` 作为业务主键
2. **`homeSchoolId` / `currentSchoolId` / `content.schoolId` 三者分离**
3. **内容治理权跟随内容所属学校**
4. **首页帖子和派单在同一页面切换**，时间倒序，V1 不做推荐算法
5. **前端权限只决定入口，服务端决定真正授权**
6. 新业务优先通过 Service/API，**禁止页面直连 `wx.cloud.database()`**
7. **渐进式重构**，保持每个阶段结束时项目可运行

---

## 十二、当前状态与下一步

### 已完成
- 旧黑市代码基线保存（`legacy-baseline` tag）
- `userId` 永久身份建立（Phase 1）
- 多校园上下文 2.0（Phase 2）
- 数据访问层部分收敛（Phase 3）
- 核心架构契约文档
- 多轮架构修补（权限、学校隔离等）

### 待推进（按 AGENTS.md 施工顺序）
- **Phase 4**: 首页 2.0
- **Phase 5**: 普通帖子 2.0
- **Phase 6**: 派单保守升级
- **Phase 7**: 评论/回复
- **Phase 8**: 点赞/收藏/投票统一
- **Phase 9~19**: 马甲、消息、板块、搜索、RBAC、管理中心等

---

## 十三、测试套件

**25 个自动化测试文件，100+ 测试用例，全部通过 ✅**

| 覆盖领域 | 测试文件 | 用例数 |
|----------|---------|--------|
| 身份体系 | `phase1-identity`, `legacy-user-regression`, `phase1-legacy-admin-gates` | 21 |
| 多校上下文 | `phase2-school-context`, `phase1-school-routing`, `school-share-cold-start`, `school-home-v1` | 17 |
| 数据访问安全 | `phase3-batch1-access`, `phase3-batch2b-content-lists`, `phase3-batch2c-content-detail` | 19 |
| 内容发布 | `post-publish-recovery`, `post-draft-service`, `post-moderation-author-view` | 12 |
| 主持人权限 | `moderator-v1-role-foundation`, `moderator-v1-host-appointments`, `moderator-v1-host-grants-read`, `moderator-v1-workbench`, `moderator-v1-detail-shortcuts` | 39 |
| 管理治理 | `admin-context-cache`, `admin-mixed-school-roles`, `cloud-call-admin-error` | 9 |
| 其他 | `content-school-service`, `get-public-content-pinned-projection`, `plate2-lifecycle-cold-start`, `moderator-v1-2-transaction-probe-guard` | 22 |

> [!TIP]
> 运行测试：`node tools/run-local-tests.js`，报告自动输出到 `docs/BLACKMARKET_2_0_AUTOMATED_TEST_V1_REPORT.md`

---

## 十四、关键技术发现

1. **通知机制现代化**：引入 `user_notification_signals` 集合 + `notification-signal.js` 模块，所有互动操作触发 version bump，前端通过 `watch` 实现毫秒级红点响应
2. **事务保障**：派单接单（防抢单）、主持人任免（防重复任命）、发帖（幂等 `requestId`）、投票（防刷票）均使用云数据库事务
3. **AI 能力**：已集成智谱 AI（日报生成）和 DeepSeek（招聘信息提取），模型供应商可替换
4. **安全边界**：举报累计 10 次自动软下架、违规 5 次自动全局封号、`adminAction` 所有操作写入 `admin_logs` 审计日志
5. **docs/ 文档体系**：57 篇设计文档（~76 万字），涵盖 7 大业务深潜专题、Phase 施工契约、主持人体系设计、数据字典、事务探针验证等
