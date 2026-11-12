const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')
const fs = require('node:fs')

function createFixture(initialRows = {}) {
  const rows = {
    users: {
      'user_normal_doc': {
        _id: 'user_normal_doc',
        userId: 'user_normal',
        _openid: 'openid_normal',
        userinfo: { username: '普通学生', userphoto: '/avatar.png' },
        message: [],
        dzmessage: []
      },
      'user_other_doc': {
        _id: 'user_other_doc',
        userId: 'user_other',
        _openid: 'openid_other',
        userinfo: { username: '互动学生', userphoto: '/other.png' },
        message: [],
        dzmessage: []
      },
      'user_banned_doc': {
        _id: 'user_banned_doc',
        userId: 'user_banned',
        _openid: 'openid_banned',
        ban: true,
        userinfo: { username: '被封禁账号' }
      },
      'user_third_doc': {
        _id: 'user_third_doc',
        userId: 'user_third',
        _openid: 'openid_third',
        userinfo: { username: '第三方学生', userphoto: '/third.png' },
        message: [],
        dzmessage: []
      },
      'user_no_userid_doc': {
        _id: 'user_no_userid_doc',
        _openid: 'openid_no_userid',
        userinfo: { username: '历史无业务ID用户' }
      },
      ...initialRows.users
    },
    schools: {
      'school-A': { _id: 'school-A', id: 'school-A', status: 'active' },
      ...initialRows.schools
    },
    ss: {
      'post_active': {
        _id: 'post_active',
        schoolId: 'school-A',
        status: 'active',
        moderationStatus: 'active',
        ss_xx: {
          lzid: 'user_normal',
          nr: '正常公开的帖子',
          dianzanid: [],
          dianzannb: 0,
          Mazhu: [],
          huifunr: [
            {
              pinglunID: 'c1',
              plrid: 'user_normal',
              time: 1000,
              wbnr: '原楼层评论',
              dianzhanID: [],
              pldianzannb: 0,
              huifu: [],
              huifunb: 0
            }
          ],
          huifunb: 1
        }
      },
      'post_hidden_by_status': {
        _id: 'post_hidden_by_status',
        schoolId: 'school-A',
        status: 'hidden',
        moderationStatus: 'active',
        ss_xx: {
          lzid: 'user_normal',
          nr: '被管理员隐藏的帖子',
          dianzanid: ['user_other'],
          dianzannb: 1,
          Mazhu: ['user_other'],
          huifunr: [
            {
              pinglunID: 'c_hidden_1',
              plrid: 'user_normal',
              time: 2000,
              wbnr: '隐藏帖里的评论',
              dianzhanID: ['user_other'],
              pldianzannb: 1,
              huifu: [],
              huifunb: 0
            }
          ],
          huifunb: 1
        }
      },
      'post_hidden_by_moderation': {
        _id: 'post_hidden_by_moderation',
        schoolId: 'school-A',
        status: 'active',
        moderationStatus: 'hidden',
        ss_xx: {
          lzid: 'user_normal',
          nr: 'AI雷达机审隐藏的帖子',
          dianzanid: [],
          dianzannb: 0,
          Mazhu: [],
          huifunr: []
        }
      },
      'post_deleted': {
        _id: 'post_deleted',
        schoolId: 'school-A',
        status: 'deleted',
        moderationStatus: 'deleted',
        ss_xx: {
          lzid: 'user_normal',
          nr: '软删除的帖子',
          dianzanid: [],
          dianzannb: 0,
          Mazhu: [],
          huifunr: []
        }
      },
      'post_legacy_no_status': {
        _id: 'post_legacy_no_status',
        schoolId: 'school-A',
        // 历史老帖无 status 和 moderationStatus 字段
        ss_xx: {
          lzid: 'user_normal',
          nr: '2.0升级前发布的老帖子',
          dianzanid: [],
          dianzannb: 0,
          Mazhu: [],
          huifunr: []
        }
      },
      'post_reported_threshold': {
        _id: 'post_reported_threshold',
        schoolId: 'school-A',
        status: 'active',
        moderationStatus: 'active',
        ss_xx: {
          lzid: 'user_normal',
          nr: '被多人举报的违规帖子',
          jubao: [0, 10], // 举报数达到 10
          dianzanid: [],
          dianzannb: 0,
          Mazhu: [],
          huifunr: []
        }
      },
      'post_reported_and_restored': {
        _id: 'post_reported_and_restored',
        schoolId: 'school-A',
        status: 'active',
        moderationStatus: 'active',
        restoredAt: 1700000000000,
        moderatedAt: 1699999000000,
        time: 5000,
        postType: 'post',
        ss_xx: {
          lzid: 'user_normal',
          nr: '被举报10次但经过申诉恢复的帖子',
          jubao: [['reporter_1', 'reporter_2'], 10],
          dianzanid: [],
          dianzannb: 0,
          Mazhu: [],
          huifunr: [
            {
              pinglunID: 'c_restored_1',
              plrid: 'user_normal',
              time: 3000,
              wbnr: '恢复帖原楼层评论',
              dianzhanID: [],
              pldianzannb: 0,
              huifu: [],
              huifunb: 0
            }
          ],
          huifunb: 1,
          orderdetail: { openlocationtitle: '111' }
        }
      },
      'post_restored_then_banned_again': {
        _id: 'post_restored_then_banned_again',
        schoolId: 'school-A',
        status: 'hidden',
        moderationStatus: 'hidden',
        restoredAt: 1700000000000,
        moderatedAt: 1700001000000,
        time: 5000,
        postType: 'post',
        ss_xx: {
          lzid: 'user_normal',
          nr: '恢复后又被管理员重新封禁的帖子',
          jubao: [['reporter_1'], 10],
          dianzanid: [],
          dianzannb: 0,
          Mazhu: [],
          huifunr: [],
          huifunb: 0,
          orderdetail: { openlocationtitle: '111' }
        }
      },
      ...initialRows.ss
    },
    tj: { ...initialRows.tj },
    tianmeizhoubian: {
      'zhoubian_1': {
        _id: 'zhoubian_1',
        schoolId: 'school-A',
        status: 'active',
        moderationStatus: 'active',
        ss_xx: {
          lzid: 'user_normal',
          schoolId: 'school-A',
          checked: true,
          remark_num: 5,
          huifunr: []
        }
      },
      ...initialRows.tianmeizhoubian
    },
    user_restrictions: { ...initialRows.user_restrictions },
    post_comments: {
      'c1': {
        _id: 'c1',
        postId: 'post_active',
        schoolId: 'school-A',
        authorUserId: 'user_normal',
        level: 1,
        content: '原楼层评论',
        likeCount: 0,
        status: 'normal'
      },
      'c_hidden_1': {
        _id: 'c_hidden_1',
        postId: 'post_hidden_by_status',
        schoolId: 'school-A',
        authorUserId: 'user_normal',
        level: 1,
        content: '隐藏帖里的评论',
        likeCount: 1,
        status: 'normal'
      },
      ...initialRows.post_comments
    },
    comment_likes: {
      'user_other_c_hidden_1': {
        _id: 'user_other_c_hidden_1',
        postId: 'post_hidden_by_status',
        commentId: 'c_hidden_1',
        userId: 'user_other',
        schoolId: 'school-A',
        active: true
      },
      ...initialRows.comment_likes
    },
    comment_reports: { ...initialRows.comment_reports }
  }

  let currentOpenid = 'openid_other'

  const command = {
    push: value => ({ operation: 'push', value }),
    pull: value => ({ operation: 'pull', value }),
    inc: value => ({ operation: 'inc', value }),
    neq: value => ({ operation: 'neq', value }),
    nin: value => ({ operation: 'nin', value }),
    eq: value => ({ operation: 'eq', value }),
    lte: value => ({ operation: 'lte', value, op: 'lte' }),
    gt: value => ({ operation: 'gt', value, op: 'gt' }),
    and: value => ({ operation: 'and', value, op: 'and' }),
    or: value => ({ operation: 'or', value, op: 'or' }),
    elemMatch: value => ({ operation: 'elemMatch', value, op: 'elemMatch' })
  }

  const applyUpdate = (target, updateData) => {
    for (const [key, value] of Object.entries(updateData)) {
      if (key === 'ss_xx' && value && typeof value === 'object' && !value.operation) {
        target.ss_xx = target.ss_xx || {}
        applyUpdate(target.ss_xx, value)
        continue
      }
      if (key.includes('.$.')) {
        const [arrayPath, field] = key.split('.$.')
        const parts = arrayPath.split('.')
        let curr = target
        for (const p of parts) curr = curr && curr[p]
        if (Array.isArray(curr) && curr.length > 0) {
          const item = curr[0]
          if (value && value.operation === 'push') {
            item[field] = Array.isArray(item[field]) ? [...item[field], value.value] : [value.value]
          } else if (value && value.operation === 'inc') {
            item[field] = (item[field] || 0) + value.value
          } else {
            item[field] = value
          }
        }
        continue
      }
      const parts = key.split('.')
      let curr = target
      for (let i = 0; i < parts.length - 1; i++) {
        curr = curr[parts[i]] = curr[parts[i]] || {}
      }
      const field = parts[parts.length - 1]
      if (value && value.operation === 'push') {
        curr[field] = Array.isArray(curr[field]) ? [...curr[field], value.value] : [value.value]
      } else if (value && value.operation === 'pull') {
        curr[field] = (curr[field] || []).filter(item => item !== value.value)
      } else if (value && value.operation === 'inc') {
        curr[field] = (curr[field] || 0) + value.value
      } else {
        curr[field] = value
      }
    }
  }

  function findDoc(name, id) {
    if (rows[name] && rows[name][id]) return rows[name][id]
    if (rows[name]) return Object.values(rows[name]).find(r => r._id === id) || null
    return null
  }

  const db = {
    command,
    RegExp: value => value,
    collection(name) {
      assert.ok(rows[name], `Collection ${name} does not exist in mock`)
      return {
        where(query) {
          let offset = 0
          let pageSize = Infinity
          const chain = {
            field() { return chain },
            limit(size) { pageSize = size; return chain },
            skip(val) { offset = val; return chain },
            orderBy() { return chain },
            async get() {
              const allRows = Object.values(rows[name])
              const filtered = allRows.filter(row => {
                if (query && query.schoolId) {
                  if (row.schoolId !== query.schoolId) return false
                }
                if (query && query._openid) {
                  return row._openid === query._openid
                }
                if (query && query.userId) {
                  return row.userId === query.userId
                }
                return true
              })
              return { data: filtered.slice(offset, offset + pageSize) }
            },
            async update({ data }) {
              const matched = Object.values(rows[name]).filter(row => {
                return Object.entries(query).every(([k, v]) => {
                  if (k === '_id') return row._id === v
                  return row[k] === v || String(row[k]) === String(v)
                })
              })
              matched.forEach(item => applyUpdate(item, data))
              return { stats: { updated: matched.length } }
            }
          }
          return chain
        },
        doc(id) {
          return {
            async get() {
              const doc = findDoc(name, id)
              return { data: doc ? JSON.parse(JSON.stringify(doc)) : null }
            },
            async set({ data }) {
              if (!rows[name]) rows[name] = {}
              rows[name][id] = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
              return { _id: id }
            },
            async update({ data }) {
              const doc = findDoc(name, id)
              assert.ok(doc, `Document ${id} in ${name} not found`)
              applyUpdate(doc, data)
              return { stats: { updated: 1 } }
            },
            async remove() {
              if (rows[name] && rows[name][id]) {
                delete rows[name][id]
                return { stats: { removed: 1 } }
              }
              return { stats: { removed: 0 } }
            }
          }
        }
      }
    },
    async runTransaction(handler) {
      const transactionDb = {
        collection(name) {
          if (!rows[name]) rows[name] = {}
          return {
            doc(id) {
              return {
                async get() {
                  const doc = findDoc(name, id)
                  return { data: doc ? JSON.parse(JSON.stringify(doc)) : null }
                },
                async set({ data }) {
                  if (!rows[name]) rows[name] = {}
                  rows[name][id] = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
                  return { _id: id }
                },
                async update({ data }) {
                  const doc = findDoc(name, id)
                  assert.ok(doc, `Transaction document ${id} not found`)
                  applyUpdate(doc, data)
                  return { stats: { updated: 1 } }
                },
                async remove() {
                  if (rows[name] && rows[name][id]) {
                    delete rows[name][id]
                    return { stats: { removed: 1 } }
                  }
                  return { stats: { removed: 0 } }
                }
              }
            }
          }
        }
      }
      return handler(transactionDb)
    }
  }

  const cloud = {
    DYNAMIC_CURRENT_ENV: 'mock-env',
    init() {},
    getWXContext() {
      return { OPENID: currentOpenid }
    },
    database() {
      return db
    }
  }

  return {
    rows,
    setOpenid(openid) {
      currentOpenid = openid
    },
    loadFunction(relPath) {
      const targetPath = path.resolve(__dirname, '..', relPath)
      const originalLoad = Module._load
      Module._load = function (request, parent, isMain) {
        if (request === 'wx-server-sdk') return cloud
        if (request === './notification-signal') {
          return { bumpForDocumentId: async () => {}, bumpForOpenId: async () => {} }
        }
        return originalLoad.call(this, request, parent, isMain)
      }
      try {
        delete require.cache[require.resolve(targetPath)]
        return require(targetPath)
      } finally {
        Module._load = originalLoad
      }
    }
  }
}

// -------------------------------------------------------------
// 一、fbpl 评论与回复生命周期拦截测试
// -------------------------------------------------------------
test('fbpl: 正常公开帖子能够正常发表评论', async () => {
  const fixture = createFixture()
  fixture.setOpenid('openid_other')
  const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')

  const res = await fbpl.main({
    postId: 'post_active',
    content: '正常评论测试',
    schoolId: 'school-A',
    pinglunnr: { ssid: 'post_active', schoolId: 'school-A', wbnr: '正常评论测试' },
    pd: ['', '']
  })
  assert.ok(!res || res.success !== false)
  const post = fixture.rows.ss.post_active
  assert.equal(post.ss_xx.huifunb, 2)
})

test('fbpl: 历史缺少状态字段的老帖子能够正常发表评论 (向后兼容)', async () => {
  const fixture = createFixture()
  fixture.setOpenid('openid_other')
  const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')

  const res = await fbpl.main({
    postId: 'post_legacy_no_status',
    content: '兼容老贴评论',
    schoolId: 'school-A',
    pinglunnr: { ssid: 'post_legacy_no_status', schoolId: 'school-A', wbnr: '兼容老贴评论' },
    pd: ['', '']
  })
  assert.ok(!res || res.success !== false)
  const post = fixture.rows.ss.post_legacy_no_status
  assert.equal(post.ss_xx.huifunb, 1)
  const pc = Object.values(fixture.rows.post_comments || {}).find(c => c.postId === 'post_legacy_no_status')
  assert.ok(pc, '评论已写入 post_comments')
})

test('fbpl: status === "hidden" 或 moderationStatus === "hidden" 拒绝新增评论', async () => {
  const fixture = createFixture()
  fixture.setOpenid('openid_other')
  const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')

  // 1. status: 'hidden'
  const res1 = await fbpl.main({
    postId: 'post_hidden_by_status',
    content: '试图评论隐藏帖',
    schoolId: 'school-A',
    pinglunnr: { ssid: 'post_hidden_by_status', schoolId: 'school-A', wbnr: '试图评论隐藏帖' },
    pd: ['', '']
  })
  assert.equal(res1.success, false)
  assert.equal(res1.errCode, 'POST_UNAVAILABLE')

  // 2. moderationStatus: 'hidden'
  const res2 = await fbpl.main({
    postId: 'post_hidden_by_moderation',
    content: '试图评论机审隐藏帖',
    schoolId: 'school-A',
    pinglunnr: { ssid: 'post_hidden_by_moderation', schoolId: 'school-A', wbnr: '试图评论机审隐藏帖' },
    pd: ['', '']
  })
  assert.equal(res2.success, false)
  assert.equal(res2.errCode, 'POST_UNAVAILABLE')
})

test('fbpl: status === "deleted" 软删除帖子拒绝新增评论', async () => {
  const fixture = createFixture()
  fixture.setOpenid('openid_other')
  const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')

  const res = await fbpl.main({
    postId: 'post_deleted',
    content: '试图评论已删帖子',
    schoolId: 'school-A',
    pinglunnr: { ssid: 'post_deleted', schoolId: 'school-A', wbnr: '试图评论已删帖子' },
    pd: ['', '']
  })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'POST_UNAVAILABLE')
})

test('fbpl: 举报达到阈值 (>=10) 的帖子自动拦截评论', async () => {
  const fixture = createFixture()
  fixture.setOpenid('openid_other')
  const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')

  const res = await fbpl.main({
    postId: 'post_reported_threshold',
    content: '试图评论违规帖',
    schoolId: 'school-A',
    pinglunnr: { ssid: 'post_reported_threshold', schoolId: 'school-A', wbnr: '试图评论违规帖' },
    pd: ['', '']
  })
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'POST_UNAVAILABLE')
})

// -------------------------------------------------------------
// 二、dianzan 点赞与收藏生命周期与撤销兼容测试
// -------------------------------------------------------------
test('dianzan: 正常公开帖子可正常点赞、评论点赞和收藏', async () => {
  const fixture = createFixture()
  fixture.setOpenid('openid_other')
  const dianzan = fixture.loadFunction('cloudfunctions/dianzan/index.js')

  // 1. 帖子点赞
  const likeRes = await dianzan.main({ type: 'ss', id: 'post_active', schoolId: 'school-A' })
  assert.equal(likeRes.success, true)
  assert.equal(likeRes.liked, true)
  assert.equal(fixture.rows.ss.post_active.ss_xx.dianzannb, 1)

  // 2. 评论点赞
  const commentLikeRes = await dianzan.main({
    type: 'sspinglun',
    id: 'post_active',
    plid: 'c1',
    schoolId: 'school-A'
  })
  assert.equal(commentLikeRes.success, true)
  assert.equal(commentLikeRes.liked, true)
  assert.equal(fixture.rows.post_comments['c1'].likeCount, 1)

  // 3. 收藏
  const bookmarkRes = await dianzan.main({ type: 'mazhu', id: 'post_active', schoolId: 'school-A' })
  assert.equal(bookmarkRes.success, true)
  assert.equal(bookmarkRes.bookmarked, true)
  assert.deepEqual(fixture.rows.ss.post_active.ss_xx.Mazhu, ['user_other'])
})

test('dianzan: 历史缺少状态字段的老帖子能够正常点赞与收藏', async () => {
  const fixture = createFixture()
  fixture.setOpenid('openid_other')
  const dianzan = fixture.loadFunction('cloudfunctions/dianzan/index.js')

  const res = await dianzan.main({ type: 'ss', id: 'post_legacy_no_status', schoolId: 'school-A' })
  assert.equal(res.success, true)
  assert.equal(res.liked, true)
  assert.equal(fixture.rows.ss.post_legacy_no_status.ss_xx.dianzannb, 1)
})

test('dianzan: 隐藏或已删除帖子禁止新增点赞、评论点赞和收藏', async () => {
  const fixture = createFixture()
  fixture.setOpenid('openid_third') // user_third 此前未赞未收藏且非作者
  const dianzan = fixture.loadFunction('cloudfunctions/dianzan/index.js')

  // 1. 新增帖子点赞 -> 拦截
  const likeRes = await dianzan.main({ type: 'ss', id: 'post_hidden_by_status', schoolId: 'school-A' })
  assert.equal(likeRes.success, false)
  assert.equal(likeRes.errCode, 'POST_UNAVAILABLE')

  // 2. 软删除帖子点赞 -> 拦截
  const delLikeRes = await dianzan.main({ type: 'ss', id: 'post_deleted', schoolId: 'school-A' })
  assert.equal(delLikeRes.success, false)
  assert.equal(delLikeRes.errCode, 'POST_UNAVAILABLE')

  // 3. 举报达标帖子收藏 -> 拦截
  const reportBookmarkRes = await dianzan.main({ type: 'mazhu', id: 'post_reported_threshold', schoolId: 'school-A' })
  assert.equal(reportBookmarkRes.success, false)
  assert.equal(reportBookmarkRes.errCode, 'POST_UNAVAILABLE')

  // 4. 隐藏帖子评论点赞 -> 拦截
  const commentLikeRes = await dianzan.main({
    type: 'sspinglun',
    id: 'post_hidden_by_status',
    plid: 'c_hidden_1',
    schoolId: 'school-A'
  })
  assert.equal(commentLikeRes.success, false)
  assert.equal(commentLikeRes.errCode, 'POST_UNAVAILABLE')
})

test('dianzan: 帖子隐藏后，允许用户取消已有点赞、评论点赞和收藏 (撤销不一刀切)', async () => {
  const fixture = createFixture()
  // user_other 此前已点赞已收藏 post_hidden_by_status
  fixture.setOpenid('openid_other')
  const dianzan = fixture.loadFunction('cloudfunctions/dianzan/index.js')

  assert.equal(fixture.rows.ss.post_hidden_by_status.ss_xx.dianzanid.includes('user_other'), true)
  assert.equal(fixture.rows.ss.post_hidden_by_status.ss_xx.Mazhu.includes('user_other'), true)

  // 1. 取消已有点赞 -> 允许通过
  const cancelLikeRes = await dianzan.main({
    type: 'ss',
    id: 'post_hidden_by_status',
    schoolId: 'school-A'
  })
  assert.equal(cancelLikeRes.success, true)
  assert.equal(cancelLikeRes.liked, false)
  assert.equal(fixture.rows.ss.post_hidden_by_status.ss_xx.dianzannb, 0)
  assert.equal(fixture.rows.ss.post_hidden_by_status.ss_xx.dianzanid.includes('user_other'), false)

  // 2. 取消已有评论点赞 -> 允许通过
  const cancelCommentLikeRes = await dianzan.main({
    type: 'sspinglun',
    id: 'post_hidden_by_status',
    plid: 'c_hidden_1',
    schoolId: 'school-A'
  })
  assert.equal(cancelCommentLikeRes.success, true)
  assert.equal(cancelCommentLikeRes.liked, false)
  assert.equal(fixture.rows.post_comments['c_hidden_1'].likeCount, 0)

  // 3. 取消已有收藏 -> 允许通过
  const cancelBookmarkRes = await dianzan.main({
    type: 'mazhu',
    id: 'post_hidden_by_status',
    schoolId: 'school-A'
  })
  assert.equal(cancelBookmarkRes.success, true)
  assert.equal(cancelBookmarkRes.bookmarked, false)
  assert.equal(fixture.rows.ss.post_hidden_by_status.ss_xx.Mazhu.includes('user_other'), false)
})

test('dianzan & fbpl: 账号封禁校验优先于内容生命周期校验', async () => {
  const fixture = createFixture()
  fixture.setOpenid('openid_banned') // ban: true
  const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')
  const dianzan = fixture.loadFunction('cloudfunctions/dianzan/index.js')

  // 即使针对已隐藏帖子，封号用户依然首先返回 ACCOUNT_BANNED
  const commentRes = await fbpl.main({
    postId: 'post_hidden_by_status',
    content: '封号者评论',
    schoolId: 'school-A',
    pinglunnr: { ssid: 'post_hidden_by_status', schoolId: 'school-A', wbnr: '封号者评论' },
    pd: ['', '']
  })
  assert.equal(commentRes.errCode, 'ACCOUNT_BANNED')

  const likeRes = await dianzan.main({
    type: 'ss',
    id: 'post_hidden_by_status',
    schoolId: 'school-A'
  })
  assert.equal(likeRes.errCode, 'ACCOUNT_BANNED')
})

test('举报恢复一致性: 恢复帖子正常查询、评论、点赞，达阈值未恢复/再次封禁保持拦截', async () => {
  const fixture = createFixture()
  fixture.setOpenid('openid_third')
  const getPublicContent = fixture.loadFunction('cloudfunctions/getPublicContent/index.js')
  const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')
  const dianzan = fixture.loadFunction('cloudfunctions/dianzan/index.js')

  // 1. getPublicContent 详情检查
  // a) 恢复的帖子可以正常获取详情
  const detailRestoredRes = await getPublicContent.main({
    action: 'detail',
    collection: 'ss',
    contentId: 'post_reported_and_restored',
    schoolId: 'school-A'
  })
  assert.equal(detailRestoredRes.success, true)
  assert.equal(detailRestoredRes.post._id, 'post_reported_and_restored')

  // b) 未恢复的达到10次举报的帖子详情返回 CONTENT_NOT_FOUND
  const detailReportedRes = await getPublicContent.main({
    action: 'detail',
    collection: 'ss',
    contentId: 'post_reported_threshold',
    schoolId: 'school-A'
  })
  assert.equal(detailReportedRes.success, false)
  assert.equal(detailReportedRes.errCode, 'CONTENT_NOT_FOUND')

  // c) 恢复后再次被封禁的帖子详情返回 CONTENT_NOT_FOUND
  const detailBannedAgainRes = await getPublicContent.main({
    action: 'detail',
    collection: 'ss',
    contentId: 'post_restored_then_banned_again',
    schoolId: 'school-A'
  })
  assert.equal(detailBannedAgainRes.success, false)
  assert.equal(detailBannedAgainRes.errCode, 'CONTENT_NOT_FOUND')

  // 2. getPublicContent 列表检查 (返回前过滤严格执行不可用剔除)
  const listRes = await getPublicContent.main({
    action: 'list',
    scope: 'home',
    schoolId: 'school-A',
    contentType: 'all',
    sort: 'time'
  })
  assert.equal(listRes.success, true)
  const listIds = listRes.list.map(p => p._id)
  assert.equal(listIds.includes('post_reported_and_restored'), true)
  assert.equal(listIds.includes('post_reported_threshold'), false)
  assert.equal(listIds.includes('post_restored_then_banned_again'), false)

  // 3. fbpl 评论检查
  // a) 对已恢复的帖子发表评论 -> 成功
  const commentRestoredRes = await fbpl.main({
    postId: 'post_reported_and_restored',
    content: '对申诉恢复帖子的新评论',
    schoolId: 'school-A',
    pinglunnr: {
      ssid: 'post_reported_and_restored',
      schoolId: 'school-A',
      wbnr: '对申诉恢复帖子的新评论'
    },
    pd: ['', '']
  })
  assert.ok(!commentRestoredRes || commentRestoredRes.success !== false)
  assert.equal(fixture.rows.ss.post_reported_and_restored.ss_xx.huifunb, 2)

  // b) 对未恢复的举报达标帖子发表评论 -> 拦截
  const commentReportedRes = await fbpl.main({
    postId: 'post_reported_threshold',
    content: '试图对未恢复的举报帖评论',
    schoolId: 'school-A',
    pinglunnr: {
      ssid: 'post_reported_threshold',
      schoolId: 'school-A',
      wbnr: '试图对未恢复的举报帖评论'
    },
    pd: ['', '']
  })
  assert.equal(commentReportedRes.success, false)
  assert.equal(commentReportedRes.errCode, 'POST_UNAVAILABLE')

  // c) 对再次封禁的帖子发表评论 -> 拦截
  const commentBannedAgainRes = await fbpl.main({
    postId: 'post_restored_then_banned_again',
    content: '试图对再次封禁帖评论',
    schoolId: 'school-A',
    pinglunnr: {
      ssid: 'post_restored_then_banned_again',
      schoolId: 'school-A',
      wbnr: '试图对再次封禁帖评论'
    },
    pd: ['', '']
  })
  assert.equal(commentBannedAgainRes.success, false)
  assert.equal(commentBannedAgainRes.errCode, 'POST_UNAVAILABLE')

  // 4. dianzan 点赞检查
  // a) 对已恢复的帖子点赞 -> 成功
  const likeRestoredRes = await dianzan.main({
    type: 'ss',
    id: 'post_reported_and_restored',
    schoolId: 'school-A'
  })
  assert.equal(likeRestoredRes.success, true)
  assert.equal(likeRestoredRes.liked, true)
  assert.equal(fixture.rows.ss.post_reported_and_restored.ss_xx.dianzannb, 1)

  // b) 对未恢复的举报达标帖子点赞 -> 拦截
  const likeReportedRes = await dianzan.main({
    type: 'ss',
    id: 'post_reported_threshold',
    schoolId: 'school-A'
  })
  assert.equal(likeReportedRes.success, false)
  assert.equal(likeReportedRes.errCode, 'POST_UNAVAILABLE')

  // c) 对再次封禁的帖子点赞 -> 拦截
  const likeBannedAgainRes = await dianzan.main({
    type: 'ss',
    id: 'post_restored_then_banned_again',
    schoolId: 'school-A'
  })
  assert.equal(likeBannedAgainRes.success, false)
  assert.equal(likeBannedAgainRes.errCode, 'POST_UNAVAILABLE')
})

test('fbzbpj 身份回退安全收口: 缺少 userId 的账号统一拒绝，杜绝绕过限制', async (t) => {
  if (!fs.existsSync(path.resolve(__dirname, '../cloudfunctions/fbzbpj/index.js'))) {
    t.skip('周边专属云函数 fbzbpj 已按指令彻底剥离');
    return;
  }
  const fixture = createFixture()
  const fbzbpj = fixture.loadFunction('cloudfunctions/fbzbpj/index.js')

  // 1. 缺少 userId 的历史账号试图调用 ratePost
  fixture.setOpenid('openid_no_userid')
  const rateMissingUserIdRes = await fbzbpj.main({
    action: 'ratePost',
    id: 'zhoubian_1',
    rating: 5,
    schoolId: 'school-A'
  })
  assert.equal(rateMissingUserIdRes.success, false)
  assert.equal(rateMissingUserIdRes.errCode, 'USER_ID_MISSING')

  // 2. 缺少 userId 的历史账号试图发布周边评价/回复
  const commentMissingUserIdRes = await fbzbpj.main({
    schoolId: 'school-A',
    pinglunnr: {
      ssid: 'zhoubian_1',
      schoolId: 'school-A',
      wbnr: '无业务ID用户的评价内容'
    },
    pd: ['', '']
  })
  assert.equal(commentMissingUserIdRes.success, false)
  assert.equal(commentMissingUserIdRes.errCode, 'USER_ID_MISSING')

  // 3. 正常包含 userId 的用户调用 ratePost 正常成功
  fixture.setOpenid('openid_third')
  const rateNormalRes = await fbzbpj.main({
    action: 'ratePost',
    id: 'zhoubian_1',
    rating: 4,
    schoolId: 'school-A'
  })
  assert.equal(rateNormalRes.success, true)
  assert.equal(rateNormalRes.action, 'ratePost')
})
