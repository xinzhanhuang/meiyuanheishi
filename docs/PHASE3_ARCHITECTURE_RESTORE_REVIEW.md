# Phase 3 客户端直读恢复审查

审查基准：`legacy-baseline` (`c22e188`)、Phase 2 完成提交 `95ca62f`、审查前标签 `phase3-before-architecture-review` (`26c0e4aa`)。

本轮暂停 2.0 后续开发。未回退代码、修改集合或调整线上权限。旧版读取方式以 Git 历史为准，当前权限状态仅以仓库内证据为准；仓库没有云数据库安全规则导出或双账号验证记录。

## 逐模块结论

| 模块 | 旧版客户端读取 | 当前读取 | 结论 |
| --- | --- | --- | --- |
| 首页普通帖、派单、置顶 | `home-service` 直读 `ss`，页面保留列表缓存 | `home-service` 经 `content-list-service` 调用 `getPublicContent.list` | 暂缓恢复。`ss` 同时含派单受限联系和位置字段，且未验证普通客户端是否可绕过页面读取完整文档。旧分页、排序、缓存可以在现有路径继续对照，但不能以客户端 `.field()` 代替集合权限。 |
| 板块、板块搜索、全局搜索、热门 | `post-list-service.queryPosts` 直读 `ss` | 按 scope 调用 `getPublicContent.list` | 与 `ss` 同一阻塞项。旧查询条件可以作为行为回归基准；Phase 2 的精确 `schoolId` 及 `active/preparing` 规则必须保留。 |
| 帖子、派单详情 | `post-service.getPost` 直读 `ss` 完整文档 | `getPublicContent.detail` | 必须保留服务端读取：`PROJECT.md` 要求派单详细位置和联系方式由服务端鉴权，当前集合混存普通帖与派单，不能对完整文档做安全的客户端直读。 |
| 周边列表 | `tools/tools.js` 直接读 `tianmeizhoubian` | `post-list-service.queryAround` 调用 `getPublicContent.list` | 暂缓恢复。集合含联系、位置、附件字段；需确认真实数据用途及安全规则。旧排序与 20 条分页仍是回归基准。 |
| 周边详情、编辑 | `post-service.getPost` 与 `post-zhoubian` 页面直接读完整文档 | `getPublicContent.detail/edit` | 暂缓详情、保留仅作者编辑接口；完整文档直读会绕开当前编辑作者校验，附件访问规则也未核实。 |
| 点赞、收藏状态 | 从完整 `dianzanid/Mazhu` 数组计算 | 服务端随列表或详情批量给出 `love/bookmarked` | 保留当前计算。恢复旧方式要求把参与者数组发给客户端，且会使 `fbpl` 的马住通知重新依赖客户端数组。 |
| 设置、关于页配置 | 页面直读完整 `system01` | `config-service` 调用 `login.getClientConfig`，缓存 5 分钟 | 暂缓恢复：`system01` 同时存管理员名单等非公开配置。若未来已有独立纯公开配置文档且规则允许直读，可只把 `config-service` 改为直接读取，页面不应重新包含查询逻辑。 |
| 当前用户、联系方式 | 客户端直读完整 `users` | `login` 可信微信身份及白名单接口 | 必须保留 Phase 1 身份映射和当前用户白名单；普通页面直读完整 `users` 是明确阻塞项。 |
| 实时消息 | 监听完整 `users` 文档 | 监听本人轻量信号并取白名单消息 | 必须保留当前机制，不回退。 |

## 已在客户端直读且无需恢复

`school-service` 读取 `schools` 中 `active/preparing` 目录；`home-service` 读取 `lunbotu3` 轮播、聚合 `searchLogs`、对 `users` 做人数 count；`post-zhoubian` 仍读取 `lunbotu3`。后两项统计读取是否符合线上权限尚待核实，不应以它们可用推断 `ss/system/users` 完整文档也可安全直读。

## 恢复前的最小验证

1. 导出或在控制台核对 `ss`、`tianmeizhoubian`、`system`、`users` 的客户端读规则，区分客户端查询与云函数权限。
2. 用两个普通账号分别尝试 SDK 直接读取同校与异校的完整 `ss/tianmeizhoubian` 文档，以及其他用户的 `users` 文档；检查原始响应能否取得派单联系方式、详细位置、参与者数组及内部配置。
3. 如要恢复公开列表直读，须证明普通账号不能以其他 SDK 查询取得同集合的受限字段；前端字段投影不构成此证明。
4. 真机对照首页首屏、翻页、详情冷/热加载及响应大小。当前文档中的真实云端性能基线仍为待测，不能据本地模拟认定云函数较慢。
5. 保留 Phase 2 精确学校过滤、`preparing` 状态、分享学校来源和缺学校不猜测 `tjarts`，并回归普通帖、派单、点赞、收藏、通知。

## 本轮结果

没有新增直读入口；没有删除云函数；没有修改业务代码、UI、数据库结构或线上权限。可保留的现有直读路径维持原样。上述受阻模块继续使用现有云函数读取，直到权限及真实数据验证能够证明某条直读路径符合项目要求。
