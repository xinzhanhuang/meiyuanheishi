const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

// 1. 模拟微信云端环境与数据存储
let currentOpenid = 'openid_student_01'
let users = []
let posts = []
let postComments = []

const mockDb = {
  command: {
    in: (arr) => ({ _op: 'in', val: arr }),
    inc: (val) => ({ _op: 'inc', val }),
    push: (val) => ({ _op: 'push', val }),
    unshift: (val) => ({ _op: 'unshift', val }),
    or: (...conds) => ({ _op: 'or', val: conds }),
    and: (...conds) => ({ _op: 'and', val: conds })
  },
  collection: (name) => {
    return {
      doc: (id) => ({
        get: async () => {
          if (name === 'users') {
            const u = users.find(x => x._id === id || x.userId === id)
            if (!u) throw new Error('Document not found')
            return { data: u }
          }
          if (name === 'ss') {
            const p = posts.find(x => x._id === id)
            if (!p) throw new Error('Document not found')
            return { data: p }
          }
          if (name === 'schools') {
            return { data: { _id: id, schoolId: id, status: 'active' } }
          }
          if (name === 'post_comments') {
            const c = postComments.find(x => x._id === id)
            if (!c) throw new Error('Document not found')
            return { data: c }
          }
          throw new Error('Collection not supported: ' + name)
        },
        update: async ({ data }) => {
          if (name === 'users') {
            const u = users.find(x => x._id === id || x.userId === id)
            if (u) Object.assign(u, data)
            return { stats: { updated: 1 } }
          }
          if (name === 'ss') {
            const p = posts.find(x => x._id === id)
            if (p) Object.assign(p, data)
            return { stats: { updated: 1 } }
          }
          return { stats: { updated: 1 } }
        }
      }),
      where: (query) => ({
        limit: () => ({
          get: async () => {
            if (name === 'users') {
              const matched = users.filter(u => {
                if (query.userId && u.userId !== query.userId) return false
                if (query._openid && u._openid !== query._openid) return false
                return true
              })
              return { data: matched }
            }
            if (name === 'schools') {
              return { data: [{ _id: 'tjarts', schoolId: 'tjarts', status: 'active' }] }
            }
            return { data: [] }
          }
        }),
        get: async () => {
          if (name === 'users') {
            const matched = users.filter(u => {
              if (query.userId && u.userId !== query.userId) return false
              if (query._openid && u._openid !== query._openid) return false
              return true
            })
            return { data: matched }
          }
          return { data: [] }
        }
      }),
      add: async ({ data }) => {
        postComments.push(data)
        return { _id: data._id }
      }
    }
  },
  runTransaction: async (handler) => {
    const tx = {
      collection: (name) => ({
        doc: (id) => ({
          get: async () => {
            if (name === 'users') {
              const u = users.find(x => x._id === id || x.userId === id)
              if (!u) throw new Error('User not found')
              return { data: u }
            }
            if (name === 'ss') {
              const p = posts.find(x => x._id === id)
              if (!p) throw new Error('Post not found')
              return { data: p }
            }
            if (name === 'post_comments') {
              const c = postComments.find(x => x._id === id)
              if (!c) throw new Error('Comment not found')
              return { data: c }
            }
            throw new Error('Unsupported collection in tx: ' + name)
          },
          update: async ({ data }) => {
            if (name === 'ss') {
              const p = posts.find(x => x._id === id)
              if (p) {
                if (!p.ss_xx) p.ss_xx = {}
                p.ss_xx.huifunb = (p.ss_xx.huifunb || 0) + 1
              }
            }
            if (name === 'post_comments') {
              const c = postComments.find(x => x._id === id)
              if (c) c.replyCount = (c.replyCount || 0) + 1
            }
            return { stats: { updated: 1 } }
          }
        }),
        add: async ({ data }) => {
          postComments.push(data)
          return { _id: data._id }
        }
      })
    }
    return handler(tx)
  }
}

// 拦截 wx-server-sdk
const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') {
    return {
      init() {},
      DYNAMIC_CURRENT_ENV: 'test',
      database: () => mockDb,
      getWXContext: () => ({ OPENID: currentOpenid }),
      openapi: {
        subscribeMessage: {
          send: async () => ({ errCode: 0 })
        }
      }
    }
  }
  return originalLoad.call(this, request, parent, isMain)
}

const fbplFn = require('../cloudfunctions/fbpl/index.js')
const commentService = require('../miniprogram/services/comment-service.js')

test('马甲评论专项 1: 用户切换新马甲后发评，服务端与客户端均正确显示该马甲昵称与头像，绝不显示“校园用户”', async () => {
  postComments = []
  currentOpenid = 'openid_alice'
  const aliceMask1 = {
    identityId: 'mask_alice_01',
    nickname: '神秘白客',
    avatar: 'https://cdn.example.com/avatar_mask1.png',
    createdAt: Date.now()
  }

  users = [{
    _id: 'doc_alice',
    _openid: 'openid_alice',
    userId: 'u_alice_real',
    homeSchoolId: 'tjarts',
    phone: '13800138000',
    ban: false,
    userinfo: { username: '真实爱丽丝', userphoto: '/images/alice.png' },
    masks: [aliceMask1]
  }]

  posts = [{
    _id: 'post_mask_test_01',
    schoolId: 'tjarts',
    commentStorageVersion: 2,
    ss_xx: {
      schoolId: 'tjarts',
      lzid: 'u_bob_real',
      huifunb: 0,
      huifunr: []
    }
  }]

  // 服务端发评
  const publishRes = await fbplFn.main({
    action: 'commentV2',
    postId: 'post_mask_test_01',
    schoolId: 'tjarts',
    identityId: 'mask_alice_01',
    content: '这是用新马甲发的评论',
    clientToken: 'ct_mask_01'
  })

  assert.equal(publishRes.success, true, '发评应当成功')
  assert.ok(publishRes.comment, '服务端必须返回权威公开 comment 实体')
  assert.equal(publishRes.comment.authorSnapshot.nickname, '神秘白客', '快照昵称必须为马甲昵称')
  assert.equal(publishRes.comment.authorSnapshot.avatar, 'https://cdn.example.com/avatar_mask1.png', '快照头像必须为马甲头像')
  assert.equal(publishRes.comment.isMask, true, '标记必须为马甲')
  assert.equal(publishRes.comment.publicAuthorId, 'mask_alice_01', '公开标识必须为马甲 ID')
  // 核心隐私底线：返回给客户端的公开 comment 绝不携带真实的 authorUserId
  assert.equal(publishRes.comment.authorUserId, undefined, '严禁向客户端暴露真实业务 userId')

  // 客户端适配测试：即使直接交由 commentService 适配，ViewModel 必须保留马甲昵称
  const postContext = { schoolId: 'tjarts' }
  const vm = commentService.adaptCommentToViewModel(publishRes.comment, postContext)
  assert.equal(vm.name, '神秘白客', '客户端展示昵称必须是马甲昵称，绝不是校园用户')
  assert.equal(vm.photo, 'https://cdn.example.com/avatar_mask1.png', '客户端展示头像必须是马甲头像')
  assert.notEqual(vm.name, '校园用户', '坚决杜绝显示为校园用户')
  assert.equal(vm.wbnr, '这是用新马甲发的评论')
})

test('马甲评论专项 2: 切换到第二个不同新马甲发评，且二级回复也能正确显示该马甲昵称', async () => {
  const aliceMask2 = {
    identityId: 'mask_alice_02',
    nickname: '暗夜飞鸟',
    avatar: 'https://cdn.example.com/avatar_mask2.png',
    createdAt: Date.now()
  }
  users[0].masks.push(aliceMask2)

  // 先有一条根评论
  const rootComment = postComments[0]

  // 使用第二个马甲回复根评论
  const replyRes = await fbplFn.main({
    action: 'commentV2',
    postId: 'post_mask_test_01',
    schoolId: 'tjarts',
    identityId: 'mask_alice_02',
    rootCommentId: rootComment._id,
    content: '这是用第二个马甲发表的二级回复',
    clientToken: 'ct_mask_02'
  })

  assert.equal(replyRes.success, true)
  assert.ok(replyRes.comment)
  assert.equal(replyRes.comment.level, 2)
  assert.equal(replyRes.comment.authorSnapshot.nickname, '暗夜飞鸟')
  assert.equal(replyRes.comment.authorSnapshot.avatar, 'https://cdn.example.com/avatar_mask2.png')
  assert.equal(replyRes.comment.isMask, true)

  // 适配二级回复视图模型
  const postContext = { schoolId: 'tjarts' }
  const replyVm = commentService.adaptReplyToViewModel(replyRes.comment, rootComment, postContext)
  assert.equal(replyVm.rawNickname, '暗夜飞鸟', '二级回复的原始昵称必须为新马甲')
  assert.equal(replyVm.photo, 'https://cdn.example.com/avatar_mask2.png')
  assert.notEqual(replyVm.name, '校园用户')
})

test('马甲评论专项 3: 客户端本地降级安全网测试，即使 publishResult 缺失 comment，也不得退化为“校园用户”', async () => {
  // 模拟 plate2 内部拼装降级逻辑
  const pinglunnr = {
    name: '备用马甲',
    photo: '/avatar/backup.png',
    isMask: true,
    identityId: 'mask_backup',
    authorSchoolId: 'tjarts',
    tp: []
  }
  const fallbackResult = {
    success: true,
    commentId: 'c_mock_fallback_01',
    level: 1,
    postId: 'post_mask_test_01',
    createdAt: Date.now()
  }

  let comment = fallbackResult.comment || null
  if (!comment) {
    comment = {
      commentId: fallbackResult.commentId,
      _id: fallbackResult.commentId,
      postId: 'post_mask_test_01',
      level: 1,
      content: '安全降级测试内容',
      images: [],
      authorSnapshot: {
        nickname: pinglunnr.name,
        avatar: pinglunnr.photo,
        gender: ''
      },
      authorSchoolId: pinglunnr.authorSchoolId,
      isLouzhu: false,
      isMask: true,
      publicAuthorId: pinglunnr.identityId,
      likeCount: 0,
      status: 'normal',
      createdAt: fallbackResult.createdAt
    }
  }

  const postContext = { schoolId: 'tjarts' }
  const vm = commentService.adaptCommentToViewModel(comment, postContext)
  assert.equal(vm.name, '备用马甲', '降级组装后必须正确显示所选马甲昵称')
  assert.equal(vm.photo, '/avatar/backup.png')
  assert.notEqual(vm.name, '校园用户')
})

test('马甲评论专项 4: 兼容历史 maskId 字段，且非法/伪造马甲身份被服务端严格拒绝', async () => {
  // 1. 兼容历史数据中有 maskId 的马甲
  users[0].masks.push({
    maskId: 'mask_legacy_09',
    nickname: '历史格式马甲',
    avatar: '/avatar/legacy.png'
  })

  const legacyRes = await fbplFn.main({
    action: 'commentV2',
    postId: 'post_mask_test_01',
    schoolId: 'tjarts',
    identityId: 'mask_legacy_09',
    content: '兼容历史马甲测试',
    clientToken: 'ct_mask_legacy'
  })

  assert.equal(legacyRes.success, true)
  assert.equal(legacyRes.comment.authorSnapshot.nickname, '历史格式马甲')

  // 2. 伪造或不存在的马甲必须被拒绝
  const fakeRes = await fbplFn.main({
    action: 'commentV2',
    postId: 'post_mask_test_01',
    schoolId: 'tjarts',
    identityId: 'mask_fake_does_not_exist',
    content: '尝试伪造身份',
    clientToken: 'ct_mask_fake'
  })

  assert.equal(fakeRes.success, false)
  assert.equal(fakeRes.errCode, 'IDENTITY_NOT_FOUND')
})
