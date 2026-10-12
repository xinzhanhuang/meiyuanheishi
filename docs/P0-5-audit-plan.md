# P0-5 小主持人建议处理 → 大主持人待办 → 裁决 方案与审计计划

## 1. 目标与依据

### 依据
- `docs/MODERATOR_COMMUNITY_MASTER_PLAN.md` §2 P0-5、§9 任务 05
- `AGENTS.md` §§1-8（渐进式施工、权限由服务端可信判定、内容跟学校走、历史兼容）

### 目标
完成轻量社区治理闭环：
1. **小主持人从帖子菜单提交建议**：本校小主持人提交简短处理理由；跨校/撤职人员无权提交。
2. **待办中心汇总**：大主持人与 HQ 可按学校查看小主持人的建议处理待办；支持分页与状态过滤。小主持人仅能查看自己提交的建议状态，无权越权查看其他待办或举报人信息。
3. **裁决操作**：
   - 采纳（`adopt`）：将建议标记为已采纳，联动将帖子设置为隐藏状态，记录原因与裁决人；若帖子已被隐藏，幂等处理；
   - 忽略（`ignore`）：将建议标记为已忽略，保留帖子。
4. **HQ 兜底**：无大主持人的学校由 HQ 兜底处理。
5. **审计留痕**：建议提交与裁决均记录至 `admin_logs`。

---

## 2. 详细技术方案

### 2.1 云函数 `cloudfunctions/adminAction`
1. **扩展 `V2_CONTENT_ACTIONS`**：
   - 添加：`'suggestHostPost'`, `'listHostSuggestions'`, `'resolveHostSuggestion'`, `'listMyHostSuggestions'`。
2. **权限矩阵**：
   - `suggestHostPost`：需要角色 `small_host`（或 `big_host`, `hq_admin`），且帖子属于当前授权学校。
   - `listHostSuggestions`：仅 `big_host`（本校）或 `hq_admin`（任意有效学校）可用。
   - `resolveHostSuggestion`：仅 `big_host`（本校）或 `hq_admin`（任意有效学校）可用。
   - `listMyHostSuggestions`：小主持人/大主持人/HQ 查看自己提交的建议记录。
3. **数据集合 `moderation_suggestions` 模型**：
   - `_id`: 自动生成
   - `postId`: string
   - `schoolId`: string
   - `sourceType`: `'small_host_suggestion'`
   - `suggestedByUserId`: string (永久 userId)
   - `suggestedByName`: string
   - `reason`: string (必填，最多 500 字)
   - `status`: `'pending'` | `'adopted'` | `'ignored'`
   - `postSummary`: { title, nr, authorName, authorPhoto, image, time }
   - `createdAt`: number
   - `updatedAt`: number
   - `reviewedByUserId`: string | null
   - `reviewedByRole`: string | null
   - `reviewedAt`: number | null
   - `reviewDecision`: `'adopt'` | `'ignore'` | null
   - `reviewReason`: string | null
4. **幂等与安全**：
   - 同一小主持对同一活跃帖子仅允许存在 1 条 `pending` 状态建议（重复提交返回提示）。
   - 采纳时如果帖子已被隐藏，不抛出 `INVALID_STATE` 异常，平滑标记为已采纳。
   - 所有写入由服务端校验真实身份与学校作用域，不信任前端传参。

### 2.2 前端页面与交互
1. **帖子详情页操作菜单 `miniprogram/utils/plate2-management.js`**：
   - 当菜单动作为 `suggestionHostPost` 时，弹窗输入理由，调用 `adminService.adminAction('suggestHostPost', { postId, schoolId, reason })`。
   - 成功后 Toast 提示“建议已提交，大主持人将进行核查”。
2. **后台控制中心 `miniprogram/pages/Bgd_control/Bgd_control.js`**：
   - 为大主持与 HQ 展示【主持人待办】卡片（直达 `/pages/audit-list/audit-list?host=1&tab=suggestions`）；
   - 为小主持人展示【我的建议记录】卡片（直达 `/pages/audit-list/audit-list?host=1&tab=suggestions`）。
3. **管理与待办页面 `miniprogram/pages/audit-list/`**：
   - 增加 Tab 切换：【小主持建议】 / 【已封禁帖子】；
   - 建议列表展示：建议原因、提交者（脱敏）、提交时间、帖子摘要；
   - 大主持人与 HQ 可一键【采纳并隐藏】或【忽略保留】；
   - 小主持人进入时自动展示自己提交的建议列表及状态标签（待审核/已采纳/已忽略）。

---

## 3. 测试验证清单
1. 权限隔离验证：
   - A 校小主持提交 A 校帖子建议成功；
   - B 校小主持提交 A 校帖子建议返回 `SCHOOL_SCOPE_DENIED`；
   - 已撤权小主持提交建议返回 `PERMISSION_DENIED` 或 `SCHOOL_SCOPE_DENIED`；
2. 待办与裁决验证：
   - A 校大主持能查到 pending 建议，B 校大主持查不到；
   - A 校大主持采纳建议：建议变为 `adopted`，帖子变为 `hidden`，作者收到通知；
   - 重复采纳同一已被隐藏帖子的建议：不报错，平滑幂等处理；
   - A 校大主持忽略建议：建议变为 `ignored`，帖子保持 `active`；
   - 小主持人调用 `resolveHostSuggestion` 报权限不足；
   - HQ 管理员可兜底处理任意学校建议。
