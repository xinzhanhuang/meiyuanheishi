const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')

test('lightweight dead-code cleanup removed unused images, backup dir, and dead comments', () => {
  const removedTargets = [
    'miniprogram/images/user/店铺.png',
    'miniprogram/images/user/课程.png',
    'miniprogram/images/user/资料.png',
    'miniprogram/images/.DS_Store',
    'cloudfunctions/aiAutoPost/backup'
  ]
  for (const rel of removedTargets) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `${rel} 应已清理`)
  }
  const appJs = fs.readFileSync(path.join(ROOT, 'miniprogram/app.js'), 'utf8')
  assert.equal(appJs.includes('pages/tools/tools'), false, 'app.js 中 tools 死注释应已清理')
})

test('appeal.wxml keeps restriction status text inline and appeal.js strips redundant freeze/restrict prefixes', async () => {
  const wxml = fs.readFileSync(path.join(ROOT, 'miniprogram/pages/my/appeal/appeal.wxml'), 'utf8')
  assert.match(
    wxml,
    /<text class="info-label">限制状态：<\/text>\s*<text class="info-val" style="\{\{noticeSnapshot\.isCurrentRestored[^"]*">\{\{noticeSnapshot\.isCurrentRestored \? '已撤销解除（当前已恢复正常）' : '正在管控生效中'\}\}<\/text>/
  )

  const originalLoad = Module._load
  const originalPage = global.Page
  const originalGetApp = global.getApp
  const originalWx = global.wx
  let pageDef = null

  global.Page = (def) => { pageDef = def }
  global.getApp = () => ({ userInfo: { userId: 'u_1', nickName: '测试同学', schoolName: '本校' } })
  global.wx = { setNavigationBarTitle() {}, showToast() {} }

  Module._load = function (request, parent, isMain) {
    if (request.endsWith('admin-service')) {
      return {
        getMyRestrictions: async () => [{ _id: 'r1', active: true, type: 'both', scopeSchoolId: '*', reason: '【严重违规关联冻结】 广告兼职引流', startsAt: 1700000000000 }],
        listMyAppeals: async () => [],
        getMyModeratedPosts: async () => []
      }
    }
    if (request.endsWith('theme')) return { applyThemeToPage() {} }
    return originalLoad.call(this, request, parent, isMain)
  }

  try {
    const appealJs = path.join(ROOT, 'miniprogram/pages/my/appeal/appeal.js')
    delete require.cache[appealJs]
    require(appealJs)

    const page = {
      ...pageDef,
      data: JSON.parse(JSON.stringify(pageDef.data)),
      setData(patch) {
        Object.keys(patch).forEach((k) => {
          if (k.includes('.')) {
            const parts = k.split('.')
            let cur = this.data
            for (let i = 0; i < parts.length - 1; i += 1) {
              cur[parts[i]] = cur[parts[i]] || {}
              cur = cur[parts[i]]
            }
            cur[parts[parts.length - 1]] = patch[k]
          } else {
            this.data[k] = patch[k]
          }
        })
      }
    }

    await page.onLoad({
      noticeMode: 'ban',
      noticeReason: encodeURIComponent('【严重违规关联冻结】 广告兼职引流'),
      noticeScope: encodeURIComponent('全平台发帖、派单与互动权限紧急冻结24小时'),
      noticeDuration: encodeURIComponent('紧急冻结24小时')
    })

    assert.equal(page.data.noticeSnapshot.reason, '广告兼职引流')
    assert.equal(page.data.restriction.reason, '广告兼职引流')
  } finally {
    Module._load = originalLoad
    global.Page = originalPage
    global.getApp = originalGetApp
    global.wx = originalWx
  }
})

test('adminService.moderatePostAndAuthor passes clean reason without duplicated bracket prefix', async () => {
  const originalLoad = Module._load
  const calls = []
  Module._load = function (request, parent, isMain) {
    if (request.endsWith('cloud-call')) {
      return {
        callCloudFunction: async (name, data) => {
          calls.push({ name, data })
          return { success: true, data: {} }
        }
      }
    }
    if (request.endsWith('user-service')) return { getCurrentUserId: async () => 'admin_1', getUserProfile: async () => ({}) }
    if (request.endsWith('school-context-service')) return { getCurrentSchoolId: () => 'A' }
    return originalLoad.call(this, request, parent, isMain)
  }

  try {
    const svcPath = path.join(ROOT, 'miniprogram/services/admin-service.js')
    delete require.cache[svcPath]
    const adminService = require(svcPath)

    await adminService.moderatePostAndAuthor({
      postId: 'p1',
      schoolId: 'A',
      userId: 'u1',
      tier: 'hide_and_freeze',
      reason: '广告兼职引流'
    })

    const freezeCall = calls.find(c => c.data && c.data.action === 'emergencyFreeze')
    assert.ok(freezeCall)
    assert.equal(freezeCall.data.reason, '广告兼职引流')
  } finally {
    Module._load = originalLoad
  }
})

test('platform advice cards and problem-summary-text dead code are removed across appeal and audit-detail', () => {
  const files = [
    'miniprogram/pages/my/appeal/appeal.wxml',
    'miniprogram/pages/my/appeal/appeal.js',
    'miniprogram/pages/my/appeal/appeal.wxss',
    'miniprogram/package-post/pages/post/audit-detail/audit-detail.wxml',
    'miniprogram/package-post/pages/post/audit-detail/audit-detail.wxss'
  ]
  for (const rel of files) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    assert.equal(content.includes('xhs-advice-card'), false, `${rel} 不应再包含 xhs-advice-card`)
    assert.equal(content.includes('platformAdviceList'), false, `${rel} 不应再包含 platformAdviceList`)
    assert.equal(content.includes('buildPlatformAdvice'), false, `${rel} 不应再包含 buildPlatformAdvice`)
    assert.equal(content.includes('problem-summary-text'), false, `${rel} 不应再包含 problem-summary-text`)
    assert.equal(content.includes('advice-item'), false, `${rel} 不应再包含 advice-item`)
  }
})

test('xiaoxi.js cleans duplicated bracket prefix and formats 24h emergency freeze account notices', () => {
  const originalLoad = Module._load
  const originalPage = global.Page
  const originalGetApp = global.getApp
  const originalWx = global.wx
  let pageDef = null
  const mockNotice = {
    id: 'msg_1',
    type: 'user_restriction',
    restrictionType: 'emergency_freeze',
    reason: '【严重违规关联冻结】 广告兼职引流',
    plnr: '账号已被紧急冻结（24小时）：【严重违规关联冻结】 广告兼职引流',
    startsAt: 1700000000000,
    expiresAt: 1700000000000 + 24 * 3600 * 1000,
    time: 1700000000000,
    read: false
  }

  global.Page = (def) => { pageDef = def }
  global.getApp = () => ({ userInfo: { userId: 'u_1', message: [mockNotice] } })
  global.wx = { setNavigationBarTitle() {} }

  Module._load = function (request, parent, isMain) {
    if (request.endsWith('message-service')) {
      return {
        getVisibleUserMessages: () => ({
          message: [mockNotice],
          dzmessage: [],
          categorized: { system: [mockNotice], order: [], like_fav: [], comment_reply: [], interactive: [] }
        }),
        categorizeMessages: () => ({ system: [mockNotice], order: [], like_fav: [], comment_reply: [], interactive: [] })
      }
    }
    if (request.endsWith('post-service') || request.endsWith('cloud-call') || request.endsWith('util.js') || request.endsWith('theme')) {
      return { applyThemeToPage() {} }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  try {
    const xiaoxiJs = path.join(ROOT, 'miniprogram/pages/message/xiaoxi/xiaoxi.js')
    delete require.cache[xiaoxiJs]
    require(xiaoxiJs)
    const page = {
      ...pageDef,
      data: JSON.parse(JSON.stringify(pageDef.data)),
      setData(patch) { Object.assign(this.data, patch) }
    }
    page.data.activeTab = 'system'
    page.loadMessages()
    assert.equal(page.data.message.length, 1)
    assert.equal(page.data.message[0].displayReason, '广告兼职引流')
    assert.equal(page.data.message[0].displayDuration, '紧急冻结24小时')
  } finally {
    Module._load = originalLoad
    global.Page = originalPage
    global.getApp = originalGetApp
    global.wx = originalWx
  }
})
