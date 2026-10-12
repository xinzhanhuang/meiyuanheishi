# 黑市 2.0 架构风险登记册

基准 `ca7f758`；这里只登记证据与建议，不修复。P0＝会阻断后续必要开发或触及当前核心功能/权限；P1＝相关功能实施前整理；P2＝持续验证；P3＝可接受的历史兼容。风险的“可能”不是已经在线上发生。线上权限、数据和性能未经实测，均保持待核实。

| ID/级别 | 触发条件与代码证据 | 影响 | 建议与验证 |
| --- | --- | --- | --- |
| R01 P0 | `adminAction/index.js:136` 按 `actor._id` 查 `admin_roles.userId`，而产品要求永久 `userId`；`CORE_ARCHITECTURE_CONTRACT.md:5-16` 明定此兼容约定 | 新主持人/角色模块若直接写永久 ID，会查不到角色；混写可引发授权混乱 | 在主持人实现前选定新角色 ID 契约和显式兼容适配；旧记录不盲改。测同人 A 校管理员/B 校审核员及拒绝边界。 |
| R02 P0 | `getPublicContent/index.js:205-222` 对详情投影，`post-service.js:22-35` 调用；`ARCHITECTURE_DATA_DICTIONARY.md:91` 指出 `ss/tianmeizhoubian` 线上规则未知 | 无法断言普通用户能否绕过接口直读完整内容、派单联系与详细位置 | 先取云端权限配置和双账号测试；不为性能放宽受限字段。记录集合级规则限制。 |
| R03 P0 | `message-service.js:67` 客户端 watch `user_notification_signals/{userId}`；`PHASE3_BATCH1_ACCESS.md:28` 要求仅本人读、客户端禁写，仓库无已生效规则证明 | 若规则过宽可读他人信号；过严则实时提醒失效 | 用云端规则截图/导出和双账号实测验证；若不能安全监听，先补规则方案。 |
| R04 P1 | `home-service.js:16,24` 直读 `searchLogs` 聚合及 `users` 计数；`post-zhoubian.js:944` 固定学校名读轮播 | 权限收紧可能使首页统计/周边配置失败；新学校呈现旧校素材 | 为公开统计/配置定义可访问契约；改动前核实云规则及实际展示。 |
| R05 P1 | `publishPost/index.js:94-95` 写 `authorId=actor._id`，`fbpl/index.js:53` 写评论作者旧 `_id`，`VoteOption/index.js:59-62` 的旧路径按 OpenID | 身份字段多义；马甲及跨端账号接入时可能重复计数或错配 | 按业务模块逐步迁移唯一性到永久 `userId`，保留历史映射；避免全局替换。 |
| R06 P1 | `school-service.js:22-40` 从 `schools` 读目录；`getPublicContent/index.js:23-32` 校验 `_id/id/schoolId` 三种键 | 新增学校需保证三键与状态一致；否则目录可见而云函数拒绝 | 确定稳定 ID 与建校流程，校验 A/B/preparing；真实学校记录与索引待验。 |
| R07 P1 | `post-service.js:53-78` 对删除/举报/点赞/接单有 `app.getCurrentSchoolId()` 默认参数，详情可能来自其他学校 | 从消息/收藏跨校详情操作时可能把浏览校误当内容校 | 改相应调用链时传内容顶层 `schoolId` 并测跨校；不整体重构。 |
| R08 P1 | `fbpl` 与 `fbzbpj` 分别处理嵌入评论、通知；多个云函数各复制 `notification-signal.js` | 评论和信号写入规则改动易漏一个入口 | 相关模块开发时做入口矩阵和一致性测试，再决定是否共享模块；不因代码重复直接重写。 |
| R09 P1 | `publishPost/index.js:143,182` 仅保留最近 50 条 `users.wenzhang`；“我的发布”若把长度作总发文数会失真 | 个人主页计数和发布记录不等于历史总数 | 明确产品口径，新增总数时用可靠计数方案；校验删除/隐藏同步。 |
| R10 P1 | `getPublicContent/index.js:228-278` 列表先校验学校和操作者再查内容；`schoolAvailable` 最多尝试三种学校键；置顶另有查询 | 首屏可能有多次串行 DB 查询及云函数冷启动；无实测不能判慢 | 同样本记录冷/热启动、DB 次数、返回字节；学校键归一与批量请求评估后再优化。 |
| R11 P1 | `adminAction/index.js:8-20` 角色仅三种旧名；`PROJECT.md:770-925` 要小/大主持人任期、团队、任务 | 旧管理页不等于 2.0 校园运营系统，直接套用会返工 | 主持人功能前明确角色映射、学校范围、申请/任期/日志与敏感权限。 |
| R12 P1 | `post-service.js:152-201` 为发布前文字/图片检查；`getworkmessage/index.js:195-260` 的 AI 用于历史内容生成；`PROJECT.md:1011-1074` 要结构化风险与垃圾样本库 | 将现有 AI 误认为内容审核会遗漏人工复核和申诉 | 先定义审核事件和人工决策边界；旧新闻工具另行评估去留。 |
| R13 P2 | `app.json` 有旧热门/发现/周边页面，`PROJECT.md:374,58-76` V1 不做热门推荐主 Feed | 导航与产品目标容易混淆 | 产品确认旧入口是否保留、隐藏或仅运营用途；不要仅因旧版存在便升级为核心。 |
| R14 P2 | `school-query-policy.js:15-20` 缺学校记录不归属任何学校；旧测试数据可能缺顶层 `schoolId` | 历史测试内容不可见；分享旧链接缺校可能失效 | 按未上线前提处理测试数据即可；不要恢复“缺校即 tjarts”。 |
| R15 P2 | `post-zhoubian.js` 有直接云函数调用及直读；`plate2` 与 `plate-zhoubian` 页面体量大，编排混在页面/工具 | 新字段或权限修改时容易遗漏入口 | 每项改动从页面到 Service 到云函数列路径；只提取可独立测试的职责。 |
| R16 P2 | `system/lunbotu3` 的配置由 `config-service.js` 缓存，旧配置学校字段仍混用名称和 ID | 多校公告/轮播可能误配 | 定配置作用域和缺失行为，核对真实配置样本后修改。 |
| R17 P2 | `VoteOption/index.js:81-129` v2 事务与 `legacyVote` 并存，`VoteRecord` 字段历史形态未取样 | 一人一次语义可能随版本不同 | 用旧/新投票数据、同人重复及跨校样本验；后续 Phase 8 再迁。 |
| R18 P3 | `ss_xx.lzid/Mazhu/huifunr` 等旧名和 `users.schoolId` 镜像仍存在，见数据字典与契约 | 命名负担，但当前支撑旧页面和通知 | 暂保留；新增字段先写语义与兼容说明，不做改名工程。 |

## 性能与部署核验清单

以相同设备、账号、学校和数据量比较首屏、翻页、详情、切校、冷/热启动；同时记录请求数、DB 查询数、响应体大小与索引。当前未做真实测量，不能写“优化已提升速度”。部署前检查 `login/getPublicContent/publishPost/adminAction` 及通知相关云函数的实际版本，`users.userId` 唯一索引、`schools` 数据、信号集合规则、`ss/tianmeizhoubian/users` 规则；仓库代码无法代替云控制台证据。
