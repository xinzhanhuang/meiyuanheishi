# 校园传播贡献榜：本地实现与上线前配置

- 本地分享入口：普通帖子详情、首页帖子卡片携带 `postId` 与分享者永久 `userId`；派单分享不计入。
- 首次注册：`login.updateProfile` 只在此前未完成注册时暂存分享来源。服务端核实分享者已注册、真实普通帖和帖子所属学校，在 `host_referral_events` 写入确定性 `ref_<新用户 userId>`；事务内检查已有记录，防止重试改写或重复计数。失败时保留 `users.pendingReferral`，以后获取当前用户时后台重试；正常注册不等待补偿成功。
- 归属学校以真实分享帖的 `schoolId` 为准。主身份与马甲共用永久 `userId`。历史事件不删除。
- 学校主页调用 `adminAction.getSchoolContribution`。服务端按学校、本学期聚合有效拉新，公开前二十的展示昵称、头像、本学期人数和该校历史累计人数。客户端按北京时间日期缓存，每日首次打开时刷新；无配置、无贡献及加载失败均有空状态。
- 学期统一配置在 `system/system01.system.contributionTerms`，每项含 `id`、`name`、`startAt`、`endAt`；时间为北京时间边界换算后的 Unix 毫秒。一个时间点只能命中一个学期。未配置或重叠时榜单不开放，不能凭月份猜测。**本地代码未改云端配置。**
- 部署前人工确认：`host_referral_events` 已存在，云函数可读写；检查 `{schoolId: 1, createdAt: 1}` 与 `{schoolId: 1, inviterUserId: 1}` 查询索引；确认 `system01` 学期配置；分别验证两所学校和学期边界。客户端不得直接读写归因集合。
- 现有“全校热帖”入口保留，继续复用已有阅读与互动数据，未增加新的评分或写入链路。
- `registrationCompleted` 是现有注册流程的完成标记；该流程目前尚未在 `login.updateProfile` 内独立核验手机号。因此榜单的“有效拉新”只代表首次完成现有注册流程，不等于手机号或学籍真实性已获云端证明。上线前需要用受控账号验证该业务口径。
