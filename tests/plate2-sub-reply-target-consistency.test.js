const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

// 基础全局 mock
global.getApp = () => ({
  userInfo: {
    _id: 'u_tester_c',
    userId: 'u_tester_c',
    msgnb: [0, 0],
    userinfo: { login: true, username: '用户C', userphoto: '/images/avatar_c.png' }
  },
  getCurrentSchoolId: () => 'tjarts',
  homeSchoolId: 'tjarts',
  ssinfo: { plnb: 10 }
})

const toasts = []
const modals = []

global.wx = {
  cloud: {
    callFunction: async () => ({ result: { success: true } })
  },
  showToast: (opts) => { toasts.push(opts) },
  showModal: (opts) => {
    modals.push(opts)
    if (typeof opts.success === 'function') {
      opts.success({ confirm: true, cancel: false })
    }
  },
  showLoading: () => {},
  hideLoading: () => {},
  getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
  getWindowInfo: () => ({ windowHeight: 800 }),
  onKeyboardHeightChange: () => {},
  getLaunchOptionsSync: () => ({ scene: 1001 }),
  setClipboardData: (opts) => { if (opts.success) opts.success() }
}

const commentService = require('../miniprogram/services/comment-service.js')
const plate2Data = require('../miniprogram/utils/plate2-data.js')
const plate2Comments = require('../miniprogram/utils/plate2-comments.js')
const plate2Interactions = require('../miniprogram/utils/plate2-interactions.js')

let capturedPlate2 = null
const originalPage = global.Page
global.Page = (cfg) => { capturedPlate2 = cfg }
delete require.cache[require.resolve('../miniprogram/pages/plate2/plate2.js')]
require('../miniprogram/pages/plate2/plate2.js')
global.Page = originalPage

function createMockPlate2Page(initialData = {}) {
  const setDataHistory = []
  const page = {
    ...plate2Data,
    ...plate2Comments,
    ...plate2Interactions,
    huifu: capturedPlate2 ? capturedPlate2.huifu : undefined,
    hideKeyboard: capturedPlate2 ? capturedPlate2.hideKeyboard : undefined,
    // 页面层方法（真实页面在 plate2.js 中定义，mock 需同步桩化）
    scrollToReplyTarget: () => {},
    checkFullLogin: () => true,
    commentStorageVersion: 2,
    setDataHistory,
    data: {
      id: 'post_100',
      schoolId: 'tjarts',
      input: '留下你的评论吧',
      wbnr: '',
      imgs: [],
      xx: null,
      huifub: null,
      index: null,
      activeReplyId: '',
      focus: false,
      commentStorageVersion: 2,
      ss_xx: {
        _id: 'post_100',
        schoolId: 'tjarts',
        title: '测试帖子',
        ss_xx: {
          lzid: 'u_author_a',
          huifunb: 2,
          huifunr: [
            {
              commentId: 'c_root_a',
              _id: 'c_root_a',
              pinglunID: 'c_root_a',
              level: 1,
              name: '用户A',
              rawNickname: '用户A',
              plrid: 'u_author_a',
              publicAuthorId: 'u_author_a',
              huifu: [
                {
                  commentId: 'r_sub_b',
                  _id: 'r_sub_b',
                  pinglunID: 'r_sub_b',
                  level: 2,
                  rootCommentId: 'c_root_a',
                  replyToCommentId: 'c_root_a',
                  name: '用户B',
                  rawNickname: '用户B',
                  plrid: 'u_author_b',
                  publicAuthorId: 'u_author_b',
                  authorUserId: 'u_author_b',
                  wbnr: '我是用户B的评论',
                  lv: 1
                }
              ]
            },
            {
              commentId: 'c_root_d',
              _id: 'c_root_d',
              pinglunID: 'c_root_d',
              level: 1,
              name: '用户D',
              rawNickname: '用户D',
              plrid: 'u_author_d',
              publicAuthorId: 'u_author_d',
              huifu: []
            }
          ]
        }
      },
      ...initialData
    },
    setData(updates, cb) {
      this.setDataHistory.push(JSON.parse(JSON.stringify(updates)))
      for (const [k, v] of Object.entries(updates)) {
        if (k.includes('.')) {
          const parts = k.split('.')
          let cur = this.data
          for (let i = 0; i < parts.length - 1; i++) {
            const p = parts[i]
            const arrMatch = p.match(/^([a-zA-Z0-9_]+)\[(\d+)\]$/)
            if (arrMatch) {
              cur = cur[arrMatch[1]][parseInt(arrMatch[2], 10)]
            } else {
              if (!cur[p]) cur[p] = {}
              cur = cur[p]
            }
          }
          const lastKey = parts[parts.length - 1]
          cur[lastKey] = v
        } else {
          this.data[k] = v
        }
      }
      if (typeof cb === 'function') cb()
    }
  }
  return page
}

// -----------------------------------------------------------------------------
// 服务端 CloudBase Mock 环境
// -----------------------------------------------------------------------------
function createInMemoryCloud(initialData = {}, openid = 'openid_c') {
  const dbData = JSON.parse(JSON.stringify(initialData))
  const collectionInstances = {}
  const db = {
    command: {
      inc: (val) => ({ $type: 'inc', value: val }),
      push: (val) => ({ $type: 'push', value: val }),
      gt: (val) => ({ $type: 'gt', value: val }),
      in: (arr) => ({ $type: 'in', values: arr })
    },
    collection(name) {
      if (collectionInstances[name]) return collectionInstances[name]
      if (!dbData[name]) dbData[name] = []
      const list = dbData[name]
      const col = {
        async add({ data }) {
          const id = data._id || `auto_${Date.now()}_${Math.random().toString(36).slice(2)}`
          const docToAdd = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
          list.push(docToAdd)
          return { _id: id }
        },
        doc(id) {
          return {
            async get() {
              const found = list.find(r => r._id === id)
              if (!found) throw new Error('DOC_NOT_FOUND')
              return { data: JSON.parse(JSON.stringify(found)) }
            },
            async update({ data }) {
              const item = list.find(r => r._id === id)
              if (!item) throw new Error('DOC_NOT_FOUND')
              for (const [k, v] of Object.entries(data)) {
                if (v && v.$type === 'inc') {
                  item[k] = (item[k] || 0) + v.value
                } else if (v && v.$type === 'push') {
                  if (!Array.isArray(item[k])) item[k] = []
                  item[k].push(v.value)
                } else {
                  item[k] = v
                }
              }
              return { stats: { updated: 1 } }
            }
          }
        },
        where(criteria) {
          let limitCount = null
          const query = {
            limit(count) {
              limitCount = count
              return query
            },
            async get() {
              let matched = list.filter(item => {
                for (const [k, v] of Object.entries(criteria)) {
                  if (item[k] !== v) return false
                }
                return true
              })
              if (limitCount !== null) {
                matched = matched.slice(0, limitCount)
              }
              return { data: JSON.parse(JSON.stringify(matched)) }
            }
          }
          return query
        }
      }
      collectionInstances[name] = col
      return col
    },
    async runTransaction(fn) {
      return fn({
        collection(name) {
          return db.collection(name)
        }
      })
    }
  }

  const cloudMock = {
    init: () => {},
    DYNAMIC_CURRENT_ENV: 'test',
    getWXContext: () => ({ OPENID: openid }),
    database: () => db,
    openapi: {
      subscribeMessage: {
        send: async () => ({ errCode: 0 })
      }
    }
  }

  const origRequire = Module.prototype.require
  Module.prototype.require = function (request) {
    if (request === 'wx-server-sdk') return cloudMock
    return origRequire.apply(this, arguments)
  }

  const fbplPath = path.join(__dirname, '../cloudfunctions/fbpl/index.js')
  delete require.cache[require.resolve(fbplPath)]
  const fbplApi = require(fbplPath)

  return {
    fbplApi,
    dbData,
    restore() {
      Module.prototype.require = origRequire
      delete require.cache[require.resolve(fbplPath)]
    }
  }
}

function getBaseDbData() {
  return {
    ss: [
      {
        _id: 'post_100',
        schoolId: 'tjarts',
        authorId: 'u_author_a',
        userId: 'u_author_a',
        ss_xx: {
          lzid: 'u_author_a',
          huifunb: 2,
          nr: '这是测试主帖正文'
        }
      }
    ],
    schools: [
      { _id: 'tjarts', name: '天津美院', status: 'active', allowComment: true }
    ],
    users: [
      { _id: 'doc_user_c', userId: 'u_tester_c', _openid: 'openid_c', homeSchoolId: 'tjarts', phone: '13800000001', status: 'normal', userinfo: { username: '用户C', userphoto: '/avatar.png' } },
      { _id: 'doc_user_b', userId: 'u_author_b', _openid: 'openid_b', homeSchoolId: 'tjarts', phone: '13800000002', status: 'normal', userinfo: { username: '用户B', userphoto: '/avatar.png' } },
      { _id: 'doc_user_a', userId: 'u_author_a', _openid: 'openid_a', homeSchoolId: 'tjarts', phone: '13800000003', status: 'normal', userinfo: { username: '用户A', userphoto: '/avatar.png' } }
    ],
    post_comments: [
      {
        _id: 'c_root_a',
        postId: 'post_100',
        schoolId: 'tjarts',
        authorUserId: 'u_author_a',
        level: 1,
        content: '一级评论内容A',
        status: 'normal',
        replyCount: 1,
        authorSnapshot: { nickname: '用户A' }
      },
      {
        _id: 'r_sub_b',
        postId: 'post_100',
        schoolId: 'tjarts',
        rootCommentId: 'c_root_a',
        replyToCommentId: 'c_root_a',
        authorUserId: 'u_author_b',
        level: 2,
        content: '二级评论内容B',
        status: 'normal',
        authorSnapshot: { nickname: '用户B' }
      },
      {
        _id: 'c_root_d',
        postId: 'post_100',
        schoolId: 'tjarts',
        authorUserId: 'u_author_d',
        level: 1,
        content: '另一条一级评论D',
        status: 'normal',
        replyCount: 0,
        authorSnapshot: { nickname: '用户D' }
      }
    ]
  }
}

// -----------------------------------------------------------------------------
// 测试用例
// -----------------------------------------------------------------------------

test('1. C 点击 B 回复：前端提取目标并提交，后端入库准确关联 replyToCommentId = B', async () => {
  const page = createMockPlate2Page()
  const rootCommentA = page.data.ss_xx.ss_xx.huifunr[0]
  const subCommentB = rootCommentA.huifu[0]

  // C 点击 B 的回复
  page.huifu({
    currentTarget: {
      dataset: { xx: rootCommentA, xx1: subCommentB, index: 0, index1: 0 }
    }
  })

  assert.equal(page.data.input, '回复 用户B')
  assert.equal(page.data.huifub.rootCommentId, 'c_root_a')
  assert.equal(page.data.huifub.replyToCommentId, 'r_sub_b')
  assert.equal(page.data.huifub.replyToTarget.nickname, '用户B')
  assert.equal(page.data.huifub.replyToTarget.authorUserId, 'u_author_b')

  // 模拟发送到后端
  const env = createInMemoryCloud(getBaseDbData())
  try {
    const res = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      rootCommentId: page.data.huifub.rootCommentId,
      replyToCommentId: page.data.huifub.replyToCommentId,
      content: 'C 回复 B 的新消息',
      clientToken: 'token_c_to_b'
    })

    assert.equal(res.success, true)
    assert.equal(res.level, 2)
    assert.equal(res.comment.rootCommentId, 'c_root_a')
    assert.equal(res.comment.replyToCommentId, 'r_sub_b')
    assert.equal(res.comment.replyToTarget.nickname, '用户B')

    // 检查数据库记录
    const saved = env.dbData.post_comments.find(c => c._id === res.commentId)
    assert.ok(saved)
    assert.equal(saved.rootCommentId, 'c_root_a')
    assert.equal(saved.replyToCommentId, 'r_sub_b')
    assert.equal(saved.replyToTarget.nickname, '用户B')
  } finally {
    env.restore()
  }
})

test('2. 取消回复 B 后发表一级评论：hideKeyboard 同步清空 huifub，发表时准确作为一级评论提交', async () => {
  const page = createMockPlate2Page()
  const rootCommentA = page.data.ss_xx.ss_xx.huifunr[0]
  const subCommentB = rootCommentA.huifu[0]

  // 先点击回复 B
  page.huifu({
    currentTarget: {
      dataset: { xx: rootCommentA, xx1: subCommentB, index: 0, index1: 0 }
    }
  })
  assert.equal(page.data.huifub.replyToCommentId, 'r_sub_b')

  // 用户未输入内容，点击遮罩取消回复（hideKeyboard）
  page.setData({ wbnr: '' })
  page.hideKeyboard()

  const { isDefaultCommentPlaceholder } = require('../miniprogram/utils/plate2-comment-placeholder')
  assert.ok(isDefaultCommentPlaceholder(page.data.input), '取消回复后 input 必须恢复为默认/随机一级评论占位文案')
  assert.equal(page.data.input.includes('回复'), false, '不得残留回复字样')
  assert.equal(page.data.xx, null)
  assert.equal(page.data.huifub, null, 'huifub 必须被彻底清空')
  assert.equal(page.data.index, null)
  assert.equal(page.data.activeReplyId, '')

  // 随后用户在输入框输入文本直接发表
  let capturedParams = null
  const origPublish = commentService.publishCommentV2
  commentService.publishCommentV2 = async (params) => {
    capturedParams = params
    return {
      success: true,
      comment: {
        commentId: 'c_new_1',
        _id: 'c_new_1',
        postId: page.data.id,
        level: 1,
        content: params.content,
        createdAt: Date.now()
      }
    }
  }

  try {
    page.setData({ wbnr: '这是一条全新的一级独立评论' })
    const res = await page.fbpl({ wbnr: '这是一条全新的一级独立评论' }, [true, '', ''])
    assert.equal(res.success, true)
    assert.equal(capturedParams.rootCommentId, undefined, '不应携带 rootCommentId')
    assert.equal(capturedParams.replyToCommentId, undefined, '不应携带 replyToCommentId')
    assert.equal(capturedParams.content, '这是一条全新的一级独立评论')
  } finally {
    commentService.publishCommentV2 = origPublish
  }
})

test('3. 连续切换回复 A、B、D：每次目标全新覆盖，无上一次目标残留', () => {
  const page = createMockPlate2Page()
  const rootA = page.data.ss_xx.ss_xx.huifunr[0]
  const subB = rootA.huifu[0]
  const rootD = page.data.ss_xx.ss_xx.huifunr[1]

  // 1. 点击一级评论 A
  page.huifu({ currentTarget: { dataset: { xx: rootA, index: 0 } } })
  assert.equal(page.data.input, '回复 用户A')
  assert.equal(page.data.huifub.rootCommentId, 'c_root_a')
  assert.equal(page.data.huifub.replyToCommentId, 'c_root_a')

  // 2. 切换点击二级评论 B
  page.huifu({ currentTarget: { dataset: { xx: rootA, xx1: subB, index: 0, index1: 0 } } })
  assert.equal(page.data.input, '回复 用户B')
  assert.equal(page.data.huifub.rootCommentId, 'c_root_a')
  assert.equal(page.data.huifub.replyToCommentId, 'r_sub_b')
  assert.equal(page.data.huifub.replyToTarget.nickname, '用户B')

  // 3. 切换点击另一个一级评论 D
  page.huifu({ currentTarget: { dataset: { xx: rootD, index: 1 } } })
  assert.equal(page.data.input, '回复 用户D')
  assert.equal(page.data.huifub.rootCommentId, 'c_root_d')
  assert.equal(page.data.huifub.replyToCommentId, 'c_root_d')
  assert.equal(page.data.huifub.replyToTarget.nickname, '用户D')
})

test('4. B 被删除后尝试回复：后端返回 TARGET_REPLY_UNAVAILABLE，禁止静默降级', async () => {
  const dbData = getBaseDbData()
  // 标记 B 已被用户删除
  const bDoc = dbData.post_comments.find(c => c._id === 'r_sub_b')
  bDoc.status = 'deleted_by_user'

  const env = createInMemoryCloud(dbData)
  try {
    const res = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      rootCommentId: 'c_root_a',
      replyToCommentId: 'r_sub_b',
      content: '尝试回复已删除的B',
      clientToken: 'token_del_b'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'TARGET_REPLY_UNAVAILABLE')
    assert.match(res.errMsg, /删除|屏蔽/)
  } finally {
    env.restore()
  }
})

test('5. B 属于其他一级评论（跨楼层回复防护）：后端返回 TARGET_REPLY_ROOT_MISMATCH 拒绝提交', async () => {
  const dbData = getBaseDbData()
  // 构造：r_sub_b 的 rootCommentId 是 c_root_a，但请求恶意或错误传入 rootCommentId: c_root_d
  const env = createInMemoryCloud(dbData)
  try {
    const res = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      rootCommentId: 'c_root_d', // 错误的楼层根评论
      replyToCommentId: 'r_sub_b',
      content: '试图跨楼层关联',
      clientToken: 'token_cross_root'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'TARGET_REPLY_ROOT_MISMATCH')
    assert.ok(res.errMsg.includes('不属于当前一级评论'))
  } finally {
    env.restore()
  }
})

test('6. 保留草稿仅收起键盘时：不误清空回复对象与输入框提示', () => {
  const page = createMockPlate2Page()
  const rootA = page.data.ss_xx.ss_xx.huifunr[0]
  const subB = rootA.huifu[0]

  // 点击回复 B
  page.huifu({ currentTarget: { dataset: { xx: rootA, xx1: subB, index: 0, index1: 0 } } })
  assert.equal(page.data.input, '回复 用户B')
  assert.equal(page.data.huifub.replyToCommentId, 'r_sub_b')

  // 用户输入了草稿内容
  page.setData({ wbnr: '我还在考虑怎么回复...' })

  // 收起键盘
  page.hideKeyboard()

  assert.equal(page.data.focus, false, '键盘收起')
  assert.equal(page.data.wbnr, '我还在考虑怎么回复...', '草稿内容必须保留')
  assert.equal(page.data.input, '回复 用户B', '回复提示必须保留')
  assert.ok(page.data.huifub, 'huifub 必须保留')
  assert.equal(page.data.huifub.replyToCommentId, 'r_sub_b', '回复目标必须保留')
})

test('7. B 不存在于数据库时：后端返回 TARGET_REPLY_NOT_FOUND，禁止静默降级', async () => {
  const dbData = getBaseDbData()
  const env = createInMemoryCloud(dbData)
  try {
    const res = await env.fbplApi.main({
      postId: 'post_100',
      schoolId: 'tjarts',
      rootCommentId: 'c_root_a',
      replyToCommentId: 'r_sub_non_existent',
      content: '尝试回复不存在的子评论',
      clientToken: 'token_not_found_b'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'TARGET_REPLY_NOT_FOUND')
    assert.ok(res.errMsg.includes('不存在'))
  } finally {
    env.restore()
  }
})
