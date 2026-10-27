const test = require('node:test')
const assert = require('node:assert/strict')
const { currentTerm, schoolContribution } = require('../cloudfunctions/adminAction/school-contribution')

const now = Date.parse('2026-10-22T00:00:00+08:00')
const config = { system: { contributionTerms: [
  { id: '2026-autumn', name: '2026 秋季学期', startAt: Date.parse('2026-09-01T00:00:00+08:00'), endAt: Date.parse('2027-02-01T00:00:00+08:00') }
] } }

test('统一学期配置使用明确起止时间，重叠或缺失配置不猜测', () => {
  assert.equal(currentTerm(config, now).id, '2026-autumn')
  assert.equal(currentTerm({}, now), null)
  assert.equal(currentTerm({ system: { contributionTerms: [config.system.contributionTerms[0], config.system.contributionTerms[0]] } }, now), null)
})

test('学校榜只聚合该校当前学期，返回前二十和历史累计，不泄露用户资料', async () => {
  const events = [
    { schoolId: 'A', inviterUserId: 'u1', createdAt: now },
    { schoolId: 'A', inviterUserId: 'u1', createdAt: now - 2000 },
    { schoolId: 'A', inviterUserId: 'u2', createdAt: now },
    { schoolId: 'A', inviterUserId: 'u1', createdAt: Date.parse('2026-03-01T00:00:00+08:00') },
    { schoolId: 'B', inviterUserId: 'u2', createdAt: now }
  ]
  const users = [
    { userId: 'u1', registrationCompleted: true, userinfo: { username: '甲', userphoto: 'avatar-1' }, phone: 'secret' },
    { userId: 'u2', registrationCompleted: true, userinfo: { username: '乙', userphoto: 'avatar-2' } }
  ]
  function aggregate() {
    let match = {}, countLimit = 20
    return {
      match(value) { match = value; return this },
      group() { return this }, sort() { return this },
      limit(value) { countLimit = value; return this },
      async end() {
        const counts = new Map()
        events.filter(item => item.schoolId === match.schoolId &&
          (!match.inviterUserId || match.inviterUserId.$in.includes(item.inviterUserId)) &&
          (!match.createdAt || item.createdAt >= match.createdAt.min && item.createdAt < match.createdAt.max))
          .forEach(item => counts.set(item.inviterUserId, (counts.get(item.inviterUserId) || 0) + 1))
        return { list: [...counts].map(([_id, count]) => ({ _id, count }))
          .sort((a, b) => b.count - a.count || a._id.localeCompare(b._id)).slice(0, countLimit) }
      }
    }
  }
  const db = {
    command: { aggregate: { sum: () => ({ sum: 1 }) },
      and: (a, b) => ({ min: a.gte, max: b.lt }), gte: value => ({ gte: value }), lt: value => ({ lt: value }),
      in: values => ({ $in: values }) },
    collection(name) {
      if (name === 'system') return { doc: () => ({ get: async () => ({ data: config }) }) }
      if (name === 'host_referral_events') return { aggregate }
      if (name === 'users') return { where: query => ({ limit: () => ({ get: async () => ({ data: users.filter(user =>
        query.userId.$in.includes(user.userId) && user.registrationCompleted === query.registrationCompleted) }) }) }) }
      throw new Error('unexpected collection')
    }
  }
  const result = await schoolContribution(db, 'A', now)
  assert.equal(result.configured, true)
  assert.deepEqual(result.ranking.map(item => [item.username, item.count, item.lifetimeCount]), [['甲', 2, 3], ['乙', 1, 1]])
  assert.equal(JSON.stringify(result).includes('secret'), false)
  assert.equal(JSON.stringify(result).includes('userId'), false)
})

test('分享来源只保存永久用户 ID 与普通帖子 ID，过期后不参与注册', () => {
  const previousWx = global.wx
  const storage = new Map()
  global.wx = {
    setStorageSync: (key, value) => storage.set(key, value),
    getStorageSync: key => storage.get(key),
    removeStorageSync: key => storage.delete(key)
  }
  try {
    const service = require('../miniprogram/services/referral-service')
    const inviterUserId = `usr_${'a'.repeat(32)}`
    assert.equal(service.capture({ source: 'share', postId: 'post-1', inviterUserId }), true)
    assert.deepEqual(service.pending(), { inviterUserId, sourcePostId: 'post-1' })
    assert.equal(service.capture({ source: 'share', postId: 'post-2', inviterUserId: 'fake' }), false)
    assert.equal(service.pending().sourcePostId, 'post-1')
    service.clear()
    assert.equal(service.pending(), null)
  } finally { global.wx = previousWx }
})
