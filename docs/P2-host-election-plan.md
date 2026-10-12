# P2 大主持人竞选、任期与全校投票实施计划

## 1. 目标与范围
依据《黑市 2.0｜主持人系统与社区收口实施总计划》第四阶段 P2（P2-1 ~ P2-3）及《考核与竞选设计稿》：
1. **P2-1 大主持人候选资格**：
   - 候选人必须是本校有效的小主持人（`small_host`）；
   - 在竞选开启时提交参选申请与竞选宣言；
2. **P2-2 竞选管理与全校投票闭环**：
   - HQ 发起学校大主持人竞选（`createHostElection`），设置候选人名单与起止时间；
   - 学校主页若存在进行中的竞选（`status: 'open'`），展示竞选卡片与候选人列表；
   - 全校投票：独立集合 `host_election_votes`，校验选民必须为本校已完成注册用户，唯一键 `vote_${electionId}_${voterUserId}` 保证每人仅投一票；
   - 票数防刷，投票结果绝不自动改动授权；
3. **P2-3 HQ 裁决与原子交接任免**：
   - HQ 审核票数并作出正式裁决（`resolveHostElection`）；
   - 裁决任命新大主持时，原子更新 `admin_roles`（新大主持生效，旧大主持转为小主持或撤销），全流程记录 `admin_logs`；
   - 未裁决前现任授权持续有效，防止权力真空。

## 2. 拟修改与新增文件
1. `cloudfunctions/adminAction/index.js`：
   - 增加竞选动作：
     - `createHostElection`（HQ 发起本校大主持竞选）
     - `getPublicElection`（访客/选民公开查看本校进行中的竞选与候选人名单）
     - `castHostElectionVote`（本校注册用户投一票，幂等防重）
     - `resolveHostElection`（HQ 审核票数并正式确认任命，原子更新 roles）
2. `miniprogram/services/admin-service.js`：
   - 导出 `createHostElection`, `getPublicElection`, `castHostElectionVote`, `resolveHostElection`。
3. `miniprogram/services/school-home-service.js` & `miniprogram/pages/school-home/`：
   - 学校主页集成竞选卡片，竞选开启时展示候选人与投票按钮；
   - 投票成功后更新本地状态，防止重复点击。
4. 编写自动化测试：
   - `tests/host-election-lifecycle.test.js`：
     - HQ 发起竞选与候选人小主持身份校验；
     - 全校投票一校一人一票、防重复、跨校与未注册用户拦截；
     - HQ 正式裁决任命与原子交接。

## 3. 验收要求
- 本地自动化测试全量通过；
- 投票与授权严格解耦，只有 HQ 正式决议才可写入 `admin_roles`。
