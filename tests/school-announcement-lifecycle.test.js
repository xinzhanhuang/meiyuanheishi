const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

// 模拟用户与角色
const users = [
  { _id: 'hq-doc', userId: 'hq-user', _openid: 'hq-openid' },
  { _id: 'big-host-a-doc', userId: 'big-host-a', _openid: 'big-host-a-openid' },
  { _id: 'big-host-b-doc', userId: 'big-host-b', _openid: 'big-host-b-openid' },
  { _id: 'small-host-a-doc', userId: 'small-host-a', _openid: 'small-host-a-openid' },
  { _id: 'ordinary-doc', userId: 'ordinary-user', _openid: 'ordinary-openid' }
]

const adminRoles = [
  { _id: 'role-hq', userId: 'hq-user', role: 'hq_admin', schoolId: '*', subjectIdType: 'userId', schemaVersion: 2, active: true },
  { _id: 'role-bha', userId: 'big-host-a', role: 'big_host', schoolId: 'school_a', subjectIdType: 'userId', schemaVersion: 2, active: true },
  { _id: 'role-bhb', userId: 'big-host-b', role: 'big_host', schoolId: 'school_b', subjectIdType: 'userId', schemaVersion: 2, active: true },
  { _id: 'role-sha', userId: 'small-host-a', role: 'small_host', schoolId: 'school_a', subjectIdType: 'userId', schemaVersion: 2, active: true }
]

const schools = [
  { _id: 'school_a', id: 'school_a', schoolId: 'school_a', name: '甲校', status: 'active' },
  { _id: 'school_b', id: 'school_b', schoolId: 'school_b', name: '乙校', status: 'preparing' },
  { _id: 'school_paused', id: 'school_paused', schoolId: 'school_paused', name: '丙校', status: 'paused' }
]

let announcements = []
let adminLogs = []
let currentOpenid = 'hq-openid'

function makeChain(data = []) {
  let list = Array.isArray(data) ? data.slice() : []
  let offset = 0
  let limit = 100
  const chain = {
    where: () => chain,
    orderBy: () => chain,
    skip: s => { offset = Math.max(0, s || 0); return chain },
    limit: l => { limit = Math.max(0, l || 100); return chain },
    field: () => chain,
    count: async () => ({ total: list.length }),
    get: async () => ({ data: list.slice(offset, offset + limit) })
  }
  return chain
}

const mockDb = {
  command: {
    in: val => ({ in: val }),
    gte: val => ({ gte: val }),
    and: val => ({ and: val }),
    or: val => ({ or: val })
  },
  collection(name) {
    if (name === 'users') {
      return {
        where: query => {
          const filtered = users.filter(u => {
            if (query._openid && u._openid !== query._openid) return false
            if (query.userId && u.userId !== query.userId) return false
            return true
          })
          return makeChain(filtered)
        }
      }
    }

    if (name === 'schools') {
      return {
        doc: id => ({
          get: async () => {
            const row = schools.find(s => s._id === id || s.id === id)
            if (!row) throw new Error('not found')
            return { data: row }
          }
        }),
        where: () => makeChain(schools)
      }
    }

    if (name === 'admin_roles') {
      return {
        where: query => {
          const filtered = adminRoles.filter(r => {
            if (query.userId && r.userId !== query.userId) return false
            if (query.active !== undefined && r.active !== query.active) return false
            if (query.role && r.role !== query.role) return false
            return true
          })
          return makeChain(filtered)
        }
      }
    }

    if (name === 'announcements') {
      return {
        doc: id => ({
          get: async () => {
            const row = announcements.find(a => (a._id === id || a.id === id))
            if (!row) throw new Error('not found')
            return { data: { ...row } }
          },
          set: async ({ data }) => {
            const idx = announcements.findIndex(a => (a._id === id || a.id === id))
            if (idx >= 0) announcements[idx] = { _id: id, ...data }
            else announcements.push({ _id: id, ...data })
          },
          update: async ({ data }) => {
            const row = announcements.find(a => (a._id === id || a.id === id))
            if (!row) throw new Error('not found')
            Object.assign(row, data)
          }
        }),
        where: query => {
          const filtered = announcements.filter(a => {
            if (query.schoolId && a.schoolId !== query.schoolId) return false
            if (query.status && a.status !== query.status) return false
            return true
          })
          return makeChain(filtered)
        }
      }
    }

    if (name === 'admin_logs') {
      return {
        add: async ({ data }) => {
          adminLogs.push(data)
          return { _id: `log_${Date.now()}` }
        },
        where: () => makeChain(adminLogs)
      }
    }

    if (name === 'system') {
      return {
        doc: () => ({
          get: async () => ({ data: { system: { glids: ['hq-openid'] } } })
        })
      }
    }

    return {
      where: () => makeChain([]),
      doc: () => ({ get: async () => ({ data: null }), update: async () => {} })
    }
  },
  runTransaction: async fn => {
    return await fn(mockDb)
  }
}


const mockCloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  database: () => mockDb,
  getWXContext: () => ({ OPENID: currentOpenid })
}

global.wx = global.wx || {
  cloud: { database: () => mockDb }
}

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return mockCloud
  if (request === './home-service' && parent && parent.filename.endsWith('school-home-service.js')) {
    return { getBannerConfig: async () => null }
  }
  return originalLoad.call(this, request, parent, isMain)
}

let adminAction
let schoolHomeService
try {
  adminAction = require('../cloudfunctions/adminAction/index.js')
  schoolHomeService = require('../miniprogram/services/school-home-service')
} finally {
  Module._load = originalLoad
}

test('校园公告生命周期: 发布 -> 编辑 -> 软下线 -> 重新上线与审计日志', async () => {
  announcements = []
  adminLogs = []

  // 1. 大主持在甲校发布公告
  currentOpenid = 'big-host-a-openid'
  const createRes = await adminAction.main({
    action: 'createSchoolAnnouncement',
    schoolId: 'school_a',
    title: '甲校期末图书馆开放时间调整',
    content: '自下周一起，图书馆开放时间调整为 8:00 至 23:00。'
  })
  assert.equal(createRes.success, true)
  assert.equal(createRes.code, 'OK')
  const annId = createRes.data.announcementId
  assert.ok(annId)

  // 校验记录
  const ann = announcements.find(a => a._id === annId)
  assert.ok(ann)
  assert.equal(ann.status, 'active')
  assert.equal(ann.publisherRole, 'big_host')
  assert.equal(ann.publisherUserId, 'big-host-a')

  // 校验审计日志
  const createLog = adminLogs.find(l => l.action === 'createAnnouncement' && l.target.announcementId === annId)
  assert.ok(createLog)
  assert.equal(createLog.schoolId, 'school_a')

  // 2. 编辑公告
  const updateRes = await adminAction.main({
    action: 'updateSchoolAnnouncement',
    announcementId: annId,
    title: '【重要】甲校期末图书馆开放时间调整',
    content: '自下周一起，图书馆开放时间调整为 7:30 至 23:30。'
  })
  assert.equal(updateRes.success, true)
  assert.equal(ann.title, '【重要】甲校期末图书馆开放时间调整')
  assert.equal(ann.content, '自下周一起，图书馆开放时间调整为 7:30 至 23:30。')
  assert.ok(ann.updatedAt)

  // 校验编辑日志
  const updateLog = adminLogs.find(l => l.action === 'updateAnnouncement' && l.target.announcementId === annId)
  assert.ok(updateLog)

  // 3. 软下线公告 (保留记录，不物理删除)
  const offlineRes = await adminAction.main({
    action: 'setSchoolAnnouncementStatus',
    announcementId: annId,
    status: 'offline',
    reason: '期末结束，恢复常规时间'
  })
  assert.equal(offlineRes.success, true)
  assert.equal(ann.status, 'offline')
  assert.equal(ann.offlineReason, '期末结束，恢复常规时间')
  assert.ok(ann.offlineAt)
  assert.equal(announcements.length, 1, '下线公告必须物理保留，不能删除')

  // 4. 重新上线公告
  const reopenRes = await adminAction.main({
    action: 'setSchoolAnnouncementStatus',
    announcementId: annId,
    status: 'active',
    reason: '暑期延长开放需要重新生效'
  })
  assert.equal(reopenRes.success, true)
  assert.equal(ann.status, 'active')
  assert.equal(ann.reopenReason, '暑期延长开放需要重新生效')
  assert.ok(ann.reopenedAt)
})

test('权限隔离: 总部跨校全权，大主持跨校越权拦截，小主持与普通用户越权拦截', async () => {
  announcements = []

  // 1. 总部超管在任意校发布公告
  currentOpenid = 'hq-openid'
  const hqResA = await adminAction.main({
    action: 'createSchoolAnnouncement',
    schoolId: 'school_a',
    title: '总部致甲校全体同学的一封信',
    content: '新学期快乐！'
  })
  assert.equal(hqResA.success, true)

  const hqResB = await adminAction.main({
    action: 'createSchoolAnnouncement',
    schoolId: 'school_b',
    title: '总部致乙校筹备组公告',
    content: '筹备工作有序推进中。'
  })
  assert.equal(hqResB.success, true)
  const annBId = hqResB.data.announcementId

  // 2. 甲校大主持尝试跨校管理乙校公告 -> 拦截
  currentOpenid = 'big-host-a-openid'
  const crossCreate = await adminAction.main({
    action: 'createSchoolAnnouncement',
    schoolId: 'school_b',
    title: '甲校大主持跨校越权发布',
    content: '非法内容'
  })
  assert.equal(crossCreate.success, false)
  assert.equal(crossCreate.code, 'SCHOOL_SCOPE_DENIED')

  const crossEdit = await adminAction.main({
    action: 'updateSchoolAnnouncement',
    announcementId: annBId,
    title: '试图篡改乙校公告'
  })
  assert.equal(crossEdit.success, false)
  assert.equal(crossEdit.code, 'SCHOOL_SCOPE_DENIED')

  const crossOffline = await adminAction.main({
    action: 'setSchoolAnnouncementStatus',
    announcementId: annBId,
    status: 'offline',
    reason: '试图下线乙校公告'
  })
  assert.equal(crossOffline.success, false)
  assert.equal(crossOffline.code, 'SCHOOL_SCOPE_DENIED')

  // 3. 小主持越权拦截
  currentOpenid = 'small-host-a-openid'
  const smallHostCreate = await adminAction.main({
    action: 'createSchoolAnnouncement',
    schoolId: 'school_a',
    title: '小主持尝试发布公告',
    content: '应当被拦截'
  })
  assert.equal(smallHostCreate.success, false)
  assert.equal(smallHostCreate.code, 'PERMISSION_DENIED')

  // 4. 普通用户越权拦截
  currentOpenid = 'ordinary-openid'
  const userCreate = await adminAction.main({
    action: 'createSchoolAnnouncement',
    schoolId: 'school_a',
    title: '普通同学尝试发布公告',
    content: '应当被拦截'
  })
  assert.equal(userCreate.success, false)
  assert.equal(userCreate.code, 'PERMISSION_DENIED')
})

test('安全防御: 基于公告真实归属校校验权限，伪造 schoolId 无法越权', async () => {
  announcements = [
    {
      _id: 'ann_b_real',
      id: 'ann_b_real',
      schoolId: 'school_b', // 真实归属乙校
      title: '乙校真实公告',
      content: '乙校内容',
      status: 'active',
      createdAt: Date.now()
    }
  ]

  // 甲校大主持在请求中伪造 schoolId: 'school_a'，试图编辑属于乙校的 ann_b_real
  currentOpenid = 'big-host-a-openid'
  const spoofedEdit = await adminAction.main({
    action: 'updateSchoolAnnouncement',
    announcementId: 'ann_b_real',
    schoolId: 'school_a', // 客户端伪造参数
    title: '伪造成功？'
  })
  assert.equal(spoofedEdit.success, false)
  assert.equal(spoofedEdit.code, 'SCHOOL_SCOPE_DENIED', '必须根据文档真实 schoolId 校验权限并拦截')

  const spoofedOffline = await adminAction.main({
    action: 'setSchoolAnnouncementStatus',
    announcementId: 'ann_b_real',
    schoolId: 'school_a', // 客户端伪造参数
    status: 'offline',
    reason: '伪造下线'
  })
  assert.equal(spoofedOffline.success, false)
  assert.equal(spoofedOffline.code, 'SCHOOL_SCOPE_DENIED')
})

test('查询限制与分页: 公开查询单次限 20 条，管理列表支持 skip/limit 分页', async () => {
  announcements = []
  const now = Date.now()
  for (let i = 1; i <= 25; i++) {
    announcements.push({
      _id: `ann_${i}`,
      id: `ann_${i}`,
      schoolId: 'school_a',
      title: `测试公告 #${i}`,
      content: `正文内容 #${i}`,
      status: i <= 22 ? 'active' : 'offline',
      createdAt: now + i * 1000
    })
  }

  // 1. 公开查询：只返回 active，最多 20 条
  const publicRes = await adminAction.main({
    action: 'listPublicAnnouncements',
    schoolId: 'school_a'
  })
  assert.equal(publicRes.success, true)
  assert.equal(publicRes.data.announcements.length, 20, '公开查询单次上限 20 条')
  assert.equal(publicRes.data.enabledV2, true)
  assert.ok(publicRes.data.announcements.every(a => a.status === 'active'))

  // 2. 管理分页查询
  currentOpenid = 'big-host-a-openid'
  const page1 = await adminAction.main({
    action: 'listSchoolAnnouncementsAdmin',
    schoolId: 'school_a',
    skip: 0,
    limit: 10
  })
  assert.equal(page1.success, true)
  assert.equal(page1.data.announcements.length, 10)
  assert.equal(page1.data.total, 25)
  assert.equal(page1.data.hasMore, true)

  const page3 = await adminAction.main({
    action: 'listSchoolAnnouncementsAdmin',
    schoolId: 'school_a',
    skip: 20,
    limit: 10
  })
  assert.equal(page3.success, true)
  assert.equal(page3.data.announcements.length, 5)
  assert.equal(page3.data.hasMore, false)
})

test('历史公告兼容与防回退: 未启用显示旧公告，已启用仅显示新公告，全部下线显示空绝不重新冒出旧公告', async () => {
  const catalog = {
    school_a: { id: 'school_a', name: '甲校', status: 'active' },
    school_b: { id: 'school_b', name: '乙校', status: 'active' }
  }

  const appA = {
    getCurrentSchoolId: () => 'school_a',
    getSchools: () => catalog
  }

  // 场景 A: 尚未启用新公告系统（announcements 无记录）
  announcements = []
  const publicEmptyRes = await adminAction.main({
    action: 'listPublicAnnouncements',
    schoolId: 'school_a'
  })
  assert.equal(publicEmptyRes.data.enabledV2, false)

  // 场景 B: 启用了新公告系统，有 1 条生效公告
  announcements = [
    {
      _id: 'new_1',
      id: 'new_1',
      schoolId: 'school_a',
      title: '新版独立公告',
      content: '详细内容',
      status: 'active',
      createdAt: Date.now()
    }
  ]
  const publicActiveRes = await adminAction.main({
    action: 'listPublicAnnouncements',
    schoolId: 'school_a'
  })
  assert.equal(publicActiveRes.data.enabledV2, true)
  assert.equal(publicActiveRes.data.announcements.length, 1)
  assert.equal(publicActiveRes.data.announcements[0].title, '新版独立公告')

  // 场景 C: 启用了新公告系统，但所有公告均已下线
  announcements[0].status = 'offline'
  const publicOfflineRes = await adminAction.main({
    action: 'listPublicAnnouncements',
    schoolId: 'school_a'
  })
  assert.equal(publicOfflineRes.data.enabledV2, true, '即使全下线，enabledV2 仍为 true')
  assert.equal(publicOfflineRes.data.announcements.length, 0, 'active 数量为 0，展示暂无公告，严禁回退旧公告')
})

test('校区状态支持: preparing 学校可发布筹备公告，paused 学校可只读浏览历史公告', async () => {
  announcements = []

  // 1. preparing 学校允许发布公告
  currentOpenid = 'hq-openid'
  const prepRes = await adminAction.main({
    action: 'createSchoolAnnouncement',
    schoolId: 'school_b', // 乙校为 preparing
    title: '乙校筹备组招新启动',
    content: '欢迎各位同学加入！'
  })
  assert.equal(prepRes.success, true)

  const prepPub = await adminAction.main({
    action: 'listPublicAnnouncements',
    schoolId: 'school_b'
  })
  assert.equal(prepPub.success, true)
  assert.equal(prepPub.data.announcements.length, 1)
  assert.equal(prepPub.data.announcements[0].title, '乙校筹备组招新启动')

  // 2. paused 学校允许发布与浏览公告
  const pausedRes = await adminAction.main({
    action: 'createSchoolAnnouncement',
    schoolId: 'school_paused', // 丙校为 paused
    title: '丙校社区暂停运营通告',
    content: '社区将于近期调整升级。'
  })
  assert.equal(pausedRes.success, true)

  const pausedPub = await adminAction.main({
    action: 'listPublicAnnouncements',
    schoolId: 'school_paused'
  })
  assert.equal(pausedPub.success, true)
  assert.equal(pausedPub.data.announcements.length, 1)
  assert.equal(pausedPub.data.announcements[0].title, '丙校社区暂停运营通告')
})
