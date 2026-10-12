# P1 小主持人申请、拉新与考核实施计划

## 1. 目标与依据
依据《黑市 2.0｜主持人系统与社区收口实施总计划》第三阶段 P1（P1-1 ~ P1-5）：
1. **P1-1 学校主页主持人与申请入口**：学校主页轻量展示当前主持人名单与申请指引弹窗（职责、考核标准、联系方式）。
2. **P1-2 分享注册归因闭环**：帖子分享携带 `inviterUserId`，新用户首次有效注册（`registrationCompleted: true`）时，服务端校验邀请者有效性并在 `host_referral_events` 原子落库归因记录，以 `ref_${user.userId}` 作为唯一键绝对防刷。
3. **P1-3 小主持人最小 KPI**：拉新数、有效发帖数、处理建议数、建议采纳数 4 项指标计算；提供 `getMyHostKpi` 与 `listSchoolHostKpis` 服务端接口。
4. **P1-4 月度考核结算快照**：支持按月结算并在 `host_assessments` 保存指标快照与结论，不自动因不达标撤权（由 HQ 决定）。
5. **P1-5 数据拆分与隔离**：授权事实依托 `admin_roles`，归因事实依托 `host_referral_events`，月结事实依托 `host_assessments`。

## 2. 拟修改与新增文件
1. `miniprogram/utils/plate2-share.js`：
   - 分享 query 增加携带当前登录小主持的 `inviterUserId`。
2. `cloudfunctions/login/index.js`：
   - 在首次完成注册（`registrationCompleted === true`）分支中，识别 `event.inviterUserId`；
   - 校验邀请人是否为同校有效主持人，防自邀，并在 `host_referral_events` 写入唯一归因事件。
3. `cloudfunctions/adminAction/index.js`：
   - 增加公开只读 `listPublicHosts`（供学校主页展示本校主持团队，不泄露敏感信息）；
   - 增加 `getMyHostKpi`（小主持本人查看考核进度）与 `listSchoolHostKpis`（大主持/HQ 查看）；
   - 增加 `settleHostMonthlyAssessment`（月度考核结算归档）。
4. `miniprogram/services/school-home-service.js` & `miniprogram/pages/school-home/`：
   - 学校主页集成主持人团队卡片与申请小主持弹窗。
5. 编写自动化测试：
   - `tests/host-referral-attribution.test.js`：归因防刷、防重复、防自邀、跨校与非主持过滤；
   - `tests/host-kpi-evaluation.test.js`：4 项 KPI 统计计算与月度结算快照；
   - `tests/school-home-hosts.test.js`：学校主页主持人展示与申请逻辑。

## 3. 验收要求
- 全量自动化测试 100% 通过。
- 绝不引入客户端自报数据；授权唯一基于服务端 `admin_roles`。
