# 黑市 2.0 二次开发规范

适用范围：在旧黑市主工程上逐模块开发。产品范围以 `PROJECT.md` 为准，字段现状见 `ARCHITECTURE_DATA_DICTIONARY.md`，核心身份、学校、内容和职责约定见 `CORE_ARCHITECTURE_CONTRACT.md`。此规范不要求先迁移旧数据或重写页面。

## 每项改动的最短流程

1. **定语义**：说明目标功能、内容学校、当前操作者、公开与受限字段；先查数据字典及旧字段含义。遇到“待验证”先取脱敏真实样本或云环境规则，不猜。
2. **画一条调用链**：从页面到 Service，再到云函数或数据库，列出写入、读取、缓存、通知及管理入口。只改本功能实际经过的模块。
3. **定契约**：指定字段类型、默认值、旧记录缺字段行为、谁能写、谁能看、是否需要索引和学校过滤。对现有接口优先扩展，不因抽象而新增云函数。
4. **小步实施**：一个模块一个可回退提交。保留 `ss` 中帖子／派单共存及原有交互；页面继续调用 Service，服务端决定操作者和权限。
5. **验证与报告**：语法／自动化测试；旧、新内容样本；A/B/preparing 学校；作者／访客／当前接单人或管理角色；列表分页、缓存、通知、原 UI；真实云端未测项单列。

## 常见改动的必查文件

| 场景 | 必查位置与依赖 | 不应顺带做的事 |
| --- | --- | --- |
| 新增帖子／派单字段 | 发布页 `pages/post`、`services/post-service`、`cloudfunctions/publishPost`、`cloudfunctions/getPublicContent` 列表／详情／编辑投影、`components/post-item`、详情页、`users.wenzhang` 摘要；如影响搜索再查 `post-list-service` | 不重命名 `ss_xx`、不拆 `ss`、不把客户端输入直接当内部字段 |
| 新增周边字段 | `pages/post-zhoubian`、`publishPost`、`getPublicContent` 周边列表／详情／编辑、`pages/tools` 与 `pages/plate-zhoubian`、附件存储规则 | 不把商家主动公开联系与派单履约联系一概处理 |
| 新增学校 | `schools` 的稳定 ID 与状态、`config/schools` 的本地兜底、`school-service/context/query-policy`、`login` 注册、`publishPost` 发布、`getPublicContent` 读取、分享路由与管理员学校范围 | 不以缺值默认 `tjarts`，不把切校写入 `homeSchoolId` |
| 新增角色或权限 | `adminAction` 的角色表、学校范围、`admin_roles` 旧文档 ID 关联、`system.glids` 兼容、管理入口、`admin_logs` 与受影响业务云函数 | 不只隐藏按钮；不在同一 `admin_roles.userId` 字段混写两种身份 ID |
| 修改评论／回复 | `services/comment-service`、`fbpl/fbzbpj` 的真实评论树、`getPublicContent` 详情投影、帖子与周边详情、通知信号、消息跳转 | 不相信客户端报出的通知接收者；不因新评论逻辑丢失马住／实时通知 |
| 修改点赞／收藏／投票 | `dianzan`、`VoteOption`、内容列表／详情本人状态、页面乐观更新、旧参与者数组、`VoteRecord` | 不把 `identityId` 作为可重复互动的唯一键；不产生逐帖请求 |
| 新增业务模块 | 先定义 `userId`、`schoolId`、内容／治理范围、访问与写入权限，再选择现有 Service／云函数边界 | 不复制学校专属项目、不提前建立通用平台或无业务使用的集合 |

## 数据和命名纪律

- 新字段名称写明**实际存值类型**。特别是旧 `admin_roles.userId`、`user_restrictions.userId`、`moderation_requests.targetUserId` 等目前可能承载 `users._id`：修改前核对写入与读取，必要时通过显式 Adapter 转换。
- `_openid` 只用于微信认证映射；新业务主键使用永久 `users.userId`。`users._id/lzid` 继续作为历史引用读取，不批量替换。
- `homeSchoolId` 属于用户，`currentSchoolId` 属于浏览会话，内容顶层 `schoolId` 属于帖子／派单／周边。嵌套 `ss_xx.schoolId` 是兼容镜像。
- 旧内容缺新字段时应定义“缺值如何展示、是否拒绝操作”；不自动归天津美院。既有测试数据不要求在本规范阶段回填。
- 本文中的“待验证”只有拿到脱敏云样本、索引／权限配置或真机结果后才能改成“已确认”；代码注释和历史 MD 不代替证据。

## 提交与验收模板

每个后续开发提交应说明：目标及影响模块；字段／接口契约；对旧数据、学校和权限的影响；执行过的自动化及真机／双账号测试；首屏／翻页／详情请求次数或耗时变化；未验证项；独立回退方式。功能正常才继续下一模块，不为整理架构而改变成熟 UI 和操作体验。
