const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const source = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-management.js'), 'utf8')

function makePage(context, detail, options = {}) {
  const calls = []
  const toasts = []
  const navBacks = []
  const modals = []
  const service = {
    getContextCached: async schoolId => { calls.push(['getContext', schoolId]); if (context instanceof Error) throw context; return context },
    getHostPinStatus: async (postId, schoolId) => {
      calls.push(['getHostPinStatus', { postId, schoolId }])
      return options.pinStatus || { occupiedUntil: null, currentPostId: null, canCancel: false }
    },
    adminAction: async (action, data) => {
      calls.push([action, data])
      if (options.failAction === action) throw Error('服务端拒绝')
      return action === 'getHostPost' ? detail : { success: true }
    }
  }
  const module = { exports: {} }
  const wx = {
    showToast: value => toasts.push(value.title),
    showModal: value => {
      modals.push(value.title)
      if (value.success) value.success({ confirm: true, content: '违规内容' })
    },
    navigateBack: () => navBacks.push(true)
  }
  vm.runInNewContext(source, { module, getApp: () => ({}), wx,
    require: name => {
      if (name === '../services/admin-service') return service
      if (name === './cloud-call') return { errorMessage: () => '' }
      if (name === '../services/post-service') return {}
      throw Error(name)
    } })
  const page = { ...module.exports,
    data: { id: 'post-a', schoolId: 'A', hostMenuAction: '', hostEntry: false,
      ss_xx: { _id: 'post-a', status: 'active', moderationStatus: 'active', ss_xx: {} } },
    setData(update) { Object.assign(this.data, update) },
    jiazai(id) { this.reloadedId = id }
  }
  return { page, calls, toasts, navBacks, modals }
}

const bigHost = { role: 'big_host', v2: { schools: [{ schoolId: 'A', role: 'big_host' }] } }
const smallHost = { role: 'small_host', v2: { schools: [{ schoolId: 'A', role: 'small_host' }] } }
const normalDetail = { post: { _id: 'post-a', schoolId: 'A', moderationStatus: 'active' }, canHide: true, canRestore: false }

test('ordinary user and another-school host receive no management menu', async () => {
  for (const context of [Error('无权限'),
    { role: 'big_host', v2: { schools: [{ schoolId: 'B', role: 'big_host' }] } }]) {
    const { page, calls } = makePage(context, normalDetail)
    await page.loadHostMenuAccess()
    assert.equal(page.data.hostMenuAction, '')
    assert.equal(calls.some(([action]) => action === 'getHostPost'), false)
  }
})

test('small host on same school sees suggestion entry, not hide button', async () => {
  const { page, calls } = makePage(smallHost, normalDetail)
  await page.loadHostMenuAccess()
  assert.equal(page.data.hostMenuAction, 'suggestionHostPost')
  assert.equal(page.data.hostModerationRole, 'small_host')
  // 建议处理不触发 getHostPost
  assert.equal(calls.some(([action]) => action === 'getHostPost'), false)
})

test('置顶中的本人帖子显示取消置顶，他人的置顶显示占用，空位显示置顶帖子', async () => {
  const options = { pinStatus: { occupiedUntil: Date.now() + 60000,
    currentPostId: 'post-a', canCancel: true } }
  const { page } = makePage(bigHost, normalDetail, options)
  await page.loadHostMenuAccess()
  assert.equal(page.data.hostPinMenuMode, 'cancel')
  options.pinStatus = { occupiedUntil: Date.now() + 60000,
    currentPostId: 'post-a', canCancel: false }
  await page.loadHostMenuAccess()
  assert.equal(page.data.hostPinMenuMode, 'occupied')
  options.pinStatus = { occupiedUntil: null, currentPostId: null, canCancel: false }
  await page.loadHostMenuAccess()
  assert.equal(page.data.hostPinMenuMode, 'pin')
})

test('small host on another school sees no management menu', async () => {
  const crossSchoolSmall = { role: 'small_host', v2: { schools: [{ schoolId: 'B', role: 'small_host' }] } }
  const { page } = makePage(crossSchoolSmall, normalDetail)
  await page.loadHostMenuAccess()
  assert.equal(page.data.hostMenuAction, '')
})

test('management identity lookup failure only removes shortcut and keeps normal menu usable', async () => {
  const { page } = makePage(Error('暂不可用'), normalDetail)
  page.data.show = true
  page.data.ss_xx = { _id: 'post-a', ss_xx: { jubao: [0, 0] } }
  await page.loadHostMenuAccess()
  assert.equal(page.data.show, true)
  assert.equal(page.data.ss_xx._id, 'post-a')
  assert.equal(page.data.hostMenuAction, '')
})

test('same-school big host sees cached hide entry without detail request; failed write stays on page', async () => {
  const { page, calls, toasts } = makePage(bigHost, normalDetail, { failAction: 'hideHostPost' })
  await page.loadHostMenuAccess()
  assert.equal(page.data.hostMenuAction, 'hideHostPost')
  assert.equal(calls.some(([action]) => action === 'getHostPost'), false)
  page.handleHostMenuAction()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.some(([action, data]) => action === 'hideHostPost' && data.schoolId === 'A' && data.postId === 'post-a'), true)
  assert.equal(toasts.includes('服务端拒绝'), true)
  assert.equal(page.reloadedId, undefined)
})

test('big host hides post from normal entry and navigates back', async () => {
  const { page, calls, navBacks, toasts } = makePage(bigHost, normalDetail)
  await page.loadHostMenuAccess()
  assert.equal(page.data.hostMenuAction, 'hideHostPost')
  page.handleHostMenuAction()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.some(([action]) => action === 'hideHostPost'), true)
  // 普通浏览入口隐藏成功后应返回列表
  assert.equal(navBacks.length, 1)
  assert.equal(toasts.includes('已隐藏'), true)
})

test('hidden preview uses restricted host response and only shows permitted restore', async () => {
  const detail = { post: { _id: 'post-a', schoolId: 'A', moderationStatus: 'hidden', ss_xx: { nr: '摘要', tp: [] } },
    canHide: false, canRestore: true }
  const { page, calls } = makePage(bigHost, detail)
  page.data.hostEntry = true
  assert.equal(await page.loadHostHiddenPreview(), true)
  assert.equal(page.data.hostPostPreview.ss_xx.nr, '摘要')
  assert.equal(page.data.hostMenuAction, 'restoreHostPost')
  page.handleHostMenuAction()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(page.reloadedId, 'post-a')
  assert.equal(calls.some(([action]) => action === 'restoreHostPost'), true)
})

test('HQ-hidden post and removed grant cannot expose a restore button', async () => {
  const noRestore = { post: { _id: 'post-a', schoolId: 'A', moderationStatus: 'hidden', ss_xx: { nr: '摘要', tp: [] } }, canRestore: false }
  const { page } = makePage(bigHost, noRestore)
  page.data.hostEntry = true
  await page.loadHostHiddenPreview()
  assert.equal(page.data.hostMenuAction, '')
  const denied = makePage(bigHost, noRestore, { failAction: 'getHostPost' })
  denied.page.data.hostEntry = true
  await assert.rejects(denied.page.loadHostHiddenPreview())
  assert.equal(denied.page.data.hostPostPreview, undefined)
})
