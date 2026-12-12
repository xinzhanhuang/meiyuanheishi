const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

test('publishPost: 筹备中学校（preparing）大主持与超管发布派单及普通帖权限验证', async () => {
  let currentOpenid = 'openid_bighost'

  const mockSchools = {
    'school_prep': { _id: 'school_prep', schoolId: 'school_prep', status: 'preparing' },
    'school_paused': { _id: 'school_paused', schoolId: 'school_paused', status: 'paused' },
    'school_active': { _id: 'school_active', schoolId: 'school_active', status: 'active' }
  }

  const mockUsers = {
    'openid_bighost': {
      _id: 'doc_bighost',
      userId: 'user_bighost',
      _openid: 'openid_bighost',
      homeSchoolId: 'school_prep',
      phone: '13800000001',
      userinfo: { username: '本校大主持', userphoto: '/avatar.png' }
    },
    'openid_hq': {
      _id: 'doc_hq',
      userId: 'user_hq',
      _openid: 'openid_hq',
      homeSchoolId: 'school_active',
      phone: '13800000002',
      userinfo: { username: '总部管理员', userphoto: '/avatar.png' }
    },
    'openid_legacy_hq': {
      _id: 'doc_legacy_hq',
      userId: 'user_legacy_hq',
      _openid: 'openid_legacy_hq',
      homeSchoolId: 'school_active',
      phone: '13800000003',
      userinfo: { username: '旧系统超管', userphoto: '/avatar.png' }
    },
    'openid_smallhost': {
      _id: 'doc_smallhost',
      userId: 'user_smallhost',
      _openid: 'openid_smallhost',
      homeSchoolId: 'school_prep',
      phone: '13800000004',
      userinfo: { username: '本校小主持', userphoto: '/avatar.png' }
    },
    'openid_student': {
      _id: 'doc_student',
      userId: 'user_student',
      _openid: 'openid_student',
      homeSchoolId: 'school_prep',
      phone: '13800000005',
      userinfo: { username: '普通学生', userphoto: '/avatar.png' }
    },
    'openid_other_bighost': {
      _id: 'doc_other_bighost',
      userId: 'user_other_bighost',
      _openid: 'openid_other_bighost',
      homeSchoolId: 'school_active',
      phone: '13800000006',
      userinfo: { username: '外校大主持', userphoto: '/avatar.png' }
    }
  }

  const mockAdminRoles = [
    {
      _id: 'role_bighost',
      userId: 'user_bighost',
      subjectIdType: 'userId',
      schoolId: 'school_prep',
      role: 'big_host',
      active: true,
      schemaVersion: 2
    },
    {
      _id: 'role_hq',
      userId: 'user_hq',
      subjectIdType: 'userId',
      schoolId: '*',
      role: 'hq_admin',
      active: true,
      schemaVersion: 2
    },
    {
      _id: 'role_smallhost',
      userId: 'user_smallhost',
      subjectIdType: 'userId',
      schoolId: 'school_prep',
      role: 'small_host',
      active: true,
      schemaVersion: 2
    },
    {
      _id: 'role_other_bighost',
      userId: 'user_other_bighost',
      subjectIdType: 'userId',
      schoolId: 'school_active',
      role: 'big_host',
      active: true,
      schemaVersion: 2
    }
  ]

  const insertedPosts = []

  const mockDb = {
    command: {
      in: arr => arr,
      push: obj => obj
    },
    collection(name) {
      if (name === 'system') {
        return {
          doc(id) {
            return {
              get: async () => ({
                data: {
                  system: {
                    glids: ['doc_legacy_hq']
                  }
                }
              })
            }
          }
        }
      }
      if (name === 'schools') {
        return {
          doc(id) {
            return {
              get: async () => {
                const s = mockSchools[id]
                if (!s) throw new Error('NOT_FOUND')
                return { data: s }
              }
            }
          },
          where({ id }) {
            return {
              limit() { return this },
              get: async () => ({ data: mockSchools[id] ? [mockSchools[id]] : [] })
            }
          }
        }
      }
      if (name === 'users') {
        return {
          where({ _openid }) {
            return {
              limit() { return this },
              get: async () => {
                const u = mockUsers[_openid]
                return { data: u ? [u] : [] }
              }
            }
          },
          doc(id) {
            return {
              update: async () => {}
            }
          }
        }
      }
      if (name === 'admin_roles') {
        return {
          where({ userId, active }) {
            let offset = 0
            return {
              orderBy() { return this },
              skip(value) { offset = value; return this },
              limit(value) { this.pageSize = value; return this },
              get: async () => ({
                data: mockAdminRoles.filter(r => r.userId === userId && (!active || r.active === true)).slice(offset, offset + 100)
              })
            }
          }
        }
      }
      if (name === 'user_restrictions') {
        return {
          where() {
            return {
              limit() { return this },
              get: async () => ({ data: [] })
            }
          }
        }
      }
      if (name === 'host_referral_events') {
        return {
          doc() {
            return {
              get: async () => null,
              update: async () => {}
            }
          }
        }
      }
      if (name === 'ss') {
        return {
          where() {
            return {
              limit() { return this },
              get: async () => ({ data: [] })
            }
          },
          add: async ({ data }) => {
            const _id = `ss_${Date.now()}_${Math.random()}`
            insertedPosts.push({ _id, ...data })
            return { _id }
          }
        }
      }
      if (name === 'VoteOption') {
        return {
          add: async () => {}
        }
      }
      return {
        doc: () => ({ get: async () => ({ data: null }), update: async () => {} }),
        where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }),
        add: async () => ({ _id: 'mock_id' })
      }
    },
    runTransaction: async (handler) => {
      const transaction = {
        collection: (name) => mockDb.collection(name)
      }
      return await handler(transaction)
    }
  }

  const cloud = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => mockDb,
    getWXContext: () => ({ OPENID: currentOpenid })
  }

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return cloud
    return originalLoad.call(this, request, parent, isMain)
  }

  let publishPost
  const publishPath = path.resolve(__dirname, '../cloudfunctions/publishPost/index.js')
  try {
    delete require.cache[publishPath]
    publishPost = require(publishPath)
  } finally {
    Module._load = originalLoad
  }

  // Helper function to build post and order events
  const makeOrderPayload = (schoolId) => ({
    schoolId,
    ss_xx: {
      nr: '筹备校区种子派单：求带一杯奶茶',
      orderdetail: {
        openlocationtitle: '一教大厅',
        ordertitle: '求带奶茶',
        orderphone: '13800000000',
        orderprice: '5'
      }
    }
  })

  const makePostPayload = (schoolId) => ({
    schoolId,
    ss_xx: {
      nr: '筹备校区种子帖子：欢迎各位新同学'
    }
  })

  // 1. 本校大主持在 preparing 学校发布派单 -> 允许成功
  currentOpenid = 'openid_bighost'
  const resBigHostOrder = await publishPost.main(makeOrderPayload('school_prep'))
  assert.equal(resBigHostOrder.success, true, '本校大主持在筹备期发布派单必须成功')
  assert.ok(resBigHostOrder.id, '应返回发帖/派单 id')

  // 2. 本校大主持在 preparing 学校发布普通帖子 -> 允许成功
  const resBigHostPost = await publishPost.main(makePostPayload('school_prep'))
  assert.equal(resBigHostPost.success, true, '本校大主持在筹备期发布普通帖必须成功')

  // 3. 总部管理员在 preparing 学校发布派单 -> 允许成功
  currentOpenid = 'openid_hq'
  const resHqOrder = await publishPost.main(makeOrderPayload('school_prep'))
  assert.equal(resHqOrder.success, true, '总部管理员在筹备期发布派单必须成功')

  // 4. 总部管理员在 preparing 学校发布普通帖 -> 允许成功
  const resHqPost = await publishPost.main(makePostPayload('school_prep'))
  assert.equal(resHqPost.success, true, '总部管理员在筹备期发布普通帖必须成功')

  // 5. 旧名单不再给予筹备校区发布特权。
  currentOpenid = 'openid_legacy_hq'
  const resLegacyHqOrder = await publishPost.main(makeOrderPayload('school_prep'))
  assert.equal(resLegacyHqOrder.success, false)
  assert.equal(resLegacyHqOrder.code, 'ORDER_FORBIDDEN_IN_PREPARING')

  // 6. 本校小主持在 preparing 学校发布派单 -> 拦截 (ORDER_FORBIDDEN_IN_PREPARING)
  currentOpenid = 'openid_smallhost'
  const resSmallHostOrder = await publishPost.main(makeOrderPayload('school_prep'))
  assert.equal(resSmallHostOrder.success, false)
  assert.equal(resSmallHostOrder.code, 'ORDER_FORBIDDEN_IN_PREPARING', '小主持不得在筹备期发布派单')

  // 7. 本校小主持在 preparing 学校发布普通帖 -> 拦截 (SCHOOL_PREPARING)
  const resSmallHostPost = await publishPost.main(makePostPayload('school_prep'))
  assert.equal(resSmallHostPost.success, false)
  assert.equal(resSmallHostPost.code, 'SCHOOL_PREPARING', '小主持不得在筹备期发布普通讨论贴')

  // 8. 普通学生在 preparing 学校发布派单 -> 拦截 (ORDER_FORBIDDEN_IN_PREPARING)
  currentOpenid = 'openid_student'
  const resStudentOrder = await publishPost.main(makeOrderPayload('school_prep'))
  assert.equal(resStudentOrder.success, false)
  assert.equal(resStudentOrder.code, 'ORDER_FORBIDDEN_IN_PREPARING', '普通学生不得在筹备期发布派单')

  // 9. 普通学生在 preparing 学校发布普通帖 -> 拦截 (SCHOOL_PREPARING)
  const resStudentPost = await publishPost.main(makePostPayload('school_prep'))
  assert.equal(resStudentPost.success, false)
  assert.equal(resStudentPost.code, 'SCHOOL_PREPARING', '普通学生不得在筹备期发布普通讨论贴')

  // 10. 外校大主持跨校尝试在 preparing 学校发布派单 -> 拦截 (ORDER_FORBIDDEN_IN_PREPARING)
  currentOpenid = 'openid_other_bighost'
  const resCrossOrder = await publishPost.main(makeOrderPayload('school_prep'))
  assert.equal(resCrossOrder.success, false)
  assert.equal(resCrossOrder.code, 'ORDER_FORBIDDEN_IN_PREPARING', '外校大主持无权跨校发布派单')

  // 11. 外校大主持跨校尝试在 preparing 学校发布普通帖 -> 拦截 (SCHOOL_PREPARING)
  const resCrossPost = await publishPost.main(makePostPayload('school_prep'))
  assert.equal(resCrossPost.success, false)
  assert.equal(resCrossPost.code, 'SCHOOL_PREPARING', '外校大主持无权跨校发布普通贴')

  // 12. 大主持在 paused 学校发布派单 -> 拦截 (SCHOOL_PAUSED)
  currentOpenid = 'openid_bighost'
  const resPausedOrder = await publishPost.main(makeOrderPayload('school_paused'))
  assert.equal(resPausedOrder.success, false)
  assert.equal(resPausedOrder.code, 'SCHOOL_PAUSED', '任何人在暂停学校发派单均必须拦截')

  // 13. 总部管理员在 paused 学校发布帖子 -> 拦截 (SCHOOL_PAUSED)
  currentOpenid = 'openid_hq'
  const resPausedPost = await publishPost.main(makePostPayload('school_paused'))
  assert.equal(resPausedPost.success, false)
  assert.equal(resPausedPost.code, 'SCHOOL_PAUSED', '任何人在暂停学校发普通帖均必须拦截')
})

test('publishPost: 严格RBAC模型测试：伪造角色、失效授权、未生效/过期、schoolIds扩权及查询异常Fail-Closed', async () => {
  let currentOpenid = 'openid_test'
  let dbError = false

  const mockUsers = {
    'openid_test': {
      _id: 'doc_test',
      userId: 'user_test',
      _openid: 'openid_test',
      homeSchoolId: 'school_prep',
      phone: '13800000007',
      userinfo: { username: '测试用户', userphoto: '/avatar.png' }
    }
  }

  let testRoles = []

  const mockDb = {
    command: { in: arr => arr, push: obj => obj },
    collection(name) {
      if (name === 'schools') {
        return {
          doc: () => ({ get: async () => ({ data: { _id: 'school_prep', schoolId: 'school_prep', status: 'preparing' } }) }),
          where: () => ({ limit: () => ({ get: async () => ({ data: [{ _id: 'school_prep', schoolId: 'school_prep', status: 'preparing' }] }) }) })
        }
      }
      if (name === 'users') {
        return {
          where: () => ({ limit: () => ({ get: async () => ({ data: [mockUsers['openid_test']] }) }) }),
          doc: () => ({ update: async () => {} })
        }
      }
      if (name === 'admin_roles') {
        return {
          where: () => ({
            orderBy() { return this }, skip() { return this },
            limit: () => ({
              get: async () => {
                if (dbError) throw new Error('DATABASE_CONNECTION_ERROR')
                return { data: testRoles }
              }
            })
          })
        }
      }
      if (name === 'user_restrictions') {
        return { where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }
      }
      if (name === 'ss') {
        return {
          where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }),
          add: async () => ({ _id: 'post_1' })
        }
      }
      return {
        doc: () => ({ get: async () => ({ data: null }), update: async () => {} }),
        where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }),
        add: async () => ({ _id: 'mock_1' })
      }
    },
    runTransaction: async handler => handler({ collection: name => mockDb.collection(name) })
  }

  const cloud = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => mockDb,
    getWXContext: () => ({ OPENID: currentOpenid })
  }

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return cloud
    return originalLoad.call(this, request, parent, isMain)
  }

  let publishPost
  const publishPath = path.resolve(__dirname, '../cloudfunctions/publishPost/index.js')
  try {
    delete require.cache[publishPath]
    publishPost = require(publishPath)
  } finally {
    Module._load = originalLoad
  }

  const orderPayload = {
    schoolId: 'school_prep',
    ss_xx: {
      nr: '测试派单',
      orderdetail: { openlocationtitle: '大门', ordertitle: '取快递' }
    }
  }

  // 1. 伪造角色名称: role: 'super_admin' (非V2角色，不认)
  testRoles = [{
    schemaVersion: 2,
    subjectIdType: 'userId',
    userId: 'user_test',
    role: 'super_admin',
    schoolId: '*',
    active: true
  }]
  const resFakeSuper = await publishPost.main(orderPayload)
  assert.equal(resFakeSuper.code, 'ORDER_FORBIDDEN_IN_PREPARING', '未经验证的 super_admin 记录不得直接豁免')

  // 2. 伪造未知角色: role: 'chief_officer'
  testRoles = [{
    schemaVersion: 2,
    subjectIdType: 'userId',
    userId: 'user_test',
    role: 'chief_officer',
    schoolId: 'school_prep',
    active: true
  }]
  const resFakeRole = await publishPost.main(orderPayload)
  assert.equal(resFakeRole.code, 'ORDER_FORBIDDEN_IN_PREPARING', '未知伪造角色必须拦截')

  // 3. 授权已失效: revokedAt 不为 null
  testRoles = [{
    schemaVersion: 2,
    subjectIdType: 'userId',
    userId: 'user_test',
    role: 'big_host',
    schoolId: 'school_prep',
    active: true,
    revokedAt: Date.now() - 1000
  }]
  const resRevoked = await publishPost.main(orderPayload)
  assert.equal(resRevoked.code, 'ORDER_FORBIDDEN_IN_PREPARING', '已撤销授权必须拦截')

  // 4. 授权非激活: active: false
  testRoles = [{
    schemaVersion: 2,
    subjectIdType: 'userId',
    userId: 'user_test',
    role: 'big_host',
    schoolId: 'school_prep',
    active: false
  }]
  const resInactive = await publishPost.main(orderPayload)
  assert.equal(resInactive.code, 'ORDER_FORBIDDEN_IN_PREPARING', '未激活授权必须拦截')

  // 5. 授权未到生效期: startsAt 在未来
  testRoles = [{
    schemaVersion: 2,
    subjectIdType: 'userId',
    userId: 'user_test',
    role: 'big_host',
    schoolId: 'school_prep',
    active: true,
    startsAt: Date.now() + 3600 * 1000
  }]
  const resFuture = await publishPost.main(orderPayload)
  assert.equal(resFuture.code, 'ORDER_FORBIDDEN_IN_PREPARING', '未来生效的授权必须拦截')

  // 6. 授权已过期: expiresAt 在过去
  testRoles = [{
    schemaVersion: 2,
    subjectIdType: 'userId',
    userId: 'user_test',
    role: 'big_host',
    schoolId: 'school_prep',
    active: true,
    expiresAt: Date.now() - 1000
  }]
  const resExpired = await publishPost.main(orderPayload)
  assert.equal(resExpired.code, 'ORDER_FORBIDDEN_IN_PREPARING', '已过期的授权必须拦截')

  // 7. 试图通过 schoolIds 数组扩大权限 (V2严禁)
  testRoles = [{
    schemaVersion: 2,
    subjectIdType: 'userId',
    userId: 'user_test',
    role: 'big_host',
    schoolId: 'other_school',
    schoolIds: ['school_prep'], // 试图数组扩权
    active: true
  }]
  const resArrayExpand = await publishPost.main(orderPayload)
  assert.equal(resArrayExpand.code, 'ORDER_FORBIDDEN_IN_PREPARING', '严禁通过 schoolIds 数组扩权')

  // 8. 非法 schemaVersion (如 schemaVersion: 1)
  testRoles = [{
    schemaVersion: 1,
    subjectIdType: 'userId',
    userId: 'user_test',
    role: 'big_host',
    schoolId: 'school_prep',
    active: true
  }]
  const resOldSchema = await publishPost.main(orderPayload)
  assert.equal(resOldSchema.code, 'ORDER_FORBIDDEN_IN_PREPARING', '非 V2 结构角色记录必须拦截')

  // 9. 数据库查询异常时必须 Fail-Closed
  dbError = true
  testRoles = [{
    schemaVersion: 2,
    subjectIdType: 'userId',
    userId: 'user_test',
    role: 'big_host',
    schoolId: 'school_prep',
    active: true
  }]
  const resDbError = await publishPost.main(orderPayload)
  assert.equal(resDbError.code, 'ORDER_FORBIDDEN_IN_PREPARING', '权限查询异常时必须拒绝筹备期豁免（Fail-Closed）')
})

test('publishPost: 周边已下线，任何客户端提交 zhoubian 都被拒绝且不落库', async () => {
  const Module = require('node:module')
  const path = require('node:path')

  const inserted = []
  const mockDb = {
    command: { inc: v => ({ $inc: v }) },
    collection: (name) => {
      if (name === 'users') {
        return {
          where: () => ({
            limit: () => ({
              get: async () => ({ data: [{ _id: 'doc_1', userId: 'usr_1', _openid: 'openid_1', userinfo: {} }] })
            })
          })
        }
      }
      if (name === 'schools') {
        return {
          doc: () => ({ get: async () => ({ data: { id: 'school_active', status: 'active' } }) }),
          where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) })
        }
      }
      if (name === 'tianmeizhoubian' || name === 'ss') {
        return { add: async ({ data }) => { inserted.push(data); return { _id: 'new_id' } } }
      }
      return {
        doc: () => ({ get: async () => ({ data: null }), update: async () => {} }),
        where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }),
        add: async ({ data }) => { inserted.push(data); return { _id: 'new_id' } }
      }
    },
    runTransaction: async handler => handler({ collection: name => mockDb.collection(name) })
  }
  const cloud = { DYNAMIC_CURRENT_ENV: 'test', init() {}, database: () => mockDb, getWXContext: () => ({ OPENID: 'openid_1' }) }

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return cloud
    return originalLoad.call(this, request, parent, isMain)
  }
  let publishPost
  try {
    const file = path.resolve(__dirname, '../cloudfunctions/publishPost/index.js')
    delete require.cache[file]
    publishPost = require(file)
  } finally {
    Module._load = originalLoad
  }

  const res = await publishPost.main({
    postType: 'zhoubian',
    schoolId: 'school_active',
    ss_xx: { nr: '周边内容', zbtitle: '周边标题' }
  })

  assert.equal(res.success, false)
  assert.equal(res.code, 'FEATURE_NOT_AVAILABLE')
  assert.equal(inserted.length, 0, '周边下线后不得再写入任何集合')
})

