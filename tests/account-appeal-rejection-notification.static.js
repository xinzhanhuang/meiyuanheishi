const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ADMIN_ACTION_FILES = ['index', 'base', 'shared', 'host', 'moderation', 'user', 'ops']
function readAdminAction(dir) {
  return ADMIN_ACTION_FILES.map(name => fs.readFileSync(path.join(dir, name + '.js'), 'utf8')).join('\n')
}


test('account-appeal-rejection-notification: 云函数 processAppeal 支持账号申诉通知下发与信号同步', () => {
  const indexJsPath = path.resolve(__dirname, '../cloudfunctions/adminAction/index.js')
  const code = readAdminAction(path.resolve(__dirname, '../cloudfunctions/adminAction'))

  assert.ok(code.includes('notifyUserAppealResult'), 'adminAction index.js 必须定义 notifyUserAppealResult 函数')
  assert.ok(code.includes('appeal_rejected'), 'notifyUserAppealResult 必须支持 appeal_rejected 驳回通知类型')
  assert.ok(code.includes('appeal_approved'), 'notifyUserAppealResult 必须支持 appeal_approved 批准通知类型')
  assert.ok(code.includes('else if (!isPostAppeal)'), 'processAppeal 必须包含对非帖子账号申诉的处理分支')
  assert.ok(code.includes('bumpForDocumentId'), 'notifyUserAppealResult 必须触发 bumpForDocumentId 信号更新')
})

test('account-appeal-rejection-notification: 前端消息页面对账号申诉驳回与解限通知的格式化', () => {
  const msgIndexPath = path.resolve(__dirname, '../miniprogram/pages/message/index/index.js')
  const msgWxmlPath = path.resolve(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxml')
  const appealWxmlPath = path.resolve(__dirname, '../miniprogram/pages/my/appeal/appeal.wxml')

  const msgJs = fs.readFileSync(msgIndexPath, 'utf8')
  const msgWxml = fs.readFileSync(msgWxmlPath, 'utf8')
  const appealWxml = fs.readFileSync(appealWxmlPath, 'utf8')

  // 1. message/index/index.js 中的 formatSummary 必须区分并直接展示精简小标题
  assert.ok(msgJs.includes('账号申诉未通过'), 'formatSummary 必须支持 账号申诉未通过')
  assert.ok(msgJs.includes('账号已恢复正常'), 'formatSummary 必须支持 账号已恢复正常')
  assert.ok(msgJs.includes('帖子已恢复展示'), 'formatSummary 必须支持 帖子已恢复展示')

  // 2. xiaoxi.wxml 必须展示动态精简小标题并纳入通栏卡片结构（去除左侧铃铛头像）
  assert.ok(msgWxml.includes('账号申诉未通过'), 'xiaoxi.wxml 必须展示 账号申诉未通过')
  assert.ok(msgWxml.includes('账号已恢复正常'), 'xiaoxi.wxml 必须展示 账号已恢复正常')
  assert.ok(msgWxml.includes('账号处罚通知'), 'xiaoxi.wxml 必须展示 账号处罚通知')
  assert.ok(msgWxml.includes("item0.type==='user_restriction'||item0.type==='post_moderation'"), 'xiaoxi.wxml 必须将账号通知纳入无头像的极简通栏卡片')

  // 3. appeal.wxml 顶部横幅必须有驳回提示分支
  assert.ok(appealWxml.includes("appeal.status === 'rejected'"), 'appeal.wxml 顶部横幅必须包含 rejected 判断')
  assert.ok(appealWxml.includes('经人工复核，您的账号申诉未通过'), 'appeal.wxml 必须展示申诉未通过文案')
})

test('account-appeal-rejection-notification: 样式实现单行省略号且内容与原因完全分离不重复', () => {
  const xiaoxiWxssPath = path.resolve(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxss')
  const xiaoxiJsPath = path.resolve(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js')
  const xiaoxiWxmlPath = path.resolve(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxml')

  const wxss = fs.readFileSync(xiaoxiWxssPath, 'utf8')
  const js = fs.readFileSync(xiaoxiJsPath, 'utf8')
  const wxml = fs.readFileSync(xiaoxiWxmlPath, 'utf8')

  // 1. WXSS 保证单行省略号
  assert.ok(wxss.includes('white-space: nowrap'), 'violation 相关文本必须限制单行 white-space: nowrap')
  assert.ok(wxss.includes('text-overflow: ellipsis'), 'violation 相关文本必须超出省略 text-overflow: ellipsis')

  // 2. JS 保证分离数据字段
  assert.ok(js.includes('displayReason'), 'xiaoxi.js 必须分离并清洗 displayReason')
  assert.ok(js.includes('displayScope'), 'xiaoxi.js 必须分离并清洗 displayScope')
  assert.ok(js.includes('displayContent'), 'xiaoxi.js 必须分离并清洗 displayContent')

  // 3. WXML 保证引用分离后的字段，不出现 plnr 与 ywnr 混淆污染
  assert.ok(wxml.includes('item0.displayReason'), 'WXML 须优先使用 displayReason')
  assert.ok(wxml.includes('item0.displayScope'), 'WXML 账号管控须优先使用 displayScope')
  assert.ok(wxml.includes('item0.displayContent'), 'WXML 笔记内容须优先使用 displayContent')
})

test('account-appeal-rejection-notification: 账号处罚通知必须展示具体处罚说明（如封禁几天）', () => {
  const adminActionPath = path.resolve(__dirname, '../cloudfunctions/adminAction/index.js')
  const xiaoxiJsPath = path.resolve(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.js')
  const xiaoxiWxmlPath = path.resolve(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxml')
  const xiaoxiWxssPath = path.resolve(__dirname, '../miniprogram/pages/message/xiaoxi/xiaoxi.wxss')

  const adminActionCode = readAdminAction(path.resolve(__dirname, '../cloudfunctions/adminAction'))
  const jsCode = fs.readFileSync(xiaoxiJsPath, 'utf8')
  const wxmlCode = fs.readFileSync(xiaoxiWxmlPath, 'utf8')
  const wxssCode = fs.readFileSync(xiaoxiWxssPath, 'utf8')

  // 1. 云函数 restrictUser 下发 banNotice 时计算 durationText
  assert.ok(adminActionCode.includes('banDurationText'), 'adminAction 中须计算 banDurationText')
  assert.ok(adminActionCode.includes('durationText: banDurationText'), 'banNotice 中须下发 durationText')

  // 2. 前端 xiaoxi.js 计算并补充 displayDuration
  assert.ok(jsCode.includes('displayDuration'), 'xiaoxi.js 须包含 displayDuration 字段')
  assert.ok(jsCode.includes('penaltyDuration'), 'xiaoxi.js 须计算 penaltyDuration 封禁天数')

  // 3. 前端 xiaoxi.wxml 渲染处罚说明行，标题保持清爽不贴标签
  assert.ok(wxmlCode.includes('处罚说明：'), 'xiaoxi.wxml 账号处罚通知须明确展示 处罚说明：')
  assert.ok(wxmlCode.includes('item0.displayDuration'), 'xiaoxi.wxml 须绑定 displayDuration')
  assert.ok(!wxmlCode.includes('violation-duration-tag'), 'xiaoxi.wxml 标题旁不再展示冗余的 duration 标签')

  // 4. 前端 xiaoxi.wxss 样式定义（处罚说明专职高亮样式）
  assert.ok(wxssCode.includes('.violation-penalty-text'), 'xiaoxi.wxss 须包含 violation-penalty-text')
})
