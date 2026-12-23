# 集美Hi市 2.0 · UI 样式规范（唯一参考文档）

> 本文件是项目 UI 样式的唯一事实来源。
> **任何样式相关修改前，必须先读本文件；修改后必须自查“样式检查清单”。**
> 如果现有实现与本文件冲突，以本文件为准，并在本次改动中修正或记录例外。

---

## 0. 强制规则

1. **优先使用设计 token**，禁止在业务页面新增颜色/圆角/字号魔法值。
2. 新页面/新组件必须复用 `miniprogram/styles/tokens.wxss` 与 `common.wxss`。
3. 现有页面允许保留历史写法，但**修改该区域时顺手收敛到 token**，不做无关全局替换。
4. 新增 token 前先确认语义，命名遵循 `--ui-*`；管理端专用 token 使用 `--admin-*`。
5. 同一语义只允许一套值：品牌色不要再写 `#384f8f` 的近似色；危险色不要混用 `#dd4f4f` / `#ef4444`（管理端例外见下文）。

---

## 1. Token 文件与主题注入

| 文件 | 作用 |
|---|---|
| `miniprogram/styles/tokens.wxss` | 全局设计 token（颜色、间距、字号、圆角、层级、动效） |
| `miniprogram/styles/common.wxss` | 公共组件类：按钮、输入、弹窗、抽屉、空状态等 |
| `miniprogram/utils/theme.js` | 页面主题变量注入、`applyThemeToPage` |
| `miniprogram/package-admin/pages/admin-governance/admin-governance.wxss` | 管理端专用语义 token（`--admin-*`） |

规则：

- 页面根节点通过 `page-meta` / `applyThemeToPage` 获得变量。
- 深色模式已下线，**不要再新增 dark.wxss 或 `theme-dark` 分支**。
- 自定义组件需 `styleIsolation: 'apply-shared'` 才能继承页面变量（已有规范）。

---

## 2. 色彩

### 2.1 品牌与状态（全局）

| 语义 | Token | 值 | 用途 |
|---|---|---|---|
| 品牌主色 | `--ui-primary` | `#384f8f` | 主按钮、选中态、链接 |
| 主色按下 | `--ui-primary-hover` | `#2e4178` | 按压态 |
| 主色浅底 | `--ui-primary-light` | `#eef2fa` | 轻高亮、标签底 |
| 次品牌/强调 | `--ui-accent` | `#5566A3` | 次级强调 |
| 成功 | `--ui-success` | `#1bb364` | 已通过、已接单 |
| 成功浅底 | `--ui-success-light` | `#edf9f2` | 清新浅绿卡片/轻高亮底 |
| 成功浅边框 | `--ui-success-border` | `#b7e8cc` | 浅绿卡片/标签边框 |
| 警告 | `--ui-warning` | `#fa8c16` | 待处理、待接单 |
| 危险 | `--ui-danger` | `#dd4f4f` | 删除、违规、驳回 |
| 危险浅底 | `--ui-danger-light` | `#fff2f0` | 危险轻提示底 |

### 2.2 背景与表面

| 语义 | Token | 值 |
|---|---|---|
| 页面底色 | `--ui-bg-page` | `#EDEDED` |
| 柔和页面底 | `--ui-bg-page-soft` | `#F6F7FB` |
| 卡片白底 | `--ui-bg-card` | `#FFFFFF` |
| 输入框底 | `--ui-bg-input` | `#F5F6FA` |
| 输入/次级按压 | `--ui-bg-input-hover` | `#EAEAEA` |
| 模态遮罩 | `--ui-mask` | `rgba(0,0,0,0.6)` |
| 抽屉遮罩 | `--ui-mask-light` | `rgba(0,0,0,0.35)` |

### 2.3 文本与边框

| 语义 | Token | 值 |
|---|---|---|
| 标题 | `--ui-text-title` | `#222222` |
| 正文 | `--ui-text-main` | `#333333` |
| 次级 | `--ui-text-secondary` | `#777777` |
| 弱文本/时间 | `--ui-text-muted` | `#999999` |
| 占位符 | `--ui-text-placeholder` | `#BBBBBB` |
| 反白 | `--ui-text-inverse` | `#FFFFFF` |
| 分割线 | `--ui-border` | `#EEEEEE` |
| 深分割线 | `--ui-border-dark` | `#DDDDDD` |

### 2.4 管理端功能色（例外，允许单独使用）

管理端为了信息密度与状态区分，使用 Slate + Tailwind 语义色，定义在 `.governance-page`：

| Token | 值 | 用途 |
|---|---|---|
| `--admin-text` | `#0f172a` | 管理端主标题 |
| `--admin-muted` | `#94a3b8` | 辅助文本 |
| `--admin-surface` | `#ffffff` | 卡片 |
| `--admin-soft` | `#f8fafc` | 次级区块 |
| `--admin-border` | `#f1f5f9` | 分割线 |
| `--admin-danger` | `#ef4444` | 危险 |
| `--admin-warn` | `#f59e0b` | 待处理 |
| `--admin-success` | `#059669` | 完成 |
| `--admin-accent` | `#2563eb` | 信息/链接 |

**管理端内部统一使用 `--admin-*`，不要混入全局 `--ui-danger`。** 管理端之外禁止使用 `--admin-*`。

---

## 3. 间距

### 3.1 间距刻度（8rpx 基准）

| Token | 值 | 典型用途 |
|---|---|---|
| `--ui-space-xs` | `8rpx` | 图标与文字、徽标内边距 |
| `--ui-space-sm` | `16rpx` | 行间距、紧凑元素 |
| `--ui-space-md` | `24rpx` | 卡片内 padding、列表间距 |
| `--ui-space-lg` | `32rpx` | 区块之间、页面左右边距 |
| `--ui-space-xl` | `48rpx` | 页面头尾大留白 |

### 3.2 实际布局约定

| 场景 | 规范值 |
|---|---|
| 普通页面左右边距 | `24rpx ~ 32rpx`（信息流页面常用 `24rpx`） |
| 管理端列表左右边距 | `20rpx`（`--admin-gap`） |
| 卡片内边距 | `20rpx ~ 24rpx` |
| 卡片之间 | `16rpx ~ 20rpx` |
| 列表项之间 | `12rpx ~ 16rpx` |
| 表单行间距 | `20rpx ~ 24rpx` |
| 底部操作区 | `24rpx` 左右 + `env(safe-area-inset-bottom)` |
| 弹窗/抽屉内容 | `32rpx` 左右，标题上 `32rpx` |
| 按钮组间距 | `16rpx ~ 20rpx` |

**禁止**：用 `13rpx`、`27rpx`、`35rpx` 这类非刻度值做常规间距；仅在图标微调、1rpx 描边等特殊场景允许。

---

## 4. 字号与字重

| Token | 值 | 用途 |
|---|---|---|
| `--ui-font-xs` | `20rpx` | 角标、极小标签 |
| `--ui-font-sm` | `24rpx` | 次级信息、时间、按钮小字 |
| `--ui-font-base` | `28rpx` | 正文默认 |
| `--ui-font-md` | `32rpx` | 输入框、弹窗按钮、中标题 |
| `--ui-font-lg` | `36rpx` | 页面/弹窗大标题 |

约定：

- 正文行高 `1.4 ~ 1.6`；长文本卡片用 `1.5`。
- 字重：正文 `400`，标签/按钮 `500`，标题/强调 `600 ~ 700`。
- 长文本必须截断：单行 `overflow:hidden; text-overflow:ellipsis; white-space:nowrap;`，多行用 `-webkit-line-clamp`。
- 文本容器必须允许收缩：`min-width: 0`，否则 flex 子项无法省略。
- 行内标签 + 数字角标：文字容器 `flex:1; min-width:0`，角标 `flex-shrink:0`；**禁止让数字挤压文字导致换行/变形**。

---

## 5. 圆角

| Token | 值 | 用途 |
|---|---|---|
| `--ui-radius-sm` | `8rpx` | 小标签、徽标 |
| `--ui-radius-md` | `16rpx` | 输入框、按钮、小卡片 |
| `--ui-radius-lg` | `24rpx` | 大卡片、居中弹窗 |
| `--ui-radius-xl` | `32rpx` | 底部抽屉顶部 |
| `--ui-radius-pill` | `999rpx` | 胶囊按钮、筛选 chip |
| `--ui-radius-circle` | `50%` | 头像、圆形图标 |

管理端：卡片 `18rpx`，小元素 `16rpx`；底部抽屉顶部 `28rpx`（举报原因弹窗）。

按钮圆角统一走 `--ui-btn-radius-*`：大按钮 `16rpx`，小按钮 `12rpx`，微型 `8rpx`。

---

## 6. 按钮

| 类型 | 类名 | 规范 |
|---|---|---|
| 主要 | `.ui-btn-primary` | 品牌蓝底、白字 |
| 次要 | `.ui-btn-secondary` | 浅灰底、主文本 |
| 描边 | `.ui-btn-outline` | 白底、品牌蓝描边 |
| 危险 | `.ui-btn-danger` | 危险红底、白字 |
| 胶囊 | `.ui-btn-pill` | `999rpx` 圆角 |

### 6.1 统一尺寸（2026-11 审计定稿）

| 档位 | 类名 | 高度 | 字号 | 圆角 | 左右 padding | 用途 |
|---|---|---:|---:|---:|---:|---|
| XS | `.ui-btn-xs` | `44rpx` | `20rpx` | `8rpx` | `14rpx` | 标题旁、卡片内极紧凑操作 |
| S | `.ui-btn-sm` | `56rpx` | `24rpx` | `12rpx` | `20rpx` | 卡片内常规操作 |
| M | `.ui-btn-md` | `64rpx` | `26rpx` | `12rpx` | `24rpx` | 卡片底部主操作、重试 |
| L | `.ui-sheet-btn-*` | `80rpx` | `28rpx` | `16rpx` | `0`（`flex:1`） | 弹窗 / 抽屉底部 |
| XL | `.ui-btn-lg` | `88rpx` | `32rpx` | `16rpx` | `36rpx` | 页面底部全宽主操作 |

Token：

```css
--ui-btn-height-xs: 44rpx;
--ui-btn-height-sm: 56rpx;
--ui-btn-height-card: 64rpx;
--ui-btn-height-md: 80rpx;
--ui-btn-height-lg: 88rpx;
```

### 6.2 居中与盒模型（强制）

所有非图标按钮必须同时具备：

```css
display: inline-flex;
align-items: center;
justify-content: center;
box-sizing: border-box;
margin: 0;
padding: 0 <horizontal>;
line-height: 1;
white-space: nowrap;
```

```css
button::after { border: none; }
```

禁止再用 `line-height = height` 作为垂直居中方案。原生 `<button>` 只用于 `open-type` / `form-type` 等平台能力；普通点击优先使用 `.ui-btn-*` 基类。

### 6.3 位置与边距

| 位置 | 对齐 / 间距 | 规则 |
|---|---|---|
| 页面底部操作栏 | 全宽或右对齐；左右 `24rpx`；底部 `env(safe-area-inset-bottom)` | 取消左、主操作右 |
| 弹窗 / 抽屉底部 | `flex:1` 等高；组内 `16rpx`；左右 `24~32rpx` | 统一 L 档 `80rpx` |
| 卡片底部 | 右对齐；组内 `12rpx`；距正文 `12~16rpx` | 统一 M 档 `64rpx`，不做整行 CTA |
| 卡片内行内操作 | 右对齐；组内 `12rpx` | 统一 S 档 `56rpx`，操作区 `flex-shrink:0` |
| 标题右侧 | 与标题垂直居中；gap `12rpx` | 只用 XS 档 `44rpx`，最多 1~2 个 |
| 空状态重试 | 水平居中 | M 档 `64rpx` |
| 危险文字操作 | 主操作右侧；组内 `12rpx` | 透明底红字，S 或 XS |

规则：

- 按钮自身 `margin: 0`，间距由父容器 `gap` 或操作栏 padding 控制。
- 同一卡片最多 1 个主按钮；次要操作使用 secondary / 文字链。
- 行内危险操作与主操作并排时，主操作在左，危险操作在右（如“采纳下架 / 驳回建议”）。
- 禁用态：`opacity: 0.5; pointer-events: none;`。
- 按钮默认 `::after { border: none; }`，避免微信默认边框。

---

## 7. 卡片、列表与工具栏

### 7.1 卡片

```css
background: var(--ui-bg-card);
border-radius: var(--ui-radius-md);
padding: var(--ui-space-md);
```

- 管理端卡片：`background: var(--admin-surface); border-radius: var(--admin-radius); padding: 20rpx;`
- 阴影只用于强调卡片，避免全站阴影：`0 2rpx 8rpx rgba(15,23,42,0.06)`。
- 卡片之间的间距统一 `16rpx ~ 20rpx`，不要用 margin 叠加造成双倍间距。

### 7.2 列表工具栏

结构固定：

```
[ 🔍 搜索框 ]  [ 全部 | 普通帖 | 派单 ]
```

- 搜索框高度 `64rpx ~ 72rpx`，圆角 `999rpx` 或 `16rpx`，浅灰底。
- 筛选 chip 高度 `48rpx ~ 56rpx`，圆角 `999rpx`，选中态白底+主色或深色文字。
- 搜索与筛选必须同一行或紧邻，不要上下分散。

### 7.3 信息卡片标准结构

```
┌ 头部：头像/图标 + 名称 + 时间 + 状态胶囊
│ 正文：最多 3 行，超出省略
│ 配图：3 列缩略图，间距 10rpx
│ 理由条：浅色底 + 标签 + 内容
└ 底部：左侧文字链（详情），右侧操作按钮
```

内容治理、举报、吹哨等管理卡片均遵循此结构，避免同一页面出现多套卡片。

---

## 8. 输入框与表单

| 项 | 规范 |
|---|---|
| 高度 | `72rpx`（单行） |
| 背景 | `--ui-bg-input` |
| 圆角 | `--ui-radius-md` |
| 内边距 | `0 20rpx` |
| 字号 | `--ui-font-base` |
| 占位符 | `--ui-text-placeholder` |
| 聚焦 | 边框主色或轻描边，不做强阴影 |

- 多行输入 `textarea` 最小高度 `160rpx`，行高 `1.5`。
- 表单标签与输入间距 `12rpx ~ 16rpx`。
- 错误提示统一红色小字 `24rpx`，紧贴字段下方。

---

## 9. 标签、徽标与红点

| 类型 | 高度 | 字号 | 圆角 |
|---|---|---|---|
| 状态胶囊 | `40rpx ~ 48rpx` | `20rpx ~ 24rpx` | `999rpx` |
| 小标签 Tag | `32rpx ~ 40rpx` | `20rpx` | `8rpx` |
| 数字角标 | `28rpx ~ 32rpx` | `18rpx ~ 20rpx` | `999rpx` |
| 红点 | `12rpx ~ 16rpx` | — | `50%` |

- 数字角标背景：危险红 `#ef4444`（管理端）或 `--ui-danger`（全局），白字。
- 角标放在右上角时使用绝对定位，**不要挤占文字宽度**。
- 红点仅表示“有待处理”，不要与数量角标重复出现。

---

## 10. 弹窗、抽屉与遮罩（2026-12 对齐朵朵分层规范）

| 类型 | 规范 |
|---|---|
| 标准居中弹窗 | 宽 `640rpx`（`--ui-dialog-width`，`max-width: 400px`），圆角 `24rpx`（`--ui-radius-lg`），垂直中心居于屏幕 `50%`（`--ui-dialog-center-top: 50%`），内容自适应且上限 `78vh`（`--ui-dialog-max-height`），标题 `34rpx` 粗体纯黑，正文 `30rpx` 浅灰；底部为 1:1 微信原生通栏十字分割线白底按钮（高 `112rpx`，字号 `34rpx`，左纯黑取消、右 `#576B95` / 危险红确认） |
| 底部操作菜单（ActionSheet） | 全宽，顶部圆角 `32rpx`（`--ui-radius-xl`），**严格随选项数自适应高度**，单项高 `96rpx`，底部「取消」上方 `16rpx` 浅灰分隔条 + 安全区，上滑动效 `200ms`（`--ui-sheet-fast-duration`） |
| 底部业务半屏抽屉 | 全宽，顶部圆角 `32rpx`（管理端 `28rpx`），三段式控高骨架：固定头部 + 中间滚动区（上限 `62vh`，`--ui-sheet-body-max-height`）+ 固定底部操作栏，整体上限 `80vh`（`--ui-sheet-max-height`），上滑动效 `280ms`（`--ui-popup-duration`） |
| 遮罩 | 全局 `rgba(0,0,0,0.6)`；管理端 `rgba(15,23,42,0.45)` |
| 层级 | 遮罩 `1000`，弹窗 `1001`，toast `2000`；管理端原因弹窗 `12000/12001` |
| 动效 | 居中弹窗 / 半屏抽屉 `280ms`，操作菜单 `200ms`，统一缓动 `cubic-bezier(0.22, 1, 0.36, 1)` |
| 安全区 | 底部 `env(safe-area-inset-bottom)` |

规则：

- 标准确认弹窗与简单操作菜单直接调用微信官方原生 `wx.showModal` / `wx.showActionSheet`（不全局代理），保证全屏遮罩与物理居中一致性；自定义富媒体/半屏抽屉显式调用 `custom-modal` 组件。
- 抽屉头部：标题 + 副标题 + 关闭按钮；标题 `32rpx`，副标题 `24rpx`。
- 底部按钮：取消在左、主操作在右，统一 L 档 `80rpx`，组内 `16rpx`，底部安全区。
- 决策类弹窗优先“标签选择”，不要弹自由输入框。
- 遮罩点击关闭；面板 `catchtap` 阻止冒泡。

---

## 11. 空状态与加载

- 统一使用 `templates/admin-empty-state` 或 `.empty-state` 结构：图标 + 标题 + 说明。
- 空状态图标 `96rpx ~ 120rpx`，标题 `28rpx`，说明 `24rpx`，颜色 `--ui-text-muted`。
- 加载态：居中 spinner 或 `loading2.gif`，高度 `36rpx`；不要用整屏白屏阻断。
- “无数据”与“筛选无结果”必须区分文案。

---

## 12. 动效

| 场景 | 时长 | 缓动 |
|---|---|---|
| 颜色/背景变化 | `150ms` | `ease` |
| 底部操作菜单（ActionSheet） | `200ms` | `cubic-bezier(0.22,1,0.36,1)` |
| 居中弹窗 / 半屏抽屉 | `280ms` | `cubic-bezier(0.22,1,0.36,1)` |
| 普通 hover/按压 | `200ms` | `ease` |
| 点赞/收藏弹性 | `300ms ~ 400ms` | 自定义 keyframes |

- 不使用超过 `500ms` 的常规过渡。
- 列表项不要做逐项延迟动画，避免滚动卡顿。
- 只用 `transform` / `opacity` 做动画，避免触发布局重排。

---

## 13. 页面布局与安全区

- 页面底部统一留 `60rpx ~ 80rpx`，防止被 tabBar 遮挡。
- 吸顶导航层级 `100`；管理端二级导航吸附在 `88rpx`（总部）或 `0`（主持人）。
- 固定底部栏必须加 `env(safe-area-inset-bottom)`。
- 横向滚动容器必须 `enable-flex` + `scroll-x`，且子项 `flex-shrink: 0`。
- 文本与按钮混排容器：`display:flex; align-items:center;`，文字 `min-width:0`。

---

## 14. 样式检查清单（每次改样式必过）

- [ ] 颜色是否使用 token？管理端是否使用 `--admin-*`？
- [ ] 间距是否落在 8rpx 刻度？卡片间距是否重复？
- [ ] 字号是否落在 20/24/28/32/36？
- [ ] 圆角是否使用 8/16/24/32/999 或管理端 18/16/28？
- [ ] 长文本是否截断？flex 子项是否 `min-width:0`？
- [ ] 数字角标/红点是否绝对定位或 `flex-shrink:0`，不挤压文字？
- [ ] 按钮是否只有 1 个主操作？危险操作是否在右？
- [ ] 弹窗遮罩层级、圆角、动效是否统一？
- [ ] 底部是否处理安全区？
- [ ] 是否新增了魔法值？如确需新增，是否已更新本文件？

---

## 15. 首页信息流卡片（列表/卡片基准）

首页 `post-item` 是当前最成熟的列表卡片，**后续所有信息流、列表、卡片、卡片内按钮优先以它为基准**。

- 组件文件：`miniprogram/components/post-item/post-item.wxml`
- 样式文件：`miniprogram/components/post-item/post-item.wxss` + `miniprogram/styles/posts.wxss`
- 适用：首页、板块、搜索、用户主页、管理端列表卡片的结构与按钮


### 7.5 管理端搜索统一规范

所有管理端搜索统一使用 `admin-search-bar` 组件，位置固定在 **Tab / 子段下方、区块标题与列表之前**。
禁止把搜索放在列表末尾、卡片内部或标题栏右侧。

| 项 | 规范 |
|---|---|
| 高度 | `72rpx` |
| 圆角 | `16rpx` |
| 背景 | `--admin-fill`（`#f1f5f9`） |
| 图标 | `26rpx`，左对齐 |
| 输入字号 | `26rpx` |
| 占位符 | `24rpx`，`--admin-muted` |
| 清除按钮 | `40rpx` 圆形，浅灰底 |
| 间距 | 上下 `16rpx`，左右随列表 `20rpx` |

功能约定：

- 内容治理、申诉：服务端搜索，`300ms` 防抖。
- 样本库、吹哨、普通举报、团队与公告：本地过滤，实时生效。
- 切换子段时自动清空搜索词，避免跨列表残留。
- 清除按钮恢复完整列表，并触发对应重新加载。
- 空状态必须区分“无数据”与“筛选无结果”。
- 卡片内按钮必须 `white-space: nowrap`，操作区 `flex-shrink: 0` 或允许换行；
  按钮文案控制在 2~4 个汉字，避免被相邻标题/徽标挤压变形。

### 7.4 管理端卡片与按钮（2026-11 统一）

| 项 | 规范 |
|---|---|
| 卡片圆角 | `18rpx`（`--admin-card-radius`） |
| 卡片内边距 | 数据卡 `20rpx`；面板卡 `24rpx` |
| 卡片间距 | `20rpx`（`--admin-card-gap`） |
| 卡片阴影 | `0 4rpx 14rpx rgba(15,23,42,0.04)` |
| 卡片描边 | `1rpx solid #eef2f6` |
| 卡片内小按钮 | 高 `56rpx`，字号 `24rpx`，圆角 `12rpx`（S 档） |
| 卡片底部主操作 | 高 `64rpx`，字号 `26rpx`，圆角 `12rpx`（M 档） |
| 标题旁按钮 | 高 `44rpx`，字号 `20rpx`，圆角 `8rpx`（XS 档） |
| 搜索框 | 高 `72rpx`，圆角 `16rpx`，底色 `#f1f5f9` |
| 筛选 chip | 字号 `24rpx`，圆角 `999rpx` |

管理端字号收口为：`18 / 20 / 22 / 24 / 26 / 28 / 30 / 32 / 36`，不再使用 `19 / 21 / 23 / 25 / 27 / 29` 等中间值。
管理端按钮统一：

| 类型 | 高度 | 字号 | 颜色 |
|---|---|---|---|
| 卡片内小按钮 | `56rpx` | `24rpx` | 次灰/浅色语义（S） |
| 卡片底部主操作 | `64rpx` | `26rpx` | 主蓝 / 危险红 / 成功绿（M） |
| 创建类按钮 | `56rpx` | `24rpx` | 主蓝渐变（S） |
| 文字危险操作 | `56rpx` | `24rpx` | 透明底 + 红字（S） |
| 标题旁按钮 | `44rpx` | `20rpx` | 仅次要操作（XS） |
| 弹窗底部 | `80rpx` | `28rpx` | 取消左 / 主操作右（L） |

主按钮统一使用管理端强调蓝 `--admin-accent`，不再使用黄色作为主操作。


### 15.1 卡片容器

| 项 | 值 |
|---|---|
| 背景 | `#FFFFFF` |
| 圆角 | `10rpx` |
| 宽度 | `96%` |
| 外边距 | 上/下约 `10rpx`，左 `15rpx`，右 `30rpx`（历史写法） |
| 阴影 | `0 4rpx 8rpx rgba(0,0,0,0.06)` |
| 布局 | 左头像 + 右内容，`display:flex` |

> 新卡片建议左右对称 `20rpx ~ 24rpx`；首页卡片保持现状，不做无关调整。

### 15.2 头部（作者区）

| 元素 | 规格 |
|---|---|
| 头像 | `75rpx × 75rpx`，圆形，左/上 `24rpx` |
| 头像与内容间距 | `20rpx` |
| 内容右内边距 | `24rpx` |
| 昵称 | `28rpx / 34rpx`，`600`，颜色 `#576B94` |
| 学校标签 | `18rpx`，胶囊 `20rpx` 圆角，浅蓝底 |
| 时间 | `22rpx`，颜色 `#999999`，昵称下方 `6rpx` |
| 右上更多按钮 | 高 `28rpx`，左右 `12rpx`，圆点 `26rpx`，颜色 `#8c96a8` |
| 置顶/状态标签 | 高约 `28rpx ~ 32rpx`，字号 `20rpx` |

### 15.3 正文与图片

| 元素 | 规格 |
|---|---|
| 正文 | `28rpx / 42rpx`，颜色 `#333333` |
| 折叠 | 最多 `6` 行，超出「展开全文」 |
| 正文左右留白 | 左 `10rpx`、右 `40rpx`（历史写法） |
| 图片网格 | 3 列，间距 `8rpx`，圆角 `8rpx ~ 12rpx` |
| 单图 | 最大宽 `460rpx`，最大高 `480rpx` |
| 评论区 | 背景 `#ebebeb`，圆角 `12rpx`，padding `14rpx 18rpx`，间距 `12rpx` |
| 评论头像 | `38rpx`，圆形，右间距 `12rpx` |
| 评论昵称 | `24rpx`，颜色 `#777777`，`500` |
| 评论正文 | `26rpx / 36rpx`，颜色 `#333333` |

### 15.4 底部操作栏（卡片内按钮基准）

| 元素 | 规格 |
|---|---|
| 操作栏 | 右对齐，`gap: 6rpx`，右边距 `12rpx` |
| 单个按钮点击区 | padding `8rpx`，圆角 `8rpx`，按压底色 `rgba(0,0,0,0.05)` |
| 图标 | `32rpx × 32rpx`，`flex-shrink: 0` |
| 数字/文字 | `22rpx`，颜色 `#777777`，与图标间距 `6rpx` |
| 已点赞数字 | `#fd4f37`，`600` |
| 文字按钮（如“转发”） | `22rpx`，与数字同规格，不额外加粗 |
| 原生 share 按钮 | 透明背景、无边框、`padding: 8rpx`、无默认行高 |

**卡片内按钮原则**：

1. 以图标 + 数字为主，文字标签控制在 `22rpx`。
2. 不放大主按钮；卡片内不做整行 CTA（整行按钮只用于页面底部/弹窗）。
3. 同一操作栏最多 `3 ~ 4` 个操作项，间距 `6rpx ~ 8rpx`。
4. 图标 `32rpx` 是基准；需要更小时用 `28rpx`，不要低于 `24rpx`。
5. 数字可能变化，必须 `flex-shrink: 0`，避免挤压图标或换行。

### 15.5 新卡片套用顺序

1. 复制卡片结构：头部 → 正文 → 图片 → 理由/摘要条 → 底部操作栏。
2. 直接复用 `post-item` 的头部字号、头像尺寸、操作栏规格。
3. 只替换内容区与业务按钮；按钮字号沿用 `22rpx / 24rpx`。
4. 列表卡片的外边距保持 `16rpx ~ 24rpx`，不要用大阴影。
5. 完成后对照第 14 节检查清单。

---

## 16. 已知例外与技术债

| 项 | 说明 |
|---|---|
| 管理端独立色板 | 管理端使用 Slate/Tailwind 色，与全局品牌蓝不同，属于有意设计 |
| 历史页面硬编码 | 部分老页面仍存在 `#fff`、`#333` 等直接写法；修改该区域时再收敛，不做全量替换 |
| 圆角不统一 | 普通卡片 `16rpx`，管理端卡片 `18rpx`，抽屉 `32rpx`/`28rpx`，均已在本文档登记 |
| 阴影 | 仅管理端卡片与少数浮层使用，普通列表不使用大面积阴影 |

---

## 17. 相关文件速查

- Token：`miniprogram/styles/tokens.wxss`
- 公共组件：`miniprogram/styles/common.wxss`
- 主题注入：`miniprogram/utils/theme.js`
- 管理端样式：`miniprogram/package-admin/pages/admin-governance/admin-governance.wxss`
- 空状态模板：`miniprogram/package-admin/pages/admin-governance/admin-governance.wxml`（`adminEmptyState`）
- 搜索：`miniprogram/components/admin-search-bar/`
- 原因选择：`miniprogram/components/admin-reason-sheet/`
- 子段 Tab：`miniprogram/components/admin-sub-tabs/`
- 卡片外壳：`miniprogram/components/admin-card/`
- 卡片操作栏：`miniprogram/components/admin-action-bar/`

---

**维护规则**：新增视觉规范时，先更新本文件，再改代码；代码评审以本文件为准。
