# 全项目按钮样式审计与统一规范（2026-11）

> 审计范围：`miniprogram/` 全项目；重点为 `package-admin` 与管理端弹窗组件。
> 本文件是审计报告与待批准的统一方案，不替代 `docs/UI_STYLE_GUIDE.md`。
> 现状遵循“效果不变”原则：除已确认的原因弹窗提交按钮居中修复外，本轮未批量改按钮。

---

## 1. 审计结论

### 1.1 数量

| 项 | 数量 |
|---|---|
| 全项目 `<button>` | 113 个 |
| 涉及 WXML 文件 | 54 个 |
| 管理端 `<button>` | 53 个 |
| 管理端按钮 class 组合 | 38 种 |
| 含 `btn` / `button` 的 WXSS 选择器 | 289 条 |

### 1.2 主要问题

1. **尺寸体系不统一**
   - 全项目按钮高度出现 34 种写法。
   - 字号出现 19 种写法。
   - 圆角出现 33 种写法。
   - 左右 padding 出现 42 种写法。
   - line-height 出现 29 种写法。
2. **三套规范并存**
   - 全局 `ui-btn`：56 / 72 / 88。
   - UI 规范管理端：卡片内 56、卡片底部 64。
   - 实际实现：44 / 48 / 52 / 56 / 64 / 76 / 80 / 84。
3. **文字不居中的根因重复出现**
   - 依赖 `line-height = height` 居中，遇到微信原生 `button` 默认 padding 即偏移。
   - 部分按钮没有 `display:flex + align-items:center + justify-content:center`。
   - 全局 `.ui-btn-sm/md/lg` 只有高度、字号、padding，没有统一居中与 `line-height:1`。
4. **同类按钮圆角不一致**
   - 全局 16 / 12 / 8；管理端 18 / 16 / 12 / 10 / 8；部分仍是 999 胶囊。
   - 管理页用 `!important` 覆盖公共圆角，后续难维护。
5. **边距来源不统一**
   - 有的按钮自己写 `margin-left`，有的靠父容器 `gap`，有的靠 `margin: 0 auto`。
   - 底部弹窗按钮有 76 / 80 / 84 三种高度。
6. **原生 button 与 view 混用**
   - 部分高频操作改为 `view` 后才稳定居中。
   - `open-type="share"` 等必须保留原生 button，其余应统一基类。

### 1.3 典型页面

| 位置 | 现状 | 问题 |
|---|---|---|
| `styles/common.wxss` `.ui-btn-sm/md/lg` | 56/72/88 | 缺少统一 flex 居中与 `line-height:1` |
| `admin-reason-sheet` 提交/取消 | 84/28 | 原 `line-height:84rpx` 导致文字偏移，已改为 flex 居中 |
| `admin-announcement-sheet` 底部 | 76/26 | 与标准弹窗 80 不一致 |
| `admin-ban-review-sheet` | 52/22 | 独立尺寸，未进入 token |
| `admin-pin-panel` | 52/22 | 与封禁卡片各写一套 |
| `admin-school-home` 标题旁 | 44/20 | 用户已确认的紧凑尺寸，应正式定义为 XS |
| `admin-operation` 申请卡 | 48/20 | 与 44/20 混用 |
| `admin-governance` | 56/64 + 10 圆角覆盖 | `!important` 覆盖公共样式，缺少统一基类 |

---

## 2. 统一规范（建议批准后执行）

### 2.1 所有按钮的共同约束

```css
display: inline-flex;
align-items: center;
justify-content: center;
height: <token>;
padding: 0 <horizontal>;
margin: 0;
box-sizing: border-box;
line-height: 1;
font-weight: 500;
white-space: nowrap;
border: none;
border-radius: <token>;
```

```css
button::after { border: none; }
```

要求：

- 不再用 `line-height = height` 居中。
- 按钮自身不写外边距，统一由父容器 `gap` / padding 控制。
- 文案 2~4 个汉字优先；超长必须 `text-overflow` 或换行，不允许挤压图标。
- 同一操作区最多 1 个主按钮；危险操作放最右。
- 原生 button 仅用于 `open-type`、`form-type` 等平台能力；普通点击优先统一基类。

### 2.2 五档尺寸

| 档位 | 高度 | 字号 | 圆角 | 左右 padding | 典型位置 |
|---|---:|---:|---:|---:|---|
| XS | 44rpx | 20rpx | 8rpx | 14~16rpx | 标题右侧、卡片内极紧凑操作、历史弹窗内 |
| S | 56rpx | 24rpx | 12rpx | 20rpx | 卡片内操作、列表行内操作 |
| M | 64rpx | 26rpx | 12rpx | 24rpx | 卡片底部主操作、空状态重试 |
| L | 80rpx | 28rpx | 16rpx | 28~32rpx | 弹窗 / 抽屉底部按钮 |
| XL | 88rpx | 32rpx | 16rpx | 36rpx | 页面底部全宽主操作 |

说明：

- XS 只用于管理端高密度区域，不作为页面主操作。
- 弹窗底部统一 L，不再出现 76 / 80 / 84 三套。
- 页面底部统一 XL；卡片底部统一 M；卡片内统一 S。
- 筛选 chip、Tab 不是按钮，继续走各自的 chip/tab 规范，不套用本表。

### 2.3 位置与边距

| 位置 | 对齐 | 外边距 / 间距 | 其他 |
|---|---|---|---|
| 页面底部操作栏 | 全宽或右侧主操作 | 左右 24rpx，底部 `env(safe-area-inset-bottom)` | 取消左、主操作右 |
| 弹窗 / 抽屉底部 | 取消左、主操作右 | 左右 24~32rpx，组内 16rpx | 按钮 `flex:1`，等高 |
| 卡片底部 | 右对齐 | 与正文间距 12~16rpx，组内 12rpx | 不使用整行 CTA |
| 卡片内行内操作 | 右对齐 | 组内 12rpx，按钮自身 margin 0 | 操作区 `flex-shrink:0` |
| 标题右侧（XS） | 与标题垂直居中 | 与标题 gap 12rpx | 仅 1~2 个次要按钮 |
| 空状态重试 | 水平居中 | 上下 24rpx | M 档 |
| 文字危险操作 | 右对齐 | 与主操作 gap 12rpx | 透明底、红字、S 或 XS |

### 2.4 颜色

- 全局继续使用 `--ui-primary / --ui-danger / --ui-success`。
- 管理端继续使用 `--admin-accent / --admin-danger / --admin-success`，不混用全局 `--ui-danger`。
- 主操作蓝底白字；次操作浅灰底深字；危险操作红字或红底白字，按是否主操作决定。

---

## 3. 建议实施顺序

### P0：公共基类（低风险）

1. 在 `common.wxss` 增加统一 `.ui-btn` 基类与 `button::after` 重置。
2. 修复 `.ui-btn-sm/md/lg` 的居中、`line-height`、`box-sizing`。
3. 将 `.ui-sheet-btn-*` 收敛到 L 档 80rpx。
4. 保持现有页面类名不变，只让公共类表现一致。

### P1：管理端组件

- `admin-reason-sheet`：L 档 80rpx（已先修居中）。
- `admin-announcement-sheet`：76 → L 档 80rpx。
- `admin-ban-review-sheet`：52/22 → XS 44/20 或 S 56/24，按信息密度二选一。
- `admin-pin-panel`：与封禁卡片统一。
- `admin-assessment-rules`、`admin-sample-sheet`：统一弹窗底部。

### P2：管理端页面

- `admin-governance`：移除 `button { border-radius:10rpx !important }` 这类页面级全局覆盖，改由 `admin-btn-*` 类控制。
- `admin-school-home`：标题旁两个按钮正式定义为 XS 44/20。
- `admin-operation`：申请卡操作 48/20 → XS 44/20；认证卡 → S/M。
- `admin-workbench`、`admin-schools`、`admin-audit`：重试/创建按钮 → M 64/26。

### P3：用户端页面

- 只在后续触碰对应页面时收敛，不做全站批量替换。
- `post-item` 卡片内按钮继续保持首页基准，不纳入管理端尺寸。

---

## 4. 风险

- 按钮高度变化会影响卡片高度、底部栏高度与首屏排版，需要逐页截图核对。
- 原生 `<button>` 改 `<view>` 会改变语义与键盘/无障碍行为，仅在确认无 `open-type` 时使用。
- 管理端 `!important` 清理可能暴露历史样式冲突，必须逐页回归。
- 用户端按钮不在本轮范围，避免影响首页、发帖、派单、评论。

---

## 5. 待确认

请确认是否按以下范围进入实施：

1. 先做 P0 + P1（公共基类 + 管理端弹窗），不碰用户端。
2. 管理端卡片按钮统一为 S 56/24，还是保留当前更紧凑的 XS 44/20。
3. 弹窗底部是否统一为 L 80rpx（推荐），还是保留 84rpx。

确认后再批量修改，并补充 `tests/button-style-audit.static.js` 与视觉回归。

---

## 6. 执行记录（2026-11-14）

已确认并执行 **P0 + P1**，决策如下：

- 卡片内按钮统一为 **S 档 56rpx / 24rpx / 12rpx**。
- 卡片底部主操作统一为 **M 档 64rpx / 26rpx / 12rpx**。
- 弹窗 / 抽屉底部统一为 **L 档 80rpx / 28rpx / 16rpx**，不再使用 76 / 84。
- 标题旁高密度操作保留 **XS 档 44rpx / 20rpx / 8rpx**。
- 页面底部主操作 **XL 档 88rpx / 32rpx / 16rpx**。

已改动：

- `miniprogram/styles/tokens.wxss`：新增 `--ui-btn-height-xs / card`。
- `miniprogram/styles/common.wxss`：统一 `.ui-btn-xs/sm/md/lg`，补齐 flex 居中、`line-height:1`、`box-sizing`；`.ui-sheet-btn-*` 统一 80rpx，底部栏 16rpx 间距与安全区。
- `admin-reason-sheet`：按钮 80rpx，flex 居中，组内 16rpx。
- `admin-announcement-sheet`：按钮 80rpx / 28rpx。
- `admin-ban-review-sheet`：按钮 56rpx / 24rpx / 12rpx。
- `admin-governance` 的样本库底部与置顶取消按钮：统一到 L / S 档。

规范已写入 `docs/UI_STYLE_GUIDE.md` 第 6 节，后续开发以该节为准。

后续范围：

- P2：管理端页面级按钮——已完成，见第 7 节。
- P3：用户端页面——经产品确认，现有按钮视觉已满足要求，**本轮不调整**。

## 7. P2 执行记录（2026-11-14）

已完成管理端页面级按钮收敛：

- 院校首页标题旁：XS 44/20/8（使用 `--ui-btn-height-xs`）。
- 院校运营：
  - 主持人申请卡「备选 / 驳回」：XS 44/20/8。
  - 任命、撤职、学籍认证按钮：S 56/24/12，统一 flex 居中。
- 工作台：
  - 重试：M 64/26/12。
  - 加载更多院校：S 56/24/12，去掉 999 胶囊。
- 校区管理中心：
  - 新建校区、编辑、暂停/恢复：S 56/24/12，统一 flex 居中。
- 全局审计：
  - 重试：M 64/26/12。
- 按钮统一静态测试新增 P2 检查。

未纳入 P2：用户端首页、发帖、派单、评论。
经产品确认，用户端现有按钮视觉已满足要求，P3 不再执行，避免影响成熟页面。


## 8. 范围关闭（2026-11-14）

本轮按钮统一范围正式关闭：

- P0：公共按钮基类与弹窗按钮——已完成。
- P1：管理端弹窗组件——已完成。
- P2：管理端页面级按钮——已完成。
- P3：用户端页面——产品确认不调整。

后续新增页面/组件仍必须遵循 `docs/UI_STYLE_GUIDE.md` 第 6 节；
历史用户端页面保持现状，不做批量替换。
