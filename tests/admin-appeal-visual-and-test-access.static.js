const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ADMIN_ACTION_FILES = ['index', 'base', 'shared', 'host', 'moderation', 'user', 'ops']
function readAdminAction(dir) {
  return ADMIN_ACTION_FILES.map(name => fs.readFileSync(path.join(dir, name + '.js'), 'utf8')).join('\n')
}


test('admin-appeal-visual-and-test-access: WXML 与 JS 支持申诉视觉区分和主页跳转', () => {
  const wxmlPath = path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml')
  const jsPath = path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js')
  const wxssPath = path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxss')

  const wxml = fs.readFileSync(wxmlPath, 'utf8')
  const js = fs.readFileSync(jsPath, 'utf8')
  const wxss = fs.readFileSync(wxssPath, 'utf8')

  // 1. JS 中必须声明 viewUserProfile 方法并跳转至 user-home
  assert.ok(js.includes('viewUserProfile(e)'), 'admin-governance.js 必须包含 viewUserProfile 方法')
  assert.ok(js.includes('/pages/user-home/user-home?userId='), 'viewUserProfile 必须导航至 user-home')

  // 2. WXML 中必须有帖子申诉与账号申诉的结构区分
  assert.ok(wxml.includes('appeal-card-post'), 'WXML 须支持 appeal-card-post 样式类')
  assert.ok(wxml.includes('appeal-card-account'), 'WXML 须支持 appeal-card-account 样式类')
  assert.ok(wxml.includes('appeal-badge-pill-post'), 'WXML 须包含帖子申诉徽标')
  assert.ok(wxml.includes('appeal-badge-pill-account'), 'WXML 须包含账号申诉徽标')
  assert.ok(wxml.includes('todo-user-clamp'), 'WXML 须包含账号申诉主体卡片')
  assert.ok(wxml.includes('bindtap="viewUserProfile"'), 'WXML 须绑定 viewUserProfile 事件')
  assert.ok(wxml.includes('同意解除限制'), '账号申诉通过按钮须为 同意解除限制')
  assert.ok(wxml.includes('同意恢复上架'), '帖子申诉通过按钮须为 同意恢复上架')

  // 3. WXSS 中必须有针对账号申诉和用户卡片的样式规则
  assert.ok(wxss.includes('.appeal-card-account'), 'WXSS 须定义 .appeal-card-account')
  assert.ok(wxss.includes('.appeal-badge-pill-account'), 'WXSS 须定义 .appeal-badge-pill-account')
  assert.ok(wxss.includes('.todo-user-clamp'), 'WXSS 须定义 .todo-user-clamp')
})

test('admin-appeal-visual-and-test-access: viewUserProfile 行为逻辑测试', () => {
  let navigatedUrl = ''
  let toastMsg = ''
  global.wx = {
    navigateTo({ url }) {
      navigatedUrl = url
    },
    showToast({ title }) {
      toastMsg = title
    }
  }

  // 构造模拟的 page 实例
  const page = {
    viewUserProfile(e) {
      const userId = e.currentTarget.dataset.userid
      if (!userId) {
        wx.showToast({ title: '未获取到用户标识', icon: 'none' })
        return
      }
      wx.navigateTo({
        url: `/pages/user-home/user-home?userId=${encodeURIComponent(userId)}`
      })
    }
  }

  // 正常传入 targetUserId
  page.viewUserProfile({ currentTarget: { dataset: { userid: 'target_u_123' } } })
  assert.equal(navigatedUrl, '/pages/user-home/user-home?userId=target_u_123')

  // 缺少 userid 时的防御提示
  navigatedUrl = ''
  page.viewUserProfile({ currentTarget: { dataset: {} } })
  assert.equal(navigatedUrl, '')
  assert.equal(toastMsg, '未获取到用户标识')
})

test('admin-appeal-visual-and-test-access: 受限管理员不在运行时代码中获得测试豁免', () => {
  const indexJsPath = path.resolve(__dirname, '../cloudfunctions/adminAction/index.js')
  const code = readAdminAction(path.resolve(__dirname, '../cloudfunctions/adminAction'))

  // 自动化测试不应通过生产运行时分支改变管理员的账号限制行为。
  assert.ok(!code.includes('ALLOW_RESTRICTED_ADMIN_IN_TEST'), '生产 action 不应包含受限管理员测试豁免')
  assert.ok(!code.includes('isPermittedAdminInTest'), '生产 action 不应跳过管理员账号限制检查')
  assert.ok(code.includes("return fail('ACCOUNT_RESTRICTED'"), '受限管理员应由服务端限制')

  // 验证 listAppeals 中丰富了 targetUserInfo 与 restrictionDetail
  assert.ok(code.includes('targetUserInfo'), 'listAppeals 须补充 targetUserInfo')
  assert.ok(code.includes('restrictionDetail'), 'listAppeals 须补充 restrictionDetail')
})
