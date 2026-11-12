const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')

const root = path.join(__dirname, '..')
const metrics = require('../cloudfunctions/adminAction/small-host-monthly-metrics')
const workerMetrics = require('../cloudfunctions/smallHostMonthly/small-host-monthly-metrics')

function shanghai(value) { return Date.parse(value + '+08:00') }
function post(id, at, extra = {}) {
  return { _id: id, authorId: 'u1', schoolId: 'A', postType: 'post', status: 'active',
    createdAt: shanghai(at), ss_xx: { nr: `post ${id}`, jubao: [[], 0] }, ...extra }
}
function comment(id, at, extra = {}) {
  return { _id: id, postId: 'p1', authorUserId: 'u1', identityId: `mask_${id}`,
    schoolId: 'A', level: 1, status: 'normal', content: `comment ${id}`,
    createdAt: shanghai(at), ...extra }
}

function fakeMetricsDb(posts, comments) {
  const command = {
    gte: value => ({ gte: value }), lt: value => ({ lt: value }),
    and: (left, right) => ({ ...left, ...right })
  }
  return { command, collection(name) {
    const source = name === 'ss' ? posts : comments
    return { where(query) {
      const data = source.filter(item => Object.entries(query).every(([key, value]) => {
        if (key === 'createdAt') return item.createdAt >= value.gte && item.createdAt < value.lt
        return item[key] === value
      })).sort((a, b) => a._id.localeCompare(b._id))
      return { orderBy() { return this }, skip(offset) {
        return { limit(length) { return { get: async () => ({ data: data.slice(offset, offset + length) }) } } }
      } }
    } }
  } }
}

function loadWorker(context = () => ({})) {
  const original = Module._load
  Module._load = function (id, parent, main) {
    if (id === 'wx-server-sdk') return { DYNAMIC_CURRENT_ENV: 'mock', init() {}, getWXContext: context }
    return original.apply(this, arguments)
  }
  try {
    const file = require.resolve('../cloudfunctions/smallHostMonthly/index')
    delete require.cache[file]
    return require(file)
  }
  finally { Module._load = original }
}

test('both deployable packages use the same eligibility rules', () => {
  assert.equal(fs.readFileSync(path.join(root, 'cloudfunctions/adminAction/small-host-monthly-metrics.js'), 'utf8'),
    fs.readFileSync(path.join(root, 'cloudfunctions/smallHostMonthly/small-host-monthly-metrics.js'), 'utf8'))
  assert.equal(metrics.MIN_POSTS, workerMetrics.MIN_POSTS)
  assert.equal(metrics.MIN_COMMENTS, workerMetrics.MIN_COMMENTS)
})

test('Beijing month boundaries and first month exemption include late appointment', () => {
  const late = shanghai('2026-10-31T23:59:00')
  assert.equal(metrics.monthKeyAt(late), '2026-10')
  assert.equal(metrics.monthKeyAt(shanghai('2026-11-01T00:00:00')), '2026-11')
  assert.equal(metrics.assess('2026-10', late, { posts: 0, comments: 0 }, null).status, 'exempt')
  assert.equal(metrics.assess('2026-11', late, { posts: 5, comments: 5 }, null).status, 'passed')
})

test('both five-post and five-comment thresholds are necessary', () => {
  const appointed = shanghai('2026-09-20T12:00:00')
  assert.equal(metrics.assess('2026-10', appointed, { posts: 5, comments: 5 }, null).status, 'passed')
  assert.equal(metrics.assess('2026-10', appointed, { posts: 5, comments: 4 }, null).status, 'warning')
  assert.equal(metrics.assess('2026-10', appointed, { posts: 4, comments: 5 }, null).status, 'warning')
})

test('small host reaches revocation on the second formal failure; big host opens challenge', () => {
  const appointed = shanghai('2026-09-20T12:00:00')
  const grant = { active: true, role: 'small_host' }
  const first = { ...metrics.assess('2026-10', appointed, { posts: 2, comments: 4 }, null), appointedAt: appointed }
  const second = { ...metrics.assess('2026-11', appointed, { posts: 0, comments: 0 }, first), appointedAt: appointed }
  const bigSecond = metrics.assess('2026-11', appointed, { posts: 0, comments: 0 }, first, 'big_host')
  const bigRecovery = metrics.assess('2026-12', appointed, { posts: 5, comments: 5 },
    { ...bigSecond, appointedAt: appointed }, 'big_host')
  assert.deepEqual([first.status, first.consecutiveFailures, second.status, second.consecutiveFailures,
    bigSecond.status, bigRecovery.status, bigRecovery.consecutiveFailures],
  ['warning', 1, 'revoked', 2, 'challenge_open', 'passed', 0])
  assert.deepEqual(grant, { active: true, role: 'small_host' })
})

test('only eligible normal posts, polls, and V2 comments in exact school and month count', async () => {
  const at = '2026-11-02T12:00:00'
  const posts = [post('p1', at), post('p2', at, { postType: 'vote' }),
    post('p3', at, { postType: 'order' }), post('p4', at, { status: 'hidden' }),
    post('p5', at, { moderationStatus: 'rejected' }), post('p6', at, { ss_xx: { checked: 2 } }),
    post('p7', at, { schoolId: 'B' }), post('p8', '2026-10-31T23:59:00'),
    post('p9', at, { ss_xx: { nr: 'bad', jubao: [[], 10] } })]
  const comments = [comment('c1', at), comment('c2', at, { level: 2 }),
    comment('c3', at, { status: 'deleted' }), comment('c4', at, { content: ' ' }),
    comment('c5', at, { schoolId: 'B' }), comment('c6', '2026-10-31T23:59:00')]
  assert.deepEqual(await metrics.countMonthlyContent(fakeMetricsDb(posts, comments), 'u1', 'A', '2026-11'),
    { posts: 2, comments: 2, capped: false })
})

test('main identity and masks merge by permanent userId; rapid exact duplicates do not count', async () => {
  const at = '2026-11-02T12:00:00'
  const posts = [post('p1', at, { identityId: 'primary' }), post('p2', at, { identityId: 'mask', ss_xx: { nr: 'post p1' } })]
  const comments = [comment('c1', at, { content: 'same', identityId: 'primary' }),
    comment('c2', '2026-11-02T12:01:00', { content: 'same', identityId: 'mask' })]
  const result = await metrics.countMonthlyContent(fakeMetricsDb(posts, comments), 'u1', 'A', '2026-11')
  assert.deepEqual(result, { posts: 1, comments: 1, capped: false })
})

test('worker is disabled by default and rejects spoofed timer arguments', async () => {
  const worker = loadWorker()
  const before = process.env.SMALL_HOST_MONTHLY_ENABLED
  try {
    delete process.env.SMALL_HOST_MONTHLY_ENABLED
    assert.equal((await worker.main({ Type: 'Timer', TriggerName: 'small_host_monthly_daily' })).code, 'WORKER_DISABLED')
    process.env.SMALL_HOST_MONTHLY_ENABLED = '1'
    assert.equal((await worker.main({ internal: true })).code, 'TIMER_ONLY')
    const client = loadWorker(() => ({ OPENID: 'trusted-client-openid' }))
    assert.equal((await client.main({ Type: 'Timer', TriggerName: 'small_host_monthly_daily' })).code, 'TIMER_ONLY')
    const noContext = loadWorker(() => { throw new Error('context missing') })
    assert.equal((await noContext.main({ Type: 'Timer', TriggerName: 'small_host_monthly_daily' })).code,
      'TIMER_CONTEXT_UNAVAILABLE')
  } finally {
    if (before === undefined) delete process.env.SMALL_HOST_MONTHLY_ENABLED
    else process.env.SMALL_HOST_MONTHLY_ENABLED = before
  }
})

test('worker IDs are per user, school, month and message kind', () => {
  const { recordId } = loadWorker()._private
  assert.equal(recordId('result', 'A', 'u1', '2026-11'), recordId('result', 'A', 'u1', '2026-11'))
  assert.notEqual(recordId('result', 'A', 'u1', '2026-11'), recordId('result', 'B', 'u1', '2026-11'))
  assert.notEqual(recordId('result', 'A', 'u1', '2026-11'), recordId('reminder', 'A', 'u1', '2026-11'))
})

function clone(value) { return JSON.parse(JSON.stringify(value)) }

function fakeWorkerDb(initial, options = {}) {
  let store = Object.fromEntries(Object.entries(initial).map(([name, rows]) =>
    [name, new Map(rows.map(row => [row._id, clone(row)]))]))
  const command = { gte: value => ({ gte: value }), lt: value => ({ lt: value }),
    and: (left, right) => ({ ...left, ...right }), inc: value => ({ inc: value }),
    in: values => ({ $in: values }) }
  function api(state) {
    return { command, collection(name) {
      if (!state[name]) state[name] = new Map()
      return {
        doc(id) {
          return {
            async get() {
              const row = state[name].get(id)
              if (!row) { const error = new Error('missing'); error.code = 'DOCUMENT_NOT_FOUND'; throw error }
              return { data: clone(row) }
            },
            async set({ data }) {
              if (name === 'admin_logs' && options.failLog) throw new Error('LOG_WRITE_FAILED')
              state[name].set(id, clone({ ...data, _id: id }))
            },
            async update({ data }) {
              if (name === 'users' && options.failMessage) throw new Error('MESSAGE_WRITE_FAILED')
              const row = state[name].get(id)
              if (!row) throw new Error('DOCUMENT_NOT_FOUND')
              state[name].set(id, clone({ ...row, ...data }))
            }
          }
        },
        where(query) {
          let offset = 0; let length = 100
          const chain = { orderBy() { return chain }, skip(value) { offset = value; return chain },
            limit(value) { length = value; return chain },
            async get() {
              return { data: [...state[name].values()].filter(row => Object.entries(query).every(([field, expected]) => {
                if (field === 'createdAt' && expected && typeof expected === 'object')
                  return row.createdAt >= expected.gte && row.createdAt < expected.lt
                if (expected && expected.$in) return expected.$in.includes(row[field])
                return row[field] === expected
              })).sort((a, b) => a._id.localeCompare(b._id)).slice(offset, offset + length).map(clone) }
            } }
          return chain
        }
      }
    } }
  }
  let queue = Promise.resolve()
  return { command, collection(name) { return api(store).collection(name) },
    snapshot(name) { return [...(store[name] || new Map()).values()] },
    runTransaction(fn) {
      const work = queue.then(async () => {
        const draft = Object.fromEntries(Object.entries(store).map(([name, rows]) =>
          [name, new Map([...rows].map(([id, row]) => [id, clone(row)]))]))
        const result = await fn(api(draft))
        store = draft
        return result
      })
      queue = work.catch(() => {})
      return work
    }
  }
}

test('settlement is atomic, deduplicated, cross-school scoped and leaves role unchanged', async () => {
  const worker = loadWorker()._private
  const appointedAt = shanghai('2026-10-20T09:00:00')
  const grant = { _id: 'g1', schemaVersion: 2, subjectIdType: 'userId', role: 'small_host',
    userId: 'u1', schoolId: 'A', active: true, appointedAt }
  const posts = Array.from({ length: 5 }, (_, i) => post(`p${i}`, `2026-11-0${i + 1}T12:00:00`))
  const comments = Array.from({ length: 5 }, (_, i) => comment(`c${i}`, `2026-11-0${i + 1}T13:00:00`))
  const db = fakeWorkerDb({ users: [{ _id: 'ud1', userId: 'u1', message: [] }],
    admin_roles: [grant], ss: [...posts, post('other-school', '2026-11-02T12:00:00', { schoolId: 'B' })],
    post_comments: comments, host_assessments: [] })
  const exempt = await worker.settleOne(db, grant, '2026-10', shanghai('2026-11-01T10:00:00'))
  assert.equal(exempt.record.status, 'exempt')
  assert.equal(db.snapshot('users')[0].message.length, 0)
  const [first, second] = await Promise.all([
    worker.settleOne(db, grant, '2026-11', shanghai('2026-12-01T10:00:00')),
    worker.settleOne(db, grant, '2026-11', shanghai('2026-12-01T10:00:00'))
  ])
  assert.equal(first.record.status, 'passed')
  assert.equal(second.record.status, 'passed')
  assert.equal([first, second].filter(row => row.created).length, 1)
  assert.equal(db.snapshot('host_assessments').length, 2)
  assert.equal(db.snapshot('users')[0].message.length, 1)
  assert.equal(db.snapshot('admin_roles')[0].active, true)
})

test('notification write failure rolls back the assessment; unknown appointment and prior month fail closed', async () => {
  const worker = loadWorker()._private
  const appointedAt = shanghai('2026-10-20T09:00:00')
  const grant = { _id: 'g1', schemaVersion: 2, subjectIdType: 'userId', role: 'small_host',
    userId: 'u1', schoolId: 'A', active: true, appointedAt }
  const db = fakeWorkerDb({ users: [{ _id: 'ud1', userId: 'u1', message: [] }],
    admin_roles: [grant], ss: [], post_comments: [], host_assessments: [] }, { failMessage: true })
  await worker.settleOne(db, grant, '2026-10', shanghai('2026-11-01T10:00:00'))
  await assert.rejects(worker.settleOne(db, grant, '2026-11', shanghai('2026-12-01T10:00:00')), /MESSAGE_WRITE_FAILED/)
  assert.equal(db.snapshot('host_assessments').length, 1)
  assert.equal(db.snapshot('users')[0].message.length, 0)
  const unknown = { ...grant, appointedAt: undefined }
  assert.equal((await worker.settleOne(db, unknown, '2026-11', shanghai('2026-12-01T10:00:00'))).skipped,
    'APPOINTMENT_UNKNOWN_OR_FUTURE')
  await assert.rejects(worker.settleOne(db, grant, '2026-12', shanghai('2027-01-01T10:00:00')), /PREVIOUS_MONTH_PENDING/)
})

test('launch month is a clean baseline, without penalizing earlier months', async () => {
  const worker = loadWorker()._private
  const grant = { _id: 'g1', schemaVersion: 2, subjectIdType: 'userId', role: 'small_host',
    userId: 'u1', schoolId: 'A', active: true, appointedAt: shanghai('2026-08-20T09:00:00') }
  const db = fakeWorkerDb({ users: [{ _id: 'ud1', userId: 'u1', message: [] }],
    admin_roles: [grant], ss: [], post_comments: [], host_assessments: [] })
  const result = await worker.settleOne(db, grant, '2026-11', shanghai('2026-12-01T10:00:00'), '2026-11')
  assert.equal(result.record.status, 'warning')
  assert.equal(result.record.consecutiveFailures, 1)
  assert.equal(db.snapshot('host_assessments').length, 1)
})

test('daily settlement revokes after two failures, notifies HQ once, and is idempotent', async () => {
  const worker = loadWorker()._private
  const grant = { _id: 'g1', schemaVersion: 2, subjectIdType: 'userId', role: 'small_host',
    userId: 'u1', schoolId: 'A', active: true, appointedAt: shanghai('2026-10-20T09:00:00') }
  const hq = { _id: 'hq', schemaVersion: 2, subjectIdType: 'userId', role: 'hq_admin',
    userId: 'hq1', schoolId: '*', active: true }
  const db = fakeWorkerDb({ users: [{ _id: 'ud1', userId: 'u1', message: [] },
    { _id: 'ud2', userId: 'hq1', message: [] }], admin_roles: [grant, hq],
  ss: [], post_comments: [], host_assessments: [] })
  const at = shanghai('2027-01-01T10:00:00')
  const first = await worker.runDaily(db, at, '2026-10')
  assert.equal(first.settled, 3)
  assert.deepEqual(db.snapshot('host_assessments').map(row => row.status).sort(),
    ['exempt', 'revoked', 'warning'])
  assert.equal(db.snapshot('users').find(row => row.userId === 'u1').message.length, 2)
  assert.equal(db.snapshot('users').find(row => row.userId === 'hq1').message.length, 1)
  assert.equal(db.snapshot('admin_roles').find(row => row.userId === 'u1').active, false)
  assert.equal(db.snapshot('admin_logs').filter(row => row.action === 'revokeHostMonthly').length, 1)
  const second = await worker.runDaily(db, at, '2026-10')
  assert.equal(second.settled, 0)
  assert.equal(second.hqNotices, 0)
  assert.equal(db.snapshot('users').find(row => row.userId === 'hq1').message.length, 1)
})

test('automatic revocation affects only the failed school and rolls back if audit fails', async () => {
  const worker = loadWorker()._private
  const appointedAt = shanghai('2026-10-20T09:00:00')
  const grantA = { _id: 'gA', schemaVersion: 2, subjectIdType: 'userId', role: 'small_host',
    userId: 'u1', schoolId: 'A', active: true, appointedAt }
  const grantB = { ...grantA, _id: 'gB', schoolId: 'B' }
  const initial = { users: [{ _id: 'ud1', userId: 'u1', message: [] }],
    admin_roles: [grantA, grantB], ss: [], post_comments: [], host_assessments: [] }
  const db = fakeWorkerDb(initial)
  const failingDb = fakeWorkerDb(initial, { failLog: true })
  for (const target of [db, failingDb]) {
    await worker.settleOne(target, grantA, '2026-10', shanghai('2026-11-01T10:00:00'), '2026-10')
    await worker.settleOne(target, grantA, '2026-11', shanghai('2026-12-01T10:00:00'), '2026-10')
  }
  await assert.rejects(worker.settleOne(failingDb, grantA, '2026-12',
    shanghai('2027-01-01T10:00:00'), '2026-10'), /LOG_WRITE_FAILED/)
  assert.equal(failingDb.snapshot('admin_roles').find(row => row._id === 'gA').active, true)
  assert.equal(failingDb.snapshot('host_assessments').length, 2)
  const result = await worker.settleOne(db, grantA, '2026-12',
    shanghai('2027-01-01T10:00:00'), '2026-10')
  assert.equal(result.record.status, 'revoked')
  assert.equal(db.snapshot('admin_roles').find(row => row._id === 'gA').active, false)
  assert.equal(db.snapshot('admin_roles').find(row => row._id === 'gB').active, true)
})

test('big host opens challenge after two misses and retains role; later pass closes idle challenge', async () => {
  const worker = loadWorker()._private
  const appointedAt = shanghai('2026-10-20T09:00:00')
  const grant = { _id: 'gBig', schemaVersion: 2, subjectIdType: 'userId', role: 'big_host',
    userId: 'u1', schoolId: 'A', active: true, appointedAt }
  const db = fakeWorkerDb({ users: [{ _id: 'ud1', userId: 'u1', message: [] }],
    admin_roles: [grant], ss: [], post_comments: [], host_assessments: [] })
  await worker.settleOne(db, grant, '2026-10', shanghai('2026-11-01T10:00:00'), '2026-10')
  await worker.settleOne(db, grant, '2026-11', shanghai('2026-12-01T10:00:00'), '2026-10')
  const opened = await worker.settleOne(db, grant, '2026-12',
    shanghai('2027-01-01T10:00:00'), '2026-10')
  assert.equal(opened.record.status, 'challenge_open')
  assert.equal(db.snapshot('admin_roles')[0].active, true)
  assert.equal(db.snapshot('admin_roles')[0].challengeOpen, true)
  assert.equal(db.snapshot('admin_logs').filter(row => row.action === 'openHostChallenge').length, 1)
  const posts = Array.from({ length: 5 }, (_, i) => post(`jan-p${i}`, `2027-01-0${i + 1}T12:00:00`))
  const comments = Array.from({ length: 5 }, (_, i) => comment(`jan-c${i}`, `2027-01-0${i + 1}T13:00:00`))
  const recoveredDb = fakeWorkerDb({ users: db.snapshot('users'), admin_roles: db.snapshot('admin_roles'),
    host_assessments: db.snapshot('host_assessments'), admin_logs: db.snapshot('admin_logs'),
    ss: posts, post_comments: comments })
  const passed = await worker.settleOne(recoveredDb, grant, '2027-01',
    shanghai('2027-02-01T10:00:00'), '2026-10')
  assert.equal(passed.record.status, 'passed')
  assert.equal(recoveredDb.snapshot('admin_roles')[0].challengeOpen, false)
  assert.equal(recoveredDb.snapshot('admin_roles')[0].active, true)
})

test('ambiguous duplicate school grants are not assessed or notified', async () => {
  const worker = loadWorker()._private
  const grant = { _id: 'g1', schemaVersion: 2, subjectIdType: 'userId', role: 'small_host',
    userId: 'u1', schoolId: 'A', active: true, appointedAt: shanghai('2026-10-20T09:00:00') }
  const db = fakeWorkerDb({ users: [{ _id: 'ud1', userId: 'u1', message: [] }],
    admin_roles: [grant, { ...grant, _id: 'g2', role: 'big_host' }],
    ss: [], post_comments: [], host_assessments: [] })
  const result = await worker.runDaily(db, shanghai('2026-12-01T10:00:00'), '2026-10')
  assert.equal(result.duplicateGrants, 1)
  assert.equal(result.settled, 0)
  assert.equal(db.snapshot('users')[0].message.length, 0)
})

test('month-end reminder is sent only once, never during appointment month or after both goals', async () => {
  const worker = loadWorker()._private
  const grant = { _id: 'g1', schemaVersion: 2, subjectIdType: 'userId', role: 'small_host',
    userId: 'u1', schoolId: 'A', active: true, appointedAt: shanghai('2026-10-20T09:00:00') }
  const db = fakeWorkerDb({ users: [{ _id: 'ud1', userId: 'u1', message: [] }],
    admin_roles: [grant], ss: [], post_comments: [], host_assessments: [] })
  assert.equal(await worker.remindOne(db, grant, '2026-10', shanghai('2026-10-29T10:00:00')), false)
  assert.equal(await worker.remindOne(db, grant, '2026-11', shanghai('2026-11-29T10:00:00')), true)
  assert.equal(await worker.remindOne(db, grant, '2026-11', shanghai('2026-11-29T10:00:00')), false)
  assert.equal(db.snapshot('users')[0].message.length, 1)
  assert.equal(db.snapshot('host_assessments').length, 1)
})

test('monthly read actions use trusted identity and exact school grants', async () => {
  const appointedAt = shanghai('2026-09-20T09:00:00')
  const db = fakeWorkerDb({ users: [
    { _id: 'ud1', userId: 'u1', _openid: 'openid-u1', message: [] },
    { _id: 'ud2', userId: 'hq1', _openid: 'openid-hq', message: [] },
    { _id: 'ud3', userId: 'ordinary', _openid: 'openid-ordinary', message: [] },
    { _id: 'ud4', userId: 'big1', _openid: 'openid-big', message: [] }
  ], admin_roles: [
    { _id: 'g1', schemaVersion: 2, subjectIdType: 'userId', role: 'small_host',
      userId: 'u1', schoolId: 'A', active: true, appointedAt },
    { _id: 'hq', schemaVersion: 2, subjectIdType: 'userId', role: 'hq_admin',
      userId: 'hq1', schoolId: '*', active: true },
    { _id: 'big', schemaVersion: 2, subjectIdType: 'userId', role: 'big_host',
      userId: 'big1', schoolId: 'A', active: true, appointedAt }
  ], schools: [{ _id: 'A', status: 'active' }, { _id: 'B', status: 'preparing' }],
  ss: [], post_comments: [], host_assessments: [], user_restrictions: [] })
  let openid = 'openid-u1'
  const cloud = { DYNAMIC_CURRENT_ENV: 'mock', init() {}, database: () => db,
    getWXContext: () => ({ OPENID: openid }) }
  const original = Module._load
  Module._load = function (id, parent, main) {
    if (id === 'wx-server-sdk') return cloud
    return original.apply(this, arguments)
  }
  let admin
  try { admin = require('../cloudfunctions/adminAction/index') }
  finally { Module._load = original }
  const good = await admin.main({ action: 'getSmallHostMonthlyProgress', schoolId: 'A',
    userId: 'ordinary', role: 'hq_admin' })
  assert.equal(good.success, true)
  assert.equal(good.data.schoolId, 'A')
  assert.equal((await admin.main({ action: 'getSmallHostMonthlyProgress', schoolId: 'B' })).code,
    'PERMISSION_DENIED')
  assert.equal((await admin.main({ action: 'listSmallHostMonthlyResults', schoolId: 'A',
    userId: 'hq1', role: 'hq_admin' })).code, 'PERMISSION_DENIED')
  openid = 'openid-ordinary'
  assert.equal((await admin.main({ action: 'getSmallHostMonthlyProgress', schoolId: 'A',
    userId: 'u1', role: 'small_host' })).code, 'PERMISSION_DENIED')
  openid = 'openid-hq'
  assert.equal((await admin.main({ action: 'listSmallHostMonthlyResults', schoolId: 'A' })).success, true)
  assert.equal((await admin.main({ action: 'listSmallHostMonthlyResults', schoolId: 'missing' })).code,
    'INVALID_SCHOOL')
  assert.equal((await admin.main({ action: 'listBigHostMonthlyResults', schoolId: 'A' })).success, true)
  openid = 'openid-big'
  const monthly = await admin.main({ action: 'listSmallHostMonthlyResults', schoolId: 'A',
    userId: 'hq1', role: 'hq_admin' })
  assert.equal(monthly.success, true)
  assert.deepEqual(Object.keys(monthly.data.list[0]).sort(),
    ['challengeOpen', 'comments', 'consecutiveFailures', 'metricsCapped', 'posts', 'role', 'schoolId', 'status', 'userId'].sort())
  assert.equal((await admin.main({ action: 'listBigHostMonthlyResults', schoolId: 'A' })).code,
    'PERMISSION_DENIED')
  assert.equal((await admin.main({ action: 'listSmallHostMonthlyResults', schoolId: 'B' })).code,
    'PERMISSION_DENIED')
})

test('small host team tab loads monthly progress without calling HQ-only grant list', async () => {
  let grantCalls = 0
  const service = {
    listHostGrantsPage: async () => { grantCalls++; throw new Error('HQ_ONLY') },
    listSpamSamples: async () => [],
    getSmallHostMonthlyProgress: async () => ({ month: '2026-11', schoolId: 'A', posts: 3,
      comments: 4, status: 'in_progress', remainingPosts: 2, remainingComments: 1 })
  }
  const original = Module._load
  let definition
  const originalPage = global.Page
  const originalWx = global.wx
  Module._load = function (id, parent, main) {
    if (id.endsWith('admin-service')) return service
    return original.apply(this, arguments)
  }
  global.Page = value => { definition = value }
  let toasts = 0
  global.wx = { showToast() { toasts++ } }
  try {
    const file = fs.existsSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js'))
      ? path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js')
      : path.join(__dirname, '../miniprogram/pages/admin-governance/admin-governance.js')
    delete require.cache[file]
    require(file)
    const page = { ...definition, data: { ...definition.data, currentTab: 3,
      currentSchoolId: 'A', isHq: false, isBigHost: false, isSmallHost: true,
      smallHostSchoolIds: ['A'] }, setData(value) { Object.assign(this.data, value) } }
    await page.loadCurrentTabData()
    assert.equal(grantCalls, 0)
    assert.equal(toasts, 0)
    assert.equal(page.data.smallHostMonthlyProgress.posts, 3)
  } finally {
    Module._load = original
    global.Page = originalPage
    global.wx = originalWx
  }
})

test('existing big host KPI and direct appointment dispatch remain present', () => {
  const adminActionDir = path.join(root, 'cloudfunctions/adminAction')
  const source = fs.readdirSync(adminActionDir).filter(name => name.endsWith('.js')).sort()
    .map(name => fs.readFileSync(path.join(adminActionDir, name), 'utf8')).join('\n')
  assert.doesNotMatch(source, /handleHostKpiAction/)
  assert.match(source, /handleHostMonthlyAction/)
  assert.match(source, /applyHostGrantInTx/)
  assert.match(source, /appointedAt: now/)
  assert.match(source, /getSmallHostMonthlyProgress/)
  assert.match(source, /listSmallHostMonthlyResults/)
})
