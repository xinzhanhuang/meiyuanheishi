# admin-governance 页面盘点与历史代码清理清单

> 页面：`package-admin/pages/admin-governance/admin-governance`
> 时间：2026-11-14
> 目的：确认每个 Tab 的真实入口、归属和新页面归属，区分“仍需保留”和“可删除的历史代码”。

---

## 1. 现状

| 项 | 数值 |
|---|---:|
| WXML | 约 1519 行 |
| WXSS | 约 4704 行 |
| JS | 约 711 行（另有 3 个业务模块） |
| Tab 数 | 8 个分支（0/1/2/3/4/5/10/11） |
| `!important` | 228 处 |
| 重复选择器 | 34 组 |

页面看起来不拥挤，是因为一次只渲染一个 Tab；代码层面仍是单体页。

---

## 2. 现有入口

| 入口 | 参数 | 实际 Tab | 状态 |
|---|---|---|---|
| 院校首页「院校治理」 | `schoolId` | 0 内容治理 | 活跃，保留 |
| 工作台「举报待处理」 | `schoolId&tab=1` | 1 举报 | 活跃，保留 |
| 工作台「申诉待复议」 | `schoolId&tab=2` | 2 申诉 | 活跃，保留 |
| 工作台非 HQ 兜底 | 无 | 小主持/大主持默认 | 活跃，保留 |
| 消息页「成长数据」 | `tab=4` | 4 成长看板 | 活跃（主持），保留 |
| 旧 tab=3 深链 | `schoolId&tab=3` | 重定向到运营团队 | 重定向，保留兼容 |
| 旧 tab=4 深链 | `schoolId&tab=4` | 重定向到运营 `tab=data` | **有问题**：运营已无 data Tab |
| 旧 tab=5 深链 | `tab=5` | 重定向工作台 | 已兼容 |
| 旧 tab=10 | 无 schoolId | 10 置顶 | **HQ 平台分支已无新入口** |

---

## 3. Tab 归属盘点

| Tab | 显示条件 | 功能 | 新归属 | 结论 |
|---|---|---|---|---|
| 0 | 所有治理角色 | 违规内容 / AI 样本库 | 无（治理核心） | 保留 |
| 1 | 所有治理角色 | 举报 / 吹哨 | 无（治理核心） | 保留 |
| 2 | HQ | 申诉复议 | 无（治理核心） | 保留 |
| 3 | `isHq && !isHqDrilled` | 全平台团队总览 + 院校管理 + 审计日志 + 封禁 | 工作台 / 校区中心 / 全局审计 | **可删除 HQ 平台分支** |
| 3 | 单校大主持 | 团队考核 / 申请认证 / 公告 | 院校运营部分覆盖 | 暂保留 |
| 4 | 小主持 / 大主持 | 成长看板 | 无（主持成长） | 保留 |
| 4 | HQ 下钻（旧链接） | 已重定向运营 data | 院校首页 | 修正重定向 |
| 5 | `isHq` 平台 | 全平台总览 | 工作台 | **页面内已无入口，可删** |
| 10 | HQ 平台 | 全平台置顶 | 院校首页置顶 | **HQ 分支可删** |
| 10 | 小主持 | 本校置顶 | 无（小主持专用） | 保留 |
| 11 | 小主持 | 我的吹哨 | 无（小主持专用） | 保留 |

---

## 4. 可删除的历史接口/方法

> 删除的是治理页里的调用和 UI，不是 `adminService` 本身。新页面仍在用这些服务。

### 4.1 校区管理中心已迁走

治理页 Tab 3「全平台院校管理与审计」中的：

- `adminService.listSchoolsAdmin`
- `adminService.createSchool`
- `adminService.updateSchoolConfig`
- `adminService.setSchoolStatus`

对应治理页方法：

- `loadAdminSchools`
- `toggleCreateSchoolModal`
- `openEditSchoolModal`
- `closeSchoolModal`
- `inputSchoolField`
- `submitSchoolForm`
- `handleToggleSchoolStatus`
- `openSchoolManageFromHome`

新归属：`admin-schools`

### 4.2 全局审计已迁走

- `adminService.listLogs`

对应：

- `loadHqAdminLogs`
- `openAuditLogsFromHome`

新归属：`admin-audit`

### 4.3 全平台封禁已迁走

- `adminService.listGlobalBanRequests`
- `adminService.approveGlobalBan`
- `adminService.rejectGlobalBan`

对应：

- `loadGlobalBanRequests`
- `_normalizeBanRequests`
- `handleApproveBan`
- `handleRejectBan`
- `openBanRequestsFromHome`

新归属：`admin-workbench` 今日待办弹窗

### 4.4 全平台总览已迁走

- `adminService.getHqHome` 的 Tab 5 平台总览用途

对应：

- `loadPlatformOverview`
- `exitHqDrill`
- Tab 5 的全部 WXML / WXSS

新归属：`admin-workbench` / `admin-schools`

注意：`getHqHome` 仍被院校搜索抽屉和 Dropdown 使用，服务本身不能删。

### 4.5 申请认证已迁走（HQ 单校）

- `adminService.listHostApplicationsAdmin`
- `adminService.resolveHostApplication`
- `adminService.listCampusAuthTodos`
- `adminService.reviewCampusAuth`

对应（若确认大主持不走这套 HQ 接口）：

- `loadHostApplicationsAdmin`
- `selectApplicationFilter`
- `handleTalentApplication`
- `handleApproveApplication`
- `handleRejectApplication`
- `loadCampusAuthTodosAdmin`
- `reviewCampusAuth`

新归属：`admin-operation`

### 4.6 院校公告已迁走（HQ）

- `adminService.listSchoolAnnouncementsAdmin`
- `adminService.createSchoolAnnouncement`
- `adminService.updateSchoolAnnouncement`
- `adminService.setSchoolAnnouncementStatus`

新归属：`admin-school-home` 校园公告 + 历史公告弹窗。

> 大主持是否仍需治理页公告，需要单独确认；未确认前不要删除这一组。

### 4.7 院校首页置顶

- `adminService.getHostPinStatus`
- `adminService.listHostPinHistory`
- `adminService.cancelHostPin`
- `adminService.pinHostPost`

Tab 10 的 HQ 分支可删；小主持置顶仍保留。

---

## 5. 建议修改顺序

### 第一步：修旧链接

1. `tab=3 + schoolId`：继续重定向 `admin-operation?tab=team`。
2. `tab=4 + schoolId`：不要再去运营 `tab=data`；改去院校首页，或保留大主持成长页。
3. `tab=5`：已重定向工作台，保持。
4. `tab=10` 且 HQ 平台：重定向工作台，不再进入置顶。

### 第二步：删 HQ 平台 Tab 3 分支

删除 WXML 中 `isHq && !isHqDrilled` 的团队/院校/审计/封禁部分，以及对应方法、API 调用、WXSS。

预计减少：

- WXML 约 180 行
- JS 约 150~200 行
- WXSS 约 500~800 行

### 第三步：删除 Tab 5

Tab 5 页面内已无入口，`onLoad` 也已重定向工作台。

预计减少：

- WXML 约 190 行
- JS 约 60~100 行
- WXSS 约 300~500 行

### 第四步：收窄 Tab 10

只保留小主持条件：

```html
currentTab === 10 && isSmallHost && !isBigHost && !isHq
```

删除 HQ 平台置顶分支和相关方法。

### 第五步：保留并组件化

- Tab 0 违规内容
- Tab 1 举报 / 吹哨
- Tab 2 申诉
- Tab 3 大主持团队
- Tab 4 主持成长
- Tab 10 小主持置顶
- Tab 11 小主持吹哨

后续再按 Tab 抽组件，不在删除阶段同时做。

---

## 6. 风险

- 旧深链可能仍有人使用，必须先做重定向再删 UI。
- 大主持是否继续使用治理页 Tab 3 公告/团队，需要确认；不能直接按 HQ 新流程删除。
- `getHqHome`、`listLogs` 等服务仍被新页面使用，不能删服务，只能删治理页调用。
- 删除 WXSS 前必须先删 WXML，避免误删动态 class 样式。

---

## 7. 结论

治理页不是“大部分都是死代码”，而是：

```
3 个活跃治理 Tab
+ 2 个主持专用 Tab
+ 1 个仍需兼容的大主持 Tab
+ 2 个已经被新页面覆盖的 HQ 历史分支
```

建议先删：

1. Tab 5 全平台总览
2. Tab 3 的 HQ 平台团队/院校/审计/封禁分支
3. Tab 10 的 HQ 平台置顶分支

预计可减少页面约 **1/4 到 1/3** 的 WXML/WXSS，同时不碰小主持与治理核心链路。

---

## 8. 执行第一步（2026-11-14）

已按“复用现有页面给大/小主持”的思路完成第一阶段：

### 大主持

- 工作台非 HQ 分流：
  - 大主持 → `admin-school-home`（带首个授权学校）
  - 小主持 → 原 `admin-governance` 小主持 Tab
- 院校首页对非 HQ 隐藏“申请认证”待办红点。
- `admin-operation` 对非 HQ 只开放「团队」Tab，不再展示 HQ 专属的「申请认证」。

### 小主持

- 保留治理页 Tab 10 置顶、Tab 11 我的吹哨、Tab 4 成长。
- 直接访问运营页会回治理页，避免进入无权限的团队/审核接口。

### 旧链接

- `tab=3 + schoolId` → 运营页团队。
- `tab=4 + schoolId`：
  - HQ 下钻 → 院校首页
  - 大/小主持 → 保留成长看板
- `tab=5` 仍 → 工作台。

### 尚未删除

- 治理页 Tab 5 平台总览 WXML
- Tab 3 HQ 平台团队/院校/审计/封禁分支
- Tab 10 HQ 平台置顶分支

这几块需要下一轮连同测试一起删除，避免一次改太多。

---

## 9. 执行第二步：删除 HQ 历史分支（2026-11-14）

已完成：

- 删除 Tab 5「全平台总览」整块 WXML。
- 删除 Tab 3 的 HQ 平台分支：
  - 全平台团队卡片
  - 院校管理
  - 审计日志
  - 全平台封禁
- Tab 10 收窄为小主持专用，删除 HQ 平台置顶分支。
- Tab 3 / Tab 4 导航对 HQ 隐藏，仅保留给大主持。
- HQ 无院校的 Tab 3 / Tab 5 深链直接回工作台。
- 默认 Tab 从 5 改为 0，不再进入旧平台总览。

结果：

```
WXML 1519 行 → 1097 行
减少约 422 行
```

测试同步更新：

- 删除旧平台团队/封禁/置顶 UI 断言。
- 保留封禁审核组件断言。
- 保留大主持团队、小主持置顶、吹哨测试。

当前基线：行为 1059 + 静态 214 全过。

### 下一步

1. 删除治理页中已无 WXML 引用的 HQ 平台 JS 方法。
2. 删除对应 `adminService` 调用（服务本身保留）。
3. 删除 228 处 `!important` 与历史样式。
4. 继续抽离大主持/小主持仍活跃的区块。

---

## 10. 执行第三步：清理 JS 与死数据（2026-11-14）

已删除治理页中不再有 WXML 引用的历史方法：

- 全平台总览 / 平台下钻：`loadPlatformOverview`、`exitHqDrill`
- 校区管理：`loadAdminSchools`、`toggleCreateSchoolModal`、`openEditSchoolModal`、`closeSchoolModal`、`inputSchoolField`、`submitSchoolForm`、`handleToggleSchoolStatus`
- 审计日志：`loadHqAdminLogs`、`openAuditLogsFromHome`
- 全平台封禁：`loadGlobalBanRequests`、`_normalizeBanRequests`、`handleApproveBan`、`handleRejectBan`、`openBanRequestsFromHome`
- 旧平台入口：`openSpamSamplesFromHome`、`openSchoolManageFromHome`、`handleTodoCategoryTap`
- 旧平台团队子段：`adminTeamPlatformTabs`、`teamSubTab`、`switchTeamSubTab`
- 旧校区弹窗绑定：`schoolModal`、`handleSchoolInput`、治理页 `admin-school-sheet` 注册与引用
- 已无 UI 的 `tab === 3` HQ 平台加载分支

结果：

```
WXML 1519 → 1095 行（累计 -424）
admin-governance.js 711 → 661 行
governance-hq.js 约 546 → 215 行
```

服务层保留：

- `listSchoolsAdmin`、`createSchool` 等仍供校区管理中心使用
- `listLogs` 仍供全局审计使用
- `listGlobalBanRequests` 仍供工作台使用

只删除治理页调用，不删除 `adminService` 能力。

当前基线：行为 1059 + 静态 214 全过。

下一步：历史 WXSS 清理（`!important`、重复选择器、死样式），最后再做一次真机回归。

---

## 11. 执行第四步：历史样式清理（第一阶段）

按“最后清样式”的顺序完成第一轮安全清理：

- 扫描管理端所有 WXML 与组件，删除治理页中已无任何引用的 CSS 规则。
- 删除 146 条死选择器。
- 删除与 `admin-school-picker-sheet` 组件重复的页面内院校抽屉样式。

结果：

```
WXSS 4704 → 3866 行
!important 228 → 214
```

保留：

- 仍在使用的 `.btn-*` 历史覆盖（大主持/小主持共用）
- 弹窗、列表、申诉、团队等活跃样式
- 34 组重复选择器暂不强行合并，避免破坏级联顺序

### 仍待处理

- 214 处 `!important` 需要在逐页视觉回归时按实际覆盖关系清理。
- 37 组重复选择器需要合并，而不是简单删除。
- 其他管理页的死样式可在后续按同一扫描方式处理。

当前基线：行为 1059 + 静态 214 全过。

---

## 12. 执行第五步：安全合并重复声明（2026-11-14）

在不动视觉结果的前提下，只处理“同一选择器、后规则完整覆盖前规则”的重复声明：

- 删除 `.sheet-btn-cancel` 第一份完全被后续规则覆盖的声明。
- 删除 `.btn-action-edit` / `.btn-action-online` 中被后续 token 声明覆盖的旧颜色。
- 删除 `.sheet-title` / `.assessment-title` 中被后续同选择器覆盖的重复字号/字重/颜色。

结果：

```
!important 214 → 201
WXSS 3866 → 3830 行
```

没有调整任何选择器的最终计算值，也没有改动其他选择器的级联顺序。

当前基线：行为 1059 + 静态 215 全过。

### 剩余

201 处 `!important` 多数是跨文件/跨组件的真实覆盖，必须配合真机截图逐批确认，不能继续盲删。
