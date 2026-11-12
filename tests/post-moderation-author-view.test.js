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
      if (name.endsWith('user-service')) {
        return {
          getMyFavorites: async () => [],
          getMyPosts: async (params) => {
            const list = (app.userInfo && app.userInfo.wenzhang) || []
            const type = params && params.type
            return type ? list.filter(item => item.type === type) : list
          }
        }
      }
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

test('author publication opens post detail for hidden post directly without modal block', () => {
  const app = { userInfo: { wenzhang: [] }, getCurrentSchoolId: () => 'A' }
  const { page, modals, navigations } = createPlate3Page(app, {})
  page.data.wenzhang = [{ id: 'post-a', schoolId: 'A', moderationStatus: 'hidden',
    moderationReason: '公开原因' }]
  page.chakan({ currentTarget: { dataset: { ssid: 'post-a', schoolId: 'A', index: 0, type: 'post' } } })
  assert.equal(modals.length, 0)
  assert.equal(navigations.length, 1)
  assert.equal(navigations[0].url, '/post/post-a')
})

test('normalizeWenzhang: restored post with legacy weigui=true is not blocked; hidden state remains compatible', () => {
  const app = { userInfo: { wenzhang: [] } }
  const { page } = createPlate3Page(app, {})
  const rawArticles = [
    { id: 'p1', weigui: true, moderationStatus: 'active', moderationReason: '' },
    { id: 'p2', weigui: true, moderationStatus: 'hidden', moderationReason: '违规推广' },
    { id: 'p3', weigui: true } // 历史旧标记，无 moderationStatus
  ]
  const normalized = page.normalizeWenzhang(rawArticles)
  assert.equal(normalized[0].isModeratedHidden, false) // active 覆盖旧 weigui
  assert.equal(normalized[1].isModeratedHidden, true)
  assert.equal(normalized[2].isModeratedHidden, true) // 历史旧封帖兼容
})

test('plate3 list page does not fetch or expose the legacy appeal flow', async () => {
  let appealReads = 0
  const app = {
    userInfo: { wenzhang: [{ id: 'post-b', schoolId: 'A', moderationStatus: 'hidden' }] },
    ensureCurrentUser: async () => ({ wenzhang: [{ id: 'post-b', schoolId: 'A', moderationStatus: 'hidden' }] })
  }
  const adminService = { listMyAppeals: async () => { appealReads += 1; return [] } }
  const { page } = createPlate3Page(app, adminService)
  await page.refreshList()

  assert.equal(appealReads, 0)
  assert.equal(typeof page.startAppeal, 'undefined')
  assert.equal(typeof page.showHiddenExplanation, 'undefined')
  assert.equal(page.data.wenzhang[0].isModeratedHidden, true)
})

