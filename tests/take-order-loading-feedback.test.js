const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('takeOrder loading feedback: shows "查询中..." on click and "抢单中..." on submit', async () => {
  const loadings = []
  const hides = []
  const toasts = []
  let modalConfig = null

  // 模拟全局环境
  const originalPage = global.Page
  const originalGetApp = global.getApp
  const originalWx = global.wx

  let capturedPageConfig = null
  global.Page = (cfg) => { capturedPageConfig = cfg }
  global.getApp = () => ({
    userInfo: {
      userId: 'u_taker',
      _id: 'u_taker_id',
      ban: false,
      userinfo: { username: '接单小王', userphoto: '/avatar.png' }
    },
    shuaxin: false
  })

  global.wx = {
    getLaunchOptionsSync: () => ({ scene: 1001 }),
    showLoading: (opts) => loadings.push(opts.title),
    hideLoading: () => hides.push(Date.now()),
    showToast: (opts) => toasts.push(opts.title),
    showModal: (cfg) => {
      modalConfig = cfg
    }
  }

  // 加载 plate2.js
  const plate2Path = path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.js')
  delete require.cache[plate2Path]
  require(plate2Path)

  assert.ok(capturedPageConfig, 'plate2 Page 配置应成功注册')

  let takeOrderParams = null
  const postService = require('../miniprogram/services/post-service')
  const userService = require('../miniprogram/services/user-service')
  const originalGetPost = postService.getPost
  const originalTakeOrder = postService.takeOrder
  const originalGetSelfContact = userService.getSelfContact

  userService.getSelfContact = async () => '13800000000'
  postService.getPost = async () => ({
    ss_xx: { orderdetail: { takeorder: false, ordertitle: '取快递' }, lzid: 'u_owner' }
  })
  postService.takeOrder = async (params) => {
    takeOrderParams = params
    return { success: true }
  }

  const pageInstance = Object.assign({}, capturedPageConfig, {
    data: {
      id: 'order_post_1',
      schoolId: 'tianmei',
      previewMode: false,
      detailVerified: true,
      ss_xx: {
        _id: 'order_post_1',
        ss_xx: { lzid: 'u_owner', orderdetail: { ordertitle: '取快递', takeorder: false } }
      }
    },
    setData(obj) {
      Object.assign(this.data, obj)
    },
    checkFullLogin() { return true },
    isPostModeratedHidden() { return false },
    jiazai() {}
  })

  // 1. 点击接单
  await pageInstance.kaishixuanze()

  // 验证第1阶段：查询中
  assert.ok(loadings.includes('查询中...'), '点击接单后应立即显示 "查询中..."')
  assert.ok(hides.length >= 1, '查询结束后应 hideLoading')
  assert.ok(modalConfig, '未被接单时应展示联系方式输入弹窗')

  // 2. 模拟用户输入手机并确认
  await modalConfig.success({ confirm: true, content: '13800000000' })

  // 验证第2阶段：抢单中
  assert.ok(loadings.includes('抢单中...'), '点击确认后应立即显示 "抢单中..."')
  assert.ok(toasts.includes('接单成功！'), '抢单成功后应 Toast 提示接单成功')
  assert.equal(takeOrderParams.takeorderphone, '13800000000')

  // 恢复环境
  postService.getPost = originalGetPost
  postService.takeOrder = originalTakeOrder
  userService.getSelfContact = originalGetSelfContact
  global.Page = originalPage
  global.getApp = originalGetApp
  global.wx = originalWx
})
