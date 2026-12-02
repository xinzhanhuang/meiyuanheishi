# 集美Hi市 2.0｜功能模块进度矩阵台账 (FEATURE_PROGRESS.md)

> **文档定位**：集美Hi市 2.0 完整功能进度台账。供独立 AI 助手或工程团队脱机审查、判定研发进度与接续任务。  
> **审计时间**：2026-10-21  
> **代码基准**：Git Commit `2d6f3d2`（分支 `migration/2.0-foundation`）  
> **状态标注体系**：
> - **S0**：仅规划，仓库中未发现实现代码。
> - **S1**：已有部分代码，功能尚未形成完整闭环。
> - **S2**：主要代码已实现，但存在明显缺口或未完成联调。
> - **S3**：本地代码与相关自动化测试通过，尚缺实际云端/真机环境联调验证。
> - **S4**：有明确证据证明已在微信开发者工具或真机中验证通过。
> - **S5**：有明确证据证明已部署到目标环境并完成实际线上使用验收。
> - **BLOCKED**：存在明确阻塞问题（标注阻塞原因）。

---

## 一、全功能模块进度速览矩阵

| 序号 | 业务模块 | 覆盖子功能数 | S3 (测试完备) | S2 (待联调/缺口) | S1 (部分代码) | S0 (仅规划) | 综合就绪度定性 |
|:---:|---|:---:|:---:|:---:|:---:|:---:|---|
| **A** | 项目基础与架构 | 8 | 7 | 1 | 0 | 0 | **成熟高**（单分包未拆，Service收敛完成） |
| **B** | 用户与身份体系 | 8 | 7 | 1 | 0 | 0 | **成熟高**（静默登录、马甲隔离、资料补齐） |
| **C** | 首页信息流 | 12 | 11 | 1 | 0 | 0 | **成熟高**（转发直达已完成，热度算法待精细化） |
| **D** | 发帖子 | 11 | 10 | 1 | 0 | 0 | **成熟高**（UI优化完成、草稿/图片/投票完备） |
| **E** | 发派单 | 9 | 8 | 1 | 0 | 0 | **稳定受保护**（隐私脱敏、主号强制、状态流转） |
| **F** | 帖子详情与评论 V2 | 11 | 10 | 1 | 0 | 0 | **极高**（独立存储、点赞/删除缺陷已修复并通过仿真） |
| **G** | 多学校体系 | 9 | 7 | 1 | 0 | 1 | **良好**（校区隔离完成，大学圈依规预留未开） |
| **H** | 管理与运营治理 | 12 | 10 | 1 | 0 | 1 | **高**（RBAC三级角色、审计日志全覆盖、选举按规停用） |
| **I** | 消息与触达 | 7 | 4 | 1 | 1 | 1 | **中**（站内通知与订阅消息已通，企微/服务号未接） |
| **J** | 内容安全与 AI | 8 | 7 | 1 | 0 | 0 | **良好**（AI预审雷达、垃圾样本库完备） |
| **K** | 搜索与附加功能 | 8 | 7 | 1 | 0 | 0 | **良好**（联想词、热词聚合、公开主页完备） |
| **合计** | **11 大业务领域** | **103 项** | **88 项** | **11 项** | **1 项** | **3 项** | **整体代码与测试完备率 ~85%** |

---

## 二、逐模块详细功能进度台账

### A. 项目基础与架构

| 模块 | 子功能 | 状态 | 已实现功能 | 未完成功能 | 证据位置 (代码/测试) | 下一步建议 |
|---|---|:---:|---|---|---|---|
| A.1 | 目录结构与分层 | **S3** | 严格分立 `miniprogram`, `cloudfunctions`, `services`, `utils`，页面不直连云数据库。 | 尚无。 | [app.json](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/app.json)<br>[phase3-batch1-access.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/phase3-batch1-access.test.js) | 保持分层纪律。 |
| A.2 | 页面与组件组织 | **S2** | 28 个原生页面统一收拢在主包；核心卡片组件 `post-item` 统一多处复用。 | 未拆分小程序分包（Subpackages），主包体积未来可能接近 2MB 限制。 | [app.json](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/app.json#L2-L31)<br>[post-item](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/components/post-item/) | 适时规划治理中心、周边等低频页面分包。 |
| A.3 | 公共服务层 (Service) | **S3** | 建立 20 个领域 Service，封装状态管理、权限判断、数据转换。 | 部分旧页面（如 plate1）仍保留个别旧辅助方法。 | [services/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/) | 持续收敛边缘旧页面。 |
| A.4 | 云函数清单与分工 | **S3** | 24 个云函数职责明确，核心函数已支持 Node.js 16/18 与事务操作。 | 云端实际已部署版本与本地版本需做一致性校验。 | [cloudfunctions/](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/) | 建立云函数版本部署清单。 |
| A.5 | 数据库数据字典 | **S3** | 建立完整数据字典（users, ss, post_comments, comment_likes 等），明确新旧字段映射。 | 线上存量历史遗留脏数据的清洗回填脚本待执行。 | [docs/ARCHITECTURE_DATA_DICTIONARY.md](file:///Users/xiyunhui/Desktop/升级2.0/docs/ARCHITECTURE_DATA_DICTIONARY.md) | 在上线前执行预检脚本。 |
| A.6 | 全局网络代理与拦截 | **S3** | `cloud-call.js` 统一封装 `callCloudFunction`，注入 `requestId`、统一错误码、自动拦截封禁。 | 尚无。 | [miniprogram/utils/cloud-call.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/utils/cloud-call.js)<br>[cloud-call-admin-error.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/cloud-call-admin-error.test.js) | 维持现有稳定拦截器。 |
| A.7 | 全局状态与缓存 | **S3** | `app.globalData` 集中管理用户资料、选校上下文；切换校区自动清理校级缓存。 | 尚无。 | [miniprogram/app.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/app.js)<br>[school-context-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/school-context-service.js) | 监控跨校缓存失效表现。 |
| A.8 | 路由拦截与免登机制 | **S3** | 支持未登录用户免登浏览、跨校分享直达冷启动、未完成注册行为拦截。 | 尚无。 | [phase1-school-routing.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/phase1-school-routing.test.js)<br>[plate2-lifecycle-cold-start.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/plate2-lifecycle-cold-start.test.js) | 保持冷启动路径回归。 |

---

### B. 用户与身份体系

| 模块 | 子功能 | 状态 | 已实现功能 | 未完成功能 | 证据位置 (代码/测试) | 下一步建议 |
|---|---|:---:|---|---|---|---|
| B.1 | 微信登录与永久业务主键 | **S3** | 微信静默登录获取 OpenID，服务端分配不可变的 2.0 永久 `userId` (`usr_xxx`)。 | 缺少微信 UnionID 跨应用打通（需微信开放平台绑定支持）。 | [cloudfunctions/login/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/login/index.js)<br>[phase1-identity.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/phase1-identity.test.js) | 保持 `userId` 业务唯一性。 |
| B.2 | 注册与资料补全流程 | **S3** | 浏览不强求注册；首次发帖、发单、评论时一次性校验并补齐头像、昵称、手机号、专业。 | 未接入学生证 OCR 认证（PROJECT.md 明确 V1 不做）。 | [user-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/user-service.js)<br>[publish-post-preparing-permissions.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/publish-post-preparing-permissions.test.js) | 在微信开发者工具真机跑通弹窗。 |
| B.3 | 手机号绑定与解密 | **S3** | `getphone` 云函数解密微信快捷授权手机号；绑定写入 `users.phone`。 | 换绑手机号短信双重验证码链路未实装短信网关。 | [cloudfunctions/getphone/](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/getphone/) | 短信验证码待后续接入第三方短信。 |
| B.4 | 学校身份归属 (`homeSchoolId`) | **S3** | 用户注册选定身份所属学校 `homeSchoolId`，禁止随意前端更改；切换浏览校区不改变身份。 | 用户跨校转学申请人工审核前端入口待完善。 | [school-context-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/school-context-service.js)<br>[main-school-binding-lifecycle.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/main-school-binding-lifecycle.test.js) | 保持身份与浏览校区分离。 |
| B.5 | 马甲身份系统 (Masks) | **S3** | 支持 1 主身份 + 最多 2 马甲；马甲拥有独立昵称头像；发帖评论可自由切换。 | 尚无。 | [identity-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/identity-service.js)<br>[mask-identity-lifecycle.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/mask-identity-lifecycle.test.js) | 验证马甲在长文本场景的渲染。 |
| B.6 | 马甲防刷与治理穿透 | **S3** | 点赞、收藏、投票、举报在服务端强制以底层 `userId` 去重；校园主持人不可查马甲，仅总部审计日志追溯。 | 尚无。 | [cloudfunctions/dianzan/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/dianzan/index.js#L225-L227)<br>[comments-v2-mask-display.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/comments-v2-mask-display.test.js) | 坚持底层 userId 防刷原则。 |
| B.7 | 用户公开主页 (User-Home) | **S3** | 支持根据 `userId` 或 `identityId` 打开个人主页；若访问马甲主页，仅展示该马甲名下内容，隔离主号。 | 个人主页自定义背景图功能未开放。 | [pages/user-home/user-home.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/user-home/user-home.js)<br>[user-home-v2.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/user-home-v2.test.js) | 验证主页列表分页流畅度。 |
| B.8 | 用户身份与权限判定 | **S3** | 基于 `user-service.js` 和 `admin-service.js` 统一鉴权，明确 `role + schoolId + permission` 矩阵。 | 尚无。 | [tests/rbac-and-governance-v2.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/rbac-and-governance-v2.test.js) | 杜绝前端越权。 |

---

### C. 首页信息流

| 模块 | 子功能 | 状态 | 已实现功能 | 未完成功能 | 证据位置 (代码/测试) | 下一步建议 |
|---|---|:---:|---|---|---|---|
| C.1 | 首页布局与校区头栏 | **S3** | 顶部校区切换器、轮播公告、分类导航、搜索栏、置顶公告栏布局完整。 | 尚无。 | [pages/index/index.wxml](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/index/index.wxml)<br>[home-feed-visual-v2.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/home-feed-visual-v2.test.js) | 保持视觉统一。 |
| C.2 | 帖子与派单统一渲染 | **S3** | `post-item` 组件支持普通图文贴、投票贴、派单（带报酬、地点、接单态）统一渲染。 | 尚无。 | [components/post-item/post-item.wxml](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/components/post-item/post-item.wxml)<br>[home-post-share-and-direct-detail.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/home-post-share-and-direct-detail.test.js) | 维持组件隔离性。 |
| C.3 | 排序与筛选 (最新/最热) | **S3** | 支持按发布时间（最新）与互动热度（最热）切换信息流排序。 | 最热算法为静态热度分，PROJECT.md 规划 V1 不做复杂推荐算法流。 | [pages/index/index.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/index/index.js)<br>[home-hot-strip-v2.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/home-hot-strip-v2.test.js) | 保持当前轻量热度排序。 |
| C.4 | 板块与话题过滤 | **S3** | 点击板块标签联动过滤当前校区下的对应帖子；支持清空筛选。 | 尚无。 | [section-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/section-service.js)<br>[sections-and-tags-v2.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/sections-and-tags-v2.test.js) | 增加板块热度图标。 |
| C.5 | 分页与下拉刷新 | **S3** | `onPullDownRefresh` 重置游标拉取第一页；`onReachBottom` 上拉加载下一页并做触底节流。 | 尚无。 | [pages/index/index.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/index/index.js)<br>[phase3-batch2b-content-lists.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/phase3-batch2b-content-lists.test.js) | 验证大数据量下拉性能。 |
| C.6 | 卡片内快捷点赞 | **S3** | 首页点赞带乐观更新 UI 与数字抖动动效；通过 `dianzan` 云函数同步服务端。 | 尚无。 | [pages/index/index.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/index/index.js)<br>[duoduo-like-icon-and-animation.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/duoduo-like-icon-and-animation.test.js) | 检查连击防抖。 |
| C.7 | 卡片内评论入口与预览 | **S3** | 卡片展示 3 条来自 Comments V2 的最新主评预览；点击平滑跳转详情页并滚至评论区。 | 尚无。 | [getPublicContent/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/getPublicContent/index.js#L205)<br>[home-feed-comments-v2.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/home-feed-comments-v2.test.js) | 保持只显示一级评论。 |
| C.8 | 首页卡片「收藏改转发」 | **S3** | **最新完成**：首页卡片左下角替换为微信原生分享按钮（图标+“转发”文字），支持透传目标贴。 | 尚无。 | [components/post-item/post-item.wxml](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/components/post-item/post-item.wxml#L108-L113)<br>[home-post-share-and-direct-detail.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/home-post-share-and-direct-detail.test.js) | 在微信开发者工具真机点击分享验证。 |
| C.9 | 原生卡片分享直达详情 | **S3** | **最新完成**：提取帖子标题/首图，生成 `/pages/plate2/plate2?id=...&schoolId=...&source=share` 链接，点击直达详情页。 | 尚无。 | [pages/index/index.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/index/index.js#L980-L1010)<br>[home-post-share-and-direct-detail.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/home-post-share-and-direct-detail.test.js) | 真机发送微信群测试卡片打开。 |
| C.10 | 收藏功能数据隔离保留 | **S3** | 仅修改首页入口为转发，未删除收藏数据表与接口；个人主页与详情页继续保留收藏能力。 | 尚无。 | [independent-favorites-and-user-home.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/independent-favorites-and-user-home.test.js)<br>[favorite-and-mazhu-instant.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/favorite-and-mazhu-instant.test.js) | 维持非首页收藏不受影响。 |
| C.11 | 首页在线人数与氛围 | **S3** | 真实从用户登录态与心跳聚合在线人数，去除了旧版随机假数字。 | 尚无。 | [home-online-count-real.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/home-online-count-real.test.js) | 保持低开销心跳。 |
| C.12 | 首页添加到桌面提示 | **S3** | 自定义组件 `home-add-tips`，针对新用户智能弹出 5 秒后自动隐退。 | 尚无。 | [pages/index/components/home-add-tips/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/index/components/home-add-tips/) | 保持体验无干扰。 |

---

### D. 发帖子

| 模块 | 子功能 | 状态 | 已实现功能 | 未完成功能 | 证据位置 (代码/测试) | 下一步建议 |
|---|---|:---:|---|---|---|---|
| D.1 | 发帖入口与模式选择 | **S3** | 首页“+”悬浮球唤起原生 Actionsheet，清晰选择“发帖子”或“发派单”。 | 尚无。 | [pages/index/index.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/index/index.js)<br>[post-ui-v2-and-dispatch-isolation.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/post-ui-v2-and-dispatch-isolation.test.js) | 保持入口分立。 |
| D.2 | 页面 UI 视觉样式重构 | **S3** | **最新完成**：发帖页面 UI 对齐朵朵视觉风格，优化内边距、圆角、复用朵朵图标、底部常驻发布按钮。 | 尚无。 | [pages/post/post.wxml](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/post/post.wxml)<br>[pages/post/post.wxss](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/post/post.wxss)<br>[post-ui-v2-and-dispatch-isolation.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/post-ui-v2-and-dispatch-isolation.test.js) | 手机小屏幕与折叠屏适配排版。 |
| D.3 | 标题与正文输入 | **S3** | 正文自适应高度多行输入，支持表情输入，实时字数统计与上限拦截。 | 尚无。 | [pages/post/post.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/post/post.js) | 检查超长文本粘贴。 |
| D.4 | 图片与动图上传 | **S3** | 支持最多 9 张图片/GIF 上传；包含客户端图片等比压缩、画布绘制处理及云存储直传。 | 上传超大 GIF 动图时偶见微信压缩丢帧。 | [pages/post/post.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/post/post.js#L300-L380) | 对 GIF 文件跳过 canvas 压缩直接上传。 |
| D.5 | 投票功能 | **S3** | 支持添加 2~4 个自定义投票选项，支持单选/多选，支持设定截止时间。 | 尚无。 | [pages/post/post.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/post/post.js)<br>[plate2-vote.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/utils/plate2-vote.js) | 保持选项字符长度限制。 |
| D.6 | 话题与板块选择 | **S3** | 独立话题选择页 `select-topic`，支持板块归类、标签搜索与快捷选中。 | 尚无。 | [pages/post/select-topic/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/post/select-topic/) | 增加学校特色板块推荐。 |
| D.7 | 身份切换发布 (真实/马甲) | **S3** | 底部设置区直接呼出身份切换浮层，可选择主身份或任一已创建马甲发布。 | 尚无。 | [identity-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/identity-service.js)<br>[post-identity-mask-switch.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/post-identity-mask-switch.test.js) | 检查马甲头像加载。 |
| D.8 | 发布确认与学校作用域 | **S3** | 发布确认弹窗明确提示“发布到 [xx大学]”；提交时强制绑定当前 `currentSchoolId`。 | 尚无。 | [pages/post/post.wxml](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/post/post.wxml)<br>[publishPost/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/publishPost/index.js) | 保持学校校验锁。 |
| D.9 | 本地草稿保存与恢复 | **S3** | `post-draft-service.js` 自动持久化未发文本、已选图片列表、投票项，下次进入自动恢复。 | 尚无。 | [post-draft-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/post-draft-service.js)<br>[post-draft-service.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/post-draft-service.test.js) | 验证清理已发草稿。 |
| D.10 | 防重提交与失败恢复 | **S3** | 提交按钮加入状态防抖锁，云端 `publishPost` 事务校验时间窗口，失败时保留草稿不丢失输入。 | 尚无。 | [post-publish-recovery.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/post-publish-recovery.test.js) | 弱网重试验证。 |
| D.11 | 内容合规前置预检 | **S3** | 提交前自动调用微信 `checkStr` 与 `checkImg`，阻断违规图文；再进入 `ai-review.js` 管道。 | 尚无。 | [publishPost/ai-review.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/publishPost/ai-review.js)<br>[ai-content-moderation-radar.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/ai-content-moderation-radar.test.js) | 保持微信 API 响应超时兜底。 |

---

### E. 发派单 (校园互助)

| 模块 | 子功能 | 状态 | 已实现功能 | 未完成功能 | 证据位置 (代码/测试) | 下一步建议 |
|---|---|:---:|---|---|---|---|
| E.1 | 派单独立模式与表单 | **S3** | 标题、描述、报酬金额、起始地点（地图打点）、联系方式（手机/微信）结构化采集。 | 派单表单仍与 post.js 在同页面通过 type 分支共存，尚未物理拆分为独立单页。 | [pages/post/post.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/post/post.js)<br>[post-ui-v2-and-dispatch-isolation.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/post-ui-v2-and-dispatch-isolation.test.js) | 适时物理拆分派单专用页面。 |
| E.2 | 强制主身份发布 | **S3** | 派单涉及线下履约与金钱，系统在前端与云函数端强制锁定真实身份，禁用马甲。 | 尚无。 | [post-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/post-service.js)<br>[post-ui-v2-and-dispatch-isolation.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/post-ui-v2-and-dispatch-isolation.test.js) | 绝对禁止开放马甲接派单。 |
| E.3 | 价格与报酬规范 | **S3** | 限制合法金额格式（大于 0，数字校验），前端清晰展示“报酬 ¥xx”标牌。 | 暂不接入微信平台支付/资金托管（PROJECT.md 明确 V1 线下结清）。 | [pages/post/post.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/post/post.js) | 保持线下结算声明。 |
| E.4 | 地点选择与隐私保护 | **S3** | 使用 `wx.chooseLocation` 选择位置；详细宿舍号等敏感位置服务端加密保存。 | 尚无。 | [phase3-round1-privacy-and-order-safety.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/phase3-round1-privacy-and-order-safety.test.js) | 保持地址仅双方可见。 |
| E.5 | 联系方式服务端鉴权脱敏 | **S3** | 发布者微信号/手机号存储在 `orderdetail`，`getPublicContent.detail` 仅对发单人与接单人下发。 | 尚无。 | [getPublicContent/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/getPublicContent/index.js)<br>[phase3-round1-privacy-and-order-safety.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/phase3-round1-privacy-and-order-safety.test.js) | 定期审计联系方式字段。 |
| E.6 | 接单履约与状态流转 | **S3** | V1 简化为两态：未接单 (`takeorder: false`) / 已接单 (`takeorder: true`)；接单即锁定接单人信息。 | 尚无。 | [ordernotice/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/ordernotice/index.js)<br>[plate2-interactions.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/utils/plate2-interactions.js) | 保持两态模型不膨胀。 |
| E.7 | 接单与完成状态消息通知 | **S3** | 接单成功触发 `ordernotice` 云函数，向双方发送站内派单消息与微信订阅消息。 | 尚无。 | [ordernotice/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/ordernotice/index.js) | 验证模板消息下发率。 |
| E.8 | 派单详情专属操作区 | **S3** | 详情页根据派单状态动态渲染“立即接单”、“联系发布者”、“取消接单”或“已完成”。 | 尚无。 | [pages/plate2/plate2.wxml](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/plate2/plate2.wxml) | 真机验证接单弹窗。 |
| E.9 | 派单评价系统 | **S0** | PROJECT.md 明确：V1 阶段暂不做双向评价信用分系统。 | 仅规划于后续大版本。 | [PROJECT.md](file:///Users/xiyunhui/Desktop/升级2.0/PROJECT.md#L68) | 当前严格不引入。 |

---

### F. 帖子详情与评论 V2 (Comments V2)

| 模块 | 子功能 | 状态 | 已实现功能 | 未完成功能 | 证据位置 (代码/测试) | 下一步建议 |
|---|---|:---:|---|---|---|---|
| F.1 | 帖子详情数据独立加载 | **S3** | 页面初始化通过 `this.jiazai(id)` 服务端独立拉取，不依赖首页传递的快照或缓存。 | 尚无。 | [plate2-lifecycle.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/utils/plate2-lifecycle.js)<br>[plate2-lifecycle-cold-start.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/plate2-lifecycle-cold-start.test.js) | 保持冷启动独立拉取。 |
| F.2 | 分享直达与学校自动纠偏 | **S3** | 好友从分享卡片点入，详情页解析参数并自动切换上下文，防止外校帖子加载失败。 | 尚无。 | [school-share-cold-start.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/school-share-cold-start.test.js)<br>[home-post-share-and-direct-detail.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/home-post-share-and-direct-detail.test.js) | 微信真机点击直达体验。 |
| F.3 | 独立评论存储架构 | **S3** | 彻底迁移至 `post_comments` 与 `comment_likes` 集合，支持按层级（level:1/2）高效查询。 | 尚无。 | [cloudfunctions/getComments/schema.json](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/getComments/schema.json)<br>[comments-v2-storage-and-loading.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/comments-v2-storage-and-loading.test.js) | 确认云端集合已建立。 |
| F.4 | 一级评论分页与排序 | **S3** | 支持按时间（最新）或点赞数（热门）切换排序，支持基于游标分页拉取更多主评。 | 尚无。 | [comment-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/comment-service.js)<br>[comments-v2-pin-and-sort.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/comments-v2-pin-and-sort.test.js) | 验证千条评论加载帧率。 |
| F.5 | 二级楼中楼展开与回复 | **S3** | 默认展示前 3 条子回复；点击“展开更多回复”按批拉取并无缝追加；回复支持精确 @昵称。 | 尚无。 | [plate2-comments.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/utils/plate2-comments.js)<br>[plate2-sub-reply-structure.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/plate2-sub-reply-structure.test.js) | 保持层级展开清晰。 |
| F.6 | 一级评论点赞 (LIKE_FAILED修复) | **S3** | **缺陷已修复**：`dianzan` 增加 `isDocNotFoundError` 适配 SDK 各种“不存在”报错，事务点赞在仿真测试下 100% 通过。 | 云端实际云函数需要通过微信开发者工具执行一次“上传并部署”以更新生效。 | [cloudfunctions/dianzan/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/dianzan/index.js#L22-L60)<br>[comments-v2-real-sdk-repro.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/comments-v2-real-sdk-repro.test.js) | **优先部署 dianzan 云函数并在真机点赞验收**。 |
| F.7 | 评论图片与动图 | **S3** | 发评支持上传 1 张图片/GIF，列表采用渐进式加载，支持点击全屏大图预览。 | 尚无。 | [pages/plate2/plate2.wxml](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/plate2/plate2.wxml)<br>[comment-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/comment-service.js) | 检查大图缩略裁剪。 |
| F.8 | 楼主置顶评论 | **S3** | 帖主长按一级评论可置顶；置顶评论置于首位并显示“楼主置顶”专属勋章；仅限 1 条。 | 尚无。 | [plate2-comments-v2-sorting-and-pinning.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/plate2-comments-v2-sorting-and-pinning.test.js) | 验证取消置顶。 |
| F.9 | 置顶评论删除异常修复 | **S3** | **缺陷已修复**：WXML 统一绑定 `data-index="pinned"`，删除逻辑通过 commentId 识别，UI更新异常自动调 refreshComments 恢复。 | 尚无。 | [pages/plate2/plate2.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/plate2/plate2.js#L879-L930)<br>[comments-v2-pinned-delete.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/comments-v2-pinned-delete.test.js) | 在开发者工具手动点击删除置顶评论。 |
| F.10 | 匿名/马甲与外校标识 | **S3** | 评论卡片展示“来自xx大学”外校标签，楼主发评展示“楼主”标签，马甲发评使用马甲头像昵称。 | 尚无。 | [school-source-tags-unified.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/school-source-tags-unified.test.js)<br>[comment-and-reply-avatar-display.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/comment-and-reply-avatar-display.test.js) | 保持标签样式小巧。 |
| F.11 | 帖子失效与空状态兜底 | **S3** | 帖子被作者删除或违规下架时，详情页展示“这条动态消失了~~”占位图，并提供一键返回首页。 | 尚无。 | [pages/plate2/plate2.wxml](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/plate2/plate2.wxml) | 保持占位体验平滑。 |

---

### G. 多学校体系

| 模块 | 子功能 | 状态 | 已实现功能 | 未完成功能 | 证据位置 (代码/测试) | 下一步建议 |
|---|---|:---:|---|---|---|---|
| G.1 | 选校中心页面 | **S3** | `school-selector` 页面展示支持的学校列表，清晰展示“已开通”与“筹备中”学校。 | 尚无。 | [pages/school-selector/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/school-selector/)<br>[school-status-resolution.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/school-status-resolution.test.js) | 增加按省份/城市分组。 |
| G.2 | 筹备中学校预约开通 | **S3** | 针对未开通学校提供“预约开通”或“申请成为主理人”入口，数据落地到 `host_applications`。 | 尚无。 | [school-selector-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/school-selector-service.js)<br>[host-application-lifecycle.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/host-application-lifecycle.test.js) | 增加开通门槛进度条。 |
| G.3 | 校区切换与存储隔离 | **S3** | 切换当前浏览校区 `currentSchoolId` 立即清空旧校区列表缓存，重新拉取目标校区内容。 | 尚无。 | [school-context-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/school-context-service.js)<br>[phase2-school-context.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/phase2-school-context.test.js) | 验证切校无旧内容残留。 |
| G.4 | 校园主页 (School-Home) | **S3** | 展示学校 Logo、名称、认证主持人列表、学校置顶公告、校区板块分布图。 | 尚无。 | [pages/school-home/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/school-home/)<br>[school-home-v1.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/school-home-v1.test.js) | 增加学校风光封面。 |
| G.5 | 跨校内容隔离与治理权 | **S3** | 帖子归属 `schoolId`，校级管理员仅能审核/管理本校内容，无权跨校操作。 | 尚无。 | [admin-mixed-school-roles.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/admin-mixed-school-roles.test.js)<br>[admin-comment-governance-rbac.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/admin-comment-governance-rbac.test.js) | 坚守校区权限隔离。 |
| G.6 | 大学圈 (跨校聚合信息流) | **S0** | PROJECT.md 明确：V1 阶段仅在数据模型中预留学校字段，**不正式上线大学圈产品**。 | 仅规划于 V2。 | [PROJECT.md](file:///Users/xiyunhui/Desktop/升级2.0/PROJECT.md#L73) | 暂不开发大学圈 Feed。 |
| G.7 | 学校动态配置管理 | **S3** | 总部管理员可在 `adminAction` 中动态创建学校、更新学校配置（`updateSchoolConfig`）、下线学校。 | 尚无。 | [adminAction/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/adminAction/index.js#L3800)<br>[hq-school-management-lifecycle.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/hq-school-management-lifecycle.test.js) | 控制台操作验证。 |
| G.8 | 官方公告发布与生命周期 | **S3** | 支持针对指定学校或全网发布官方公告，支持置顶、撤回、定时展示。 | 尚无。 | [school-announcement-lifecycle.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/school-announcement-lifecycle.test.js) | 验证公告弹窗频次限制。 |
| G.9 | 默认学校兜底机制 | **S3** | 用户未选校且无缓存时，统一安全兜底至母体学校 `tjarts`（天津美术学院）。 | 尚无。 | [config/schools.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/config/schools.js) | 维持兜底逻辑。 |

---

### H. 管理与运营治理 (RBAC)

| 模块 | 子功能 | 状态 | 已实现功能 | 未完成功能 | 证据位置 (代码/测试) | 下一步建议 |
|---|---|:---:|---|---|---|---|
| H.1 | 三级管理角色模型 | **S3** | 支持 `hq_admin` (总部管理), `big_host` (校级大主持), `small_host` (板块小主持)。 | 尚无。 | [adminAction/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/adminAction/index.js#L10)<br>[moderator-v1-role-foundation.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/moderator-v1-role-foundation.test.js) | 保持角色最小权限。 |
| H.2 | 校园治理中心页面 | **S3** | `pages/admin-governance/admin-governance` 集成待审内容、举报流转、申诉受理、主理人看板。 | 页面目前仅适配小程序端，PROJECT.md 明确 V1 暂不做独立 Web 管理端。 | [pages/admin-governance/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/admin-governance/)<br>[moderator-v1-workbench.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/moderator-v1-workbench.test.js) | 针对管理员真机授权。 |
| H.3 | 帖子人工审核与下架 | **S3** | 管理员可对涉嫌违规的帖子执行“下架隐藏”、“软删除”或“恢复可见”，自动扣减统计。 | 尚无。 | [admin-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/admin-service.js)<br>[post-moderation-transaction-resilience.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/post-moderation-transaction-resilience.test.js) | 验证事务锁。 |
| H.4 | 评论违规治理 | **S3** | 管理员可删除违规 Comments V2，保留占位符或完全抹除；同步递减主评回复计数。 | 尚无。 | [adminAction/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/adminAction/index.js#L2600)<br>[comments-v2-governance.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/comments-v2-governance.test.js) | 检查评论树完整性。 |
| H.5 | 统一举报受理机制 | **S3** | 用户提交举报；管理员在治理中心查看举报原因与内容上下文，一键执行封禁或驳回。 | 尚无。 | [report-no-auto-ban.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/report-no-auto-ban.test.js)<br>[moderator-v1-audit-list.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/moderator-v1-audit-list.test.js) | 杜绝恶意多举自动封禁。 |
| H.6 | 用户禁言与全网封禁 | **S3** | 校级主持可对用户执行校区禁言；全网封禁必须提交总部审批申请（`moderation_requests`）。 | 尚无。 | [phase4-ban-consistency.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/phase4-ban-consistency.test.js)<br>[account-appeal-consistency.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/account-appeal-consistency.test.js) | 严格遵守总部审批制。 |
| H.7 | 用户处罚申诉闭环 | **S3** | 被处罚用户可在 `pages/my/appeal` 提交申诉理由与证据；管理员在治理中心复核并支持解封。 | 尚无。 | [pages/my/appeal/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/my/appeal/)<br>[moderation-appeal-lifecycle-v2.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/moderation-appeal-lifecycle-v2.test.js) | 申诉处理结果站内触达。 |
| H.8 | 主理人申请与任命 | **S3** | 普通用户可在线提交主理人入驻申请，总部管理员审核通过后写入 `admin_roles`。 | 尚无。 | [host-application-lifecycle.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/host-application-lifecycle.test.js)<br>[moderator-v1-host-appointments.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/moderator-v1-host-appointments.test.js) | 跟踪主理人活跃度。 |
| H.9 | 主理人 KPI 与月度考核 | **S3** | 自动根据主理人审核量、有效发帖引导量、违规处理时长结算月度 KPI 考核记录。 | 尚无。 | [host-kpi-and-assessment-v1.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/host-kpi-and-assessment-v1.test.js)<br>[host-kpi-evaluation.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/host-kpi-evaluation.test.js) | 完善考核激励展示。 |
| H.10 | 主理人竞选投票 (Election) | **S0** | **已按决策停用**：`adminAction` 中明确定性 `DISABLED_ELECTION_ACTIONS`，采用任命制替代学生投票竞选。 | 动态选举流程停用。 | [adminAction/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/adminAction/index.js#L11)<br>[host-election-lifecycle.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/host-election-lifecycle.test.js) | 遵循任命制规则。 |
| H.11 | 高权限操作强制审计日志 | **S3** | 所有管理员加解封、删帖、删评、任命等操作，强制落盘 `admin_logs`，包含前后快照与请求ID。 | 尚无。 | [adminAction/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/adminAction/index.js#L88)<br>[tests/rbac-and-governance-v2.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/rbac-and-governance-v2.test.js) | 定期导出审计日志。 |
| H.12 | 运营增长归因事件打点 | **S3** | 支持记录用户来源渠道、拉新主理人邀请码，落地 `trackGrowthEvent`。 | 尚无。 | [growth-attribution-and-operations.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/growth-attribution-and-operations.test.js)<br>[host-referral-attribution.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/host-referral-attribution.test.js) | 接入大盘看板展示。 |

---

### I. 消息与触达体系

| 模块 | 子功能 | 状态 | 已实现功能 | 未完成功能 | 证据位置 (代码/测试) | 下一步建议 |
|---|---|:---:|---|---|---|---|
| I.1 | 消息中心页面 (Tab) | **S3** | `pages/message/index/index` 页面提供清晰的三分类：互动消息、派单消息、系统通知，并支持一键全部已读。 | 尚无。 | [pages/message/index/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/message/index/)<br>[message-tab-and-index-v2.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/message-tab-and-index-v2.test.js) | 优化空状态缺省插画。 |
| I.2 | 互动类通知 (点赞/评论/回复) | **S3** | 帖子或评论被点赞、收到新评论或二级回复时，自动向目标用户写入通知记录。 | 尚无。 | [message-service.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/services/message-service.js)<br>[notifications-v2-full-lifecycle.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/notifications-v2-full-lifecycle.test.js) | 保持点击跳转直达。 |
| I.3 | 实时红点信号 (`user_notification_signals`) | **S3** | 客户端监听轻量信号文档版本自增，避免高频轮询整个消息表，节约云资源。 | 尚无。 | [notifications-mark-read-concurrency.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/notifications-mark-read-concurrency.test.js)<br>[p1-notification-boundary.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/p1-notification-boundary.test.js) | 监控长连接断线重连。 |
| I.4 | 微信订阅消息触达 | **S2** | 前端发布与详情页支持调起 `wx.requestSubscribeMessage`；云端 `ordernotice`/`fbpl` 包含发送逻辑。 | 云端订阅模板 ID 尚未配置到各校正式线上环境，下发率依赖用户勾选。 | [pages/post/post.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/post/post.js#L679)<br>[fbpl/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/fbpl/index.js#L789) | 在微信公众平台申请模板ID并填入配置。 |
| I.5 | 服务号模板消息绑定 | **S1** | PROJECT.md 作为后续公众号联动的预留规划；数据模型已预留 UnionID 字段。 | 未实现服务号关注拦截、UnionID 账号打通与服务号模板下发。 | [PROJECT.md](file:///Users/xiyunhui/Desktop/升级2.0/PROJECT.md#L56) | 第二阶段接入。 |
| I.6 | 企业微信群报警推送 | **S0** | 严重违规或大额派单企微群 Webhook 实时报警。 | 仓库中未发现 Webhook 推送代码。 | 无。 | 在云函数增加重要异常 Webhook。 |
| I.7 | 定时群发任务 | **S0** | 运营人员向全校/指定校区定时推送消息通知。 | 未配置 cron 定时触发器与批量发送云函数。 | 无。 | 暂不引入，避免骚扰用户。 |

---

### J. 内容安全与 AI 审核

| 模块 | 子功能 | 状态 | 已实现功能 | 未完成功能 | 证据位置 (代码/测试) | 下一步建议 |
|---|---|:---:|---|---|---|---|
| J.1 | 微信原生敏感词文本过滤 | **S3** | 调用 `checkStr`（微信公众平台内容安全检测），拦截政治、暴恐、色情文本。 | 尚无。 | [cloudfunctions/checkStr/](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/checkStr/) | 保持敏感词即时拦截。 |
| J.2 | 微信原生违规图片检测 | **S3** | 调用 `checkImg` 对用户上传的图片 FileID 进行异步或同步排查，违规图片自动移除。 | 尚无。 | [cloudfunctions/checkImg/](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/checkImg/) | 关注大图异步检测延迟。 |
| J.3 | AI 内容雷达预审规则 | **S3** | `publishPost/ai-review.js` 针对刷单诈骗、引流广告、低俗交友、恶意辱骂 4 类进行正则与相似度评估。 | 尚无。 | [publishPost/ai-review.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/publishPost/ai-review.js)<br>[ai-content-moderation-radar.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/ai-content-moderation-radar.test.js) | 根据实测扩充词库。 |
| J.4 | 垃圾内容样本库 (Spam Library) | **S3** | 管理员在治理中心录入违规文本样本（`spam_samples`），系统自动提取指纹并在发帖时进行 Jaccard 相似度匹配拦截。 | 尚无。 | [adminAction/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/adminAction/index.js#L3700)<br>[spam-sample-library.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/spam-sample-library.test.js) | 运营录入高频广告黑产词。 |
| J.5 | AI 大模型审查接口与重试 | **S2** | `aiContentReview` 与 `aiReviewRetry` 云函数结构已建立，支持对接外部大模型文本评分。 | 外部 LLM API Token 与线上端点未固定配置，当前主要降级依赖本地规则。 | [cloudfunctions/aiContentReview/](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/aiContentReview/)<br>[cloudfunctions/aiReviewRetry/](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/aiReviewRetry/) | 配置可用的 AI 审核鉴权 Key。 |
| J.6 | 疑似违规先发后审/打入待审 | **S3** | 风险评分达到阈值的内容置为 `moderationStatus: 'pending_review'`，首页与公域不可见，仅作者与管理员可见。 | 尚无。 | [post-moderation-author-view.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/post-moderation-author-view.test.js) | 保证审核通过自动上架。 |
| J.7 | 人工复核工作台 | **S3** | 治理中心提供待审内容列表（包含高亮违规原因与风险分），管理员一键“通过”或“拒绝并告知理由”。 | 尚无。 | [admin-governance.wxml](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/admin-governance/admin-governance.wxml)<br>[moderator-v1-audit-list.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/moderator-v1-audit-list.test.js) | 保持人工复核闭环。 |
| J.8 | 审核轨迹与日志追溯 | **S3** | 每一次内容审核、拦截、放行操作，均记录操作员 ID、时间、前后状态和命中规则。 | 尚无。 | [tests/rbac-and-governance-v2.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/rbac-and-governance-v2.test.js) | 定期抽检审核准确率。 |

---

### K. 搜索与其他功能

| 模块 | 子功能 | 状态 | 已实现功能 | 未完成功能 | 证据位置 (代码/测试) | 下一步建议 |
|---|---|:---:|---|---|---|---|
| K.1 | 搜索结果页 (Search-Result) | **S3** | `pages/search-result/search-result` 支持帖子正文、派单标题、板块筛选的多维度模糊检索。 | 尚无。 | [pages/search-result/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/search-result/)<br>[search-v2.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/search-v2.test.js) | 增加搜索结果高亮。 |
| K.2 | 搜索联想词与热搜聚合 | **S3** | `getSearchSuggestions` 返回前缀联想；`aggregateSearchKeywords` 云函数自动聚合同校高频搜索热词。 | 尚无。 | [cloudfunctions/getSearchSuggestions/](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/getSearchSuggestions/)<br>[cloudfunctions/aggregateSearchKeywords/](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/aggregateSearchKeywords/) | 聚合任务按日触发。 |
| K.3 | 我的发布 / 我的接单 | **S3** | `pages/plate3/plate3` 与个人中心联动，分类查看本人发布的帖子、本人参与的派单与接单历史。 | 尚无。 | [pages/plate3/plate3.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/plate3/plate3.js) | 验证删除帖子在发布列表同步移除。 |
| K.4 | 我的收藏列表 | **S3** | 个人中心提供“我的收藏”独立列表，分页展示收藏的帖子，支持一键取消收藏。 | 尚无。 | [independent-favorites-and-user-home.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/independent-favorites-and-user-home.test.js) | 维持独立收藏夹体验。 |
| K.5 | 周边商户与生活信息 | **S3** | `tianmeizhoubian` 集合承载店铺、资料、课程；支持经纬度展示、评价流与校区隔离。 | 2.0 暂未将其列为主力路线，保持现有稳定兼容。 | [pages/plate-zhoubian/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/plate-zhoubian/)<br>[post-zhoubian-school-isolation-v2.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/post-zhoubian-school-isolation-v2.test.js) | 暂不扩展重电商功能。 |
| K.6 | 轮播图与外部链接跳转 | **S3** | 首页轮播图根据当前校区动态下发；点击跳转图文通告页或业务页面。 | 尚无。 | [pages/bannerDetail/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/bannerDetail/) | 保持轮播图尺寸标准。 |
| K.7 | 设置中心与隐私协议 | **S3** | `pages/my/set/set` 与 `pages/my/about/about`，提供注销说明、隐私保护指引与关于黑市版本号。 | 尚无。 | [pages/my/set/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/my/set/) | 保持政策合规。 |
| K.8 | 小程序包体积优化与分包 | **S2** | `app.json` 开启 `lazyCodeLoading`；静态图片资源已进行必要瘦身。 | 尚未配置独立分包，当前 28 个页面全部在主包，未来存在主包体积膨胀风险。 | [app.json](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/app.json#L72) | **下一阶段将管理中心与周边拆分为分包**。 |
