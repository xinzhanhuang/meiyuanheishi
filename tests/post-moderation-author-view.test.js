const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const source = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate3/plate3.js'), 'utf8')

function createPlate3Page(app, adminService, wxOverrides = {}) {
  let page
  const modals = []
  const navigations = []
  const toasts = []
  const wx = {
    showModal: value => modals.push(value),
    navigateTo: value => navigations.push(value),
    showToast: value => toasts.push(value),
    showLoading() {},
    hideLoading() {},
    ...wxOverrides
  }
  vm.runInNewContext(source, {
    Page: value => { page = value },
    getApp: () => app,
    require: name => {
      if (name.endsWith('admin-service')) return adminService
      if (name.endsWith('util')) return { getPostTargetUrl: target => `/post/${target.postId}` }
      return {}
    },
    wx,
    console: { log() {}, error() {} }
  })
  page.data = { ...page.data }
  page.setData = update => Object.assign(page.data, update)
  return { page, modals, navigations, toasts }
}

test('author publication opens a private explanation for a hidden post, not public detail', () => {
  const app = { userInfo: { wenzhang: [] }, getCurrentSchoolId: () => 'A' }
  const { page, modals, navigations } = createPlate3Page(app, {})
  page.data.wenzhang = [{ id: 'post-a', schoolId: 'A', moderationStatus: 'hidden',
    moderationReason: '公开原因' }]
  page.chakan({ currentTarget: { dataset: { ssid: 'post-a', schoolId: 'A', index: 0, type: 'post' } } })
  assert.equal(modals.length, 1)
  assert.equal(modals[0].content, '公开原因')
  assert.equal(navigations.length, 0)
  page.data.wenzhang[0].moderationStatus = 'active'
  page.chakan({ currentTarget: { dataset: { ssid: 'post-a', schoolId: 'A', index: 0, type: 'post' } } })
  assert.equal(navigations.length, 1)
})

test('normalizeWenzhang: restored post with legacy weigui=true is not blocked; appeal status is mapped', () => {
  const app = { userInfo: { wenzhang: [] } }
  const { page } = createPlate3Page(app, {})
  const rawArticles = [
    { id: 'p1', weigui: true, moderationStatus: 'active', moderationReason: '' },
    { id: 'p2', weigui: true, moderationStatus: 'hidden', moderationReason: '违规推广' },
    { id: 'p3', weigui: true } // 历史旧标记，无 moderationStatus
  ]
  const appealsMap = {
    p2: { status: 'pending', reason: '误判申诉' }
  }

  const normalized = page.normalizeWenzhang(rawArticles, appealsMap)
  assert.equal(normalized[0].isModeratedHidden, false) // active 覆盖旧 weigui
  assert.equal(normalized[1].isModeratedHidden, true)
  assert.equal(normalized[1].appealStatus, 'pending')
  assert.equal(normalized[1].appealText, '申诉处理中')
  assert.equal(normalized[2].isModeratedHidden, true) // 历史旧封帖兼容
})

test('startAppeal submits post appeal and refreshes appeal status', async () => {
  let createdAppeal = null
  const app = {
    userInfo: { wenzhang: [{ id: 'post-b', schoolId: 'A', moderationStatus: 'hidden' }] },
    ensureCurrentUser: async () => ({ wenzhang: [{ id: 'post-b', schoolId: 'A', moderationStatus: 'hidden' }] })
  }
  const adminService = {
    createPostAppeal: async (postId, reason, schoolId) => {
      createdAppeal = { postId, reason, schoolId }
      return { success: true }
    },
    listMyAppeals: async () => [
      { postId: 'post-b', status: 'pending', reason: '请求解封' }
    ]
  }

  const wxOverrides = {
    showModal: opt => {
      if (opt.editable && opt.success) {
        opt.success({ confirm: true, content: '本人没有违规，请求复核' })
      }
    }
  }

  const { page, toasts } = createPlate3Page(app, adminService, wxOverrides)
  page.data.wenzhang = page.normalizeWenzhang(app.userInfo.wenzhang, {})
  page.startAppeal({ currentTarget: { dataset: { index: 0 } } })
  await new Promise(resolve => setImmediate(resolve))
  await new Promise(resolve => setImmediate(resolve))

  assert.equal(createdAppeal.postId, 'post-b')
  assert.equal(createdAppeal.reason, '本人没有违规，请求复核')
  assert.equal(toasts.some(t => t.title === '申诉已提交'), true)
  assert.equal(page.data.wenzhang[0].appealStatus, 'pending')
})

