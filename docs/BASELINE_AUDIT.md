# Phase 0 基线与完整性审计

审计日期：2026-10-07。范围为当前工作区的静态源码及配置；未连接云开发环境、未读取线上集合和安全规则。项目目录无 `.git`，无法核验提交历史或以 Git 回退。

## 工程边界
- 路由 23 个，前端页面脚本 24 个；服务 13 个，工具脚本 14 个，云函数 23 个。
- 主工程：`miniprogram/` + `cloudfunctions/`；`reference/duoduo/` 不在当前目录。
- `app.json` 无分包；tabBar 仅首页、我的。消息和中央发布目前不是 tabBar 项。
- 配置：`project.config.json`、`project.private.config.json`、`miniprogram/config/*`、云函数各自 `package.json`/部分 `config.json`；未见根级 package.json 或自动化测试配置。

### 路由清单
- `pages/index/index`
- `pages/tools/tools`
- `pages/my/wd/wd`
- `pages/message/xiaoxi/xiaoxi`
- `pages/message/dianzan/dianzan`
- `pages/Bgd_control/Bgd_control`
- `pages/post/post`
- `pages/plate1/plate1`
- `pages/plate2/plate2`
- `pages/plate3/plate3`
- `pages/plate4/plate4`
- `pages/my/about/about`
- `pages/my/set/set`
- `pages/school-selector/school-selector`
- `pages/bannerDetail/bannerDetail`
- `pages/post-zhoubian/post-zhoubian`
- `pages/plate-zhoubian/plate-zhoubian`
- `pages/zuiretiezi/zuiretiezi`
- `pages/checkuser/checkuser`
- `pages/work_manager/work_manager`
- `pages/audit-list/audit-list`
- `pages/admin-governance/admin-governance`
- `pages/my/appeal/appeal`

### 服务与工具
- 服务：`miniprogram/services/admin-service.js`, `miniprogram/services/comment-service.js`, `miniprogram/services/home-service.js`, `miniprogram/services/message-service.js`, `miniprogram/services/post-list-service.js`, `miniprogram/services/post-service.js`, `miniprogram/services/school-context-service.js`, `miniprogram/services/school-query-policy.js`, `miniprogram/services/school-selector-service.js`, `miniprogram/services/school-service.js`, `miniprogram/services/user-service.js`, `miniprogram/services/vote-service.js`, `miniprogram/services/work-service.js`
- 工具：`miniprogram/utils/cloud-call.js`, `miniprogram/utils/index-home.js`, `miniprogram/utils/index-session.js`, `miniprogram/utils/plate-zhoubian-comments.js`, `miniprogram/utils/plate2-comments.js`, `miniprogram/utils/plate2-data.js`, `miniprogram/utils/plate2-images.js`, `miniprogram/utils/plate2-interactions.js`, `miniprogram/utils/plate2-lifecycle.js`, `miniprogram/utils/plate2-management.js`, `miniprogram/utils/plate2-share.js`, `miniprogram/utils/plate2-vote.js`, `miniprogram/utils/util.js`, `miniprogram/utils/wd-user.js`
- 组件：`miniprogram/components/post-item/post-item.js`, `miniprogram/zujian/Tabs/Tabs.js`, `miniprogram/pages/index/components/home-add-tips/index.js`

## 与 PROJECT.md 的主要差异
- 永久 `userId`/`identityId` 尚未形成：核心写入仍用 `users._id`、`_openid`、`ss_xx.lzid`；投票唯一键仍为 OpenID。
- `homeSchoolId` 未落地；`users.schoolId` 兼作主校，`currentSchoolId` 主要存本地/应用内；缺失学校字段的旧数据归默认校。
- 筹备学校尚不支持完整参与：学校列表和发布校验限定 `active`。
- 管理角色仍为 `super_admin/school_admin/school_moderator`，并有 `system.glids` 兜底；与目标角色命名及总部/校园分权待映射。
- 首页与派单仍有旧结构。派单敏感联系方式/位置包含在可直接读取的 `ss` 文档中，页面依据本地身份判断显示。
- 帖子/派单数据仍混放 `ss`，部分页面直连云数据库；服务层尚未完全收敛。

## 风险与阻断项
1. 高：派单详情 `ss_xx.orderdetail` 随帖子文档被读取，服务端未提供字段级授权返回；接单动作存在页面状态判断，需结合线上集合权限规则确认实际暴露面。证据：`pages/plate2/plate2.js`、`services/post-service.js`、`cloudfunctions/delete/index.js`。
2. 高：`VoteRecord.voterId` 为 OpenID；未来身份迁移需保持旧票去重。
3. 高：`delete` 管理判断仍用 `system.glids`，未与 `adminAction` 的学校授权统一。
4. 中：学校 `active` 限制与筹备校可发帖的产品要求冲突。
5. 中：无 Git 元数据；Phase 1 前建议建立可回退的版本基线。
6. 未知：云端集合权限、安全规则、索引、触发器、已部署函数版本和真实旧数据覆盖率均无法从工作区验证。

## 只读核验与验收边界
- 已核对全部路由、脚本、配置和 Markdown 清单；执行静态调用/集合/字段扫描。
- 已检查帖子发布、列表/详情、评论、举报、删除的源码路径，详见 `CALL_GRAPH.md`。
- 未执行微信开发者工具构建或线上端到端流程；本阶段未修改业务代码、UI、数据库或云函数。
- 后续需在隔离环境验证旧数据样本、云权限规则、跨校查询和派单私密字段授权。
