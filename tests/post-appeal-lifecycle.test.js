const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const users = [
  { _id: 'hq-doc', userId: 'hq-user', _openid: 'hq-openid' },
  { _id: 'big-doc-1', userId: 'big-user-1', _openid: 'big-openid-1', username: '大主持1' },
  { _id: 'big-doc-2', userId: 'big-user-2', _openid: 'big-openid-2', username: '大主持2' },
  { _id: 'big-doc-b', userId: 'big-user-b', _openid: 'big-openid-b', username: 'B校大主持' },
  { _id: 'small-doc', userId: 'small-user', _openid: 'small-openid', username: '小主持' },
  { _id: 'author-doc', userId: 'author-user', _openid: 'author-openid', wenzhang: [{ id: 'post-1', weigui: true }], message: [] }
]

let roles = []
let logs = []
let posts = []
let appeals = []
let openid = 'author-openid'
let failAudit = false
let transactionQueue = Promise.resolve()
let nearbyPosts = []
let beforeTransaction = null

const command = {
  in: values => ({ in: values }),
  nin: values => ({ nin: values }),
  gt: value => ({ gt: value }),
  and: values => ({ and: values }),
  or: values => ({ or: values }),
  inc: val => val
}

function matches(row, query) {
  if (!query) return true
  if (query.and) return query.and.every(item => matches(row, item))
  if (query.or) return query.or.some(item => matches(row, item))
  return Object.entries(query).every(([key, value]) => {
    const actual = key.split('.').reduce((item, part) => item == null ? undefined : item[part], row)
    return value && value.in ? value.in.includes(actual) : value && value.gt !== undefined
      ? actual > value.gt : actual === value
  })
}

const db = {
  command,
  runTransaction: async fn => {
    const previous = transactionQueue
    let release
    transactionQueue = new Promise(resolve => { release = resolve })
    await previous
    if (beforeTransaction) { const hook = beforeTransaction; beforeTransaction = null; hook() }
    const snapshot = JSON.parse(JSON.stringify({ posts, appeals, users, logs }))
    const tx = {
      collection: name => {
        if (name === 'ss') return {
          doc: id => ({
            get: async () => ({ data: posts.find(p => p._id === id) || null }),
            update: async ({ data }) => {
              const p = posts.find(item => item._id === id)
              if (p) Object.assign(p, data)
            }
          })
        }
        if (name === 'users') return {
          where: query => ({
            limit: () => ({
              get: async () => ({ data: users.filter(u => matches(u, query)).slice(0, 1) })
            })
          }),
          doc: id => ({
            update: async ({ data }) => {
              const u = users.find(item => item._id === id)
              if (u) Object.assign(u, data)
            }
          })
        }
        if (name === 'appeals') return {
          add: async ({ data }) => {
            const _id = 'appeal-' + (appeals.length + 1)
            const row = { _id, ...data }
            appeals.push(row)
            return { _id }
          },
          doc: id => ({
            get: async () => ({ data: appeals.find(item => item._id === id) || null }),
            update: async ({ data }) => {
              const a = appeals.find(item => item._id === id)
              if (a) Object.assign(a, data)
            }
          })
        }
        if (name === 'admin_logs') return {
          add: async ({ data }) => { if (failAudit) throw new Error('audit unavailable'); logs.push(data) }
        }
        throw new Error(`tx unexpected ${name}`)
      }
    }
    try { return await fn(tx) } catch (error) {
      posts = snapshot.posts
      appeals = snapshot.appeals
      logs = snapshot.logs
      users.splice(0, users.length, ...snapshot.users)
      throw error
    } finally { release() }
  },
  collection(name) {
    if (name === 'system') return { doc: () => ({ get: async () => ({ data: { system: { glids: [] } } }) }) }
    if (name === 'schools') return {
      where: () => ({ orderBy: () => ({ skip: () => ({ limit: () => ({ get: async () => ({ data: [{ _id: 'A', status: 'active' }, { _id: 'B', status: 'active' }] }) }) }) }) })
    }
    if (name === 'admin_logs') return {
      where: query => ({
        orderBy: () => ({ limit: size => ({ get: async () => ({ data: logs.filter(l => matches(l, query)).slice(0, size) }) }) }),
        limit: size => ({ get: async () => ({ data: logs.filter(l => matches(l, query)).slice(0, size) }) })
      }),
      add: async ({ data }) => { logs.push(data) }
    }
    if (name === 'users') return {
      where: query => ({ limit: () => ({ get: async () => ({ data: users.filter(u => matches(u, query)).slice(0, 1) }) }) }),
      doc: id => ({
        get: async () => ({ data: users.find(u => u._id === id) || null }),
        update: async ({ data }) => {
          const u = users.find(item => item._id === id)
          if (u) Object.assign(u, data)
        }
      })
    }
    if (name === 'user_notification_signals') return {
      doc: () => ({ update: async () => {} })
    }
    if (name === 'ss') return {
      doc: id => ({
        get: async () => ({ data: posts.find(p => p._id === id) || null }),
        update: async ({ data }) => {
          const p = posts.find(item => item._id === id)
          if (p) Object.assign(p, data)
        }
      })
    }
    if (name === 'tianmeizhoubian') return {
      doc: id => ({ get: async () => ({ data: nearbyPosts.find(post => post._id === id) || null }) })
    }
    if (name === 'appeals') return {
      add: async ({ data }) => {
        const _id = 'appeal-' + (appeals.length + 1)
        const row = { _id, ...data }
        appeals.push(row)
        return { _id }
      },
      doc: id => ({
        get: async () => {
          const row = appeals.find(a => a._id === id)
          if (!row) return { data: null }
          return { data: row }
        },
        update: async ({ data }) => {
          const row = appeals.find(a => a._id === id)
          if (row) Object.assign(row, data)
        }
      }),
      where: query => {
        let offset = 0
        return {
          orderBy: () => ({
            skip: val => { offset = val; return { limit: size => ({ get: async () => ({ data: appeals.filter(a => matches(a, query)).slice(offset, offset + size) }) }) } },
            limit: size => ({ get: async () => ({ data: appeals.filter(a => matches(a, query)).slice(0, size) }) })
          }),
          limit: size => ({ get: async () => ({ data: appeals.filter(a => matches(a, query)).slice(0, size) }) })
        }
      }
    }
    if (name === 'admin_roles') return {
      where: query => ({
        orderBy: () => ({
          skip: () => ({
            limit: () => ({
              get: async () => ({ data: roles.filter(r => matches(r, query)) })
            })
          })
        })
      })
    }
    throw new Error(`unexpected collection ${name}`)
  }
}

const cloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  database: () => db,
  getWXContext: () => ({ OPENID: openid })
}

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud
  return originalLoad.call(this, request, parent, isMain)
}
let admin
try {
  admin = require('../cloudfunctions/adminAction/index.js')
} finally {
  Module._load = originalLoad
}

test.beforeEach(() => {
  roles = [
    { _id: 'r-hq', userId: 'hq-user', role: 'hq_admin', schoolId: '*', active: true, schemaVersion: 2, subjectIdType: 'userId' },
    { _id: 'r-big-1', userId: 'big-user-1', role: 'big_host', schoolId: 'A', active: true, schemaVersion: 2, subjectIdType: 'userId' },
    { _id: 'r-big-2', userId: 'big-user-2', role: 'big_host', schoolId: 'A', active: true, schemaVersion: 2, subjectIdType: 'userId' },
    { _id: 'r-big-b', userId: 'big-user-b', role: 'big_host', schoolId: 'B', active: true, schemaVersion: 2, subjectIdType: 'userId' },
    { _id: 'r-small', userId: 'small-user', role: 'small_host', schoolId: 'A', active: true, schemaVersion: 2, subjectIdType: 'userId' }
  ]
  posts = [
    {
      _id: 'post-1',
      schoolId: 'A',
      postType: 'ss',
      status: 'hidden',
      moderationStatus: 'hidden',
      hostHiddenByRole: 'big_host',
      hostHiddenByUserId: 'big-user-1',
      moderationSource: 'host_action',
      moderatedAt: 1699999999000,
      time: 1700000000000,
      authorId: 'author-user',
      ss_xx: { nr: '被大主持1隐藏的帖子', username: '作者名字' }
    },
    {
      _id: 'post-report-threshold',
      schoolId: 'A',
      postType: 'ss',
      status: 'hidden',
      moderationStatus: 'hidden',
      moderationSource: 'report_threshold',
      moderatedAt: 1699999999000,
      time: 1700000000000,
      authorId: 'author-user',
      ss_xx: { nr: '累计举报达到10次自动封禁', jubao: [0, 10] }
    }
  ]
  const author = users.find(u => u.userId === 'author-user')
  author.wenzhang = [{ id: 'post-1', weigui: true, moderationStatus: 'hidden' }]
  author.message = []
  appeals = []
  logs = []
  openid = 'author-openid'
  failAudit = false
  nearbyPosts = []
  beforeTransaction = null
})

test('P0-6 作者提交申诉记录原处理人，大主持原处理人回避（SELF_REVIEW_DENIED）', async () => {
  // 1. 作者提交申诉
  openid = 'author-openid'
  const appealRes = await admin.main({
    action: 'createAppeal',
    postId: 'post-1',
    schoolId: 'A',
    reason: '内容未违规，申请恢复'
  })
  assert.equal(appealRes.success, true)
  assert.equal(appealRes.data.status, 'pending')
  assert.equal(appeals.length, 1)
  assert.equal(appeals[0].originalModeratorUserId, 'big-user-1')

  // 2. 原处理人（大主持1）尝试复核 -> 被拦截，要求回避
  openid = 'big-openid-1'
  const selfReviewRes = await admin.main({
    action: 'processAppeal',
    appealId: appeals[0]._id,
    status: 'approved',
    reason: '自己批准自己'
  })
  assert.equal(selfReviewRes.code, 'SELF_REVIEW_DENIED')

  // 3. 另一位大主持（大主持2）查询 A 校申诉列表 -> 成功
  openid = 'big-openid-2'
  const listRes = await admin.main({ action: 'listAppeals', schoolId: 'A' })
  assert.equal(listRes.success, true)
  assert.equal(listRes.data.appeals.length, 1)

  // 4. B 校大主持查询 A 校申诉 -> 拦截
  openid = 'big-openid-b'
  const crossListRes = await admin.main({ action: 'listAppeals', schoolId: 'A' })
  assert.equal(crossListRes.code, 'SCHOOL_SCOPE_DENIED')

  // 5. 小主持查询申诉 -> 拦截
  openid = 'small-openid'
  const smallListRes = await admin.main({ action: 'listAppeals', schoolId: 'A' })
  assert.equal(smallListRes.code, 'PERMISSION_DENIED')
})

test('申诉待办查询只返回当前学校未处理记录，已审结记录不点亮红点', async () => {
  appeals.push(
    { _id: 'pending-a', schoolId: 'A', targetType: 'post', status: 'pending', createdAt: 3 },
    { _id: 'closed-a', schoolId: 'A', targetType: 'post', status: 'approved', createdAt: 2 },
    { _id: 'pending-b', schoolId: 'B', targetType: 'post', status: 'pending', createdAt: 1 }
  )
  openid = 'big-openid-2'
  const result = await admin.main({ action: 'listAppeals', schoolId: 'A', status: 'pending' })
  assert.equal(result.success, true)
  assert.deepEqual(result.data.appeals.map(item => item._id), ['pending-a'])
  assert.equal((await admin.main({ action: 'listAppeals', schoolId: 'A', status: 'approved' })).code,
    'INVALID_ARGUMENT')
})

test('P0-6 非原处理人大主持批准申诉后帖子恢复且通知作者；重复处理幂等', async () => {
  // 构造申诉
  appeals.push({
    _id: 'appeal-1',
    targetUserId: 'author-user',
    targetType: 'post',
    postId: 'post-1',
    schoolId: 'A',
    originalModeratorUserId: 'big-user-1',
    reason: '申请恢复',
    status: 'pending',
    createdAt: 1700000000000
  })

  // 大主持2（非原处理人）批准申诉
  openid = 'big-openid-2'
  const approveRes = await admin.main({
    action: 'processAppeal',
    appealId: 'appeal-1',
    status: 'approved',
    reason: '核实未违规，予以恢复'
  })
  assert.equal(approveRes.success, true)
  assert.equal(approveRes.data.status, 'approved')

  // 验证帖子状态恢复为 active
  const post = posts.find(p => p._id === 'post-1')
  assert.equal(post.status, 'active')
  assert.equal(post.moderationStatus, 'active')

  // 验证作者 wenzhang 和 message 更新
  const author = users.find(u => u.userId === 'author-user')
  assert.equal(author.wenzhang[0].weigui, false)
  assert.equal(author.wenzhang[0].moderationStatus, 'active')
  assert.equal(author.message.some(m => m.type === 'post_moderation' && m.moderationAction === 'appeal_approved'), true)

  // 重复批准 -> 幂等返回
  const dupRes = await admin.main({
    action: 'processAppeal',
    appealId: 'appeal-1',
    status: 'approved'
  })
  assert.equal(dupRes.success, true)
  assert.equal(dupRes.data.duplicate, true)
})

test('P0-6 累计举报封禁普通大主持无权恢复，HQ 成功兜底恢复；驳回申诉下发驳回通知', async () => {
  // 1. 累计举报封禁的帖子申诉
  appeals.push({
    _id: 'appeal-threshold',
    targetUserId: 'author-user',
    targetType: 'post',
    postId: 'post-report-threshold',
    schoolId: 'A',
    originalModeratorUserId: null,
    reason: '恶意举报误封',
    status: 'pending',
    createdAt: 1700000000000
  })

  // 普通大主持尝试批准 -> 拦截（REPORT_THRESHOLD_REVIEW_REQUIRED）
  openid = 'big-openid-2'
  const bigHostRes = await admin.main({
    action: 'processAppeal',
    appealId: 'appeal-threshold',
    status: 'approved',
    reason: '大主持尝试恢复累计举报帖'
  })
  assert.equal(bigHostRes.code, 'REPORT_THRESHOLD_REVIEW_REQUIRED')

  // HQ 兜底处理批准 -> 成功恢复
  openid = 'hq-openid'
  const hqRes = await admin.main({
    action: 'processAppeal',
    appealId: 'appeal-threshold',
    status: 'approved',
    reason: '总部复核确系恶意举报，恢复展示'
  })
  assert.equal(hqRes.success, true)
  const thresholdPost = posts.find(p => p._id === 'post-report-threshold')
  assert.equal(thresholdPost.status, 'active')

  // 2. 构造另一条申诉进行驳回测试
  appeals.push({
    _id: 'appeal-reject',
    targetUserId: 'author-user',
    targetType: 'post',
    postId: 'post-1',
    schoolId: 'A',
    originalModeratorUserId: 'big-user-1',
    reason: '乱贴广告申请恢复',
    status: 'pending',
    createdAt: 1700000000000
  })

  openid = 'big-openid-2'
  const rejectRes = await admin.main({
    action: 'processAppeal',
    appealId: 'appeal-reject',
    status: 'rejected',
    reason: '核实违规属实，维持隐藏处理'
  })
  assert.equal(rejectRes.success, true)
  assert.equal(rejectRes.data.status, 'rejected')

  // 验证作者收到驳回通知
  const author = users.find(u => u.userId === 'author-user')
  assert.equal(author.message.some(m => m.type === 'post_moderation' && m.moderationAction === 'appeal_rejected'), true)
})

function addPendingPostAppeal(overrides = {}) {
  const row = {
    _id: `appeal-${appeals.length + 1}`, targetType: 'post', postId: 'post-1',
    postCollection: 'ss', targetUserId: 'author-user', schoolId: 'A',
    originalModeratorUserId: 'big-user-1', status: 'pending', createdAt: 1700000000000,
    ...overrides
  }
  appeals.push(row)
  return row
}

test('P0-4 原总部处理人也必须回避；伪造操作者与学校参数不能绕过', async () => {
  posts[0].hostHiddenByUserId = 'hq-user'
  posts[0].hostHiddenByRole = 'hq_admin'
  const appeal = addPendingPostAppeal({ originalModeratorUserId: 'hq-user' })
  openid = 'hq-openid'
  const denied = await admin.main({ action: 'processAppeal', appealId: appeal._id,
    userId: 'big-user-2', role: 'big_host', schoolId: 'B', status: 'approved', reason: '自己复核' })
  assert.equal(denied.code, 'SELF_REVIEW_DENIED')
  assert.equal(appeal.status, 'pending')
  assert.equal(posts[0].status, 'hidden')
  assert.equal(logs.length, 0)
})

test('P0-4 历史申诉处理人无法可靠确定时保持待复核，总部也不得猜测', async () => {
  posts[0].hostHiddenByUserId = null
  const appeal = addPendingPostAppeal({ originalModeratorUserId: null })
  for (const identity of ['big-openid-2', 'hq-openid']) {
    openid = identity
    const result = await admin.main({ action: 'processAppeal', appealId: appeal._id,
      status: 'approved', reason: '尝试复核' })
    assert.equal(result.code, 'MANUAL_REVIEW_REQUIRED')
  }
  assert.equal(appeal.status, 'pending')
  assert.equal(posts[0].status, 'hidden')
  assert.equal(logs.length, 0)
})

test('P0-4 历史处理决定有唯一可信日志关联时可确认原处理人', async () => {
  posts[0].hostHiddenByUserId = null
  posts[0].moderationRequestId = 'hide-request-1'
  logs.push({ requestId: 'hide-request-1', action: 'hideHostPost',
    actorId: 'big-user-1', target: { postId: 'post-1' },
    after: { moderationStatus: 'hidden' } })
  const appeal = addPendingPostAppeal({ originalModeratorUserId: null })
  openid = 'big-openid-1'
  assert.equal((await admin.main({ action: 'processAppeal', appealId: appeal._id,
    status: 'approved', reason: '自己复核' })).code, 'SELF_REVIEW_DENIED')
  openid = 'big-openid-2'
  assert.equal((await admin.main({ action: 'processAppeal', appealId: appeal._id,
    status: 'approved', reason: '独立复核', postId: 'post-report-threshold' })).success, true)
  assert.equal(posts[0].status, 'active')
  assert.equal(posts[1].status, 'hidden')
})

test('P0-4 跨校、小主持人、撤权及过期授权均不能裁决本校帖子申诉', async () => {
  const appeal = addPendingPostAppeal()
  for (const identity of ['big-openid-b', 'small-openid']) {
    openid = identity
    const result = await admin.main({ action: 'processAppeal', appealId: appeal._id,
      userId: 'hq-user', schoolId: 'A', status: 'approved', reason: '越权尝试' })
    assert.equal(result.success, false)
  }
  openid = 'big-openid-2'
  roles.find(role => role.userId === 'big-user-2').active = false
  assert.equal((await admin.main({ action: 'processAppeal', appealId: appeal._id,
    status: 'approved', reason: '已撤职' })).code, 'PERMISSION_DENIED')
  roles.find(role => role.userId === 'big-user-2').active = true
  roles.find(role => role.userId === 'big-user-2').expiresAt = Date.now() - 1000
  assert.equal((await admin.main({ action: 'processAppeal', appealId: appeal._id,
    status: 'approved', reason: '已过期' })).code, 'PERMISSION_DENIED')
  assert.equal(appeal.status, 'pending')
  assert.equal(posts[0].status, 'hidden')
  assert.equal(logs.length, 0)
})

test('P0-4 无其他合格复核人时保持待复核，伪造帖子 ID 和学校不改变目标', async () => {
  const appeal = addPendingPostAppeal()
  roles.find(role => role.userId === 'big-user-2').active = false
  roles.find(role => role.userId === 'hq-user').active = false
  openid = 'big-openid-1'
  assert.equal((await admin.main({ action: 'processAppeal', appealId: appeal._id,
    postId: 'post-report-threshold', schoolId: 'B', status: 'approved', reason: '自审' })).code,
  'SELF_REVIEW_DENIED')
  openid = 'big-openid-2'
  assert.equal((await admin.main({ action: 'processAppeal', appealId: appeal._id,
    status: 'approved', reason: '已撤权' })).code, 'PERMISSION_DENIED')
  assert.equal(appeal.status, 'pending')
  assert.equal(posts[0].status, 'hidden')
  assert.equal(posts[1].status, 'hidden')
  assert.equal(logs.length, 0)
})

test('P0-4 周边与普通帖同 ID 时只识别申诉真实集合，周边保持待复核', async () => {
  nearbyPosts = [{ _id: 'post-1', schoolId: 'A', status: 'hidden', moderationStatus: 'hidden',
    authorId: 'author-user', moderatedAt: 1699999999000, ss_xx: { nr: '周边内容' } }]
  openid = 'author-openid'
  const created = await admin.main({ action: 'createAppeal', postId: 'post-1',
    postCollection: 'tianmeizhoubian', reason: '周边内容申诉' })
  assert.equal(created.success, true)
  assert.equal(appeals[0].postCollection, 'tianmeizhoubian')
  openid = 'hq-openid'
  const result = await admin.main({ action: 'processAppeal', appealId: appeals[0]._id,
    status: 'approved', reason: '尝试恢复同 ID 普通帖' })
  assert.equal(result.code, 'MANUAL_REVIEW_REQUIRED')
  assert.equal(appeals[0].status, 'pending')
  assert.equal(posts[0].status, 'hidden')
  assert.equal(nearbyPosts[0].status, 'hidden')
  const legacy = addPendingPostAppeal({ postCollection: null })
  assert.equal((await admin.main({ action: 'processAppeal', appealId: legacy._id,
    status: 'approved', reason: '集合不明' })).code, 'MANUAL_REVIEW_REQUIRED')
})

test('P0-4 帖子处理状态变化及来源不明时不自动恢复', async () => {
  const appeal = addPendingPostAppeal({ postDecision: {
    schoolId: 'A', authorId: 'author-user', status: 'hidden', moderationStatus: 'hidden',
    moderationSource: 'host_action', moderatorUserId: 'big-user-1',
    moderatedAt: 1699999999000, reportCount: 0
  } })
  openid = 'big-openid-2'
  posts[0].hostHiddenByUserId = 'hq-user'
  assert.equal((await admin.main({ action: 'processAppeal', appealId: appeal._id,
    status: 'approved', reason: '旧决定' })).code, 'POST_STATE_CHANGED')
  posts[0].hostHiddenByUserId = 'big-user-1'
  posts[0].moderationSource = 'unknown'
  assert.equal((await admin.main({ action: 'processAppeal', appealId: appeal._id,
    status: 'approved', reason: '未知来源' })).code, 'POST_STATE_CHANGED')
  assert.equal(posts[0].status, 'hidden')
  assert.equal(appeal.status, 'pending')
})

test('P0-4 两次并发裁决仅一次成功，日志只有一条', async () => {
  const appeal = addPendingPostAppeal()
  openid = 'big-openid-2'
  const results = await Promise.all([1, 2].map(index => admin.main({ action: 'processAppeal',
    appealId: appeal._id, requestId: `concurrent-${index}`, status: 'approved', reason: '复核通过' })))
  assert.equal(results.filter(item => item.success).length, 1)
  assert.equal(results.filter(item => item.code === 'ALREADY_RESOLVED').length, 1)
  assert.equal(posts[0].status, 'active')
  assert.equal(logs.filter(item => item.action === 'processAppeal').length, 1)
})

test('P0-4 新建申诉绑定处理快照，成功后同一裁决重复提交不会再次恢复或写日志', async () => {
  openid = 'author-openid'
  const created = await admin.main({ action: 'createAppeal', postId: 'post-1',
    postCollection: 'ss', reason: '申请复核' })
  assert.equal(created.success, true)
  assert.equal(appeals[0].postDecision.moderatorUserId, 'big-user-1')
  openid = 'big-openid-2'
  const event = { action: 'processAppeal', appealId: created.data.appealId,
    status: 'approved', reason: '确认恢复' }
  assert.equal((await admin.main(event)).success, true)
  const logCount = logs.length
  const repeated = await admin.main(event)
  assert.equal(repeated.success, true)
  assert.equal(repeated.data.duplicate, true)
  assert.equal(logs.length, logCount)
})

test('P0-4 管理日志失败则申诉与帖子恢复整体回滚', async () => {
  const appeal = addPendingPostAppeal()
  openid = 'big-openid-2'
  failAudit = true
  const result = await admin.main({ action: 'processAppeal', appealId: appeal._id,
    status: 'approved', reason: '审计失败模拟' })
  assert.equal(result.success, false)
  assert.equal(appeals[0].status, 'pending')
  assert.equal(posts[0].status, 'hidden')
  assert.equal(logs.length, 0)
})

test('P0-4 事务开始前状态改变时拒绝旧快照覆盖', async () => {
  const appeal = addPendingPostAppeal()
  openid = 'big-openid-2'
  beforeTransaction = () => { posts[0].moderationSource = 'new_decision' }
  const result = await admin.main({ action: 'processAppeal', appealId: appeal._id,
    status: 'approved', reason: '旧状态尝试' })
  assert.equal(result.code, 'POST_STATE_CHANGED')
  assert.equal(appeals[0].status, 'pending')
  assert.equal(posts[0].status, 'hidden')
  assert.equal(logs.length, 0)
})
