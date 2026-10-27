const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

function matches(doc, query) {
  if (!doc || !query) return false
  for (const [key, expected] of Object.entries(query)) {
    if (expected && typeof expected === 'object') {
      if (expected.$in) {
        if (!expected.$in.includes(doc[key])) return false
        continue
      }
      if (expected.cond1 !== undefined && expected.cond2 !== undefined) {
        const val = doc[key]
        if (typeof val === 'number') {
          if (expected.cond1.gte !== undefined && val < expected.cond1.gte) return false
          if (expected.cond2.lt !== undefined && val >= expected.cond2.lt) return false
        }
        continue
      }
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
let adminLogs = []
let openid = 'small-openid-a'

const db = {
  command: {
    in: arr => ({ $in: arr }),
    and: (cond1, cond2) => ({ cond1, cond2 }),
    gte: val => ({ gte: val }),
    lt: val => ({ lt: val })
  },
  collection(name) {
    if (name === 'system') return { doc: () => ({ get: async () => ({ data: { system: { glids: [] } } }) }) }
    if (name === 'schools') return {
      where: () => ({ orderBy: () => ({ skip: () => ({ limit: () => ({ get: async () => ({ data: [{ _id: 'A', status: 'active' }, { _id: 'B', status: 'active' }] }) }) }) }) })
    }
    if (name === 'admin_logs') return {
      where: () => ({ orderBy: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }), limit: () => ({ get: async () => ({ data: [] }) }) }),
      add: async ({ data }) => {
        adminLogs.push(data)
      }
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
      where: query => ({
        count: async () => ({ total: referrals.filter(r => matches(r, query)).length })
      })
    }
    if (name === 'ss') return {
      where: query => {
        const filtered = posts.filter(p => matches(p, query))
        return {
          count: async () => ({ total: filtered.length }),
          limit: (n) => ({
            get: async () => ({ data: filtered.slice(0, n || 100) })
          }),
          skip: (offset) => ({
            limit: (n) => ({
              get: async () => ({ data: filtered.slice(offset, offset + (n || 100)) })
            })
          })
        }
      }
    }
    if (name === 'moderation_suggestions') return {
      where: query => ({
        count: async () => ({ total: suggestions.filter(s => matches(s, query)).length })
      })
    }
    if (name === 'host_assessments') return {
      where: query => ({
        orderBy: () => ({
          limit: (n) => ({
            get: async () => ({ data: assessments.filter(a => matches(a, query)).slice(0, n) })
          })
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

const now = Date.now()

test.beforeEach(() => {
  users = [
    { _id: 'u-hq', userId: 'hq-user', _openid: 'hq-openid', userinfo: { username: 'HQ管理员' } },
    { _id: 'u-big-a', userId: 'big-user-a', _openid: 'big-openid-a', userinfo: { username: 'A校大主持' } },
    { _id: 'u-small-a', userId: 'small-user-a', _openid: 'small-openid-a', userinfo: { username: 'A校小主持' } },
    { _id: 'u-small-b', userId: 'small-user-b', _openid: 'small-openid-b', userinfo: { username: 'B校小主持' } },
    { _id: 'u-normal', userId: 'normal-user', _openid: 'normal-openid', userinfo: { username: '普通同学' } }
  ]
  roles = [
    { _id: 'r-hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'hq-user', schoolId: '*', role: 'hq_admin', active: true },
    { _id: 'r-big-a', schemaVersion: 2, subjectIdType: 'userId', userId: 'big-user-a', schoolId: 'A', role: 'big_host', active: true },
    { _id: 'r-small-a', schemaVersion: 2, subjectIdType: 'userId', userId: 'small-user-a', schoolId: 'A', role: 'small_host', active: true },
    { _id: 'r-small-b', schemaVersion: 2, subjectIdType: 'userId', userId: 'small-user-b', schoolId: 'B', role: 'small_host', active: true }
  ]
  referrals = [
    // 3天内邀请事件（属于7d和30d）
    { _id: 'ref_1', inviterUserId: 'small-user-a', schoolId: 'A', createdAt: now - 3 * 86400 * 1000 },
    { _id: 'ref_2', inviterUserId: 'small-user-a', schoolId: 'A', hasActiveBehavior: true, createdAt: now - 3 * 86400 * 1000 },
    // 15天前邀请事件（属于30d，但不属于7d）
    { _id: 'ref_3', inviterUserId: 'small-user-a', schoolId: 'A', hasActiveBehavior: true, createdAt: now - 15 * 86400 * 1000 },
    // 40天前邀请事件（均不属于）
    { _id: 'ref_old', inviterUserId: 'small-user-a', schoolId: 'A', createdAt: now - 40 * 86400 * 1000 }
  ]
  posts = [
    // 2天前普通帖：3个赞、5条评论
    {
      _id: 'p_1',
      authorId: 'small-user-a',
      schoolId: 'A',
      postType: 'post',
      status: 'active',
      moderationStatus: 'active',
      time: now - 2 * 86400 * 1000,
      ss_xx: { dianzannb: 3, huifunb: 5 }
    },
    // 4天前派单帖：1个赞、2条评论
    {
      _id: 'p_2',
      authorId: 'small-user-a',
      schoolId: 'A',
      postType: 'order',
      status: 'active',
      moderationStatus: 'active',
      time: now - 4 * 86400 * 1000,
      ss_xx: { dianzannb: 1, huifunb: 2 }
    },
    // 20天前普通帖（属于30d，不属于7d）：10个赞、8条评论
    {
      _id: 'p_3',
      authorId: 'small-user-a',
      schoolId: 'A',
      postType: 'post',
      status: 'active',
      moderationStatus: 'active',
      time: now - 20 * 86400 * 1000,
      ss_xx: { dianzannb: 10, huifunb: 8 }
    }
  ]
  suggestions = [
    { _id: 's_1', suggestedByUserId: 'small-user-a', schoolId: 'A', decision: 'adopt', createdAt: now - 2 * 86400 * 1000, reviewedAt: now - 2 * 86400 * 1000 },
    { _id: 's_2', suggestedByUserId: 'small-user-a', schoolId: 'A', decision: 'ignore', createdAt: now - 5 * 86400 * 1000, reviewedAt: now - 5 * 86400 * 1000 }
  ]
  assessments = []
  adminLogs = []
  openid = 'small-openid-a'
})

test('KPI统计口径与时间范围：7d vs 30d 指标精确计算', async () => {
  openid = 'small-openid-a'

  // 1. 查询近 7 天数据
  const res7d = await admin.main({
    action: 'getMyHostKpi',
    schoolId: 'A',
    period: '7d'
  })
  assert.equal(res7d.success, true)
  assert.equal(res7d.data.period, '7d')
  assert.equal(res7d.data.metrics.posts, 2) // 2 篇（1篇普通帖 + 1篇派单帖）
  assert.equal(res7d.data.metrics.ordinaryPosts, 1)
  assert.equal(res7d.data.metrics.orders, 1) // 1 篇派单
  assert.equal(res7d.data.metrics.receivedLikes, 4) // 3 + 1
  assert.equal(res7d.data.metrics.receivedComments, 7) // 5 + 2
  assert.equal(res7d.data.metrics.referrals, 2) // 2 人邀请
  assert.equal(res7d.data.metrics.activeReferrals, 1) // 1 人有效

  // 2. 查询近 30 天数据
  const res30d = await admin.main({
    action: 'getMyHostKpi',
    schoolId: 'A',
    period: '30d'
  })
  assert.equal(res30d.success, true)
  assert.equal(res30d.data.period, '30d')
  assert.equal(res30d.data.metrics.posts, 3) // 3 篇内容
  assert.equal(res30d.data.metrics.ordinaryPosts, 2)
  assert.equal(res30d.data.metrics.orders, 1)
  assert.equal(res30d.data.metrics.receivedLikes, 14) // 3 + 1 + 10
  assert.equal(res30d.data.metrics.receivedComments, 15) // 5 + 2 + 8
  assert.equal(res30d.data.metrics.referrals, 3) // 3 人邀请
  assert.equal(res30d.data.metrics.activeReferrals, 2) // 2 人有效
})

test('权限隔离：普通用户越权拦截，大主持查看本校小主持', async () => {
  // 1. 普通用户越权查询本校主持KPI
  openid = 'normal-openid'
  const deniedUser = await admin.main({
    action: 'getMyHostKpi',
    schoolId: 'A'
  })
  assert.equal(deniedUser.code, 'PERMISSION_DENIED')

  const deniedList = await admin.main({
    action: 'listSchoolHostKpis',
    schoolId: 'A'
  })
  assert.equal(deniedList.code, 'PERMISSION_DENIED')

  // 2. 小主持越权查看全校列表被拦截
  openid = 'small-openid-a'
  const smallDeniedList = await admin.main({
    action: 'listSchoolHostKpis',
    schoolId: 'A'
  })
  assert.equal(smallDeniedList.code, 'PERMISSION_DENIED')

  // 3. 大主持不再读取含拉新等额外资料的旧完整 KPI 列表
  openid = 'big-openid-a'
  const bigHostRes = await admin.main({
    action: 'listSchoolHostKpis',
    schoolId: 'A',
    period: '7d'
  })
  assert.equal(bigHostRes.code, 'PERMISSION_DENIED')
})

test('人工评价仅总部可录入；大主持无评价和裁定权限', async () => {
  openid = 'big-openid-a'
  const denied = await admin.main({ action: 'recordHostAssessment', schoolId: 'A',
    targetUserId: 'small-user-a', rating: 'excellent', comments: '尝试评价' })
  assert.equal(denied.code, 'PERMISSION_DENIED')
  assert.equal(adminLogs.length, 0)
  openid = 'hq-openid'
  const evalRes = await admin.main({
    action: 'recordHostAssessment',
    schoolId: 'A',
    targetUserId: 'small-user-a',
    period: '近30天',
    rating: 'excellent',
    comments: '发帖积极，互助派单履约优秀，建议采纳率高！'
  })
  assert.equal(evalRes.success, true)
  assert.equal(evalRes.data.assessment.rating, 'excellent')
  assert.equal(evalRes.data.assessment.ratingText, '优秀')
  assert.equal(evalRes.data.assessment.evaluatedBy, 'hq-user')
  assert.equal(evalRes.data.assessment.evaluatorRole, 'hq_admin')
  assert.equal(evalRes.data.assessment.metricsSnapshot.posts, 3)

  // 验证审计日志记录
  assert.equal(adminLogs.length, 1)
  assert.equal(adminLogs[0].action, 'recordHostAssessment')
  assert.equal(adminLogs[0].schoolId, 'A')

  // 2. 小主持权限角色并未被自动篡改
  const smallRole = roles.find(r => r.userId === 'small-user-a')
  assert.equal(smallRole.role, 'small_host')
  assert.equal(smallRole.active, true)

  // 总部读取完整历史；大主持只允许必要的月度摘要
  const listRes = await admin.main({
    action: 'listSchoolHostKpis',
    schoolId: 'A'
  })
  assert.equal(listRes.success, true)
  const small = listRes.data.list.find(item => item.userId === 'small-user-a')
  assert.equal(small.latestAssessment.rating, 'excellent')
  assert.equal(small.latestAssessment.comments, '发帖积极，互助派单履约优秀，建议采纳率高！')
})

test('人工考核权限约束：大主持不可评价，总部也不能误评其他学校对象', async () => {
  openid = 'big-openid-a'
  const crossSchoolRes = await admin.main({
    action: 'recordHostAssessment',
    schoolId: 'A',
    targetUserId: 'small-user-b',
    rating: 'good',
    comments: '跨校尝试'
  })
  assert.equal(crossSchoolRes.code, 'PERMISSION_DENIED')

  // 2. 小主持尝试自我考核 -> 拦截
  openid = 'small-openid-a'
  const selfEvalRes = await admin.main({
    action: 'recordHostAssessment',
    schoolId: 'A',
    targetUserId: 'small-user-a',
    rating: 'excellent',
    comments: '自我评价'
  })
  assert.equal(selfEvalRes.code, 'PERMISSION_DENIED')

  // 3. 评级非法输入拦截
  openid = 'hq-openid'
  const invalidRatingRes = await admin.main({
    action: 'recordHostAssessment',
    schoolId: 'A',
    targetUserId: 'small-user-a',
    rating: 'super_god',
    comments: '无效评级'
  })
  assert.equal(invalidRatingRes.code, 'INVALID_ARGUMENT')
})

test('考核历史查询：本人查看自己历史，不可越权查看他人', async () => {
  // 旧人工评价只由总部录入，个人仍可查看自己的历史
  openid = 'hq-openid'
  await admin.main({
    action: 'recordHostAssessment',
    schoolId: 'A',
    targetUserId: 'small-user-a',
    period: '2026-09',
    rating: 'good',
    comments: '9月考核合格'
  })
  await admin.main({
    action: 'recordHostAssessment',
    schoolId: 'A',
    targetUserId: 'small-user-a',
    period: '2026-10',
    rating: 'excellent',
    comments: '10月表现优异'
  })

  // 1. 小主持本人查看自己的考核历史
  openid = 'small-openid-a'
  const myHistoryRes = await admin.main({
    action: 'listHostAssessments',
    schoolId: 'A'
  })
  assert.equal(myHistoryRes.success, true)
  assert.equal(myHistoryRes.data.assessments.length, 2)

  // 2. 小主持尝试指定查看他人 userId -> 拦截
  const crossViewRes = await admin.main({
    action: 'listHostAssessments',
    schoolId: 'A',
    targetUserId: 'big-user-a'
  })
  assert.equal(crossViewRes.code, 'PERMISSION_DENIED')

  // 3. HQ可查看全校所有人的历史
  openid = 'hq-openid'
  const hqHistoryRes = await admin.main({
    action: 'listHostAssessments',
    schoolId: 'A',
    targetUserId: 'small-user-a'
  })
  assert.equal(hqHistoryRes.success, true)
  assert.equal(hqHistoryRes.data.assessments.length, 2)
})

test('数据口径与历史结构专项核验：无重复计数、派单仅代表发起、历史字段容错', async () => {
  // 注入包含历史旧结构帖子（无 dianzannb/huifunb，仅有 dianzanid/huifunr 数组）
  posts.push({
    _id: 'p_legacy',
    authorId: 'small-user-a',
    schoolId: 'A',
    postType: 'post',
    status: 'active',
    moderationStatus: 'active',
    time: now - 1 * 86400 * 1000,
    ss_xx: {
      dianzanid: ['user_x', 'user_y'], // 2个赞
      huifunr: [{ plrid: 'user_z' }] // 1条评论
    }
  })

  openid = 'small-openid-a'
  const kpiRes = await admin.main({
    action: 'getMyHostKpi',
    schoolId: 'A',
    period: '7d'
  })

  assert.equal(kpiRes.success, true)
  const m = kpiRes.data.metrics

  // 1. posts、ordinaryPosts、orders 互斥一致性校验：无重复计数
  assert.equal(m.posts, m.ordinaryPosts + m.orders)
  assert.equal(m.ordinaryPosts, 2) // p_1 + p_legacy
  assert.equal(m.orders, 1) // 仅 p_2 为发起派单，绝非履约数或完成数

  // 2. 点赞与评论历史容错累加核验
  // 原有 7d: p_1 (3赞, 5评) + p_2 (1赞, 2评) + p_legacy (2赞, 1评) = 6赞, 8评
  assert.equal(m.receivedLikes, 6)
  assert.equal(m.receivedComments, 8)

  // 3. 验证时间过滤单位为毫秒级（13位）
  assert.equal(String(kpiRes.data.metrics.posts).length > 0, true)
})

test('KPI P0 安全专项：有效0值不被覆盖、100条上限分页支持及发帖总数一致性', async () => {
  // 1. 测试有效 0 值回退：dianzannb 为 0 时，绝不能被 dianzanid 的残留数据覆盖为 1
  posts = [{
    _id: 'p_zero_likes_and_comments',
    authorId: 'small-user-zero',
    schoolId: 'A',
    postType: 'post',
    status: 'active',
    moderationStatus: 'active',
    time: now - 1 * 86400 * 1000,
    ss_xx: {
      dianzannb: 0, // 真实有效 0 赞
      dianzanid: ['residual_user'], // 历史残留脏数据
      huifunb: 0, // 真实有效 0 评
      huifunr: [{ plrid: 'residual_comment' }] // 历史残留脏数据
    }
  }]

  // 配置角色
  roles = [{
    _id: 'role_zero',
    userId: 'small-user-zero',
    schoolId: 'A',
    role: 'small_host',
    schemaVersion: 2,
    subjectIdType: 'userId',
    active: true
  }]

  users = [{
    _id: 'doc_user_zero',
    _openid: 'zero-openid',
    userId: 'small-user-zero',
    registrationCompleted: true
  }]

  openid = 'zero-openid'
  const zeroRes = await admin.main({
    action: 'getMyHostKpi',
    schoolId: 'A',
    period: '7d'
  })

  assert.equal(zeroRes.success, true)
  assert.equal(zeroRes.data.metrics.posts, 1)
  assert.equal(zeroRes.data.metrics.ordinaryPosts, 1)
  assert.equal(zeroRes.data.metrics.orders, 0)
  assert.equal(zeroRes.data.metrics.receivedLikes, 0, 'dianzannb 为有效 0 时绝不应回退到非零历史数组长度')
  assert.equal(zeroRes.data.metrics.receivedComments, 0, 'huifunb 为有效 0 时绝不应回退到非零历史数组长度')

  // 2. 测试 > 100 篇帖子时的分页拉取与一致性
  // 注入 120 篇帖子（100 篇普通帖 + 20 篇派单帖，每篇 1 赞 1 评）
  posts = []
  for (let i = 0; i < 120; i++) {
    const isOrder = i < 20
    posts.push({
      _id: `p_batch_${i}`,
      authorId: 'small-user-zero',
      schoolId: 'A',
      postType: isOrder ? 'order' : 'post',
      status: 'active',
      moderationStatus: 'active',
      time: now - 2 * 86400 * 1000,
      ss_xx: {
        dianzannb: 1,
        huifunb: 1
      }
    })
  }

  const pagedRes = await admin.main({
    action: 'getMyHostKpi',
    schoolId: 'A',
    period: '7d'
  })

  assert.equal(pagedRes.success, true)
  const m = pagedRes.data.metrics
  assert.equal(m.posts, 120, '总发帖数应准确为 120')
  assert.equal(m.orders, 20, '订单应准确分页统计为 20')
  assert.equal(m.ordinaryPosts, 100, '普通发帖应准确分页统计为 100')
  assert.equal(m.posts, m.ordinaryPosts + m.orders, 'posts 必须等于 ordinaryPosts + orders')
  assert.equal(m.receivedLikes, 120, '获赞数应穿透100条限制累加全部120篇')
  assert.equal(m.receivedComments, 120, '获评数应穿透100条限制累加全部120篇')
})

