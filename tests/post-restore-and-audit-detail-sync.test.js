const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const auditDetailSource = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/audit-detail/audit-detail.js'), 'utf8')

test('audit-detail page detects restored live post and reflects restored state even when entering from hidden notification', async () => {
  let pageInstance
  const wx = {
    showToast() {},
    previewImage() {},
    navigateTo() {}
  }

  const livePostMock = {
    _id: 'post_123',
    schoolId: 'tjarts',
    status: 'active',
    moderationStatus: 'active',
    isModeratedHidden: false,
    time: 1700000000000,
    title: '被解封的正常帖子',
    ss_xx: {
      nr: '被解封的正常帖子内容',
      tp: ['https://example.com/img1.png'],
      username: '测试同学'
    }
  }

  const adminServiceMock = {
    getMyModeratedPosts: async () => [], // 已解封帖子不在被处置列表中
    listMyAppeals: async () => [
      { postId: 'post_123', status: 'pending', reason: '误封，请核实', createdAt: 1700000001000 }
    ]
  }

  const postServiceMock = {
    getPost: async (collection, postId, schoolId) => {
      if (postId === 'post_123') return livePostMock
      return null
    }
  }

  vm.runInNewContext(auditDetailSource, {
    Page: conf => { pageInstance = conf },
    getApp: () => ({
      getCurrentSchoolId: () => 'tjarts'
    }),
    require: name => {
      if (name.endsWith('admin-service')) return adminServiceMock
      if (name.endsWith('post-service')) return postServiceMock
      if (name.endsWith('cloud-call')) return { callCloudFunction: async () => ({}) }
      return {}
    },
    wx,
    console: { log() {}, warn() {}, error() {} },
    Date
  })

  pageInstance.data = JSON.parse(JSON.stringify(pageInstance.data))
  pageInstance.setData = update => {
    Object.keys(update).forEach(key => {
      if (key.includes('.')) {
        const parts = key.split('.')
        let cur = pageInstance.data
        for (let i = 0; i < parts.length - 1; i++) {
          if (!cur[parts[i]]) cur[parts[i]] = {}
          cur = cur[parts[i]]
        }
        cur[parts[parts.length - 1]] = update[key]
      } else {
        pageInstance.data[key] = update[key]
      }
    })
  }

  // 模拟从历史封禁通知进入（URL 参数带 action=hidden）
  await pageInstance.onLoad({
    postId: 'post_123',
    schoolId: 'tjarts',
    action: 'hidden',
    reason: '涉嫌违规被隐藏'
  })

  // 断言：由于云端实时帖子已恢复为 active，审核详情页应自适应识别为 restored
  assert.equal(pageInstance.data.moderation.action, 'restored')
  assert.equal(pageInstance.data.moderation.actionText, '内容已恢复正常展示')
  assert.equal(pageInstance.data.post.nr, '被解封的正常帖子内容')
  // 原 pending 申诉应自动同步显示为 approved（已恢复展示）
  assert.equal(pageInstance.data.appeal.status, 'approved')
  assert.equal(pageInstance.data.appeal.statusText, '已恢复展示')
})

test('plate2-data jiazai resets isModeratedHidden and moderationNotice when post is active', async () => {
  global.getApp = () => ({
    getCurrentSchoolId: () => 'tjarts',
    userInfo: { userId: 'u1' }
  })
  global.wx = {
    hideShareMenu() {}
  }

  const mockPost = {
    _id: 'post_888',
    schoolId: 'tjarts',
    status: 'active',
    moderationStatus: 'active',
    isModeratedHidden: false,
    ss_xx: {
      nr: '正常内容',
      tp: [],
      jubao: [[], 0]
    }
  }

  const postService = require('../miniprogram/services/post-service')
  const commentService = require('../miniprogram/services/comment-service')
  const originalGetPost = postService.getPost
  const originalGetComments = commentService.getComments
  postService.getPost = async () => mockPost
  commentService.getComments = async () => ({ list: [], total: 0, hasMore: false })

  const context = {
    data: {
      ku: 'ss',
      schoolId: 'tjarts',
      isModeratedHidden: true, // 模拟之前有残留标记
      ss_xx: {
        isModeratedHidden: true,
        moderationNotice: '历史隐藏提示'
      }
    },
    addlookhistory() {}
  }

  const allUpdates = []
  context.setData = (updates, cb) => {
    allUpdates.push(updates)
    Object.assign(context.data, updates)
    if (typeof cb === 'function') cb()
  }

  const plate2Data = require('../miniprogram/utils/plate2-data')
  plate2Data.jiazai.call(context, 'post_888')

  // 等待异步完成
  await new Promise(resolve => setTimeout(resolve, 80))

  postService.getPost = originalGetPost
  commentService.getComments = originalGetComments

  // 检查阶段一 updates
  const phase1Updates = allUpdates.find(u => u.isModeratedHidden !== undefined)
  assert.ok(phase1Updates, 'phase 1 updates should contain isModeratedHidden')
  assert.equal(phase1Updates.isModeratedHidden, false, 'isModeratedHidden must be explicitly set to false')
  assert.equal(phase1Updates['ss_xx.isModeratedHidden'], false, 'ss_xx.isModeratedHidden must be explicitly set to false')
  assert.equal(phase1Updates['ss_xx.moderationNotice'], '', 'moderationNotice must be cleared')
  assert.equal(context.data.isModeratedHidden, false, 'context data isModeratedHidden must be false')
})

test('getPublicContent detail returns isModeratedHidden: false and empty notice for active/restored posts', async () => {
  // 测试 cloudfunctions/getPublicContent/index.js 对已恢复帖子的判定
  // 模拟 getPublicContent 环境
  const cloudMock = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    getWXContext: () => ({ OPENID: 'user_openid_author' }),
    database() {
      return {
        command: {
          nin: () => ({}),
          in: () => ({})
        },
        collection: () => ({
          doc: () => ({
            get: async () => ({
              data: {
                _id: 'restored_p1',
                schoolId: 'tjarts',
                status: 'active',
                moderationStatus: 'active',
                restoredAt: Date.now(),
                userId: 'author_1',
                ss_xx: {
                  schoolId: 'tjarts',
                  nr: '测试已恢复内容',
                  tp: [],
                  jubao: [[], 0],
                  orderdetail: {}
                }
              }
            })
          }),
          where: () => ({
            field: () => ({
              limit: () => ({
                get: async () => ({ data: [{ userId: 'author_1', _openid: 'user_openid_author' }] })
              })
            }),
            limit: () => ({
              get: async () => ({ data: [] })
            })
          })
        })
      }
    }
  }

  const gpcSource = fs.readFileSync(path.join(__dirname, '../cloudfunctions/getPublicContent/index.js'), 'utf8')
const sharedAuth = require('../cloudfunctions/getPublicContent/lib/auth')
const sharedPostSocial = require('../cloudfunctions/getPublicContent/lib/post-social')
  const moduleExports = {}
  vm.runInNewContext(gpcSource, {
    require: name => {
      if (name === 'wx-server-sdk') return cloudMock
      // 云函数共享模块（scripts/cloud-shared/auth.js 同步产物）
      if (name === './lib/auth') return sharedAuth
      if (name === './lib/post-social') return sharedPostSocial
      return {}
    },
    exports: moduleExports,
    module: { exports: moduleExports },
    console: { log() {}, warn() {}, error() {} },
    Date
  })

  const gpcMain = moduleExports.main
  assert.equal(typeof gpcMain, 'function', 'getPublicContent main function must be exported')

  // 调用 detail
  const res = await gpcMain({
    action: 'detail',
    collection: 'ss',
    contentId: 'restored_p1',
    schoolId: 'tjarts'
  }, { OPENID: 'user_openid_author' })

  assert.equal(res.success, true, 'getPublicContent should succeed')
  assert.ok(res.post, 'post should be returned')
  assert.equal(res.post.isModeratedHidden, false, 'isModeratedHidden must be false for restored post')
  assert.equal(res.post.moderationNotice, '', 'moderationNotice must be empty for restored post')
  assert.equal(res.post.moderationAction, 'active')
})
