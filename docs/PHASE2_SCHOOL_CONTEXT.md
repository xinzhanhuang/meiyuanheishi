# Phase 2：SchoolContext 2.0

## 字段契约与数据流

| 字段 | 位置 | 含义与写入方 |
| --- | --- | --- |
| `users.homeSchoolId` | `users` 文档 | 身份所属学校，可为空。首次正式注册由 `login` 云函数验证学校后写入；主动切校、分享进入不会修改。 |
| `currentSchoolId` | 小程序内存和本地缓存 | 当前浏览学校。首次普通进入无值时进入选校页；主动切校或外部分享进入内容时更新。不会写入 `users`。 |
| `content.schoolId` | 帖子等内容顶层 | 内容所属学校。发布页锁定进入时的浏览学校，显式提交 `schoolId`；`publishPost` 查验 `schools` 中该校为 `active` 或 `preparing` 后写入。缺失或无效时拒绝。 |

`users.schoolId` 暂作旧代码兼容镜像，由正式注册时与 `homeSchoolId` 同步写入。`ss_xx.schoolId` 暂作旧帖子结构镜像，由 `publishPost` 与顶层 `schoolId` 同步写入。旧 `_openid`、`_id`、`lzid` 及帖子、评论、派单、点赞、投票、举报模型未在本阶段迁移。

## 进入、分享、切校

- 首次普通进入且无有效浏览学校时要求选校；重新进入时恢复本地缓存中的有效学校。`tjarts` 仍是实际学校配置，但不再表示未知学校。
- 主动切校只更新 `currentSchoolId`，并清理学校相关前端缓存。
- 外部分享参数必须包含 `contentId`（现有页面路由使用 `id/postId`）和 `schoolId`。详情从有效分享进入 B 校时，浏览学校切到 B；返回首页仍浏览 B。缺失 `schoolId` 的旧开发测试链接提示无法确定内容学校。
- 小程序内部从消息、收藏、个人主页等入口进入其他学校内容，按该内容的 `schoolId` 加载；返回原页面，不切换全局浏览学校。消息按用户聚合，保留消息自身的学校字段。
- `preparing` 和 `active` 都可选、可浏览、可注册、可发布；准备中状态保留原值，选择页显示“筹备中”。其他状态不参与可用学校目录。

## 已撤销的天津美院默认路径

学校目录缺项、会话无当前学校、首次静默建号、查询缺学校内容、分享缺学校参数、发布缺学校参数以及本阶段涉及的云函数内容归属校验，均不再把缺失值解释为 `tjarts`。学校范围查询不再把缺 `schoolId` 的内容并入天津美院。`getnewlines` 中天津美院专属定时内容仍显式写入 `tjarts`，属于具体来源学校，不是通用默认值。

## 旧兼容范围与后续阶段

- 老帖子可读取顶层 `schoolId` 或 `ss_xx.schoolId` 的学校镜像；缺失两者的开发测试内容不推断归属。部分客户端列表查询要求顶层 `schoolId`，此类旧测试内容需重新发布。
- `users.schoolId` 和 `ss_xx.schoolId` 保留；旧业务身份字段与旧云函数仍存在。
- 天津美院注册题库只对 `tjarts` 生效，其他学校不受这套学校专属题库阻挡。
- 现有服务/页面仍有少量以当前浏览学校发起的旧业务操作；跨校详情的主要评论、点赞、举报、派单和管理调用已显式传入内容学校。完整数据访问层收敛留给 Phase 3，帖子及派单模型留给对应 Phase。
- 未新增内容学校解析 API、大学圈、主持人、筹备群业务，也未重做首页 UI。

## 微信云开发控制台操作

1. 在 `schools` 集合中确认 `tjarts`、测试 A 校、测试 B 校及筹备校均有稳定 `id`（或 `schoolId`）、名称和 `status`；可用状态仅写 `active` 或 `preparing`。如使用文档 `_id` 直接定位，保持其与学校标识一致。
2. 部署本次修改的云函数：`login`、`publishPost`、`fbpl`、`fbzbpj`、`dianzan`、`VoteOption`、`delete`、`jubao`、`jubaoplus`、`ordernotice`、`adminAction`、`getworkmessage`、`update_post_status`、`checknotice`、`getSearchSuggestions`、`getTagPostCount`、`aggregateSearchKeywords`。
3. 用微信开发者工具在真实云环境分别验证 A 校、B 校、筹备校的选校、注册、发布与分享。当前仓库仅完成本地模拟测试，尚未替代真实云环境验收。

本阶段没有自动修改云数据库数据或索引；项目未正式上线，无需历史用户/内容批量回填。

## 本地验证

- 全部小程序、云函数与测试 JS 文件 `node --check` 通过。
- `tests/phase2-school-context.test.js` 的 5 项通过：A/B/筹备校状态、浏览学校与身份学校分离、缺失内容学校拒绝、跨校消息保留、发布目标学校校验。
- Phase 1 的 5 项身份测试通过；`git diff --check` 通过。
