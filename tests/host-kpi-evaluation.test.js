const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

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
let roles = []
let referrals = []
let posts = []
let suggestions = []
let assessments = []
let openid = 'small-openid-a'

const db = {
  command: {
    in: arr => ({ $in: arr }),
    and: (cond1, cond2) => ({ cond1, cond2 }),
    gte: val => val,
    lt: val => val
  },
  collection(name) {
    if (name === 'system') return { doc: () => ({ get: async () => ({ data: { system: { glids: [] } } }) }) }
    if (name === 'schools') return {
      where: () => ({ orderBy: () => ({ skip: () => ({ limit: () => ({ get: async () => ({ data: [{ _id: 'A', status: 'active' }, { _id: 'B', status: 'active' }] }) }) }) }) })
    }
    if (name === 'admin_logs') return {
      where: () => ({ orderBy: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }), limit: () => ({ get: async () => ({ data: [] }) }) }),
      add: async () => {}
    }
    if (name === 'admin_roles') return {
      where: query => ({
        orderBy: () => ({
          skip: () => ({ limit: () => ({ get: async () => ({ data: roles.filter(r => matches(r, query)) }) }) }),
          limit: () => ({ get: async () => ({ data: roles.filter(r => matches(r, query)) }) })
        }),
        limit: () => ({ get: async () => ({ data: roles.filter(r => matches(r, query)) }) })
      })
    }
    if (name === 'users') return {
      where: query => ({
        limit: () => ({ get: async () => ({ data: users.filter(u => matches(u, query)).slice(0, 1) }) })
      })
    }
    if (name === 'host_referral_events') return {
      where: () => ({
        count: async () => ({ total: referrals.length })
      })
    }
    if (name === 'ss') return {
      where: () => ({
        count: async () => ({ total: posts.length })
      })
    }
    if (name === 'moderation_suggestions') return {
      where: query => ({
        count: async () => {
          if (query && query.decision === 'adopt') {
            return { total: suggestions.filter(s => s.decision === 'adopt').length }
          }
          return { total: suggestions.length }
        }
      })
    }
    if (name === 'host_assessments') return {
      where: () => ({
        orderBy: () => ({
          limit: () => ({ get: async () => ({ data: assessments }) })
        })
      }),
      doc: id => ({
        set: async ({ data }) => {
          assessments.push({ _id: id, ...data })
        }
      })
    }
    throw new Error(`unexpected db collection: ${name}`)
  }
}

const mockCloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  getWXContext: () => ({ OPENID: openid }),
  database: () => db
}

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return mockCloud
  return originalLoad.call(this, request, parent, isMain)
}
let admin
try {
  delete require.cache[require.resolve('../cloudfunctions/adminAction/index.js')]
  admin = require('../cloudfunctions/adminAction/index.js')
} finally {
  Module._load = originalLoad
}

test.beforeEach(() => {
  users = [
    { _id: 'u-hq', userId: 'hq-user', _openid: 'hq-openid', userinfo: { username: 'HQ管理员' } },
    { _id: 'u-big', userId: 'big-user-a', _openid: 'big-openid-a', userinfo: { username: 'A校大主持' } },
    { _id: 'u-small', userId: 'small-user-a', _openid: 'small-openid-a', userinfo: { username: 'A校小主持' } },
    { _id: 'u-normal', userId: 'normal-user', _openid: 'normal-openid', userinfo: { username: '普通同学' } }
  ]
  roles = [
    { _id: 'r-hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'hq-user', schoolId: '*', role: 'hq_admin', active: true },
    { _id: 'r-big', schemaVersion: 2, subjectIdType: 'userId', userId: 'big-user-a', schoolId: 'A', role: 'big_host', active: true },
    { _id: 'r-small', schemaVersion: 2, subjectIdType: 'userId', userId: 'small-user-a', schoolId: 'A', role: 'small_host', active: true }
  ]
  referrals = [
    { _id: 'ref_1', inviterUserId: 'small-user-a', schoolId: 'A', createdAt: Date.now() },
    { _id: 'ref_2', inviterUserId: 'small-user-a', schoolId: 'A', createdAt: Date.now() }
  ]
  posts = [
    { _id: 'p_1', authorId: 'small-user-a', schoolId: 'A', status: 'active', moderationStatus: 'active', time: Date.now() }
  ]
  suggestions = [
    { _id: 's_1', suggestedByUserId: 'small-user-a', schoolId: 'A', decision: 'adopt', createdAt: Date.now(), reviewedAt: Date.now() },
    { _id: 's_2', suggestedByUserId: 'small-user-a', schoolId: 'A', decision: 'ignore', createdAt: Date.now(), reviewedAt: Date.now() }
  ]
  assessments = []
  openid = 'small-openid-a'
})

test('P1-1 listPublicHosts 公开只读查询本校主持团队，字段脱敏', async () => {
  openid = 'anonymous-user'
  const res = await admin.main({
    action: 'listPublicHosts',
    schoolId: 'A'
  })
  assert.equal(res.success, true)
  assert.equal(res.data.hosts.length, 2)
  const big = res.data.hosts.find(h => h.role === 'big_host')
  const small = res.data.hosts.find(h => h.role === 'small_host')
  assert.equal(big.roleName, '大主持人')
  assert.equal(big.username, 'A校大主持')
  assert.equal(small.roleName, '小主持人')
  assert.equal(small.username, 'A校小主持')
  // 确保无敏感字段泄露
  assert.equal(big._openid, undefined)
  assert.equal(big.phone, undefined)
})

test('public host team omits expired and revoked grants', async () => {
  roles.find(row => row.role === 'big_host').expiresAt = Date.now() - 1
  roles.find(row => row.role === 'small_host').revokedAt = Date.now() - 1
  const result = await admin.main({ action: 'listPublicHosts', schoolId: 'A' })
  assert.equal(result.success, true)
  assert.deepEqual(result.data.hosts, [])
})

test('P1-3 getMyHostKpi 小主持查看本人当月 4 项指标统计，普通用户越权被拦截', async () => {
  // 1. 小主持本人查看
  openid = 'small-openid-a'
  const kpiRes = await admin.main({
    action: 'getMyHostKpi',
    schoolId: 'A'
  })
  assert.equal(kpiRes.success, true)
  assert.equal(kpiRes.data.role, 'small_host')
  assert.equal(kpiRes.data.metrics.referrals, 2)
  assert.equal(kpiRes.data.metrics.posts, 1)
  assert.equal(kpiRes.data.metrics.suggestions, 2)
  assert.equal(kpiRes.data.metrics.adoptedSuggestions, 1)

  // 2. 普通用户越权查询
  openid = 'normal-openid'
  const deniedRes = await admin.main({
    action: 'getMyHostKpi',
    schoolId: 'A'
  })
  assert.equal(deniedRes.code, 'PERMISSION_DENIED')
})

test('完整旧KPI列表仅总部可看，大主持改用必要的月度考核摘要', async () => {
  openid = 'big-openid-a'
  const bigDenied = await admin.main({
    action: 'listSchoolHostKpis',
    schoolId: 'A'
  })
  assert.equal(bigDenied.code, 'PERMISSION_DENIED')
  openid = 'hq-openid'
  const listRes = await admin.main({ action: 'listSchoolHostKpis', schoolId: 'A' })
  assert.equal(listRes.success, true)
  const small = listRes.data.list.find(item => item.userId === 'small-user-a')
  assert.ok(small)
  assert.equal(small.metrics.referrals, 2)

  // 小主持尝试查看整校完整KPI列表 -> 拦截
  openid = 'small-openid-a'
  const deniedRes = await admin.main({
    action: 'listSchoolHostKpis',
    schoolId: 'A'
  })
  assert.equal(deniedRes.code, 'PERMISSION_DENIED')
})

test('P1-4 settleHostMonthlyAssessment HQ进行月度结算归档，判定达标结果', async () => {
  openid = 'hq-openid'
  const settleRes = await admin.main({
    action: 'settleHostMonthlyAssessment',
    schoolId: 'A',
    month: '2026-09'
  })
  assert.equal(settleRes.success, true)
  assert.equal(settleRes.data.count, 1)
  assert.equal(assessments.length, 1)
  assert.equal(assessments[0].userId, 'small-user-a')
  assert.equal(assessments[0].month, '2026-09')
  // referrals=2 < 10，所以判定为 fail
  assert.equal(assessments[0].status, 'fail')
})
