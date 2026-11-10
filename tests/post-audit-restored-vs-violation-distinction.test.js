const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('post-audit-restored-vs-violation-distinction: 帖子下架通知与恢复通知跳转参数与页面呈现彻底区分', () => {
  const indexJsPath = path.resolve(__dirname, '../miniprogram/pages/message/index/index.js')
  const xiaoxiJsPath = path.resolve(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js')
  const auditJsPath = path.resolve(__dirname, '../miniprogram/package-post/pages/post/audit-detail/audit-detail.js')
  const auditWxmlPath = path.resolve(__dirname, '../miniprogram/package-post/pages/post/audit-detail/audit-detail.wxml')
  const auditWxssPath = path.resolve(__dirname, '../miniprogram/package-post/pages/post/audit-detail/audit-detail.wxss')

  const indexJsCode = fs.readFileSync(indexJsPath, 'utf8')
  const xiaoxiJsCode = fs.readFileSync(xiaoxiJsPath, 'utf8')
  const auditJsCode = fs.readFileSync(auditJsPath, 'utf8')
  const auditWxmlCode = fs.readFileSync(auditWxmlPath, 'utf8')
  const auditWxssCode = fs.readFileSync(auditWxssPath, 'utf8')

  // 1. message/index/index.js 必须区分 noticeMode（restored 与 violation）并传参
  assert.ok(indexJsCode.includes("const isRestored = raw.moderationAction === 'restored' || raw.moderationAction === 'appeal_approved' || raw.status === 'approved'"), 'index.js 需准确判定恢复通知')
  assert.ok(indexJsCode.includes("const noticeMode = isRestored ? 'restored' : isAppealRejected ? 'appeal_rejected' : 'violation'"), 'index.js 需计算 noticeMode 快照')
  assert.ok(indexJsCode.includes('noticeMode=${encodeURIComponent(noticeMode)}'), 'index.js 跳转 URL 须携带 noticeMode')
  assert.ok(indexJsCode.includes('appInstance._currentAuditNoticeContext = contextData'), 'index.js 须注入 _currentAuditNoticeContext 全局兜底')

  // 2. message/xiaoxi/xiaoxi.js 必须区分 noticeMode（restored 与 violation）并传参
  assert.ok(xiaoxiJsCode.includes("const isRestored = currentMsgItem.moderationAction === 'restored' || currentMsgItem.moderationAction === 'appeal_approved'"), 'xiaoxi.js 需准确判定恢复通知')
  assert.ok(xiaoxiJsCode.includes("const noticeMode = isRestored ? 'restored' : isAppealRejected ? 'appeal_rejected' : 'violation'"), 'xiaoxi.js 需计算 noticeMode 快照')
  assert.ok(xiaoxiJsCode.includes('noticeMode=${encodeURIComponent(noticeMode)}'), 'xiaoxi.js 跳转 URL 须携带 noticeMode')
  assert.ok(xiaoxiJsCode.includes('appInstance._currentAuditNoticeContext = contextData'), 'xiaoxi.js 须注入 _currentAuditNoticeContext 全局兜底')

  // 3. audit-detail.js 必须根据 noticeMode 动态设置导航栏标题并保持语义独立
  assert.ok(auditJsCode.includes("titleMap = {"), 'audit-detail.js 须包含标题映射')
  assert.ok(auditJsCode.includes("restored: '内容恢复通知详情'"), '恢复通知标题须为 内容恢复通知详情')
  assert.ok(auditJsCode.includes("violation: '违规下架记录详情'"), '下架通知标题须为 违规下架记录详情')
  assert.ok(auditJsCode.includes("currentMode === 'restored'"), 'loadDetail 须判断 restored 模式')
  assert.ok(auditJsCode.includes("currentMode === 'violation'"), 'loadDetail 须判断 violation 模式，不能强制覆盖为 restored')

  // 4. audit-detail.wxml 恢复模式与下架模式结构彻底分离，且遵循极简规范
  assert.ok(auditWxmlCode.includes("noticeMode === 'restored'"), 'audit-detail.wxml 须有 restored 独立渲染分支')
  assert.ok(auditWxmlCode.includes("限制已解除，已恢复正常展示"), '恢复模式须展示恢复文案')
  assert.ok(auditWxmlCode.includes("查看原帖"), '原帖卡片须提供查看原帖入口')
  assert.ok(auditWxmlCode.includes("违规下架处置"), '下架模式须展示下架处置文案')
  assert.ok(auditWxmlCode.includes("存在问题"), '下架模式须展示存在问题及社区条款')
  assert.ok(auditWxmlCode.includes("custom-modal"), '页面须挂载全局 custom-modal 基座')

  // 5. audit-detail.wxss 包含高亮专属样式
  assert.ok(auditWxssCode.includes('.result-card-restored'), 'audit-detail.wxss 须包含 .result-card-restored 样式')
  assert.ok(auditWxssCode.includes('.xhs-top-banner-danger'), 'audit-detail.wxss 须包含 .xhs-top-banner-danger 警示横幅')
  assert.ok(auditWxssCode.includes('.restored-status-title'), 'audit-detail.wxss 须包含 .restored-status-title 样式')
})
