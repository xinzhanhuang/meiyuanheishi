# 2.0 规范外 / 已下线功能台账（RETIRED FEATURES）

> 目的：把「产品已下线，但代码与数据还在」的功能集中登记，避免两种事故：
> 1) 维护者把仍在使用的功能误当旧功能删掉（例如首页「马住」）；
> 2) 已下线的功能长期留在主链路里，被继续复制、继续修 bug。
>
> 更新日期：2026-11-12

---

## 1. 周边（tianmeizhoubian）

### 状态

| 维度 | 状态 |
|---|---|
| 产品入口 | **已下线**：`app.json` 无周边页面，前端无创建/浏览入口 |
| 数据写入 | **已关闭**：`publishPost` 对 `postType === 'zhoubian'` 直接返回 `FEATURE_NOT_AVAILABLE`（2026-11-12） |
| 历史数据 | **保留只读**：`tianmeizhoubian` 集合与历史内容未删除 |
| 历史内容可见性 | 仍可能出现在「我的发布 / 我的收藏」等列表（只读展示） |

### 仍残留的代码（未清理，按风险排序）

| 位置 | 内容 | 建议 |
|---|---|---|
| `cloudfunctions/dianzan`（14 处） | 周边点赞 / 收藏 / 周边评论点赞分支 | 待确认无旧客户端调用后再删 |
| `cloudfunctions/publishPost`（11 处） | 已加下线闸门，后续分支变为不可达 | 可在下一轮直接删除不可达分支 |
| `cloudfunctions/getPublicContent`（6 处） | `around` scope、周边详情投影 | 先保留读兼容，客户端已无调用 |
| `cloudfunctions/adminAction`、`ordernotice`、`delete`、`look`、`jubao`、`getComments`、`fbpl` | 周边治理/通知/删除分支 | 同上 |
| `miniprogram/pages/plate3` | 「我的发布」里的周边标签展示 | 保留（历史数据展示） |
| `miniprogram/utils/util.js`、`post-service.js`、`post-feed-interaction.js` | `zhoubian` / `zhoubiantype` 归一化与集合切换 | 保留读兼容 |

### 清理前置条件

1. 确认线上已无旧版本小程序在调用 `getPublicContent(scope='around')` 或 `collection='tianmeizhoubian'`；
2. 导出 `tianmeizhoubian` 集合备份（**删除数据必须单独授权**）；
3. 按「前端只读 → 云函数分支 → 数据归档」三步走，每步单独提交、单独回归。

---

## 2. 首页「马住」（保留，非下线项）

- **产品确认保留**（2026-11-12）：马住 = 追更提醒，帖子被评论时通知马住者。
- 与「收藏」是两个独立能力，数据与展示都不合并。
- 已在 `PROJECT.md` 12.1 补充定义，并在 `pages/index/index.wxml` 加注释，防止误删。
