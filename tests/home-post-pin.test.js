const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const fs = require('node:fs')
const path = require('node:path')
const policy = require('../cloudfunctions/adminAction/home-pin')
const copy = value => JSON.parse(JSON.stringify(value))

let users, roles, schools, posts, comments, logs, openid, failLog, transactions, beforeTransaction, missingDocumentThrows

function reset() {
  users = [
    { _id: 'small-user', userId: 'small', _openid: 'small-openid' },
    { _id: 'big-user', userId: 'big', _openid: 'big-openid' },
    { _id: 'other-user', userId: 'other', _openid: 'other-openid' },
    { _id: 'hq-user', userId: 'hq', _openid: 'hq-openid' },
    { _id: 'ordinary-user', userId: 'ordinary', _openid: 'ordinary-openid' }
  ]
  roles = [
    { _id: 'small-A', schemaVersion: 2, subjectIdType: 'userId', userId: 'small', role: 'small_host', schoolId: 'A', active: true },
    { _id: 'big-A', schemaVersion: 2, subjectIdType: 'userId', userId: 'big', role: 'big_host', schoolId: 'A', active: true },
    { _id: 'other-A', schemaVersion: 2, subjectIdType: 'userId', userId: 'other', role: 'small_host', schoolId: 'A', active: true },
    { _id: 'hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'hq', role: 'hq_admin', schoolId: '*', active: true }
  ]
  schools = [{ _id: 'A', id: 'A', status: 'active' }, { _id: 'B', id: 'B', status: 'active' }]
  posts = [
    { _id: 'post-1', schoolId: 'A', postType: 'post', time: 1, status: 'active', moderationStatus: 'active', ss_xx: { nr: '甲校帖子', jubao: [[], 0], orderdetail: { openlocationtitle: '' } } },
    { _id: 'post-2', schoolId: 'A', postType: 'post', time: 2, status: 'active', moderationStatus: 'active', ss_xx: { nr: '甲校另一帖', jubao: [[], 0], orderdetail: { openlocationtitle: '' } } },
    { _id: 'post-B', schoolId: 'B', postType: 'post', time: 3, status: 'active', moderationStatus: 'active', ss_xx: { nr: '乙校帖子', jubao: [[], 0], orderdetail: { openlocationtitle: '' } } }
  ]
  comments = []
  logs = []
  openid = 'small-openid'
  failLog = false
  transactions = Promise.resolve()
  beforeTransaction = null
  missingDocumentThrows = false
}

function matches(row, query) {
  return Object.entries(query || {}).every(([key, expected]) => {
    const actual = key.split('.').reduce((value, part) => value && value[part], row)
    if (expected && expected.in) return expected.in.includes(actual)
    return actual === expected
  })
}

function collection(name, state) {
  const data = { users, admin_roles: state.roles, schools: state.schools, ss: state.posts,
    post_comments: comments,
    admin_logs: state.logs, user_restrictions: [] }[name]
  if (!data) throw Error(`unexpected collection ${name}`)
  return {
    doc(id) {
      return {
        async get() {
          const row = data.find(item => item._id === id)
          if (!row && missingDocumentThrows) {
            throw new Error('document not exist')
          }
          return { data: row || null }
        },
        async update({ data: update }) {
          const row = data.find(item => item._id === id)
          if (!row) throw Error('missing document')
          Object.assign(row, update)
        },
        async set({ data: value }) {
          const index = data.findIndex(item => item._id === id)
          if (index < 0) data.push({ _id: id, ...value })
          else data[index] = { _id: id, ...value }
        }
      }
    },
    where(query) {
      let offset = 0, max = Infinity
      const chain = {
        field() { return chain }, orderBy() { return chain },
        skip(value) { offset = value; return chain },
        limit(value) { max = value; return chain },
        async get() { return { data: data.filter(row => matches(row, query)).slice(offset, offset + max) } }
      }
      return chain
    },
    async add({ data: value }) {
      if (name === 'admin_logs' && failLog) throw Error('audit unavailable')
      data.push({ _id: `log-${data.length}`, ...value })
    }
  }
}

const db = {
  command: { in: values => ({ in: values }) },
  collection(name) { return collection(name, { roles, schools, posts, logs }) },
  runTransaction(callback) {
    const work = transactions.then(async () => {
      if (beforeTransaction) { const change = beforeTransaction; beforeTransaction = null; change() }
      const state = { roles: copy(roles), schools: copy(schools),
        posts: copy(posts), logs: copy(logs) }
      await callback({ collection: name => collection(name, state) })
      roles = state.roles; schools = state.schools; posts = state.posts; logs = state.logs
    })
    transactions = work.catch(() => {})
    return work
  }
}

const cloud = { DYNAMIC_CURRENT_ENV: 'test', init() {}, database: () => db,
  getWXContext: () => ({ OPENID: openid }) }
const load = Module._load
Module._load = function (name, parent, isMain) {
  return name === 'wx-server-sdk' ? cloud : load.call(this, name, parent, isMain)
}
let admin, publicContent
try {
  admin = require('../cloudfunctions/adminAction/index')
  publicContent = require('../cloudfunctions/getPublicContent/index')
} finally { Module._load = load }

const call = (action, postId = 'post-1', schoolId = 'A', extra = {}) =>
  admin.main({ action, postId, schoolId, hours: 1, ...extra })
const pin = (postId = 'post-1', extra = {}) => call('pinHostPost', postId, 'A', extra)
const cancel = (postId = 'post-1', extra = {}) => call('cancelHostPin', postId, 'A', extra)
const seat = () => roles.find(row => row._id === 'home_pin_school_A')
test.beforeEach(reset)

test('北京时间周一重置；小主持人每周一次、大主持人两次', () => {
  const sunday = Date.parse('2026-10-25T15:59:59Z')
  assert.equal(policy.weekStartAt(sunday), Date.parse('2026-10-18T16:00:00Z'))
  assert.equal(policy.weekStartAt(sunday + 1000), Date.parse('2026-10-25T16:00:00Z'))
  assert.equal(policy.weeklyLimit('small_host'), 1)
  assert.equal(policy.weeklyLimit('big_host'), 2)
})

test('首次置顶位尚不存在且单文档读取报错时，状态检查和首次置顶仍成功', async () => {
  missingDocumentThrows = true
  const status = await call('getHostPinStatus')
  assert.equal(status.success, true)
  assert.equal(status.data.occupiedUntil, null)
  assert.equal((await pin()).success, true)
  assert.equal(seat().postId, 'post-1')
})

test('学校文档 ID 不等于 schoolId 时可安全回查；帖子不存在时给出明确错误', async () => {
  missingDocumentThrows = true
  schools[0]._id = 'school-record-A'
  assert.equal((await call('getHostPinStatus')).success, true)
  assert.equal((await pin('missing-post')).code, 'POST_NOT_AVAILABLE')
  assert.equal((await pin()).success, true)
})

test('普通用户、跨校请求、伪造身份、过期授权均不能置顶', async () => {
  openid = 'ordinary-openid'
  assert.equal((await pin('post-1', { userId: 'hq', role: 'hq_admin' })).code, 'SCHOOL_SCOPE_DENIED')
  openid = 'small-openid'
  assert.equal((await call('pinHostPost', 'post-B', 'A', { userId: 'hq', role: 'hq_admin' })).success, false)
  roles[0].expiresAt = Date.now() - 1
  assert.equal((await pin()).code, 'SCHOOL_SCOPE_DENIED')
  assert.equal(logs.length, 0)
  assert.equal(seat(), undefined)
})

test('同校并发只能置顶一篇；重复请求不重复扣次数或写日志', async () => {
  const results = await Promise.all([pin('post-1'), pin('post-2')])
  assert.equal(results.filter(result => result.success && !result.data.duplicate).length, 1)
  assert.equal(results.filter(result => result.code === 'PIN_OCCUPIED').length, 1)
  assert.equal(roles[0].pinWeekUsed, 1)
  assert.equal(logs.length, 1)
  const repeat = await pin(seat().postId)
  assert.equal(repeat.data.duplicate, true)
  assert.equal(roles[0].pinWeekUsed, 1)
  assert.equal(logs.length, 1)
})

test('小主持人一周一次，大主持人一周两次；撤职后立即失权', async () => {
  assert.equal((await pin()).success, true)
  seat().expiresAt = Date.now() - 1
  assert.equal((await pin('post-2')).code, 'PIN_WEEKLY_LIMIT')
  openid = 'big-openid'
  assert.equal((await pin('post-2')).success, true)
  seat().expiresAt = Date.now() - 1
  assert.equal((await pin('post-1')).success, true)
  seat().expiresAt = Date.now() - 1
  assert.equal((await pin('post-2')).code, 'PIN_WEEKLY_LIMIT')
  roles[1].active = false
  assert.equal((await pin()).code, 'SCHOOL_SCOPE_DENIED')
})

test('原置顶人可提前取消，置顶位释放但周额度不退还', async () => {
  assert.equal((await pin()).success, true)
  const used = roles[0].pinWeekUsed
  const result = await cancel()
  assert.equal(result.success, true)
  assert.ok(seat().expiresAt <= Date.now())
  assert.ok(posts[0].homePinExpiresAt <= Date.now())
  assert.equal(roles[0].pinWeekUsed, used)
  assert.equal(logs.filter(row => row.action === 'cancelHostPin').length, 1)
  const visible = await publicContent.main({ action: 'list', scope: 'homePin', schoolId: 'A', sort: 'time', limit: 1 })
  assert.deepEqual(visible.list, [])
  assert.equal((await cancel()).code, 'PIN_NOT_ACTIVE')
  assert.equal(logs.filter(row => row.action === 'cancelHostPin').length, 1)
  assert.equal((await pin('post-2')).code, 'PIN_WEEKLY_LIMIT')
  openid = 'other-openid'
  assert.equal((await pin('post-2')).success, true)
})

test('大小主持人只能取消自己发起的置顶，总部可取消他人置顶', async () => {
  assert.equal((await pin()).success, true)
  openid = 'other-openid'
  assert.equal((await call('getHostPinStatus')).data.canCancel, false)
  assert.equal((await cancel()).code, 'PIN_CANCEL_DENIED')
  openid = 'big-openid'
  assert.equal((await cancel('post-1', { userId: 'small', role: 'hq_admin' })).code, 'PIN_CANCEL_DENIED')
  assert.equal(seat().expiresAt > Date.now(), true)
  openid = 'hq-openid'
  assert.equal((await call('getHostPinStatus')).data.canCancel, true)
  assert.equal((await cancel()).success, true)
  assert.equal(logs.filter(row => row.action === 'cancelHostPin').length, 1)
})

test('大主持人可以取消自己的置顶，撤权或跨校后不能取消', async () => {
  openid = 'big-openid'
  assert.equal((await pin()).success, true)
  assert.equal((await call('cancelHostPin', 'post-1', 'B')).code, 'SCHOOL_SCOPE_DENIED')
  roles[1].active = false
  assert.equal((await cancel()).code, 'SCHOOL_SCOPE_DENIED')
  assert.equal(seat().expiresAt > Date.now(), true)
  assert.equal(logs.filter(row => row.action === 'cancelHostPin').length, 0)
  roles[1].active = true
  assert.equal((await cancel()).success, true)
})

test('旧置顶位缺少置顶人字段时，仅按匹配的审计日志允许本人或总部取消', async () => {
  assert.equal((await pin()).success, true)
  delete seat().pinnedByUserId
  assert.equal((await call('getHostPinStatus')).data.canCancel, true)
  openid = 'other-openid'
  assert.equal((await cancel()).code, 'PIN_CANCEL_DENIED')
  openid = 'small-openid'
  assert.equal((await cancel()).success, true)
})

test('并发取消仅成功一次，日志失败时取消整体回滚', async () => {
  assert.equal((await pin()).success, true)
  failLog = true
  assert.equal((await cancel()).success, false)
  assert.equal(seat().expiresAt > Date.now(), true)
  assert.equal(posts[0].homePinExpiresAt, seat().expiresAt)
  failLog = false
  const results = await Promise.all([cancel(), cancel()])
  assert.equal(results.filter(row => row.success).length, 1)
  assert.equal(logs.filter(row => row.action === 'cancelHostPin').length, 1)
})

test('总部不受周额度限制，但仍受同校唯一占位约束', async () => {
  openid = 'hq-openid'
  assert.equal((await pin()).success, true)
  assert.equal((await pin('post-2')).code, 'PIN_OCCUPIED')
  seat().expiresAt = Date.now() - 1
  assert.equal((await pin('post-2')).success, true)
  assert.equal(roles.find(role => role.role === 'hq_admin').pinWeekUsed, undefined)
  assert.equal(logs.length, 2)
})

test('事务开始前撤权时，不产生置顶、计数或日志', async () => {
  beforeTransaction = () => { roles[0].active = false }
  assert.equal((await pin()).code, 'SCHOOL_SCOPE_DENIED')
  assert.equal(seat(), undefined)
  assert.equal(roles[0].pinWeekUsed, undefined)
  assert.equal(logs.length, 0)
})

test('隐藏或删除的帖子不能置顶，已置顶帖隐藏后首页不展示', async () => {
  posts[0].status = 'hidden'
  assert.equal((await pin()).code, 'POST_NOT_AVAILABLE')
  posts[0].status = 'active'
  assert.equal((await pin()).success, true)
  const before = await publicContent.main({ action: 'list', scope: 'homePin', schoolId: 'A', sort: 'time', limit: 1 })
  assert.equal(before.list[0]._id, 'post-1')
  assert.equal(before.list[0].homePinnedUntil, seat().expiresAt)
  posts[0].moderationStatus = 'hidden'
  const after = await publicContent.main({ action: 'list', scope: 'homePin', schoolId: 'A', sort: 'time', limit: 1 })
  assert.deepEqual(after.list, [])
  assert.equal((await pin('post-2')).success, false) // first host has used its weekly allowance
})

test('置顶帖与普通卡片一样展示有效的最新评论预览', async () => {
  comments.push(
    { _id: 'comment-visible', postId: 'post-1', level: 1, status: 'normal', content: '欢迎', likeCount: 3,
      authorSnapshot: { nickname: '同学甲', avatar: 'avatar.png' } },
    { _id: 'comment-removed', postId: 'post-1', level: 1, status: 'deleted', content: '不应显示' },
    { _id: 'comment-other-school', postId: 'post-B', level: 1, status: 'normal', content: '其他帖子' }
  )
  assert.equal((await pin()).success, true)
  const result = await publicContent.main({ action: 'list', scope: 'homePin', schoolId: 'A', sort: 'time', limit: 1 })
  assert.equal(result.list[0].ss_xx.huifunr.length, 1)
  assert.equal(result.list[0].ss_xx.huifunr[0].wbnr, '欢迎')
})

test('日志失败时帖子、学校占位和周次数全部回滚', async () => {
  failLog = true
  assert.equal((await pin()).success, false)
  assert.equal(seat(), undefined)
  assert.equal(posts[0].homePinExpiresAt, undefined)
  assert.equal(roles[0].pinWeekUsed, undefined)
  assert.equal(logs.length, 0)
})

test('无效时长、举报封帖和其他学校置顶信息被拒绝或隔离', async () => {
  assert.equal((await pin('post-1', { hours: 25 })).code, 'INVALID_DURATION')
  posts[0].ss_xx.jubao[1] = 10
  assert.equal((await pin()).code, 'POST_NOT_AVAILABLE')
  posts[0].ss_xx.jubao[1] = 0
  assert.equal((await pin()).success, true)
  const other = await publicContent.main({ action: 'list', scope: 'homePin', schoolId: 'B', sort: 'time', limit: 1 })
  assert.deepEqual(other.list, [])
  seat().expiresAt = Date.now() - 1
  const expired = await publicContent.main({ action: 'list', scope: 'homePin', schoolId: 'A', sort: 'time', limit: 1 })
  assert.deepEqual(expired.list, [])
})

test('首页置顶帖复用普通卡片并仅增加置顶标记', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
  const modal = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-more-modal/post-more-modal.wxml'), 'utf8')
  const home = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxml'), 'utf8')
  const card = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-item/post-item.wxml'), 'utf8')
  const menu = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-management.js'), 'utf8')
  assert.match(wxml, /host-can-pin="{{hostCanPin}}"[^>]*bind:hostpin="handleHostPinAction"/s)
  assert.match(modal, /hostPinMenuMode === 'cancel'[^>]*>取消置顶/)
  assert.match(menu, /status\.canCancel[\s\S]*?adminService\.cancelHostPin\(postId, schoolId\)/)
  assert.match(home, /<post-item\s+item="{{homePinPost}}"[\s\S]*?isPinned="{{true}}"[\s\S]*?bind:like="onPostLike"[\s\S]*?bind:imageload="onPostImageLoad"/)
  assert.match(card, /wx:if="{{isPinned}}" class="post-pin-badge">置顶/)
  assert.doesNotMatch(home, /home-pin-card/)
  assert.match(home, /全校热帖/)
  assert.match(home, /homePinPost\._id !== item0\._id/)
})

test('置顶帖独立卡片的图片和点赞仍走普通帖子交互', async () => {
  const originalWx = global.wx
  const originalGetApp = global.getApp
  const originalPage = global.Page
  const postService = require('../miniprogram/services/post-service')
  const originalToggleLike = postService.toggleLike
  let pageDefinition
  let likeCalls = 0
  global.wx = {
    cloud: { database: () => ({ command: {}, collection: () => ({}) }) },
    getLaunchOptionsSync: () => ({ scene: 1001 })
  }
  global.getApp = () => ({
    globalData: {},
    getCurrentSchoolId: () => 'A',
    userInfo: { userId: 'small', userinfo: { login: true, username: '同学', userphoto: '' } }
  })
  global.Page = definition => { pageDefinition = definition }
  postService.toggleLike = async () => { likeCalls += 1 }
  try {
    delete require.cache[require.resolve('../miniprogram/pages/index/index.js')]
    require('../miniprogram/pages/index/index.js')
    const patches = []
    const post = { _id: 'post-1', schoolId: 'A', _openid: 'author', love: false,
      ss_xx: { nr: '帖子正文', dianzannb: 2, tp2: [{ loaded: false }] } }
    const page = Object.assign({}, pageDefinition, {
      data: { homePinPost: post, ss_xx: [] },
      setData(patch) { patches.push(patch) }
    })
    page.onPostImageLoad({ detail: { index0: -1, index1: 0 } })
    assert.equal(patches[0]['homePinPost.ss_xx.tp2[0].loaded'], true)
    page.onPostLike({ detail: { item: post, index: -1 } })
    assert.equal(patches[1]['homePinPost.love'], true)
    assert.equal(patches[1]['homePinPost.ss_xx.dianzannb'], 3)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(likeCalls, 1)
  } finally {
    postService.toggleLike = originalToggleLike
    global.wx = originalWx
    global.getApp = originalGetApp
    global.Page = originalPage
  }
})
