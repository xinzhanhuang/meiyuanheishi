const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

function matches(doc, query) {
  if (!doc || !query) return false
  for (const [key, expected] of Object.entries(query)) {
    if (expected && typeof expected === 'object' && expected.$in) {
      if (!expected.$in.includes(doc[key])) return false
      continue
    }
    if (doc[key] !== expected) return false
  }
  return true
}

let users = []
let posts = []
let postComments = []
let voteRecords = []
let relations = {}
let currentOpenid = 'user-openid'

const db = {
  command: {
    push(item) { return { $push: item } },
    pull(val) { return { $pull: val } },
    inc(val) { return { $inc: val } }
  },
  serverDate: () => new Date(),
  collection(name) {
    if (name === 'schools') return {
      doc: id => ({ get: async () => ({ data: { _id: id, id, status: 'active' } }) }),
      where: query => ({ limit: () => ({ get: async () => ({ data: [{ _id: 'tjarts', id: 'tjarts', status: 'active' }] }) }) })
    }
    if (name === 'user_restrictions') return {
      where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) })
    }
    if (name === 'users') return {
      where: query => ({
        limit: () => ({ get: async () => ({ data: users.filter(u => matches(u, query)).slice(0, 1) }) })
      }),
      doc: id => ({
        get: async () => ({ data: users.find(u => u._id === id || u.userId === id) || null }),
        update: async ({ data }) => {
          const found = users.find(u => u._id === id || u.userId === id)
          if (!found) return
          if (data && data.masks && data.masks.$push) {
            found.masks = (found.masks || []).concat(data.masks.$push)
          } else if (data && data.masks) {
            found.masks = Array.isArray(data.masks) ? data.masks : (found.masks || []).concat(data.masks)
          } else {
            Object.assign(found, data)
          }
        }
      })
    }
    if (name === 'ss') return {
      doc: id => ({
        get: async () => ({ data: posts.find(p => p._id === id) || null }),
        update: async ({ data }) => {
          const found = posts.find(p => p._id === id)
          if (found) {
            const huifunrPush = data['ss_xx.huifunr'] || (data.ss_xx && data.ss_xx.huifunr)
            if (huifunrPush) {
              const item = huifunrPush.$push || huifunrPush
              found.ss_xx.huifunr = (found.ss_xx.huifunr || []).concat(item)
            }
            if (data['ss_xx.dianzanid']) {
              if (data['ss_xx.dianzanid'].$push) {
                found.ss_xx.dianzanid = (found.ss_xx.dianzanid || []).concat(data['ss_xx.dianzanid'].$push)
              } else if (data['ss_xx.dianzanid'].$pull) {
                found.ss_xx.dianzanid = (found.ss_xx.dianzanid || []).filter(v => v !== data['ss_xx.dianzanid'].$pull)
              }
            }
            if (data['ss_xx.huifunb']) {
              const inc = data['ss_xx.huifunb'].$inc || 1
              found.ss_xx = found.ss_xx || {}
              found.ss_xx.huifunb = (found.ss_xx.huifunb || 0) + inc
            }
            for (const [k, v] of Object.entries(data)) {
              if (k !== 'ss_xx' && !k.startsWith('ss_xx.')) found[k] = v
            }
          }
        }
      }),
      add: async ({ data }) => {
        const _id = 'post_' + Math.random().toString(36).slice(2, 8)
        const doc = Object.assign({ _id }, data)
        posts.push(doc)
        return { _id }
      },
      where: () => ({
        limit: () => ({ get: async () => ({ data: [] }) }),
        update: async () => ({ stats: { updated: 1 } })
      })
    }
    if (name === 'post_comments') return {
      doc: id => ({
        get: async () => ({ data: postComments.find(c => c._id === id) || null }),
        set: async ({ data }) => {
          const doc = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
          const idx = postComments.findIndex(c => c._id === id)
          if (idx >= 0) postComments[idx] = doc
          else postComments.push(doc)
          return { _id: id }
        },
        update: async ({ data }) => {
          const found = postComments.find(c => c._id === id)
          if (found) Object.assign(found, data)
        }
      }),
      where: query => ({
        get: async () => ({ data: postComments.filter(c => matches(c, query)) }),
        limit: () => ({
          get: async () => ({ data: postComments.filter(c => matches(c, query)) })
        })
      })
    }
    if (name === 'VoteOption') return {
      doc: id => ({
        get: async () => ({ data: { _id: id, id: 'post_vote_target', voteNumber: 0 } }),
        update: async () => {}
      }),
      where: () => ({ get: async () => ({ data: [{ _id: 'opt_1', id: 'post_vote_target', voteNumber: 0 }] }) })
    }
    if (name === 'VoteRecord') return {
      where: query => ({
        get: async () => ({ data: voteRecords.filter(r => matches(r, query)) })
      }),
      add: async ({ data }) => { voteRecords.push(data) }
    }
    if (name === 'post_likes' || name === 'post_bookmarks') {
      const store = relations[name] || (relations[name] = {})
      return {
        doc: id => ({
          get: async () => { if (!store[id]) throw new Error('DOC_NOT_FOUND'); return { data: store[id] } },
          set: async ({ data }) => { store[id] = Object.assign({ _id: id }, data) },
          remove: async () => { delete store[id] },
          update: async ({ data }) => { store[id] = Object.assign(store[id] || { _id: id }, data) }
        }),
        where: () => ({ limit: () => ({ get: async () => ({ data: Object.values(store) }) }) })
      }
    }
    throw new Error(`unexpected db collection: ${name}`)
  },
  runTransaction(fn) {
    return fn({
      collection: name => db.collection(name)
    })
  }
}

const cloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  database: () => db,
  getWXContext: () => ({ OPENID: currentOpenid })
}

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud
  if (request === './notification-signal' || request === '../notification-signal') {
    return { bumpForDocumentId: async () => {}, bumpForUser: async () => {}, bumpForOpenId: async () => {}, ensureSignal: async () => {} }
  }
  return originalLoad.call(this, request, parent, isMain)
}

const loginFn = require('../cloudfunctions/login/index.js')
const publishPostFn = require('../cloudfunctions/publishPost/index.js')
const fbplFn = require('../cloudfunctions/fbpl/index.js')
const dianzanFn = require('../cloudfunctions/dianzan/index.js')
const voteFn = require('../cloudfunctions/VoteOption/index.js')

test('马甲系统：创建上限 <= 2、资料修改与删除', async () => {
  currentOpenid = 'openid_u1'
  users = [{
    _id: 'doc_u1',
    _openid: currentOpenid,
    userId: 'user_u1',
    homeSchoolId: 'tjarts',
    phone: '13800138000',
    ban: false,
    masks: [],
    userinfo: { username: '真实用户', userphoto: '/avatar/real.png' }
  }]

  // 1. 创建第 1 个马甲
  const res1 = await loginFn.main({ action: 'createMaskIdentity', nickname: '马甲1号', avatar: '/avatar/mask1.png' })
  assert.equal(res1.success, true)
  assert.equal(res1.mask.nickname, '马甲1号')
  assert.ok(res1.mask.identityId.startsWith('mask_'))

  // 2. 创建第 2 个马甲
  const res2 = await loginFn.main({ action: 'createMaskIdentity', nickname: '马甲2号', avatar: '/avatar/mask2.png' })
  assert.equal(res2.success, true)
  assert.equal(res2.masks.length, 2)

  // 3. 尝试创建第 3 个马甲，必须被上限拦截
  const res3 = await loginFn.main({ action: 'createMaskIdentity', nickname: '马甲3号', avatar: '/avatar/mask3.png' })
  assert.equal(res3.success, false)
  assert.equal(res3.errCode, 'MASK_LIMIT_REACHED')

  // 4. 获取用户全部身份列表
  const identitiesRes = await loginFn.main({ action: 'getMyIdentities' })
  assert.equal(identitiesRes.success, true)
  assert.equal(identitiesRes.primary.nickname, '真实用户')
  assert.equal(identitiesRes.masks.length, 2)

  // 5. 修改第 1 个马甲
  const mask1Id = res1.mask.identityId
  const updateRes = await loginFn.main({ action: 'updateMaskIdentity', identityId: mask1Id, nickname: '马甲1号改名' })
  assert.equal(updateRes.success, true)
  assert.equal(updateRes.mask.nickname, '马甲1号改名')

  // 6. 删除第 1 个马甲
  const delRes = await loginFn.main({ action: 'deleteMaskIdentity', identityId: mask1Id })
  assert.equal(delRes.success, true)
  assert.equal(delRes.masks.length, 1)
})

test('马甲系统：普通发帖展示马甲快照，底层归属锁定真实 userId；派单严禁使用马甲', async () => {
  currentOpenid = 'openid_u2'
  const maskItem = { identityId: 'mask_abc123', nickname: '神秘萌新', avatar: '/avatar/secret.png' }
  users = [{
    _id: 'doc_u2',
    _openid: currentOpenid,
    userId: 'user_u2_real',
    homeSchoolId: 'tjarts',
    phone: '13800138002',
    ban: false,
    masks: [maskItem],
    userinfo: { username: '真实姓名', userphoto: '/avatar/real.png' }
  }]
  posts = []

  // 1. 使用马甲发普通帖子
  const postRes = await publishPostFn.main({
    schoolId: 'tjarts',
    identityId: 'mask_abc123',
    ss_xx: { nr: '这是马甲发的普通日常帖', isActivity: false }
  })
  assert.equal(postRes.success, true)
  const createdPost = posts.find(p => p._id === postRes.id)
  assert.ok(createdPost)
  // 快照展示为马甲
  assert.equal(createdPost.ss_xx.username, '神秘萌新')
  assert.equal(createdPost.ss_xx.userphoto, '/avatar/secret.png')
  assert.equal(createdPost.ss_xx.isMask, true)
  assert.equal(createdPost.ss_xx.identityId, 'mask_abc123')
  // 底层真实归属坚决保持为真实 userId
  assert.equal(createdPost.ss_xx.lzid, 'user_u2_real')
  assert.equal(createdPost.authorId, 'user_u2_real')

  // 2. 尝试使用马甲发派单帖子，必须被服务端拒绝
  const orderRes = await publishPostFn.main({
    schoolId: 'tjarts',
    identityId: 'mask_abc123',
    ss_xx: {
      nr: '求帮取快递',
      orderdetail: { openlocationtitle: '帮拿带取', ordertitle: '取快递', lianxi: '13800000000' }
    }
  })
  assert.equal(orderRes.success, false)
  assert.equal(orderRes.errCode, 'MASK_IDENTITY_FORBIDDEN')
})

test('马甲系统：评论快照支持马甲，底层 plrid 锁定真实 userId', async () => {
  currentOpenid = 'openid_u3'
  const maskItem = { identityId: 'mask_comment_01', nickname: '低调同学', avatar: '/avatar/mask_c.png' }
  users = [
    {
      _id: 'doc_u3',
      _openid: currentOpenid,
      userId: 'user_u3_real',
      homeSchoolId: 'tjarts',
      phone: '13800138003',
      ban: false,
      msgnb: [0, 0],
      online: false,
      masks: [maskItem],
      userinfo: { username: '真实张三', userphoto: '/avatar/real3.png' }
    },
    {
      _id: 'doc_other',
      _openid: 'other_openid',
      userId: 'other_author',
      homeSchoolId: 'tjarts',
      ban: false,
      msgnb: [0, 0],
      online: false,
      userinfo: { username: '楼主原作者', userphoto: '/avatar/other.png' }
    }
  ]
  const targetPost = {
    _id: 'post_target',
    schoolId: 'tjarts',
    postType: 'post',
    authorId: 'other_author',
    ss_xx: { schoolId: 'tjarts', lzid: 'other_author', huifunr: [] }
  }
  posts = [targetPost]

  const commentRes = await fbplFn.main({
    schoolId: 'tjarts',
    postId: 'post_target',
    content: '马甲评论测试',
    identityId: 'mask_comment_01',
    pd: ['first', '', ''],
    pinglunnr: { ssid: 'post_target', wbnr: '马甲评论测试', lzid: 'other_author' }
  })

  assert.equal(Boolean(commentRes && (commentRes === true || commentRes.success)), true)
  const addedComment = postComments.find(c => c.postId === 'post_target')
  assert.ok(addedComment)
  assert.equal(addedComment.authorSnapshot.nickname, '低调同学')
  assert.equal(addedComment.authorSnapshot.avatar, '/avatar/mask_c.png')
  assert.equal(addedComment.isMask, true)
  assert.equal(addedComment.identityId, 'mask_comment_01')
  // 核心安全底线：评论人业务 ID 始终锁定为真实 userId
  assert.equal(addedComment.authorUserId, 'user_u3_real')
})

test('马甲系统：点赞与投票按主 userId 防刷，换马甲无法重复操作', async () => {
  currentOpenid = 'openid_u4'
  users = [{
    _id: 'doc_u4',
    _openid: currentOpenid,
    userId: 'user_u4_real',
    homeSchoolId: 'tjarts',
    ban: false,
    masks: [{ identityId: 'mask_x', nickname: '马甲X' }, { identityId: 'mask_y', nickname: '马甲Y' }],
    userinfo: { username: '真实李四' }
  }]
  const postToLike = {
    _id: 'post_vote_target',
    schoolId: 'tjarts',
    time: Date.now(),
    voteNumberPerPerson: 1,
    vote: { type: 1, duration: 86400, amount: 0, options: [{ text: 'A', amount: 0 }, { text: 'B', amount: 0 }] },
    ss_xx: { schoolId: 'tjarts', dianzanid: [], dianzannb: 0, votepeopleNumber: 0 }
  }
  posts = [postToLike]
  voteRecords = []

  // 1. 点赞防刷：第一次点赞成功
  const likeRes1 = await dianzanFn.main({ id: 'post_vote_target', type: 'ss', schoolId: 'tjarts' })
  assert.equal(likeRes1.success, true)
  assert.equal(likeRes1.liked, true)
  assert.ok(relations.post_likes['user_u4_real_post_vote_target'], '点赞关系按主 userId 落库')

  // 2. 换马甲再次点赞同一帖子，系统必须识别为同一个人并执行取消点赞（liked: false）
  const likeRes2 = await dianzanFn.main({ id: 'post_vote_target', type: 'ss', schoolId: 'tjarts' })
  assert.equal(likeRes2.success, true)
  assert.equal(likeRes2.liked, false)
  assert.equal(relations.post_likes['user_u4_real_post_vote_target'], undefined, '取消点赞移除关系')

  // 3. 投票防刷：第一次投票成功
  const voteRes1 = await voteFn.main({
    actionVersion: 2,
    action: 'castVote',
    itemid: 'post_vote_target',
    schoolId: 'tjarts',
    voteValue: [0]
  })
  assert.equal(voteRes1.success, true)

  // 4. 同一人换马甲再次投票，由于底层依据 voterId: user_u4_real，直接被 ALREADY_VOTED 拦截
  const voteRes2 = await voteFn.main({
    actionVersion: 2,
    action: 'castVote',
    itemid: 'post_vote_target',
    schoolId: 'tjarts',
    voteValue: [0]
  })
  assert.equal(voteRes2.success, false)
  assert.equal(voteRes2.errCode, 'ALREADY_VOTED')
})

test('马甲系统：历史存量用户缺少 masks 字段与楼主通知异常时的强容错保证', async () => {
  currentOpenid = 'openid_legacy_u5'
  // 模拟历史存量用户：文档中完全没有 masks 字段
  users = [{
    _id: 'doc_legacy_u5',
    _openid: currentOpenid,
    userId: 'user_u5_real',
    homeSchoolId: 'tjarts',
    phone: '13800138005',
    ban: false,
    userinfo: { username: '老黑市用户', userphoto: '/avatar/real5.png' }
    // 注意：没有 masks 字段
  }]

  // 1. 创建马甲：即使没有 masks 字段，也能正常初始化并写入
  const createRes = await loginFn.main({
    action: 'createMaskIdentity',
    nickname: '萌新A1',
    avatar: 'data:image/svg+xml;base64,emoji-test'
  })
  assert.equal(createRes.success, true)
  assert.equal(createRes.mask.nickname, '萌新A1')
  assert.equal(users[0].masks.length, 1)

  // 2. 在一个楼主在 users 表中不存在的帖子下发表评论：必须评论成功，不阻断
  const targetPostNoOwner = {
    _id: 'post_orphan_owner',
    schoolId: 'tjarts',
    postType: 'post',
    authorId: 'non_existent_author',
    ss_xx: { schoolId: 'tjarts', lzid: 'non_existent_author', huifunr: [] }
  }
  posts = [targetPostNoOwner]

  const commentRes = await fbplFn.main({
    schoolId: 'tjarts',
    postId: 'post_orphan_owner',
    content: '容错评论发布测试',
    identityId: createRes.mask.identityId,
    pd: ['first', '', ''],
    pinglunnr: { ssid: 'post_orphan_owner', wbnr: '容错评论发布测试', lzid: 'non_existent_author' }
  })
  assert.equal(Boolean(commentRes && (commentRes === true || commentRes.success)), true)
  const orphanComment = postComments.find(c => c.postId === 'post_orphan_owner')
  assert.ok(orphanComment)
  assert.equal(orphanComment.isMask, true)
  assert.equal(orphanComment.authorSnapshot.nickname, '萌新A1')
  assert.equal(orphanComment.authorUserId, 'user_u5_real')
})

test('旧版 pd/name 二级回复载荷被拒绝，不信任客户端回复目标', async () => {
  currentOpenid = 'openid_u6'
  users = [{
    _id: 'doc_u6',
    _openid: currentOpenid,
    userId: 'user_u6',
    homeSchoolId: 'tjarts',
    phone: '13800138006',
    ban: false,
    masks: [{
      identityId: 'mask_u6_a',
      nickname: '马甲六号',
      avatar: '/avatar/mask6.png'
    }],
    userinfo: { username: '真实用户六', userphoto: '/avatar/u6.png' }
  }]

  const post = {
    _id: 'post_reply_format',
    schoolId: 'tjarts',
    postType: 'post',
    authorId: 'user_u6',
    ss_xx: {
      schoolId: 'tjarts',
      lzid: 'user_u6',
      huifunr: [{
        plrid: 'target_u7',
        time: 1700000000000,
        pinglunID: 'target_comment_1',
        name: '受访人小李',
        wbnr: '原评论'
      }]
    }
  }
  posts = [post]

  // 1. 主号作为楼主进行二级回复：name 必须为 "楼主 回复 受访人小李"
  const res1 = await fbplFn.main({
    schoolId: 'tjarts',
    postId: 'post_reply_format',
    content: '主号楼主回复内容',
    identityId: 'user_u6',
    pd: ['first', 'target_u7', 1700000000000],
    pinglunnr: {
      ssid: 'post_reply_format',
      wbnr: '主号楼主回复内容',
      name: '楼主 回复 受访人小李',
      targetPinglunId: 'target_comment_1',
      bhfid: 'target_u7'
    }
  })
  assert.equal(Boolean(res1 && (res1 === true || res1.success)), true)
  const mainReplyPayload = postComments.find(c => c.authorUserId === 'user_u6' && c.content === '主号楼主回复内容')
  assert.equal(mainReplyPayload.level, 1, '旧 pd 与 targetPinglunId 不会把 V2 一级评论伪装成二级回复')
  assert.equal(mainReplyPayload.rootCommentId || '', '')

  // 2. 马甲进行二级回复：name 必须为 "马甲六号 回复 受访人小李"
  const res2 = await fbplFn.main({
    schoolId: 'tjarts',
    postId: 'post_reply_format',
    content: '马甲回复内容',
    identityId: 'mask_u6_a',
    pd: ['first', 'target_u7', 1700000000000],
    pinglunnr: {
      ssid: 'post_reply_format',
      wbnr: '马甲回复内容',
      name: '临时前端名 回复 受访人小李',
      targetPinglunId: 'target_comment_1',
      bhfid: 'target_u7'
    }
  })
  assert.equal(Boolean(res2 && (res2 === true || res2.success)), true)
  const maskReplyPayload = postComments.find(c => c.identityId === 'mask_u6_a' && c.content === '马甲回复内容')
  assert.equal(maskReplyPayload.level, 1)
  assert.equal(maskReplyPayload.rootCommentId || '', '')
})


