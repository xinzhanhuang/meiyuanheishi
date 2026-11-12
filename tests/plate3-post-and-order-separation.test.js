const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const plate3JsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate3/plate3.js'), 'utf8')
const plate3WxmlSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate3/plate3.wxml'), 'utf8')

function createPlate3Context(app, customServices = {}) {
  let pageDef
  const titles = []
  const navigations = []
  const toasts = []
  const modals = []

  const wx = {
    setNavigationBarTitle: opt => titles.push(opt.title),
    navigateTo: opt => navigations.push(opt),
    showToast: opt => toasts.push(opt.title),
    showModal: opt => modals.push(opt),
    showLoading: () => {},
    hideLoading: () => {}
  }

  vm.runInNewContext(plate3JsSource, {
    Page: def => { pageDef = def },
    getApp: () => app,
    require: name => {
      if (name.endsWith('util')) {
        return {
          getPostTargetUrl: target => `/pages/${target.postType === 'zhoubian' ? 'plate-zhoubian' : 'plate2'}?id=${target.postId}&postType=${target.postType}&schoolId=${target.schoolId}`
        }
      }
      if (name.endsWith('admin-service')) {
        return customServices.adminService || { listMyAppeals: async () => [] }
      }
      if (name.endsWith('user-service')) {
        return customServices.userService || {
          getMyFavorites: async () => [],
          getMyPosts: async (params) => {
            const list = (app.userInfo && app.userInfo.wenzhang) || []
            const type = params && params.type
            return type ? list.filter(item => item.type === type) : list
          }
        }
      }
      if (name.endsWith('/theme')) {
        return customServices.themeService || {}
      }
      return {}
    },
    wx,
    console: { log() {}, warn() {}, error() {} }
  })

  const page = {
    ...pageDef,
    data: { ...pageDef.data },
    setData(update) {
      Object.assign(this.data, update)
    }
  }

  return { page, titles, navigations, toasts, modals }
}

test('1. WXML removes appeal buttons from hidden post list item', () => {
  assert.equal(plate3WxmlSource.includes('startAppeal'), false)
  assert.equal(plate3WxmlSource.includes('appeal-btn'), false)
  assert.equal(plate3WxmlSource.includes('appeal-status-tag'), false)
  // But moderation-bar still keeps reason info
  assert.equal(plate3WxmlSource.includes('moderation-bar'), true)
  assert.equal(plate3WxmlSource.includes('item0.moderationReason'), true)
})

test('2. My Posts mode (ISorder=1): shows only posts (filters out orders) and sets title to 我的帖子', async () => {
  const mixedPosts = [
    { id: 'p1', type: 'post', nr: '第一篇帖子内容', schoolId: 'S1' },
    { id: 'o1', type: 'order', nr: '求代拿快递5元', schoolId: 'S1' },
    { id: 'p2', type: 'post', nr: '第二篇考研交流', schoolId: 'S1' },
    { id: 'o2', type: 'order', nr: '找人拼车去机场', schoolId: 'S1' }
  ]
  const app = {
    userInfo: { wenzhang: mixedPosts },
    getCurrentSchoolId: () => 'S1',
    ensureCurrentUser: async () => ({ wenzhang: mixedPosts })
  }

  const { page, titles } = createPlate3Context(app)
  await page.onLoad({ canshu: 'fabude', ISorder: '1' })

  // 标题是“我的帖子”
  assert.equal(titles[titles.length - 1], '我的帖子')
  assert.equal(page.data.ISorder, '1')
  // 列表中只包含普通帖子，不包含派单
  assert.equal(page.data.wenzhang.length, 2)
  assert.equal(page.data.wenzhang.every(item => item.type !== 'order'), true)
  assert.equal(page.data.wenzhang[0].id, 'p1')
  assert.equal(page.data.wenzhang[1].id, 'p2')

  // refreshList 保持过滤纯粹
  await page.refreshList()
  assert.equal(page.data.wenzhang.length, 2)
  assert.equal(page.data.wenzhang.every(item => item.type !== 'order'), true)
})

test('3. My Orders mode (ISorder=2): shows only orders (filters out posts) and sets title to 我的派单', async () => {
  const mixedPosts = [
    { id: 'p1', type: 'post', nr: '第一篇帖子内容', schoolId: 'S1' },
    { id: 'o1', type: 'order', nr: '求代拿快递5元', schoolId: 'S1' },
    { id: 'p2', type: 'post', nr: '第二篇考研交流', schoolId: 'S1' },
    { id: 'o2', type: 'order', nr: '找人拼车去机场', schoolId: 'S1' }
  ]
  const app = {
    userInfo: { wenzhang: mixedPosts },
    getCurrentSchoolId: () => 'S1',
    ensureCurrentUser: async () => ({ wenzhang: mixedPosts })
  }

  const { page, titles } = createPlate3Context(app)
  await page.onLoad({ canshu: 'fabude', ISorder: '2' })

  // 标题是“我的派单”
  assert.equal(titles[titles.length - 1], '我的派单')
  assert.equal(page.data.ISorder, '2')
  // 列表中只包含派单，不包含普通帖子
  assert.equal(page.data.wenzhang.length, 2)
  assert.equal(page.data.wenzhang.every(item => item.type === 'order'), true)
  assert.equal(page.data.wenzhang[0].id, 'o1')
  assert.equal(page.data.wenzhang[1].id, 'o2')

  // refreshList 保持过滤纯粹
  await page.refreshList()
  assert.equal(page.data.wenzhang.length, 2)
  assert.equal(page.data.wenzhang.every(item => item.type === 'order'), true)
})

test('My publication page applies the theme and refreshes once when shown', async () => {
  const calls = []
  const { page } = createPlate3Context({ userInfo: { wenzhang: [] } }, {
    themeService: { applyThemeToPage: currentPage => calls.push(currentPage) }
  })
  let refreshCount = 0
  page.refreshList = () => { refreshCount += 1 }

  await page.onShow()

  assert.deepEqual(calls, [page])
  assert.equal(refreshCount, 1)
})

test('4. Item click in plate3 directly navigates to detail for both active and hidden posts', () => {
  const app = {
    userInfo: { wenzhang: [] },
    getCurrentSchoolId: () => 'S1'
  }
  const { page, navigations, modals } = createPlate3Context(app)
  page.data.wenzhang = [
    { id: 'post-normal', schoolId: 'S1', type: 'post' },
    { id: 'post-banned', schoolId: 'S1', type: 'post', isModeratedHidden: true, moderationReason: '违规隐藏' },
    { id: 'order-1', schoolId: 'S1', type: 'order' }
  ]

  // 1. 点击正常帖子 -> 跳转
  page.chakan({ currentTarget: { dataset: { ssid: 'post-normal', type: 'post', schoolId: 'S1', index: 0 } } })
  assert.equal(navigations.length, 1)
  assert.match(navigations[0].url, /id=post-normal/)
  assert.equal(modals.length, 0)

  // 2. 点击被隐藏的帖子 -> 不再弹 modal 拦截，直接跳转详情页供作者/管理员查看
  page.chakan({ currentTarget: { dataset: { ssid: 'post-banned', type: 'post', schoolId: 'S1', index: 1 } } })
  assert.equal(navigations.length, 2)
  assert.match(navigations[1].url, /id=post-banned/)
  assert.equal(modals.length, 0)

  // 3. 点击派单 -> 正确以 order 类型跳转
  page.chakan({ currentTarget: { dataset: { ssid: 'order-1', type: 'order', schoolId: 'S1', index: 2 } } })
  assert.equal(navigations.length, 3)
  assert.match(navigations[2].url, /id=order-1&postType=order/)
  assert.equal(modals.length, 0)
})

test('5. Item click falls back to current schoolId when item schoolId is missing', () => {
  const app = {
    userInfo: { wenzhang: [] },
    getCurrentSchoolId: () => 'fallback-school'
  }
  const { page, navigations } = createPlate3Context(app)
  page.data.wenzhang = [{ id: 'post-no-school', type: 'post' }]

  page.chakan({ currentTarget: { dataset: { ssid: 'post-no-school', type: 'post', index: 0 } } })
  assert.equal(navigations.length, 1)
  assert.match(navigations[0].url, /schoolId=fallback-school/)
})
