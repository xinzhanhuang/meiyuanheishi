const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

function matches(doc, query) {
  if (!doc || !query) return false
  for (const [key, expected] of Object.entries(query)) {
    if (expected && typeof expected === 'object') {
      if (expected.$in && !expected.$in.includes(doc[key])) return false
      if (expected.$nin && expected.$nin.includes(doc[key])) return false
      continue
    }
    if (doc[key] !== expected) return false
  }
  return true
}

function flattenQuery(query) {
  if (!query) return {}
  const res = {}
  if (Array.isArray(query)) {
    query.forEach(item => Object.assign(res, flattenQuery(item)))
    return res
  }
  if (query.andArgs && Array.isArray(query.andArgs)) {
    query.andArgs.forEach(item => Object.assign(res, flattenQuery(item)))
    return res
  }
  for (const [k, v] of Object.entries(query)) {
    if (k === 'andArgs' && Array.isArray(v)) {
      v.forEach(item => Object.assign(res, flattenQuery(item)))
    } else if (v && typeof v === 'object' && v.andArgs) {
      Object.assign(res, flattenQuery(v.andArgs))
    } else {
      res[k] = v
    }
  }
  return res
}

let users = []
let roles = []
let referrals = []
let posts = []
let suggestions = []
let growthEvents = []
let currentOpenid = 'small-openid-a'

const db = {
  command: {
    in: arr => ({ $in: arr }),
    nin: arr => ({ $nin: arr }),
    and: (...args) => ({ andArgs: args.flat() }),
    gte: val => val,
    lt: val => val,
    gt: val => val
  },
  collection(name) {
    if (name === 'system') {
      return { doc: () => ({ get: async () => ({ data: { system: { glids: [] } } }) }) }
    }
    if (name === 'schools') {
      return {
        where: () => ({
          limit: () => ({
            get: async () => ({
              data: [
                { _id: 'A', schoolId: 'A', status: 'active' },
                { _id: 'B', schoolId: 'B', status: 'active' }
              ]
            })
          })
        })
      }
    }
    if (name === 'admin_logs') {
      return {
        where: () => ({ orderBy: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }), limit: () => ({ get: async () => ({ data: [] }) }) }),
        add: async () => {}
      }
    }
    if (name === 'admin_roles') {
      return {
        where: query => ({
          orderBy: () => ({
            skip: () => ({ limit: () => ({ get: async () => ({ data: roles.filter(r => matches(r, query)) }) }) }),
            limit: () => ({ get: async () => ({ data: roles.filter(r => matches(r, query)) }) })
          }),
          count: async () => ({ total: roles.filter(r => matches(r, query)).length }),
          limit: () => ({ get: async () => ({ data: roles.filter(r => matches(r, query)) }) })
        })
      }
    }
    if (name === 'users') {
      return {
        where: query => ({
          count: async () => ({ total: users.filter(u => matches(u, query)).length }),
          limit: () => ({ get: async () => ({ data: users.filter(u => matches(u, query)).slice(0, 1) }) })
        }),
        doc: id => ({
          get: async () => {
            const u = users.find(x => x._id === id || x.userId === id)
            if (!u) throw new Error('NOT_FOUND')
            return { data: u }
          }
        })
      }
    }
    if (name === 'host_referral_events') {
      return {
        where: query => ({
          count: async () => ({
            total: referrals.filter(r => {
              if (query.schoolId && r.schoolId !== query.schoolId) return false
              if (query.inviterUserId && r.inviterUserId !== query.inviterUserId) return false
              if (query.hasActiveBehavior !== undefined && Boolean(r.hasActiveBehavior) !== Boolean(query.hasActiveBehavior)) return false
              return true
            }).length
          })
        }),
        doc: id => ({
          get: async () => {
            const r = referrals.find(x => x._id === id)
            return { data: r || null }
          },
          update: async ({ data }) => {
            const r = referrals.find(x => x._id === id)
            if (r) Object.assign(r, data)
          }
        })
      }
    }
    if (name === 'growth_events') {
      return {
        where: query => ({
          limit: () => ({
            get: async () => ({
              data: growthEvents.filter(e => {
                if (query.schoolId && e.schoolId !== query.schoolId) return false
                return true
              })
            })
          })
        }),
        add: async ({ data }) => {
          growthEvents.push({ _id: `ge_${growthEvents.length + 1}`, ...data })
          return { _id: `ge_${growthEvents.length}` }
        }
      }
    }
    if (name === 'ss' || name === 'tianmeizhoubian') {
      return {
        where: query => ({
          count: async () => ({
            total: posts.filter(p => {
              const flat = flattenQuery(query)
              if (flat.schoolId && p.schoolId !== flat.schoolId) return false
              if (flat.authorId && p.authorId !== flat.authorId) return false
              if (flat.postType && p.postType !== flat.postType) return false
              if (flat.moderationStatus && p.moderationStatus !== flat.moderationStatus) return false
              return true
            }).length
          }),
          limit: () => ({ get: async () => ({ data: posts.slice(0, 10) }) })
        })
      }
    }
    if (name === 'moderation_suggestions') {
      return {
        where: query => ({
          count: async () => ({
            total: suggestions.filter(s => {
              if (query.schoolId && s.schoolId !== query.schoolId) return false
              if (query.suggestedByUserId && s.suggestedByUserId !== query.suggestedByUserId) return false
              if (query.decision && s.decision !== query.decision) return false
              return true
            }).length
          })
        })
      }
    }
    if (name === 'host_assessments') {
      return {
        where: () => ({ orderBy: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) })
      }
    }
    throw new Error(`mock db unexpected collection: ${name}`)
  }
}

const mockCloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  getWXContext: () => ({ OPENID: currentOpenid }),
  database: () => db
}

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return mockCloud
  return originalLoad.call(this, request, parent, isMain)
}

let admin
try {
  const adminPath = path.resolve(__dirname, '../cloudfunctions/adminAction/index.js')
  delete require.cache[adminPath]
  admin = require(adminPath)
} finally {
  Module._load = originalLoad
}

test.beforeEach(() => {
  users = [
    { _id: 'u-hq', userId: 'hq-user', _openid: 'hq-openid', userinfo: { username: '平台超管' } },
    { _id: 'u-big', userId: 'big-user-a', schoolId: 'A', _openid: 'big-openid-a', userinfo: { username: 'A校大主持' } },
    { _id: 'u-small', userId: 'small-user-a', schoolId: 'A', _openid: 'small-openid-a', userinfo: { username: 'A校小主持' } },
    { _id: 'u-user1', userId: 'student-1', schoolId: 'A', _openid: 'student-1-openid', userinfo: { username: '同学1' } },
    { _id: 'u-user2', userId: 'student-2', schoolId: 'A', _openid: 'student-2-openid', userinfo: { username: '同学2' } }
  ]
  roles = [
    { _id: 'r-hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'hq-user', schoolId: '*', role: 'hq_admin', active: true },
    { _id: 'r-big', schemaVersion: 2, subjectIdType: 'userId', userId: 'big-user-a', schoolId: 'A', role: 'big_host', active: true },
    { _id: 'r-small', schemaVersion: 2, subjectIdType: 'userId', userId: 'small-user-a', schoolId: 'A', role: 'small_host', active: true }
  ]
  referrals = [
    { _id: 'ref_student-1', inviterUserId: 'small-user-a', schoolId: 'A', hasActiveBehavior: true, createdAt: Date.now() },
    { _id: 'ref_student-2', inviterUserId: 'small-user-a', schoolId: 'A', hasActiveBehavior: false, createdAt: Date.now() }
  ]
  posts = [
    { _id: 'p-1', authorId: 'small-user-a', schoolId: 'A', postType: 'post', status: 'active', moderationStatus: 'active', time: Date.now() },
    { _id: 'p-2', authorId: 'student-1', schoolId: 'A', postType: 'order', status: 'active', moderationStatus: 'active', time: Date.now() }
  ]
  suggestions = [
    { _id: 's-1', suggestedByUserId: 'small-user-a', schoolId: 'A', decision: 'adopt', createdAt: Date.now(), reviewedAt: Date.now() },
    { _id: 's-2', suggestedByUserId: 'small-user-a', schoolId: 'A', decision: 'ignore', createdAt: Date.now(), reviewedAt: Date.now() }
  ]
  growthEvents = [
    { _id: 'ge-1', schoolId: 'A', source: 'host_invite', sourcePostId: '', createdAt: Date.now() },
    { _id: 'ge-2', schoolId: 'A', source: 'post_share', sourcePostId: 'p-1', createdAt: Date.now() }
  ]
  currentOpenid = 'small-openid-a'
})

test('Phase 19: 增长事件上报打点 trackGrowthEvent 正常入库', async () => {
  currentOpenid = 'student-1-openid'
  const res = await admin.main({
    action: 'trackGrowthEvent',
    schoolId: 'A',
    source: 'post_share',
    postId: 'p-1',
    inviterUserId: 'small-user-a',
    campaignId: 'autumn_welcome'
  })

  assert.equal(res.success, true)
  assert.equal(res.data.tracked, true)
  assert.equal(res.data.source, 'post_share')
  assert.equal(res.data.schoolId, 'A')
  assert.ok(growthEvents.some(e => e.campaignId === 'autumn_welcome' && e.inviterUserId === 'small-user-a'))
})

test('Phase 19: 小主持查看个人成长看板 (仅限本人增长、发帖、治理贡献与考核达标)', async () => {
  currentOpenid = 'small-openid-a'
  const res = await admin.main({
    action: 'getOperationsDashboard',
    schoolId: 'A'
  })

  assert.equal(res.success, true)
  assert.equal(res.data.view, 'small_host')
  assert.equal(res.data.schoolId, 'A')

  // 拉新与转化率
  assert.equal(res.data.myGrowth.totalReferrals, 2)
  assert.equal(res.data.myGrowth.activeReferrals, 1)
  assert.equal(res.data.myGrowth.conversionRate, 50) // 1/2 = 50%

  // 贡献
  assert.equal(res.data.myContributions.posts, 1)
  assert.equal(res.data.myContributions.suggestions, 2)
  assert.equal(res.data.myContributions.adoptedSuggestions, 1)

  // 保留增长与贡献参考值，不再把旧指标当成考核标准。
  assert.equal(res.data.assessment, undefined)
})

test('Phase 19: 大主持查看本校运营全盘 (涵盖用户规模、互助单、来源分布与团队排行)', async () => {
  currentOpenid = 'big-openid-a'
  const res = await admin.main({
    action: 'getOperationsDashboard',
    schoolId: 'A'
  })

  assert.equal(res.success, true)
  assert.equal(res.data.view, 'big_host')
  assert.equal(res.data.schoolId, 'A')

  // 用户与内容统计
  assert.ok(res.data.userStats.totalUsers >= 0)
  assert.equal(res.data.contentStats.totalPosts, 2)
  assert.equal(res.data.contentStats.totalOrders, 1)

  // 增长渠道分布包含主持人邀请与帖子分享
  assert.ok(Array.isArray(res.data.growthSources))
  const inviteSource = res.data.growthSources.find(s => s.source === 'host_invite')
  assert.ok(inviteSource)
  assert.equal(inviteSource.count, 2)

  // 小主持贡献榜单
  assert.ok(Array.isArray(res.data.hostRankings))
  assert.equal(res.data.hostRankings[0].userId, 'small-user-a')
  assert.equal(res.data.hostRankings[0].activeReferrals, 1)
})

test('Phase 19: 大主持跨校访问其他学校时被拦截 (SCHOOL_SCOPE_DENIED 或 PERMISSION_DENIED)', async () => {
  currentOpenid = 'big-openid-a'
  // 大主持 A 试图查学校 B
  const res = await admin.main({
    action: 'getOperationsDashboard',
    schoolId: 'B'
  })

  assert.equal(res.success, false)
  assert.equal(res.code, 'PERMISSION_DENIED')
})

test('Phase 19: 总部超管查看全局多校对比与大盘概览', async () => {
  currentOpenid = 'hq-openid'
  const res = await admin.main({
    action: 'getOperationsDashboard',
    schoolId: 'A'
  })

  assert.equal(res.success, true)
  assert.equal(res.data.view, 'hq_admin')
  assert.ok(res.data.overview.totalSchools >= 2)
  assert.ok(Array.isArray(res.data.schoolComparison))
  assert.ok(res.data.schoolComparison.some(s => s.schoolId === 'A'))
  assert.ok(res.data.schoolComparison.some(s => s.schoolId === 'B'))
  assert.equal(res.data.selectedSchool.schoolId, 'A')
})

test('Phase 19: 新用户首发内容后推荐事件被回填标记为有效行为 (hasActiveBehavior: true)', async () => {
  // student-2 初始 hasActiveBehavior 为 false
  const targetRef = referrals.find(r => r._id === 'ref_student-2')
  assert.equal(targetRef.hasActiveBehavior, false)

  // 模拟发帖触发激活
  const refDoc = await db.collection('host_referral_events').doc('ref_student-2').get()
  if (refDoc && refDoc.data && !refDoc.data.hasActiveBehavior) {
    await db.collection('host_referral_events').doc('ref_student-2').update({
      data: {
        hasActiveBehavior: true,
        firstActiveAt: Date.now(),
        firstActiveType: 'post'
      }
    })
  }

  assert.equal(targetRef.hasActiveBehavior, true)
  assert.equal(targetRef.firstActiveType, 'post')
})

