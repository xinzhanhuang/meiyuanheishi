# 集美Hi市 2.0｜问题与潜在风险清单 (ISSUES_AND_RISKS.md)

> **文档定位**：集美Hi市 2.0 阶段性技术审计所识别的缺陷、数据兼容隐患与系统级风险清单。  
> **审计时间**：2026-10-21  
> **严重级标准**：
> - **P0 (阻断级)**：阻断系统核心业务链路（如登录、发帖、发单、核心互动完全不可用）或产生严重安全漏洞（数据越权、资金/隐私外泄）。
> - **P1 (严重级)**：重要功能故障、核心状态不一致或数据兼容性风险。
> - **P2 (一般级)**：普通功能缺陷、次要交互体验瑕疵或非阻断性异常。
> - **P3 (优化级)**：代码健康度、冗余代码、性能优化建议或规范性调整。

---

## 一、问题与风险总览表

| 编号 | 严重级 | 问题分类 | 问题简述 | 状态 | 涉及云端/部署 |
|:---:|:---:|---|---|:---:|:---:|
| **ISSUE-01** | **P1** | 云端部署脱节 | dianzan 云函数 `isDocNotFoundError` 修复已通过本地 SDK 仿真测试，但云端尚未重新部署验收。 | 待部署验证 | 是 (需上传云函数) |
| **ISSUE-02** | **P1** | 交互真机体验 | 置顶评论删除修复已完成代码与单元测试，仍待在微信开发者工具/真机进行最终验收。 | 待真机验收 | 否 (纯前端逻辑) |
| **ISSUE-03** | **P2** | 架构性能风险 | 28 个原生页面全量集中于主包，尚未配置分包，未来可能突破小程序 2MB 限制。 | 架构潜在风险 | 否 |
| **ISSUE-04** | **P2** | 数据字段兼容 | 历史存量数据中部分管理表（如 `admin_roles`）的 `userId` 实际存储为 `users._id`，存在字段语义冲突。 | 数据设计隐患 | 否 (待平滑迁移) |
| **ISSUE-05** | **P2** | 外部配置依赖 | 微信订阅消息模板 ID 尚未配置线上正式环境，云函数调用可能静默捕获或失败。 | 配置依赖 | 是 (需微信公众平台配置) |
| **ISSUE-06** | **P2** | 业务边界隔离 | 派单发布页（post.js 中 type 分支）与普通发帖共存，表单视觉优化可能存在耦合风险。 | 维护性风险 | 否 |
| **ISSUE-07** | **P3** | 冗余与废弃代码 | 历史遗留旧管理页面（如 `checkuser`, `audit-list`）与 2.0 治理中心并存，逻辑略有冗余。 | 技术债务 | 否 |
| **ISSUE-08** | **P3** | 移动端画布压缩 | 发帖图片压缩采用 Canvas 2D，若用户上传特大尺寸 GIF 动图可能被微信画布降级为静态首帧。 | 边缘体验问题 | 否 |

---

## 二、逐项详细审计报告

---

### 【ISSUE-01】dianzan 云函数 `isDocNotFoundError` 修复已通过本地 SDK 仿真测试，但云端尚未重新部署验收

- **严重级**：**P1 (重要交互/云端部署脱节)**
- **问题分类**：已确认的代码缺陷（本地已修），云端待部署
- **问题描述**：
  在真实微信云开发环境中，`wx-server-sdk` 执行数据库读取不存在的文档时，抛出的错误并非标准代码，而是以字符串格式呈现（例如 `document with _id ... does not exist` 或错误码 `-502001`）。此前 dianzan 云函数的事务处理因只精准匹配了 `document not exists`，导致在首次给某评论点赞（`comment_likes` 记录尚不存在）时将正常的“无记录”误判为数据库事务崩溃，向前端抛出 `LIKE_FAILED`。
  本地代码已在 `cloudfunctions/dianzan/index.js` 中增加了统一且严谨的 `isDocNotFoundError(err)`，并编写了 `tests/comments-v2-real-sdk-repro.test.js` 和 `tests/comments-v2-like-flow.test.js` 验证通过。
- **证据位置**：
  - [cloudfunctions/dianzan/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/dianzan/index.js#L22-L60)
  - [tests/comments-v2-real-sdk-repro.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/comments-v2-real-sdk-repro.test.js)
- **影响范围**：
  若线上/云端控制台运行的仍是未包含 `isDocNotFoundError` 的旧 dianzan 代码，所有普通用户首次对某条 Comments V2 评论点赞时，仍会持续报错 `LIKE_FAILED`。
- **复现情况**：
  前期用户真实前端日志已 100% 确认复现；本地测试通过 SDK 错误模式仿真已彻底复现并验证修复方案。
- **推荐解决方式**：
  1. 在微信开发者工具中，右键点击 `cloudfunctions/dianzan` 目录；
  2. 选择 **“上传并部署：云端安装依赖（或所有文件）”**；
  3. 在开发者工具真机/模拟器中点击一条全新评论进行点赞，核验返回 `{ success: true, liked: true }`。
- **是否涉及云端变更**：**是**（需要上传并重新部署 `dianzan` 云函数）。

---

### 【ISSUE-02】置顶评论删除修复已完成代码与单元测试，仍待在微信开发者工具/真机进行最终验收

- **严重级**：**P1 (交互与数据一致性)**
- **问题分类**：已确认的前端缺陷（本地已修），待真机验收
- **问题描述**：
  此前真实用户反馈置顶评论偶尔首次点击删除失败，再次点击成功后刷新才消失。经排查确认：
  1. `plate2.wxml` 原置顶评论长按菜单绑定的 `data-index` 未显式标记为 `'pinned'`，导致前端回调可能把置顶当成列表普通评论或造成数组索引越界；
  2. 即使云端已成功软删除，前端若在处理评论占位符转换时出现异常，会误报“删除失败”Toast；
  本地代码已完成三项防御：显式绑定 `data-index="pinned"`、引入 `_commentDeleting` 防重复点击锁、针对有回复与无回复置顶评论做精准状态更新（UI更新异常自动调 `refreshComments` 重载恢复一致性）。
- **证据位置**：
  - [miniprogram/pages/plate2/plate2.wxml](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/plate2/plate2.wxml#L358)
  - [miniprogram/pages/plate2/plate2.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/plate2/plate2.js#L879-L930)
  - [tests/comments-v2-pinned-delete.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/comments-v2-pinned-delete.test.js)
- **影响范围**：
  仅影响被楼主置顶的一级评论长按删除交互。
- **复现情况**：
  单元测试已完整模拟该场景并通过。
- **推荐解决方式**：
  在微信开发者工具中，作为帖主发表一条评论并置顶，随后长按置顶评论点击“删除”，验证：
  - 无子回复时：置顶卡片立即从顶部平滑消失；
  - 含子回复时：文字原地变更为“该评论已删除”，头像姓名脱敏，下级回复保留。
- **是否涉及云端变更**：**否**（修改完全集中在前端 WXML、JS 与 Service）。

---

### 【ISSUE-03】28 个原生页面全量集中于主包，尚未配置分包，未来可能突破小程序 2MB 限制

- **严重级**：**P2 (架构性能与扩展性隐患)**
- **问题分类**：根据代码发现的潜在风险
- **问题描述**：
  当前 `miniprogram/app.json` 中配置了 28 个页面，全部位于根级主包中，未定义任何 `subpackages`。随着 2.0 增加了治理中心 (`admin-governance`)、申诉 (`my/appeal`)、周边 (`plate-zhoubian`, `post-zhoubian`)、搜索 (`search-result`)、公开主页 (`user-home`) 等多套页面，静态资源与 JS 逻辑总量正在不断增加。
- **证据位置**：
  - [miniprogram/app.json](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/app.json#L2-L31)
- **影响范围**：
  若后续继续增加页面或静态插画，微信小程序主包可能超出 2048KB 编译限制，导致无法预览或提审上传；同时会轻微减慢冷启动首页的下载解析速度。
- **复现情况**：
  目前主包尚在安全体积内，但已逼近阈值边缘。
- **推荐解决方式**：
  在下一阶段工程规划中，将低频使用的页面划分为独立分包：
  1. `package-admin/`：`admin-governance`, `work_manager`, `checkuser`, `audit-list`；
  2. `package-zhoubian/`：`plate-zhoubian`, `post-zhoubian`；
  3. `package-my/`：`appeal`, `set`, `about`。
- **是否涉及云端变更**：**否**。

---

### 【ISSUE-04】历史存量数据中部分管理表的 `userId` 实际存储为 `users._id`，存在字段语义冲突

- **严重级**：**P2 (数据设计与长期迁移隐患)**
- **问题分类**：数据设计隐患与待验证疑点
- **问题描述**：
  在《集美Hi市 2.0 施工规则》与数据字典中明确规定：2.0 必须以服务端永久业务用户 ID `users.userId` 作为关联主键。但在 `cloudfunctions/adminAction/index.js` 与 `docs/ARCHITECTURE_DATA_DICTIONARY.md` 记载中，目前 `admin_roles`、`user_restrictions`、`moderation_requests` 等历史管理集合的 `userId` 字段，实际存入的值仍然是 MongoDB 自动生成的 `users._id`（即旧文档 ID）。
- **证据位置**：
  - [docs/ARCHITECTURE_DATA_DICTIONARY.md](file:///Users/xiyunhui/Desktop/升级2.0/docs/ARCHITECTURE_DATA_DICTIONARY.md#L87-L91)
  - [cloudfunctions/adminAction/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/adminAction/index.js#L20-L30)
- **影响范围**：
  当前系统由于内部自洽（查询时同样使用 `actor._id` 查 `admin_roles`），日常管理鉴权功能完全正常。但未来如果执行“彻底脱离 `_id` 依赖，全量换成 `usr_xxx`”时，如果未经清洗直接比较，会导致权限匹配落空。
- **复现情况**：
  代码事实核对确认。
- **推荐解决方式**：
  严格遵循《AGENTS.md》施工规则第 5 条：“先理解语义，建立 Adapter/Service 兼容，新写入逐步采用新字段，历史数据回填，最后删除兼容代码。禁止全局替换，禁止跳步。”
  在当前阶段继续保持现有兼容读取，待管理中心稳定后，由专用数据迁移脚本双写并回填。
- **是否涉及云端变更**：**是**（后续数据迁移脚本需操作云数据库）。

---

### 【ISSUE-05】微信订阅消息模板 ID 尚未配置线上正式环境，云函数调用可能静默捕获或失败

- **严重级**：**P2 (外部服务依赖)**
- **问题分类**：配置依赖与外部权限
- **问题描述**：
  云函数 `ordernotice`、`fbpl`、`fbzbpj` 中已集成 `cloud.openapi.subscribeMessage.send` 逻辑，且前端发布和接单时也已调用 `wx.requestSubscribeMessage`。但小程序的订阅消息要求每个开发者账号在“微信公众平台 - 功能 - 订阅消息”中申请具体模板 ID，并填入业务配置。若线上模板 ID 未申请或与代码不一致，微信服务端会返回模板不存在错误（目前云函数已做 `try/catch` 兜底，不会阻断主业务，但外部触达将失效）。
- **证据位置**：
  - [cloudfunctions/ordernotice/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/ordernotice/index.js#L189)
  - [cloudfunctions/fbpl/index.js](file:///Users/xiyunhui/Desktop/升级2.0/cloudfunctions/fbpl/index.js#L789)
- **影响范围**：
  派单被接单、帖子收到回复时，用户在小程序外部的微信服务通知提醒可能无法收到。
- **复现情况**：
  代码中已做优雅降级，未阻断发帖和发单。
- **推荐解决方式**：
  在小程序管理后台正式申请 3 个标准模板：
  1. 派单接单成功通知
  2. 派单完成通知
  3. 评论回复通知
  将模板 ID 统一定义在 `miniprogram/config/subscribe-templates.js` 与云函数环境变量中。
- **是否涉及云端变更**：**是**（需微信公众号平台配置与云环境变量注入）。

---

### 【ISSUE-06】派单发布页与普通发帖共存于 post.js，表单视觉优化可能存在耦合风险

- **严重级**：**P2 (代码维护与耦合风险)**
- **问题分类**：根据代码发现的潜在风险
- **问题描述**：
  当前普通发帖与发派单均由 `pages/post/post` 承载，内部通过 `type === 'paodan'` 分支进行不同的表单输入、地图选点、计费逻辑与身份锁定控制。在近期发帖页面 UI 对齐朵朵风格的重构中，虽然严格遵循了“不修改派单、不破坏派单表单”的原则，但单文件代码量超过 1500 行，未来持续改动发帖 UI 时，稍有不慎可能对派单表单造成视觉或布局连锁影响。
- **证据位置**：
  - [miniprogram/pages/post/post.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/post/post.js)
  - [tests/post-ui-v2-and-dispatch-isolation.test.js](file:///Users/xiyunhui/Desktop/升级2.0/tests/post-ui-v2-and-dispatch-isolation.test.js)
- **影响范围**：
  发单用户界面的独立演进受限。
- **复现情况**：
  自动化测试 `post-ui-v2-and-dispatch-isolation.test.js` 目前保持全绿，未发生实质回归。
- **推荐解决方式**：
  在后续 Phase 6 派单深度演进中，将派单表单彻底抽离为独立子组件或专用页面 `pages/post/dispatch/dispatch`，物理隔离普通帖子与派单业务。
- **是否涉及云端变更**：**否**。

---

### 【ISSUE-07】历史遗留旧管理页面与 2.0 治理中心并存，逻辑略有冗余

- **严重级**：**P3 (技术债务与清晰度)**
- **问题分类**：技术债务
- **问题描述**：
  仓库中目前同时保留了旧版管理工作台 `pages/work_manager/work_manager`、旧版用户审核 `pages/checkuser/checkuser`、旧审核列表 `pages/audit-list/audit-list`，以及 2.0 统一的校园治理中心 `pages/admin-governance/admin-governance`。
  根据《施工规则》，在未上线前禁止批量删除旧页面，因此旧页面依然保留在 `app.json` 中。
- **证据位置**：
  - [miniprogram/app.json](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/app.json#L26-L29)
  - [miniprogram/pages/admin-governance/](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/admin-governance/)
- **影响范围**：
  开发者在维护时可能混淆入口；增加了主包静态资源占用。
- **复现情况**：
  功能均可正常打开，2.0 治理中心为主入口。
- **推荐解决方式**：
  将旧版管理页面的入口在“我的”页面中降级或隐藏，统一导流至 `pages/admin-governance/admin-governance`；在后续版本统一废弃旧页面。
- **是否涉及云端变更**：**否**。

---

### 【ISSUE-08】移动端发帖 Canvas 2D 图片压缩对大尺寸 GIF 动图可能退化为静态图

- **严重级**：**P3 (边缘体验优化)**
- **问题分类**：边缘体验问题
- **问题描述**：
  在 `miniprogram/pages/post/post.js` 的图片上传压缩链路中，为了保证移动端上传速度，默认对大图启动了 Canvas 2D 重采样压缩。但若用户上传的是 GIF 动图，Canvas `drawImage` 绘制通常只能截取第一帧，导致上传到云存储后动图变成静态图片。
- **证据位置**：
  - [miniprogram/pages/post/post.js](file:///Users/xiyunhui/Desktop/升级2.0/miniprogram/pages/post/post.js#L330-L360)
- **影响范围**：
  发帖附加表情包、动图的用户体验受损。
- **复现情况**：
  在处理以 `.gif` 为后缀或 MIME 格式为 `image/gif` 的文件时容易发生。
- **推荐解决方式**：
  在图片上传预处理前增加文件类型判断：
  ```javascript
  if (tempFilePath.toLowerCase().endsWith('.gif')) {
    // GIF 动图直接调用 wx.cloud.uploadFile，跳过 Canvas 压缩管道
    return uploadDirectly(tempFilePath);
  }
  ```
- **是否涉及云端变更**：**否**。
