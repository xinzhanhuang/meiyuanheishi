# 总部 / 大主持 / 小主持 样式复用盘点（2026-11-14）

## 1. 已统一复用

| 能力 | 复用方式 | 角色 |
|---|---|---|
| 页面外壳 | `admin-page-shell` | HQ / 大主持 / 小主持 |
| 卡片 | `admin-card` | HQ / 大主持 / 小主持 |
| 加载 | `admin-loading` + loading2.gif | HQ / 大主持 / 小主持 |
| 空状态 | `admin-empty-state` | HQ / 大主持 / 小主持 |
| 搜索 | `admin-search-bar` | HQ / 大主持 |
| Tab | `admin-sub-tabs` | HQ / 大主持 |
| 原因弹窗 | `admin-reason-sheet` | HQ / 大主持 / 小主持 |
| 公告弹窗 | `admin-announcement-sheet` | HQ |
| 校区弹窗 | `admin-school-sheet` | HQ |
| 考核卡片 | `admin-host-assessment` | 大主持 / 小主持 |
| 院校选择 | `admin-school-picker-sheet` | HQ |
| 置顶 | 院校首页置顶区 | HQ / 大主持 / 小主持 |
| 表单字段 | `admin-form-*` 公共类 | 公告 / 校区弹窗 |

## 2. 本轮删除的重复

- 删除小主持治理页 Tab 10 置顶（与院校首页重复）。
- 删除 `components/admin-pin-panel/`（已无引用）。
- 小主持考核迁到院校首页，统一使用 `admin-host-assessment`。
- 公告弹窗、校区弹窗的字段样式收敛到 `common.wxss` 的 `.admin-form-*`。

## 3. 角色页面矩阵

| 模块 | 总部 | 大主持 | 小主持 |
|---|---|---|---|
| 工作台 | ✅ | — | — |
| 院校首页 | ✅ | ✅ | ✅ |
| 我的考核 | — | ✅ | ✅ |
| 院校治理 | ✅ | ✅ | ✅（吹哨/成长） |
| 院校运营 | ✅ | 暂关闭 | 暂关闭 |
| 校园公告管理 | ✅ | 暂关闭 | 暂关闭 |
| 置顶管理 | 院校首页 | 院校首页 | 院校首页 |
| 校区管理 | ✅ | — | — |
| 全局审计 | ✅ | — | — |
| AI 自运营 | ✅ | — | — |

## 4. 仍存在的重复样式

1. 各页面按钮类（`.sc-btn`、`.op-action`、`.sh-pin-btn`、`.wb-retry`）尺寸相同但类名不同。
2. 治理页仍有大量历史 `!important` 与重复选择器。
3. 院校首页置顶区与治理页旧置顶样式还存在历史残留（旧 UI 已删，CSS 待清）。
4. 公告/校区弹窗的布局容器仍各自定义，字段已经共享。

## 5. 下一步建议

- 统一管理端按钮为 `.ui-btn-*` 或新的 `.admin-btn-*`，删除页面重复尺寸。
- 清理院校首页置顶区与旧治理置顶的重复 CSS。
- 继续清理治理页 `!important` 与重复选择器。

当前基线：行为 1059 + 静态 222 全过。
