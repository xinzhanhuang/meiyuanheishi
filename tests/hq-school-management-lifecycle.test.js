const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

/**
 * 构造轻量内存数据库 Mock，支持 adminAction、publishPost、fbpl、ordernotice 的标准调用
 */
function createMemoryStore(initial = {}) {
  const collections = {
    schools: {
      tjarts: {
        _id: 'tjarts',
        id: 'tjarts',
        schoolId: 'tjarts',
        name: '天津美术学院',
        shortName: '天美',
        status: 'active',
        city: '天津',
        description: '天美官方校园社区',
        communityQrCode: 'https://example.com/tjarts-qr.png',
        createdAt: 1000,
        updatedAt: 1000
      },
      paused_school: {
        _id: 'paused_school',
        id: 'paused_school',
        schoolId: 'paused_school',
        name: '暂停示范学院',
        shortName: '暂停校',
        status: 'paused',
        city: '广州',
        description: '已暂停运营',
        communityQrCode: '',
        createdAt: 2000,
        updatedAt: 2000
      },
      prep_school: {
        _id: 'prep_school',
        id: 'prep_school',
        schoolId: 'prep_school',
        name: '筹备工学院',
        shortName: '筹备校',
        status: 'preparing',
        city: '武汉',
        description: '',
        communityQrCode: '',
        createdAt: 3000,
        updatedAt: 3000
      },
      ...initial.schools
    },
    users: {
      'doc-hq': { _id: 'doc-hq', userId: 'user-hq', _openid: 'openid-hq', homeSchoolId: 'tjarts', phone: '13800000001', userinfo: { username: '总部超管', userphoto: '/avatar.png' } },
      'doc-bighost': { _id: 'doc-bighost', userId: 'user-bighost', _openid: 'openid-bighost', homeSchoolId: 'tjarts', phone: '13800000002', userinfo: { username: '校园大主持', userphoto: '/avatar.png' } },
      'doc-smallhost': { _id: 'doc-smallhost', userId: 'user-smallhost', _openid: 'openid-smallhost', homeSchoolId: 'tjarts', phone: '13800000003', userinfo: { username: '校园小主持', userphoto: '/avatar.png' } },
      'doc-user': { _id: 'doc-user', userId: 'user-normal', _openid: 'openid-user', homeSchoolId: 'tjarts', phone: '13800000004', userinfo: { username: '普通同学', userphoto: '/avatar.png' } },
      ...initial.users
    },
    admin_roles: {
      'role-hq': { _id: 'role-hq', userId: 'user-hq', subjectIdType: 'userId', role: 'hq_admin', schoolId: '*', active: true, schemaVersion: 2 },
      'role-bighost-tj': { _id: 'role-bighost-tj', userId: 'user-bighost', subjectIdType: 'userId', role: 'big_host', schoolId: 'tjarts', active: true, schemaVersion: 2 },
      'role-bighost-prep': { _id: 'role-bighost-prep', userId: 'user-bighost', subjectIdType: 'userId', role: 'big_host', schoolId: 'prep_school', active: true, schemaVersion: 2 },
      'role-smallhost-tj': { _id: 'role-smallhost-tj', userId: 'user-smallhost', subjectIdType: 'userId', role: 'small_host', schoolId: 'tjarts', active: true, schemaVersion: 2 },
      ...initial.admin_roles
    },
    admin_logs: {},
    ss: {
      'post-tj-order': {
        _id: 'post-tj-order',
        schoolId: 'tjarts',
        postType: 'order',
        status: 'published',
        moderationStatus: 'approved',
        ss_xx: { lzid: 'user-normal', orderdetail: { openlocationtitle: '校门口', takeorder: false } }
      },
      'post-paused-normal': {
        _id: 'post-paused-normal',
        schoolId: 'paused_school',
        postType: 'post',
        status: 'published',
        moderationStatus: 'approved',
        ss_xx: { lzid: 'user-normal', nr: '暂停学校历史内容', huifunr: [] }
      },
      'post-paused-order': {
        _id: 'post-paused-order',
        schoolId: 'paused_school',
        postType: 'order',
        status: 'published',
        moderationStatus: 'approved',
        ss_xx: { lzid: 'user-normal', orderdetail: { openlocationtitle: '暂停校区', takeorder: false } }
      },
      'post-prep-order': {
        _id: 'post-prep-order',
        schoolId: 'prep_school',
        postType: 'order',
        status: 'published',
        moderationStatus: 'approved',
        ss_xx: { lzid: 'user-normal', orderdetail: { openlocationtitle: '筹备校区', takeorder: false } }
      },
      ...initial.ss
    },
    system: {
      system01: { _id: 'system01', system: { glids: ['doc-hq'] } }
    },
    user_restrictions: {},
    tianmeizhoubian: {}
  }

  const command = {
    in: val => ({ operation: 'in', val }),
    nin: val => ({ operation: 'nin', val }),
    neq: val => ({ operation: 'neq', val }),
    eq: val => ({ operation: 'eq', val }),
    gt: val => ({ operation: 'gt', val }),
    gte: val => ({ operation: 'gte', val }),
    lt: val => ({ operation: 'lt', val }),
    lte: val => ({ operation: 'lte', val }),
    and: arr => ({ operation: 'and', arr }),
    or: arr => ({ operation: 'or', arr }),
    push: val => ({ operation: 'push', val }),
    pull: val => ({ operation: 'pull', val }),
    inc: val => ({ operation: 'inc', val })
  }

  function mockDocRef(colName, id) {
    return {
      async get() {
        const item = collections[colName] && collections[colName][id]
        if (!item) return { data: null }
        return { data: { ...item } }
      },
      async set({ data }) {
        collections[colName] = collections[colName] || {}
        collections[colName][id] = { ...data, _id: id }
        return { stats: { created: 1 } }
      },
      async update({ data }) {
        collections[colName] = collections[colName] || {}
        collections[colName][id] = collections[colName][id] || { _id: id }
        Object.assign(collections[colName][id], data)
        return { stats: { updated: 1 } }
      }
    }
  }

  function mockQuery(colName, query = {}) {
    let limitCount = 100
    let skipCount = 0
    const queryObj = {
      orderBy(field, dir) {
        return this
      },
      field(fields) {
        return this
      },
      skip(n) {
        skipCount = n || 0
        return this
      },
      limit(n) {
        limitCount = n || 100
        return this
      },
      async get() {
        const list = Object.values(collections[colName] || {})
        let filtered = list
        if (query && Object.keys(query).length > 0) {
          filtered = list.filter(item => {
            return Object.entries(query).every(([k, v]) => {
              if (v && v.operation === 'in') return Array.isArray(v.val) && v.val.includes(item[k])
              if (v && v.operation === 'nin') return Array.isArray(v.val) && !v.val.includes(item[k])
              if (v && v.operation === 'neq') return item[k] !== v.val
              if (v && v.operation === 'eq') return item[k] === v.val
              if (v && v.operation === 'gt') return item[k] > v.val
              return item[k] === v
            })
          })
        }
        return { data: filtered.slice(skipCount, skipCount + limitCount) }
      }
    }
    return queryObj
  }

  function mockColRef(colName) {
    return {
      doc(id) {
        return mockDocRef(colName, id)
      },
      where(query) {
        return mockQuery(colName, query)
      },
      orderBy(field, dir) {
        return mockQuery(colName, {}).orderBy(field, dir)
      },
      limit(n) {
        return mockQuery(colName, {}).limit(n)
      },
      async get() {
        return mockQuery(colName, {}).get()
      },
      async add({ data }) {
        const id = data._id || 'gen_' + Math.random().toString(36).slice(2, 9)
        collections[colName] = collections[colName] || {}
        collections[colName][id] = { ...data, _id: id }
        return { _id: id }
      }
    }
  }

  const db = {
    command,
    collection(name) {
      return mockColRef(name)
    },
    runTransaction: async (fn) => {
      const tx = {
        collection: (name) => mockColRef(name)
      }
      return await fn(tx)
    }
  }

  return { collections, db }
}

function loadCloudFunction(functionName, store, openid) {
  const original = Module._load
  const cloud = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => store.db,
    getWXContext: () => ({ OPENID: openid })
  }

  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return cloud
    if (request === './notification-signal') return { bumpForDocumentId: async () => {} }
    return original.call(this, request, parent, isMain)
  }

  const filename = require.resolve(`../cloudfunctions/${functionName}/index.js`)
  delete require.cache[filename]
  try {
    return require(filename)
  } finally {
    Module._load = original
  }
}

test('总部学校管理 1：非超管角色越权调用院校管理接口被明确拦截', async () => {
  const store = createMemoryStore()
  const adminNormal = loadCloudFunction('adminAction', store, 'openid-user')
  const adminSmallHost = loadCloudFunction('adminAction', store, 'openid-smallhost')
  const adminBigHost = loadCloudFunction('adminAction', store, 'openid-bighost')

  // 普通用户试图列出或创建学校
  const res1 = await adminNormal.main({ action: 'listSchoolsAdmin' })
  assert.equal(res1.success, false)
  assert.equal(res1.code, 'PERMISSION_DENIED')

  const res2 = await adminNormal.main({ action: 'createSchool', id: 'hack_school', name: '违规建校' })
  assert.equal(res2.success, false)
  assert.equal(res2.code, 'PERMISSION_DENIED')

  // 校园小主持试图创建学校
  const res3 = await adminSmallHost.main({ action: 'createSchool', id: 'small_hack', name: '小主持越权建校' })
  assert.equal(res3.success, false)
  assert.equal(res3.code, 'PERMISSION_DENIED')

  // 校园大主持试图修改学校状态
  const res4 = await adminBigHost.main({ action: 'setSchoolStatus', schoolId: 'tjarts', status: 'paused', reason: '大主持不能暂停学校' })
  assert.equal(res4.success, false)
  assert.equal(res4.code, 'PERMISSION_DENIED')
})

test('总部学校管理 2：超管创建学校成功，初始强制为 preparing，并记录审计日志', async () => {
  const store = createMemoryStore()
  const adminHq = loadCloudFunction('adminAction', store, 'openid-hq')

  // 1. 参数校验：非法 ID
  const invalidRes = await adminHq.main({ action: 'createSchool', id: 'bad ID!', name: '非法ID学校' })
  assert.equal(invalidRes.success, false)
  assert.equal(invalidRes.code, 'INVALID_ARGUMENT')

  // 2. 正常创建学校
  const createRes = await adminHq.main({
    action: 'createSchool',
    id: 'fudan',
    name: '复旦大学',
    shortName: '复旦',
    city: '上海',
    description: '日月光华，旦复旦兮',
    communityQrCode: 'https://example.com/fudan-qr.png',
    contact: 'fudan_admin@edu.cn'
  })

  assert.equal(createRes.success, true)
  assert.equal(createRes.data.schoolId, 'fudan')
  assert.equal(createRes.data.status, 'preparing')

  // 验证数据库落地与初始状态
  const createdDoc = store.collections.schools['fudan']
  assert.ok(createdDoc)
  assert.equal(createdDoc.name, '复旦大学')
  assert.equal(createdDoc.status, 'preparing') // 强制 preparing，不可绕过

  // 验证审计日志记录
  const logs = Object.values(store.collections.admin_logs)
  const logItem = logs.find(l => l.action === 'createSchool' && l.schoolId === 'fudan')
  assert.ok(logItem, '创建学校必须留存审计日志')
  assert.equal(logItem.actorId, 'user-hq')

  // 3. ID 冲突校验：不能重复创建
  const conflictRes = await adminHq.main({ action: 'createSchool', id: 'fudan', name: '再次创建复旦' })
  assert.equal(conflictRes.success, false)
  assert.equal(conflictRes.code, 'SCHOOL_EXISTS')
})

test('总部学校管理 3：全平台院校列表与开放准备 Checklist 准入检查计算', async () => {
  const store = createMemoryStore()
  const adminHq = loadCloudFunction('adminAction', store, 'openid-hq')

  const res = await adminHq.main({ action: 'listSchoolsAdmin' })
  assert.equal(res.success, true)
  const schools = res.data.schools
  assert.ok(Array.isArray(schools))

  // 天津美院：有大主持、有二维码、有简介 -> allReady 为 true
  const tj = schools.find(s => s.id === 'tjarts')
  assert.ok(tj)
  assert.equal(tj.checklist.hasBigHost, true)
  assert.equal(tj.checklist.hasQrCode, true)
  assert.equal(tj.checklist.hasDescription, true)
  assert.equal(tj.checklist.hasSections, true)
  assert.equal(tj.checklist.sectionsNote, '系统默认配置')
  assert.equal(tj.checklist.allReady, true)

  // 筹备工学院：有大主持，但无二维码和简介 -> allReady 为 false
  const prep = schools.find(s => s.id === 'prep_school')
  assert.ok(prep)
  assert.equal(prep.checklist.hasBigHost, true)
  assert.equal(prep.checklist.hasQrCode, false)
  assert.equal(prep.checklist.allReady, false)

  // 暂停示范校：无大主持、无二维码 -> allReady 为 false
  const paused = schools.find(s => s.id === 'paused_school')
  assert.ok(paused)
  assert.equal(paused.checklist.hasBigHost, false)
  assert.equal(paused.checklist.hasQrCode, false)
  assert.equal(paused.checklist.allReady, false)
})

test('总部学校管理 4：学校基础配置更新（ID 永久固定不可修改，记录前置快照审计）', async () => {
  const store = createMemoryStore()
  const adminHq = loadCloudFunction('adminAction', store, 'openid-hq')

  const updateRes = await adminHq.main({
    action: 'updateSchoolConfig',
    schoolId: 'prep_school',
    name: '筹备理工大学',
    shortName: '筹备理工',
    city: '武汉东湖高新',
    description: '全新升级的筹备理工',
    communityQrCode: 'https://example.com/prep-new-qr.png',
    contact: 'leader_wechat_001'
  })

  assert.equal(updateRes.success, true)

  // 验证字段已正确更新，ID 仍然固定为 prep_school
  const updatedDoc = store.collections.schools['prep_school']
  assert.equal(updatedDoc.id, 'prep_school')
  assert.equal(updatedDoc.name, '筹备理工大学')
  assert.equal(updatedDoc.city, '武汉东湖高新')
  assert.equal(updatedDoc.communityQrCode, 'https://example.com/prep-new-qr.png')

  // 验证审计日志记录快照
  const logs = Object.values(store.collections.admin_logs)
  const updateLog = logs.find(l => l.action === 'updateSchoolConfig' && l.schoolId === 'prep_school')
  assert.ok(updateLog)
  assert.equal(updateLog.before.name, '筹备工学院')
  assert.equal(updateLog.after.name, '筹备理工大学')
})

test('总部学校管理 5：学校状态流转控制（理由必填、状态范围校验与审计留痕）', async () => {
  const store = createMemoryStore()
  const adminHq = loadCloudFunction('adminAction', store, 'openid-hq')

  // 1. 未填写理由拒绝
  const noReasonRes = await adminHq.main({ action: 'setSchoolStatus', schoolId: 'prep_school', status: 'active', reason: '' })
  assert.equal(noReasonRes.success, false)
  assert.equal(noReasonRes.code, 'INVALID_ARGUMENT')

  // 2. 非法状态枚举拒绝（如 closed）
  const badStatusRes = await adminHq.main({ action: 'setSchoolStatus', schoolId: 'prep_school', status: 'closed', reason: '试图设为 closed' })
  assert.equal(badStatusRes.success, false)
  assert.equal(badStatusRes.code, 'INVALID_ARGUMENT')

  // 3. 正常开放校区
  const openRes = await adminHq.main({
    action: 'setSchoolStatus',
    schoolId: 'prep_school',
    status: 'active',
    reason: '筹备团队到位且审核达标，批准开通'
  })
  assert.equal(openRes.success, true)
  assert.equal(openRes.data.previousStatus, 'preparing')
  assert.equal(openRes.data.status, 'active')
  assert.equal(store.collections.schools['prep_school'].status, 'active')

  // 4. 再次设为同状态幂等返回 unchanged
  const unchangedRes = await adminHq.main({
    action: 'setSchoolStatus',
    schoolId: 'prep_school',
    status: 'active',
    reason: '重复开放'
  })
  assert.equal(unchangedRes.success, true)
  assert.equal(unchangedRes.data.unchanged, true)

  // 5. 将校区暂停运营
  const pauseRes = await adminHq.main({
    action: 'setSchoolStatus',
    schoolId: 'prep_school',
    status: 'paused',
    reason: '寒假阶段暂停内容发布'
  })
  assert.equal(pauseRes.success, true)
  assert.equal(pauseRes.data.status, 'paused')
  assert.equal(store.collections.schools['prep_school'].status, 'paused')
})

test('学校状态硬拦截 1：paused 状态下服务端禁止发帖、派单、评论与接单', async () => {
  const store = createMemoryStore()
  const publishEndpoint = loadCloudFunction('publishPost', store, 'openid-user')
  const commentEndpoint = loadCloudFunction('fbpl', store, 'openid-user')
  const orderEndpoint = loadCloudFunction('ordernotice', store, 'openid-user')

  // 1. 发帖与派单拦截 (publishPost)
  const postRes = await publishEndpoint.main({
    schoolId: 'paused_school',
    postType: 'post',
    ss_xx: { nr: '在暂停学校发帖测试' }
  })
  assert.equal(postRes.code, 'SCHOOL_PAUSED')

  const orderRes = await publishEndpoint.main({
    schoolId: 'paused_school',
    postType: 'order',
    ss_xx: { orderdetail: { openlocationtitle: '南门' } }
  })
  assert.equal(orderRes.code, 'SCHOOL_PAUSED')

  // 2. 评论与回复拦截 (fbpl)
  const commentRes = await commentEndpoint.main({
    postId: 'post-paused-normal',
    content: '尝试在暂停学校评论',
    schoolId: 'paused_school',
    pinglunnr: { wbnr: '尝试在暂停学校评论', ssid: 'post-paused-normal' },
    pd: []
  })
  assert.equal(commentRes.success, false)
  assert.equal(commentRes.errCode, 'SCHOOL_NOT_ACTIVE')

  // 3. 接单拦截 (ordernotice)
  const acceptOrderRes = await orderEndpoint.main({
    orderid: 'post-paused-order',
    ku: 'ss',
    schoolId: 'paused_school'
  })
  assert.equal(acceptOrderRes.success, false)
  assert.equal(acceptOrderRes.errCode, 'SCHOOL_NOT_ACTIVE')
})

test('学校状态硬拦截 2：preparing 状态下普通用户禁止发帖和派单，授权运营人员可发种子帖', async () => {
  const store = createMemoryStore()
  const publishUser = loadCloudFunction('publishPost', store, 'openid-user')
  const publishBigHost = loadCloudFunction('publishPost', store, 'openid-bighost')
  const commentEndpoint = loadCloudFunction('fbpl', store, 'openid-user')
  const orderEndpoint = loadCloudFunction('ordernotice', store, 'openid-user')

  // 1. 普通用户发帖拦截 SCHOOL_PREPARING
  const normalPostRes = await publishUser.main({
    schoolId: 'prep_school',
    postType: 'post',
    ss_xx: { nr: '普通用户发帖' }
  })
  assert.equal(normalPostRes.code, 'SCHOOL_PREPARING')

  // 2. 普通用户派单拦截 ORDER_FORBIDDEN_IN_PREPARING
  const orderRes = await publishUser.main({
    schoolId: 'prep_school',
    postType: 'order',
    ss_xx: { orderdetail: { openlocationtitle: '筹备校区大门' } }
  })
  assert.equal(orderRes.code, 'ORDER_FORBIDDEN_IN_PREPARING')

  // 3. 授权运营人员（本校大主持）可发布种子派单与种子普通帖
  const hostSeedOrderRes = await publishBigHost.main({
    schoolId: 'prep_school',
    postType: 'order',
    ss_xx: { orderdetail: { openlocationtitle: '筹备校区大门' } }
  })
  assert.equal(hostSeedOrderRes.code, 'OK')
  assert.equal(hostSeedOrderRes.success, true)

  const hostSeedPostRes = await publishBigHost.main({
    schoolId: 'prep_school',
    postType: 'post',
    ss_xx: { nr: '【官方】欢迎来到筹备中的新校园社区！' }
  })
  assert.equal(hostSeedPostRes.code, 'OK')
  assert.equal(hostSeedPostRes.success, true)

  // 4. 评论与接单在 preparing 状态下同样拦截
  const commentRes = await commentEndpoint.main({
    postId: 'post-prep-order',
    content: '筹备期评论',
    schoolId: 'prep_school',
    pinglunnr: { wbnr: '筹备期评论', ssid: 'post-prep-order' },
    pd: []
  })
  assert.equal(commentRes.errCode, 'SCHOOL_NOT_ACTIVE')

  const acceptOrderRes = await orderEndpoint.main({
    orderid: 'post-prep-order',
    ku: 'ss',
    schoolId: 'prep_school'
  })
  assert.equal(acceptOrderRes.errCode, 'SCHOOL_NOT_ACTIVE')
})

test('筹备学校主学校绑定规则：允许新用户首次绑定筹备学校，已有主校禁止换校，暂停学校禁止绑定', async () => {
  const schoolsConfig = require('../miniprogram/config/schools')
  const schoolContext = require('../miniprogram/services/school-context-service')
  const schoolSelector = require('../miniprogram/services/school-selector-service')

  schoolsConfig.setSchoolCatalog([
    { id: 'tjarts', name: '天津美术学院', shortName: '天美', status: 'active' },
    { id: 'prep_school', name: '筹备工学院', shortName: '筹备校', status: 'preparing' },
    { id: 'paused_school', name: '暂停示范学院', shortName: '暂停校', status: 'paused' }
  ])

  let boundId = ''
  const newApp = {
    schools: schoolsConfig.getSchools(),
    schoolConfigReady: true,
    homeSchoolId: '',
    mainSchoolId: '',
    currentSchoolId: 'tjarts',
    setMainSchoolId(id) {
      boundId = id
      this.homeSchoolId = id
      return Promise.resolve(id)
    }
  }

  // 1. 新用户绑定 preparing 学校成功
  const res = await schoolSelector.selectMainSchool(newApp, 'prep_school')
  assert.equal(res, 'prep_school')
  assert.equal(boundId, 'prep_school')
  assert.equal(newApp.homeSchoolId, 'prep_school')
  // 核心原则：设为主学校绝不破坏当前浏览校区
  assert.equal(newApp.currentSchoolId, 'tjarts')

  // 2. 暂停学校禁止绑定为主校
  const unboundApp = {
    schools: schoolsConfig.getSchools(),
    schoolConfigReady: true,
    homeSchoolId: '',
    setMainSchoolId: () => Promise.resolve()
  }
  assert.throws(() => {
    schoolSelector.selectMainSchool(unboundApp, 'paused_school')
  }, /该学校已暂停运营，暂不支持绑定为主学校/)

  // 3. 云端接口 setMainSchool 对已有主校用户的换校拦截
  const store = createMemoryStore({
    users: {
      'doc-bound': { _id: 'doc-bound', userId: 'user-bound', _openid: 'openid-bound', homeSchoolId: 'tjarts', schoolId: 'tjarts' }
    }
  })
  const loginEndpoint = loadCloudFunction('login', store, 'openid-bound')
  const changeRes = await loginEndpoint.main({
    action: 'setMainSchool',
    schoolId: 'prep_school'
  })
  assert.equal(changeRes.success, false)
  assert.equal(changeRes.errCode, 'SCHOOL_CHANGE_REQUIRES_REVIEW')
})

test('暂停学校只读闭环：选择器显示 paused 学校，支持切换浏览并由 getPublicContent 正常拉取历史列表与详情', async () => {
  const schoolsConfig = require('../miniprogram/config/schools')
  const schoolContext = require('../miniprogram/services/school-context-service')
  const schoolSelector = require('../miniprogram/services/school-selector-service')
  const { errorMessage } = require('../miniprogram/utils/cloud-call')

  schoolsConfig.setSchoolCatalog([
    { id: 'tjarts', name: '天津美术学院', shortName: '天美', status: 'active' },
    { id: 'prep_school', name: '筹备工学院', shortName: '筹备校', status: 'preparing' },
    { id: 'paused_school', name: '暂停示范学院', shortName: '暂停校', status: 'paused', city: '广州' }
  ])

  const app = {
    schools: schoolsConfig.getSchools(),
    schoolConfigReady: true,
    currentSchoolId: 'tjarts',
    homeSchoolId: 'tjarts'
  }

  // 1. 学校选择器能够正常检索并包含 paused 学校
  const activeList = schoolSelector.getActiveSchools(app)
  const pausedItem = activeList.find(s => s.id === 'paused_school')
  assert.ok(pausedItem, '学校选择器必须展示 paused 学校')
  assert.equal(pausedItem.status, 'paused')

  // 2. 能够切换浏览 paused 学校并成功保留上下文
  schoolSelector.selectBrowseSchool(app, 'paused_school')
  const curSchool = schoolContext.get(app)
  assert.equal(curSchool.id, 'paused_school')
  assert.equal(curSchool.status, 'paused')

  // 3. getPublicContent 云函数允许读取 paused 学校的历史公开列表与帖子详情
  const store = createMemoryStore()
  const publicContentEndpoint = loadCloudFunction('getPublicContent', store, 'openid-user')

  // 3a. 历史列表读取
  const listRes = await publicContentEndpoint.main({
    action: 'list',
    scope: 'home',
    contentType: 'all',
    schoolId: 'paused_school',
    sort: 'time'
  })
  assert.equal(listRes.success, true)
  assert.ok(Array.isArray(listRes.list))

  // 3b. 帖子详情读取
  const detailRes = await publicContentEndpoint.main({
    action: 'detail',
    collection: 'ss',
    contentId: 'post-paused-normal',
    schoolId: 'paused_school'
  })
  assert.equal(detailRes.success, true)
  assert.ok(detailRes.post)
  assert.equal(detailRes.post._id, 'post-paused-normal')

  // 4. 错误文案映射检验
  assert.equal(errorMessage({ result: { errCode: 'SCHOOL_PAUSED' } }), '该校区已暂停运营，暂无法发布新内容')
  assert.equal(errorMessage({ result: { errCode: 'SCHOOL_PREPARING' } }), '该校区正在筹备中，暂未开放公开讨论')
  assert.equal(errorMessage({ result: { errCode: 'ORDER_FORBIDDEN_IN_PREPARING' } }), '筹备中学校暂未开放派单')
  assert.equal(errorMessage({ result: { errCode: 'SCHOOL_NOT_ACTIVE' } }), '该校区尚未开放或已暂停运营')
})
