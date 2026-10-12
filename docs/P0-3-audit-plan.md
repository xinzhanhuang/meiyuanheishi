# P0-3 实施方案 | 作者“我的→已发布”显示封禁状态和申诉按钮

> 阶段：Inspect + Plan
> 日期：2026-10-12
> 对应任务：P0-3 作者“我的→已发布”显示封禁状态和申诉按钮

---

## 一、现状与代码审计（Inspect）

### 1.1 前端 `plate3`（已发布列表）现状
- 文件：`miniprogram/pages/plate3/plate3.js` / `.wxml` / `.wxss`
- 目前读取 `app.userInfo.wenzhang` 展示已发布帖子。
- `chakan(e)` 函数中已经存在简单的私密拦截：
  若 `article.moderationStatus === 'hidden'` 或 `(非派单/非周边 && article.weigui === true)`，则弹窗显示 `article.moderationReason`，拦截普通跳转。
- **缺口**：
  1. 列表只显示了 `帖子已隐藏` 标签，未展示处理时间与封禁原因简短摘要；
  2. 没有提供【申诉】操作入口与状态显示；
  3. 恢复后的帖子如果旧 `weigui: true` 残留，可能仍被旧逻辑当成违规处理；
  4. 缺少通过消息直达指定封禁帖（`options.postId`）的自动定位说明。

### 1.2 服务端与申诉接口现状
- 文件：`cloudfunctions/adminAction/index.js`
- 已有 `createAppeal` 与 `listMyAppeals` 接口，但此前仅支持账号处罚（`restrictionId`），未支持帖子维度（`postId`）。
- **缺口**：
  1. 需要支持传入 `postId` 与 `targetType: 'post'`；
  2. 需要通过服务端强鉴权确认真实 `actor.userId` 为发帖人（即使匿名发帖，底层的 `authorId` 或 `lzid` 均映射到真实业务用户 ID，客户端无法伪造）；
  3. 需要验证帖子当前确实属于隐藏/封禁状态；
  4. 需要防止重复提交（若已有 `pending` 状态的申诉则提示处理中）；
  5. `listMyAppeals` 需返回 `postId` 字段，以便作者页面映射申诉状态。

---

## 二、差距分析与设计原则

| 规范原则 | 实现方案 |
|---|---|
| **不报 `CONTENT_NOT_FOUND`** | 封禁帖点击继续在已发布列表内展示轻量弹层或说明，绝不请求公开接口 `getPublicContent`。 |
| **真实身份与归属校验** | 申诉与详情校验均基于服务端可信 `actor.userId`，马甲/匿名帖通过 `targetAuthorId(post) === actor.userId` 校验，杜绝越权。 |
| **敏感信息保护** | 只向作者下发公开处理原因（`moderationReason` 或 `moderationReasonPublic`），绝不泄露举报人、管理员私密备注等。 |
| **状态优先级** | `ss` 是真实状态。优先以 `moderationStatus` 判定（`active` 则正常，`hidden` 则封禁）；仅当缺失时降级兼容历史 `weigui: true`。 |
| **申诉状态机闭环** | 封禁帖旁显示申诉状态：无申诉显示【申诉】按钮；处理中显示【申诉处理中】；裁决后显示结果。 |

---

## 三、修改计划（Plan）

1. **`cloudfunctions/adminAction/index.js`**：
   - 扩展 `createAppeal`：支持 `postId` 帖子申诉，校验发帖人真实归属与隐藏状态，防重复提交，写入 `appeals` 表；
   - 扩展 `listMyAppeals`：在返回字段中投影 `postId`, `targetType`。
2. **`miniprogram/services/admin-service.js`**：
   - 补充 `createPostAppeal(postId, reason, schoolId)` 封装。
3. **`miniprogram/pages/plate3/plate3.js`**：
   - 加载申诉状态映射表 `appealsMap`；
   - 列表数据规范化：识别 `isModeratedHidden`，解耦历史残留字段；
   - 申诉交互：点击【申诉】按钮弹窗输入原因并提交，提交后即时刷新状态；
   - 支持 `options.postId` 消息精准跳转后的自动定位弹窗提示。
4. **`miniprogram/pages/plate3/plate3.wxml` & `.wxss`**：
   - 优化封禁卡片展示：增加原因摘要、时间、申诉状态按钮（申诉 / 申诉处理中 / 已通过 / 被驳回）。
5. **自动化测试**：
   - 更新 `tests/post-moderation-author-view.test.js`，验证状态归一化、封禁原因展示及申诉按钮状态。
