# P0-2 实施方案 | 将“帖子审核”改为“已封禁帖子”

> 阶段：Inspect + Plan
> 日期：2026-10-12
> 对应任务：P0-2 将“帖子审核”改为“已封禁帖子”

---

## 一、现状与代码审计（Inspect）

### 1.1 页面现状与路由
- **页面**：`miniprogram/pages/audit-list/audit-list`
- **入口**：
  - `pages/Bgd_control/Bgd_control` 中对新版角色（`hq_admin`, `big_host`, `small_host`）配置了卡片“本校已隐藏帖子”（`key: 'host-content'`），路由为 `/pages/audit-list/audit-list?host=1`。
  - 旧版管理员仍保留“内容审核”入口（`key: 'content'`），路由为 `/pages/audit-list/audit-list`。
- **页面配置**：`audit-list.json` 中标题写死为 `"navigationBarTitleText": "帖子审核"`，未根据模式动态更改为“已封禁帖子”。

### 1.2 详情跳转与详情交互缺口
- **现状**：
  - 在 `audit-list.wxml` 的 `hostMode` 分支中，点击列表项绑定的是 `viewHostPost`，在当前页原地拉取数据并展开一个简易的内联预览卡片（`hostPost`）；
  - `audit-list.js` 中虽然有 `openHostHiddenPost(e)` 跳转方法，但模板中未绑定点击跳转至统一帖子详情页；
  - 需求明确指出：**点击进入原有帖子详情页（`plate2`），而非再造一套管理详情页；页面识别 `source=admin` 并调用受控管理读取接口 `getHostPost`**。

### 1.3 服务端接口与列表字段
- **云函数**：`adminAction` 的 `listHostPosts` 接口：
  - 已经严格只筛选隐藏与封禁帖子（`status: 'hidden'` 或 `moderationStatus: 'hidden'` 或累计举报 ≥ 10 次的软下架内容）；
  - 已经排除了派单（`order`），仅支持普通帖子；
  - 已经做了字段白名单脱敏（不包含手机号、私有 ID、举报人列表等敏感信息）；
  - 已经包含了 `canRestore` 恢复权限标记（按大主持/总部权限、举报阈值综合判定）；
- **可补充字段**：列表项返回数据中补充 `moderationReasonPublic`（处理原因摘要）与 `moderatedAt`（处理时间戳），以便管理端列表一目了然看到封禁原因与时间，而无需逐条点开查看。

---

## 二、差距分析（Gap Analysis）

| 需求点 | 当前实现 | 拟改进方案 |
|---|---|---|
| **页面标题** | 静态显示“帖子审核” | 动态设置导航栏标题为“已封禁帖子” (`wx.setNavigationBarTitle`)，并在 hostMode 下顶部展示明确标签 |
| **详情交互** | 在本页展开简陋内联详情 | 移除内联展开，点击卡片统一跳转至 `pages/plate2/plate2?postId=...&source=admin&schoolId=...`，走现有受控 `getHostPost` 逻辑 |
| **列表卡片信息** | 仅显示用户名、学校、状态、正文和首图 | 规范展示：作者名（或匿名）、学校、正文摘要（截断）、首图缩略图、处理时间、封禁原因（作者/管理可见摘要）、可恢复状态标签 |
| **敏感信息保护** | 服务端 `hostPostView` 已做脱敏 | 前端列表卡片保持只读摘要，不展示任何联系方式、举报人等敏感内容 |
| **小主持人权限** | 小主持人进入 hostMode 只读查看 | 小主持人仅可查看列表摘要，不显示“恢复”按钮（`hostCanManage` 为 false） |
| **跨校访问保护** | 已有 `schoolIds` 范围校验与切换 | 切换学校时刷新并校验角色权限，跨校无权立即阻断 |

---

## 三、修改计划（Plan）

### 3.1 拟修改文件清单
1. `miniprogram/pages/audit-list/audit-list.json`：设置默认标题为“已封禁帖子”。
2. `miniprogram/pages/audit-list/audit-list.js`：
   - 在进入 `hostMode` 时动态设置页面标题为“已封禁帖子”；
   - 列表项点击直接触发统一跳转 `openHostHiddenPost`；
   - 移除不必要的内联卡片逻辑（`viewHostPost`, `closeHostPost`），收敛代码；
   - 格式化展示处理时间与封禁原因。
3. `miniprogram/pages/audit-list/audit-list.wxml`：
   - 优化 `hostMode` 下的列表项展示结构：正文摘要、封禁原因摘要、处理时间、缩略图、恢复操作（仅拥有恢复权的大主持/总部显示）；
   - 点击列表项直接跳转至 `plate2` 详情页；
   - 清理多余的内联卡片容器。
4. `miniprogram/pages/audit-list/audit-list.wxss`：
   - 增加处理原因、时间徽章、摘要排版的样式，提升信息密度和清晰度。
5. `cloudfunctions/adminAction/index.js`（只读投影扩充）：
   - 在 `hostPostView` 中带出 `moderationReasonPublic` 和 `moderatedAt`（字段已在 `db.field` 选出），严格保持脱敏。
6. `tests/moderator-v1-audit-list.test.js`（新增自动化测试）：
   - 测试进入模式、标题切换、跨校权限隔离校验、列表数据映射与详情跳转参数验证。

### 3.2 数据与兼容性说明
- 本次改动不修改任何既有数据结构，不新增集合；
- `listHostPosts` 查询条件不变（天然兼容旧举报封帖与新主持人隐藏帖）；
- 旧管理员的 `listPendingPosts` 分支保留作为向后兼容，不破坏已有逻辑。

---

## 四、测试与验收清单
- [ ] 页面在 `hostMode` 下正确显示标题“已封禁帖子”；
- [ ] 列表中只展示已被隐藏/封禁的普通帖，正常帖子不出现；
- [ ] 列表展示内容包括：作者、正文摘要、处理原因摘要、时间、可恢复标记；
- [ ] 点击列表项正确跳转至 `plate2` 且参数带 `source=admin`，详情页复用受控管理预览；
- [ ] 大主持人对可恢复帖子可执行恢复，恢复后列表自动刷新；
- [ ] 小主持人仅可浏览列表，不出现恢复按钮；
- [ ] 跨校访问受到严格阻断与拦截；
- [ ] 本地测试套件全量跑通（0 失败）。
