const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const source = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-lifecycle.js'), 'utf8')

const defaultMockApp = {
  glids: [],
  userInfo: { _id: 'user-document-id', msgnb: [0, 0] },
  glid: 'ordinary',
  bannerList2: [],
  getCurrentSchoolId: () => 'school-a',
  needRefreshPostDetail: null,
  ssinfo: {}
}
global.getApp = () => defaultMockApp
global.wx = global.wx || {
  getSystemInfoSync: () => ({ windowHeight: 724, windowWidth: 375 }),
  getWindowInfo: () => ({ windowHeight: 724, windowWidth: 375 }),
  onKeyboardHeightChange: () => {},
  showToast: () => {}
}

function loadPageWithAdminIds(glids) {
  const app = {
    glids,
    userInfo: { _id: 'user-document-id', msgnb: [0, 0] },
    glid: 'ordinary',
    bannerList2: [],
    getCurrentSchoolId: () => 'school-a'
  }
  const module = { exports: {} }
  const wx = {
    getSystemInfoSync: () => ({ windowHeight: 724, windowWidth: 375 }),
    getWindowInfo: () => ({ windowHeight: 724 }),
    onKeyboardHeightChange: () => {}
  }
  vm.runInNewContext(source, {
    module,
    getApp: () => app,
    wx,
    console: { log() {}, warn() {} },
    require: name => {
      if (name === './util') return { getPostTarget: () => ({ postId: 'post-a', schoolId: 'school-a', source: 'internal' }) }
      if (name === '../services/post-service') return { incrementView: () => Promise.resolve() }
      if (name === '../services/referral-service') return { capture: () => false }
      if (name === '../services/slot-service') return { getSlots: () => Promise.resolve([]) }
      if (name === '../services/user-service') return {}
      if (name === './plate2-comment-placeholder') return require('../miniprogram/utils/plate2-comment-placeholder')
      throw new Error(`Unexpected dependency: ${name}`)
    }
  })
  const page = {
    data: { alldibutitle: ['提示'], DONOT: true },
    setData(value) { Object.assign(this.data, value) },
    setChatListHeight() {},
    jiazai(id) { this.loadedPostId = id }
  }
  module.exports.onLoad.call(page, {})
  return page
}

test('detail loads when legacy administrator IDs are not initialized yet', () => {
  const page = loadPageWithAdminIds(undefined)
  assert.equal(page.loadedPostId, 'post-a')
  assert.equal(page.data.isAdmin, false)
})

test('legacy administrator ID list no longer controls detail-page management UI', () => {
  const page = loadPageWithAdminIds(['user-document-id'])
  assert.equal(page.loadedPostId, 'post-a')
  assert.equal(page.data.isAdmin, false)
})

test('首次进入详情页：onLoad 正常触发加载，首次 onShow 不重复触发整页重载', () => {
  const page = loadPageWithAdminIds(undefined)
  assert.equal(page.loadedPostId, 'post-a', 'onLoad 必须触发首次加载')

  let jiazaiCallCount = 0
  page.jiazai = () => { jiazaiCallCount++ }

  const plate2Lifecycle = require('../miniprogram/utils/plate2-lifecycle.js')
  plate2Lifecycle.onShow.call(page)
  assert.equal(jiazaiCallCount, 0, '首次 onShow 不应重复调用 jiazai')
  assert.equal(page._detailShown, true, '_detailShown 应被标记为已展示')
})

test('从用户主页 navigateBack 返回：保留原有帖子与评论列表，绝不执行整页 jiazai', () => {
  const page = {
    data: {
      id: 'post-100',
      schoolId: 'school-a',
      ss_xx: {
        _id: 'post-100',
        ss_xx: {
          nr: '原帖内容',
          huifunr: [{ commentId: 'c1', content: '第一条评论' }]
        }
      },
      commentsLoading: false
    },
    _detailShown: true,
    _commentCursor: { lastCreatedAt: 1700000000, hasMore: true },
    jiazaiCalls: [],
    jiazai(id, options) {
      this.jiazaiCalls.push({ id, options })
    },
    identitySynced: false,
    loadIdentityState() { this.identitySynced = true },
    syncIdentitiesQuietly() {}
  }

  const plate2Lifecycle = require('../miniprogram/utils/plate2-lifecycle.js')
  plate2Lifecycle.onShow.call(page)

  assert.equal(page.jiazaiCalls.length, 0, '从二级页面返回绝不应执行 jiazai 重载')
  assert.equal(page.data.ss_xx._id, 'post-100', '帖子数据完整保留')
  assert.equal(page.data.ss_xx.ss_xx.huifunr.length, 1, '评论列表完整保留')
  assert.equal(page.data.commentsLoading, false, 'commentsLoading 绝未被置为 true')
  assert.equal(page._commentCursor.hasMore, true, '分页游标完整保留')
  assert.equal(page.identitySynced, true, '身份状态必须被同步')
})

test('显式标记必要刷新时：onShow 触发静默刷新并在完成后消费重置标记', () => {
  const page = {
    data: {
      id: 'post-200',
      schoolId: 'school-a',
      ss_xx: { _id: 'post-200', ss_xx: { nr: '原帖' } }
    },
    _detailShown: true,
    _needRefreshOnShow: true,
    jiazaiCalls: [],
    jiazai(id, options) {
      this.jiazaiCalls.push({ id, options })
    }
  }

  const plate2Lifecycle = require('../miniprogram/utils/plate2-lifecycle.js')
  plate2Lifecycle.onShow.call(page)

  assert.equal(page.jiazaiCalls.length, 1, '必要刷新时应触发 jiazai')
  assert.equal(page.jiazaiCalls[0].id, 'post-200')
  assert.equal(page.jiazaiCalls[0].options && page.jiazaiCalls[0].options.silent, true, '必须以 silent: true 静默刷新')
  assert.equal(page._needRefreshOnShow, false, '刷新标记必须被消费重置')
})

test('静默更新或已有评论列表时：plate2-data.jiazai 绝不把 commentsLoading 置为 true', async () => {
  const dataMethods = require('../miniprogram/utils/plate2-data.js')
  const postService = require('../miniprogram/services/post-service.js')
  const commentService = require('../miniprogram/services/comment-service.js')

  const originalGetPost = postService.getPost
  const originalGetComments = commentService.getComments

  postService.getPost = async () => ({
    _id: 'post-300',
    commentStorageVersion: 2,
    ss_xx: { nr: '更新后内容', commentStorageVersion: 2 }
  })
  commentService.getComments = async () => ({
    list: [{ commentId: 'c1', content: '更新后评论' }],
    hasMore: false
  })

  try {
    const page = {
      data: {
        id: 'post-300',
        schoolId: 'school-a',
        ku: 'ss',
        ss_xx: {
          _id: 'post-300',
          ss_xx: {
            nr: '原内容',
            huifunr: [{ commentId: 'c1', content: '已有评论' }]
          }
        },
        commentsLoading: false,
        loadingHidden: true
      },
      setDataHistory: [],
      ...dataMethods,
      setData(updates, cb) {
        this.setDataHistory.push(JSON.parse(JSON.stringify(updates)))
        Object.assign(this.data, updates)
        if (typeof cb === 'function') cb()
      },
      addlookhistory() {}
    }

    page.jiazai('post-300', { silent: true })
    await Promise.resolve()
    await Promise.resolve()
    await new Promise(r => setTimeout(r, 10))

    const setTrueOps = page.setDataHistory.filter(up => up.commentsLoading === true)
    assert.equal(setTrueOps.length, 0, '已有评论或静默刷新时，commentsLoading 绝不能出现 true')
    assert.equal(page.data.commentsLoading, false)
  } finally {
    postService.getPost = originalGetPost
    commentService.getComments = originalGetComments
  }
})

test('首次冷启动非静默加载：评论加载完成后正常触发 jumpToComment 且无作用域异常', async () => {
  const dataMethods = require('../miniprogram/utils/plate2-data.js')
  const postService = require('../miniprogram/services/post-service.js')
  const commentService = require('../miniprogram/services/comment-service.js')
  const utils = require('../miniprogram/utils/util.js')

  const originalGetPost = postService.getPost
  const originalGetComments = commentService.getComments
  const originalLocateComment = commentService.locateComment
  const originalJumpToComment = utils.jumpToComment

  commentService.locateComment = async () => ({ found: false })

  let jumpedCommentTarget = null
  utils.jumpToComment = (ctx, targetId) => {
    jumpedCommentTarget = targetId
  }

  postService.getPost = async () => ({
    _id: 'post-400',
    commentStorageVersion: 2,
    ss_xx: { nr: '冷启动正文', commentStorageVersion: 2 }
  })
  commentService.getComments = async () => ({
    list: [{ commentId: 'c99', content: '首条评论' }],
    hasMore: false
  })

  try {
    const page = {
      commentId: 'c99',
      data: {
        id: 'post-400',
        schoolId: 'school-a',
        ku: 'ss',
        ss_xx: 0,
        liuyan: false,
        commentsLoading: false,
        loadingHidden: true
      },
      setDataHistory: [],
      ...dataMethods,
      setData(updates, cb) {
        this.setDataHistory.push(JSON.parse(JSON.stringify(updates)))
        Object.assign(this.data, updates)
        if (typeof cb === 'function') cb()
      },
      addlookhistory() {}
    }

    page.jiazai('post-400', {})
    await Promise.resolve()
    await Promise.resolve()
    await new Promise(r => setTimeout(r, 10))

    assert.equal(jumpedCommentTarget, 'c99', '冷启动且无已有评论时应触发 jumpToComment')
    assert.equal(page.data.commentsLoading, false)
    assert.equal(page.data.ss_xx.ss_xx.huifunr.length, 1)
  } finally {
    postService.getPost = originalGetPost
    commentService.getComments = originalGetComments
    commentService.locateComment = originalLocateComment
    utils.jumpToComment = originalJumpToComment
  }
})
