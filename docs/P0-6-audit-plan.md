# P0-6 帖子申诉最小闭环实施方案与审计计划

## 1. 目标与依据

### 依据
- `docs/MODERATOR_COMMUNITY_MASTER_PLAN.md` §2 P0-6、§9 任务 06
- `AGENTS.md` §§1-8（服务端严格核权、稳定 userId、原处理人回避、HQ 兜底、历史兼容）

### 目标
完成帖子申诉的用户与复核闭环：
1. **作者申诉提交**（已在 P0-3 具备）：真实作者校验、目标对象为 `postId`、封帖状态校验、防重复提交。记录原处理人 `originalModeratorUserId`。
2. **管理待办与权限隔离**：
   - 本校大主持人（`big_host`）：可查看与处理本校普通帖子申诉；小主持人无权查看与裁决；跨校大主持人被拦截。
   - 总部（`hq_admin` / `super_admin`）：可查看与处理所有学校申诉（HQ 最终兜底）。
3. **原处理人回避原则（`SELF_REVIEW_DENIED`）**：
   - 裁决人不得与原封帖人相同；若为原处理人，拦截并提示“原处理人须回避，请由其他大主持人或总部复核”。
4. **裁决操作与联动**：
   - **通过（`approved`）**：
     - 校验当前封禁来源是否允许大主持人恢复（旧来源或累计举报 >=10 帖需总部恢复）；
     - 帖子状态恢复为 `active`；
     - 作者文章记录同步更新（`weigui = false`, `moderationStatus = 'active'`）；
     - 下发系统通知到作者 `users.message`；
     - 申诉状态变更为 `approved`，记录裁决人与理由。
   - **驳回（`rejected`）**：
     - 维持隐藏状态；
     - 下发驳回系统通知到作者；
     - 申诉状态变更为 `rejected`，记录裁决人与理由。
5. **审计与幂等**：
   - 裁决记录写入 `admin_logs`；
   - 重复处理幂等返回。

---

## 2. 详细技术方案

### 2.1 云函数 `cloudfunctions/adminAction/index.js`
1. **原处理人记录增强**：
   - 在 `hideHostPost` 和 `resolveHostSuggestion` 中，在 `ss` 帖子记录 `hostHiddenByUserId: actor.userId`。
   - 在 `createAppeal` 提交时，若为帖子申诉，读取 `post.hostHiddenByUserId` 存入 `appeal.originalModeratorUserId`。
2. **`listAppeals` 升级**：
   - 放开不仅限于 `super_admin`：允许 `v2.isHqAdmin` 或本校 `big_host`；
   - 若为本校 `big_host`，强制增加 `{ schoolId: requestedSchoolId }` 过滤条件，杜绝跨校读取；
   - 小主持或无权者返回 `PERMISSION_DENIED` 或 `SCHOOL_SCOPE_DENIED`。
3. **`processAppeal` 升级**：
   - 权限校验：`super_admin` 或 `v2.isHqAdmin`（全局），或本校 `big_host`（`appeal.schoolId === requestedSchoolId`）；
   - **回避检查**：
     若 `appeal.targetType === 'post'` 且 `appeal.originalModeratorUserId === actor.userId`，且非 HQ（若仅有一人或大主持本校只有一人时，由 HQ 兜底处理）：
     返回 `fail('SELF_REVIEW_DENIED', '原处理人须回避，请由其他大主持人或总部复核', requestId)`；
   - 帖子恢复合法性检查：
     若 `decision === 'approved'` 且 `appeal.targetType === 'post'`：
     检查 post 是否累计举报 >= 10（需总部恢复）或是否为非 big_host 隐藏（需总部恢复）；
   - 联动事务：
     - 更新 `appeals` 状态；
     - 若通过，恢复 `ss` 状态与作者 `wenzhang.weigui`；
     - 发送系统通知（类型 `post_moderation`，`moderationAction: 'appeal_approved'` / `'appeal_rejected'`）；
     - 记录审计日志 `admin_logs`。

---

## 3. 测试验证清单
1. 作者提交申诉记录原处理人；
2. A 校大主持能查看 A 校申诉，B 校大主持查看 A 校报 `SCHOOL_SCOPE_DENIED`，小主持报 `PERMISSION_DENIED`；
3. 原处理人回避：大主持 A 隐藏了帖子，作者申诉后，大主持 A 尝试批准/驳回该申诉，被拦截报错 `SELF_REVIEW_DENIED`；
4. 另一位大主持 B（或 HQ）复核通过：帖子成功恢复，作者收到恢复通知；
5. 旧来源/累计举报封帖，普通大主持尝试通过申诉恢复被拦截，由 HQ 成功恢复；
6. 驳回申诉：帖子保持隐藏，作者收到驳回通知。
