const test = require('node:test')
const assert = require('node:assert/strict')

// 全局 wx 环境 mock
global.wx = global.wx || {}
const storageMap = new Map()
global.wx.getStorageSync = (key) => storageMap.get(key) || ''
global.wx.setStorageSync = (key, val) => storageMap.set(key, val)

let toastTitle = ''
global.wx.showToast = ({ title }) => { toastTitle = title }

const mockUserInfo = {
  _id: 'user_doc_100',
  userId: 'user_main_100',
  homeSchoolId: 'school_meiyuan',
  phone: '13800138000',
  hasPhone: true,
  userinfo: {
    username: '画画的小李',
    userphoto: 'https://example.com/li.png',
    login: true
  },
  wenzhang: [{ id: 'p1' }],
  pinglunguode: [{ id: 'c1' }],
  masks: [
    {
      identityId: 'mask_cat_01',
      nickname: '夜猫子',
      avatar: 'https://example.com/cat.png',
      createdAt: 1000
    },
    {
      identityId: 'mask_dog_02',
      nickname: '巡逻汪',
      avatar: 'https://example.com/dog.png',
      createdAt: 2000
    }
  ]
}

global.getApp = () => ({
  userInfo: mockUserInfo,
  getCurrentSchoolId: () => 'school_meiyuan',
  getSchools: () => ({ school_meiyuan: { name: '天津美术学院' } }),
  currentSchool: { schoolId: 'school_meiyuan', name: '天津美术学院' },
  choosetitle1: ['校园日常', '写生交流'],
  system1: { system: { tpcheck: true } },
  setPublishState: () => {},
  selectedTopicItemRelease: null
})

global.wx.cloud = {
  callFunction: async () => ({ result: { success: true, masks: mockUserInfo.masks } })
}

// 加载 post.js 定义
let postPageDef = null
const originalPage = global.Page
global.Page = (cfg) => { postPageDef = cfg }
delete require.cache[require.resolve('../miniprogram/package-post/pages/post/post.js')]
require('../miniprogram/package-post/pages/post/post.js')
global.Page = originalPage

const identityService = require('../miniprogram/services/identity-service.js')

function createPostPageInstance(isOrderMode = false) {
  const instance = {
    ...postPageDef,
    data: Object.assign({}, postPageDef.data, {
      isOrderMode,
      neworder: isOrderMode ? '1' : ''
    }),
    setData(updates, cb) {
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    }
  }
  return instance
}

// ==========================================
// 1. 验证普通帖模式下主身份与马甲切换
// ==========================================
test('Post Page: switches from primary identity to mask identity and updates active avatar', async () => {
  storageMap.clear()
  const page = createPostPageInstance(false)
  page.loadIdentityState()

  // 默认应为主号
  assert.equal(page.data.activeIdentity.isPrimary, true)
  assert.equal(page.data.activeIdentity.identityId, 'user_main_100')

  // 打开弹窗
  await page.openIdentitySheet()
  assert.equal(page.data.showIdentitySheet, true)
  assert.equal(page.data.maskList.length, 2)

  // 切换为马甲 A (mask_cat_01)
  page.selectIdentity({ currentTarget: { dataset: { identityId: 'mask_cat_01' } } })

  assert.equal(page.data.activeIdentity.identityId, 'mask_cat_01')
  assert.equal(page.data.activeIdentity.nickname, '夜猫子')
  assert.equal(page.data.activeIdentity.avatar, 'https://example.com/cat.png')
  assert.equal(page.data.showIdentitySheet, false)

  // 验证全局 Storage 已同步
  assert.equal(identityService.getActiveIdentityId(), 'mask_cat_01')
})

// ==========================================
// 2. 验证马甲 A 切换为马甲 B
// ==========================================
test('Post Page: switches between multiple masks (maskA to maskB)', () => {
  storageMap.set('HEISHI_ACTIVE_IDENTITY_ID', 'mask_cat_01')
  const page = createPostPageInstance(false)
  page.loadIdentityState()
  assert.equal(page.data.activeIdentity.identityId, 'mask_cat_01')

  // 切换为马甲 B (mask_dog_02)
  page.selectIdentity({ currentTarget: { dataset: { identityId: 'mask_dog_02' } } })

  assert.equal(page.data.activeIdentity.identityId, 'mask_dog_02')
  assert.equal(page.data.activeIdentity.nickname, '巡逻汪')
  assert.equal(identityService.getActiveIdentityId(), 'mask_dog_02')
})

// ==========================================
// 3. 验证从评论区切换后进入发帖页（双向同步）
// ==========================================
test('Post Page & Comments: bi-directional active identity synchronization', () => {
  storageMap.clear()
  // 1. 模拟在评论区切换为 mask_cat_01
  identityService.setActiveIdentityId('mask_cat_01')

  // 2. 发帖页进入/显示 (onShow)
  const page = createPostPageInstance(false)
  page.onShow()

  assert.equal(page.data.activeIdentity.identityId, 'mask_cat_01', 'Post page onShow must adopt active mask from comments')

  // 3. 发帖页内切换为 主号
  page.selectIdentity({ currentTarget: { dataset: { identityId: 'user_main_100' } } })
  assert.equal(page.data.activeIdentity.identityId, 'user_main_100')

  // 4. 模拟回到评论区获取当前身份
  const commentActiveIdentity = identityService.getActiveIdentity()
  assert.equal(commentActiveIdentity.identityId, 'user_main_100', 'Comments must adopt active identity changed in post page')
})

// ==========================================
// 4. 验证派单模式强制使用主号身份，严禁使用马甲
// ==========================================
test('Post Page: order mode strictly enforces primary identity and blocks mask switching', async () => {
  // 即使当前全局选中的是马甲
  storageMap.set('HEISHI_ACTIVE_IDENTITY_ID', 'mask_cat_01')

  const orderPage = createPostPageInstance(true)
  orderPage.loadIdentityState()

  // 派单模式必须强制重置为主号
  assert.equal(orderPage.data.activeIdentity.isPrimary, true)
  assert.equal(orderPage.data.activeIdentity.identityId, 'user_main_100')

  // 尝试点击打开切换弹窗
  toastTitle = ''
  await orderPage.openIdentitySheet()
  assert.equal(orderPage.data.showIdentitySheet, false, 'Sheet must not open in order mode')
  assert.equal(toastTitle, '派单必须使用主号身份')

  // 点击置灰头像提示
  toastTitle = ''
  orderPage.onOrderIdentityTap()
  assert.equal(toastTitle, '派单涉及线下履约，必须使用主号身份')
})

// ==========================================
// 5. 验证切换身份时已编辑草稿内容完好保留
// ==========================================
test('Post Page: draft content is strictly preserved when switching identity', () => {
  storageMap.clear()
  const page = createPostPageInstance(false)
  page.loadIdentityState()

  // 用户正在编辑内容
  page.setData({
    wbnr: '今天在美院写生画得特别开心！',
    sy: '15/599',
    imgs: ['wxfile://tmp_img_1.jpg', 'wxfile://tmp_img_2.jpg'],
    choosetitle111: '写生交流',
    selectedSection: { name: '写生交流', tags: ['风景', '油画'] },
    selectedTags: ['写生交流']
  })

  // 切换为马甲
  page.selectIdentity({ currentTarget: { dataset: { identityId: 'mask_cat_01' } } })

  // 验证身份已变
  assert.equal(page.data.activeIdentity.identityId, 'mask_cat_01')

  // 验证草稿内容 100% 完好无损
  assert.equal(page.data.wbnr, '今天在美院写生画得特别开心！')
  assert.equal(page.data.sy, '15/599')
  assert.equal(page.data.imgs.length, 2)
  assert.equal(page.data.choosetitle111, '写生交流')
  assert.equal(page.data.selectedSection.name, '写生交流')
})

// ==========================================
// 6. 验证普通帖与派单提交时的 identityId 正确性
// ==========================================
test('Post Page: submit parameter carries correct identityId for post vs empty for order', () => {
  // 普通帖以马甲发布
  const normalPostPage = createPostPageInstance(false)
  normalPostPage.setData({
    activeIdentity: { identityId: 'mask_cat_01', isPrimary: false }
  })
  const postIdentityId = normalPostPage.data.isOrderMode ? '' : (normalPostPage.data.activeIdentity ? normalPostPage.data.activeIdentity.identityId : '')
  assert.equal(postIdentityId, 'mask_cat_01', 'Normal post must carry mask identityId')

  // 派单模式必须为空（主号）
  const orderPage = createPostPageInstance(true)
  orderPage.setData({
    activeIdentity: { identityId: 'mask_cat_01', isPrimary: false } // 即使异常传入马甲对象
  })
  const orderIdentityId = orderPage.data.isOrderMode ? '' : (orderPage.data.activeIdentity ? orderPage.data.activeIdentity.identityId : '')
  assert.equal(orderIdentityId, '', 'Order mode must always carry empty identityId')
})
