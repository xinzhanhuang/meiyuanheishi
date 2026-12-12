const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

function createInMemoryCloud(initialData = {}, currentOpenid = 'test-openid') {
  const dbData = {
    ss: (initialData.ss || []).map(d => {
      const copy = JSON.parse(JSON.stringify(d))
      if (copy.commentStorageVersion === undefined && (!copy.ss_xx || copy.ss_xx.commentStorageVersion === undefined)) {
        copy.commentStorageVersion = 2
        if (copy.ss_xx) copy.ss_xx.commentStorageVersion = 2
      }
      return copy
    }),
    schools: (initialData.schools || []).map(d => JSON.parse(JSON.stringify(d))),
    users: (initialData.users || []).map(d => JSON.parse(JSON.stringify(d))),
    admin_roles: (initialData.admin_roles || []).map(d => JSON.parse(JSON.stringify(d))),
    user_restrictions: (initialData.user_restrictions || []).map(d => JSON.parse(JSON.stringify(d))),
    post_comments: (initialData.post_comments || []).map(d => JSON.parse(JSON.stringify(d))),
    comment_likes: (initialData.comment_likes || []).map(d => JSON.parse(JSON.stringify(d))),
    comment_reports: (initialData.comment_reports || []).map(d => JSON.parse(JSON.stringify(d))),
    admin_logs: (initialData.admin_logs || []).map(d => JSON.parse(JSON.stringify(d))),
    system: (initialData.system && initialData.system.length ? initialData.system : [{ _id: 'system01', system: { glids: [] } }]).map(d => JSON.parse(JSON.stringify(d)))
  }

  let activeOpenid = currentOpenid

  const db = {
    command: {
      inc: (n) => ({ $type: 'inc', value: n }),
      push: (obj) => ({ $type: 'push', value: obj }),
      pull: (val) => ({ $type: 'pull', value: val }),
      in: (arr) => ({ $type: 'in', values: arr }),
      gt: (val) => ({ $type: 'gt', value: val }),
      gte: (val) => ({ $type: 'gte', value: val }),
      lt: (val) => ({ $type: 'lt', value: val }),
      lte: (val) => ({ $type: 'lte', value: val }),
      and: (arr) => ({ $type: 'and', values: arr }),
      or: (arr) => ({ $type: 'or', values: arr }),
      eq: (val) => ({ $type: 'eq', value: val }),
      exists: (val) => ({ $type: 'exists', value: val })
    },
    collection(name) {
      if (!dbData[name]) dbData[name] = []
      const list = dbData[name]
      return {
        doc(id) {
          return {
            async get() {
              const found = list.find(r => r._id === id)
              if (!found) {
                const err = new Error('Document not found')
                err.code = 'DOCUMENT_NOT_FOUND'
                throw err
              }
              return { data: JSON.parse(JSON.stringify(found)) }
            },
            async update({ data }) {
              const item = list.find(r => r._id === id)
              if (!item) throw new Error('DOCUMENT_NOT_FOUND')
              applyUpdates(item, data)
              return { stats: { updated: 1 } }
            },
            async set({ data }) {
              const idx = list.findIndex(r => r._id === id)
              const docToSet = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
              if (idx >= 0) list[idx] = docToSet
              else list.push(docToSet)
              return { _id: id }
            },
            async remove() {
              const idx = list.findIndex(r => r._id === id)
              if (idx >= 0) list.splice(idx, 1)
              return { stats: { removed: idx >= 0 ? 1 : 0 } }
            }
          }
        },
        where(criteria) {
          return createQueryChain(list, criteria)
        },
        async add({ data }) {
          const item = Object.assign({ _id: 'gen_' + Date.now() + Math.random().toString(36).slice(2, 6) }, JSON.parse(JSON.stringify(data)))
          list.push(item)
          return { _id: item._id }
        }
      }
    },
    runTransaction: async (handler) => {
      const snapshot = JSON.parse(JSON.stringify(dbData))
      const tx = {
        collection: (name) => {
          if (!dbData[name]) dbData[name] = []
          const list = dbData[name]
          return {
            doc(id) {
              return {
                async get() {
                  const found = list.find(r => r._id === id)
                  if (!found) {
                    const err = new Error('Document not found')
                    err.code = 'DOCUMENT_NOT_FOUND'
                    throw err
                  }
                  return { data: JSON.parse(JSON.stringify(found)) }
                },
                async set({ data }) {
                  const idx = list.findIndex(r => r._id === id)
                  const docToSet = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
                  if (idx >= 0) list[idx] = docToSet
                  else list.push(docToSet)
                },
                async update({ data }) {
                  const item = list.find(r => r._id === id)
                  if (!item) throw new Error('DOCUMENT_NOT_FOUND')
                  applyUpdates(item, data)
                },
                async remove() {
                  const idx = list.findIndex(r => r._id === id)
                  if (idx >= 0) list.splice(idx, 1)
                  return { stats: { removed: idx >= 0 ? 1 : 0 } }
                }
              }
            },
            where(criteria) {
              return createQueryChain(list, criteria)
            },
            async add({ data }) {
              const item = Object.assign({ _id: 'gen_' + Date.now() + Math.random().toString(36).slice(2, 6) }, JSON.parse(JSON.stringify(data)))
              list.push(item)
              return { _id: item._id }
            }
          }
        }
      }
      try {
        return await handler(tx)
      } catch (err) {
        for (const k of Object.keys(snapshot)) {
          dbData[k] = snapshot[k]
        }
        throw err
      }
    }
  }

  function createQueryChain(list, criteria) {
    let orderFields = []
    let limitCount = null

    const chain = {
      orderBy(field, direction) {
        orderFields.push({ field, direction })
        return chain
      },
      skip() {
        return chain
      },
      limit(count) {
        limitCount = count
        return chain
      },
      async get() {
        let filtered = list.filter(r => matchCriteria(r, criteria))
        if (orderFields.length > 0) {
          filtered.sort((a, b) => {
            for (const { field, direction } of orderFields) {
              const valA = a[field] !== undefined ? a[field] : ''
              const valB = b[field] !== undefined ? b[field] : ''
              if (valA !== valB) {
                if (direction === 'desc') return valA < valB ? 1 : -1
                return valA > valB ? 1 : -1
              }
            }
            return 0
          })
        }
        if (limitCount !== null) {
          filtered = filtered.slice(0, limitCount)
        }
        return { data: filtered.map(r => JSON.parse(JSON.stringify(r))) }
      }
    }
    return chain
  }

  function applyFieldUpdate(target, key, val) {
    const parts = key.split('.')
    let curr = target
    for (let i = 0; i < parts.length - 1; i++) {
      if (!curr[parts[i]]) curr[parts[i]] = {}
      curr = curr[parts[i]]
    }
    const last = parts[parts.length - 1]

    if (val && val.$type === 'inc') {
      curr[last] = Number(curr[last] || 0) + val.value
    } else {
      curr[last] = val
    }
  }

  function applyUpdates(target, updates) {
    for (const key of Object.keys(updates)) {
      applyFieldUpdate(target, key, updates[key])
    }
  }

  function matchCriteria(record, criteria) {
    if (!criteria) return true
    if (criteria.$type === 'and' && Array.isArray(criteria.values)) {
      return criteria.values.every(subCriteria => matchCriteria(record, subCriteria))
    }
    if (criteria.$type === 'or' && Array.isArray(criteria.values)) {
      return criteria.values.some(subCriteria => matchCriteria(record, subCriteria))
    }
    if (criteria.$or && Array.isArray(criteria.$or)) {
      const orMatched = criteria.$or.some(subCriteria => matchCriteria(record, subCriteria))
      if (!orMatched) return false
    }

    for (const key of Object.keys(criteria)) {
      if (key === '$or' || key === '$and') continue
      const val = criteria[key]
      if (val === undefined) continue

      let recVal
      if (key.includes('.')) {
        const parts = key.split('.')
        recVal = record
        for (const part of parts) {
          if (recVal === undefined || recVal === null) break
          recVal = recVal[part]
        }
      } else {
        recVal = record[key]
      }

      if (val && typeof val === 'object' && val.$type) {
        if (val.$type === 'eq' && recVal !== val.value) return false
        if (val.$type === 'gt' && !(recVal > val.value)) return false
        if (val.$type === 'gte' && !(recVal >= val.value)) return false
        if (val.$type === 'lt' && !(recVal < val.value)) return false
        if (val.$type === 'lte' && !(recVal <= val.value)) return false
        if (val.$type === 'in' && !val.values.includes(recVal)) return false
        if (val.$type === 'exists' && (recVal !== undefined) !== val.value) return false
      } else if (val && typeof val === 'object' && !Array.isArray(val)) {
        if (val._id && !matchCriteria(recVal, val._id)) return false
      } else if (Array.isArray(val)) {
        if (!val.includes(recVal)) return false
      } else {
        if (recVal !== val) return false
      }
    }
    return true
  }

  const cloud = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => db,
    getWXContext: () => ({ OPENID: activeOpenid })
  }

  return {
    cloud,
    dbData,
    setOpenid: (oid) => { activeOpenid = oid }
  }
}

function loadCloudModules(cloud) {
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return cloud
    return originalLoad.call(this, request, parent, isMain)
  }

  delete require.cache[require.resolve('../cloudfunctions/adminAction/index.js')]
  delete require.cache[require.resolve('../cloudfunctions/jubao/index.js')]
  delete require.cache[require.resolve('../cloudfunctions/getComments/index.js')]
  delete require.cache[require.resolve('../cloudfunctions/delete/index.js')]
  delete require.cache[require.resolve('../cloudfunctions/fbpl/index.js')]

  const adminAction = require('../cloudfunctions/adminAction/index.js')
  const jubao = require('../cloudfunctions/jubao/index.js')
  const getComments = require('../cloudfunctions/getComments/index.js')
  const deleteFunc = require('../cloudfunctions/delete/index.js')
  const fbpl = require('../cloudfunctions/fbpl/index.js')

  Module._load = originalLoad

  return { adminAction, jubao, getComments, deleteFunc, fbpl }
}

test('【评论 V2 治理】一、RBAC 鉴权矩阵与学校范围隔离', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_norm', userId: 'user_norm', _openid: 'norm_openid' },
      { _id: 'u_small', userId: 'user_small_host', _openid: 'small_openid' },
      { _id: 'u_big_A', userId: 'user_big_A', _openid: 'big_A_openid' },
      { _id: 'u_hq', userId: 'user_hq', _openid: 'hq_openid' }
    ],
    schools: [
      { _id: 'school-A', schoolId: 'school-A', status: 'active' },
      { _id: 'school-B', schoolId: 'school-B', status: 'active' }
    ],
    admin_roles: [
      { _id: 'r_small', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_small_host', role: 'small_host', schoolId: 'school-A', active: true },
      { _id: 'r_big_A', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_big_A', role: 'big_host', schoolId: 'school-A', active: true },
      { _id: 'r_hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_hq', role: 'hq_admin', schoolId: '*', active: true }
    ],
    ss: [
      {
        _id: 'post_A',
        schoolId: 'school-A',
        ss_xx: { schoolId: 'school-A', lzid: 'author_A', huifunb: 1 }
      },
      {
        _id: 'post_B',
        schoolId: 'school-B',
        ss_xx: { schoolId: 'school-B', lzid: 'author_B', huifunb: 1 }
      }
    ],
    post_comments: [
      {
        _id: 'c_A_1',
        postId: 'post_A',
        schoolId: 'school-A',
        authorUserId: 'user_bad_A',
        level: 1,
        content: '学校A违规评论',
        status: 'normal',
        replyCount: 0,
        createdAt: 1000
      },
      {
        _id: 'c_B_1',
        postId: 'post_B',
        schoolId: 'school-B',
        authorUserId: 'user_bad_B',
        level: 1,
        content: '学校B违规评论',
        status: 'normal',
        replyCount: 0,
        createdAt: 2000
      }
    ]
  })

  const { adminAction } = loadCloudModules(env.cloud)
  adminAction._private._setTrustedConfig({ commentsV2: true })

  // 1. 普通用户调用 hideComment -> 拒绝 PERMISSION_DENIED
  env.setOpenid('norm_openid')
  const resNorm = await adminAction.main({
    action: 'hideComment',
    commentId: 'c_A_1',
    reason: '普通人想删'
  })
  assert.equal(resNorm.success, false)
  assert.equal(resNorm.code, 'PERMISSION_DENIED')

  // 2. 小主持人调用 hideComment -> 明确拒绝 PERMISSION_DENIED
  env.setOpenid('small_openid')
  const resSmall = await adminAction.main({
    action: 'hideComment',
    commentId: 'c_A_1',
    reason: '小主持想删'
  })
  assert.equal(resSmall.success, false)
  assert.equal(resSmall.code, 'PERMISSION_DENIED')

  // 3. 校级主理人 big_A 尝试治理跨校评论 (学校 B 帖子下的评论) -> 拒绝 SCHOOL_SCOPE_DENIED
  env.setOpenid('big_A_openid')
  const resCross = await adminAction.main({
    action: 'hideComment',
    commentId: 'c_B_1',
    reason: 'A校大主持跨校治理'
  })
  assert.equal(resCross.success, false)
  assert.equal(resCross.code, 'SCHOOL_SCOPE_DENIED')

  // 4. 校级主理人 big_A 治理本校评论 (学校 A) -> 成功
  const resBigSelf = await adminAction.main({
    action: 'hideComment',
    commentId: 'c_A_1',
    reason: 'A校大主持合法治理违规内容'
  })
  assert.equal(resBigSelf.success, true)
  assert.equal(resBigSelf.data.status, 'banned_by_admin')
  assert.equal(resBigSelf.data.removedCount, 1)

  // 5. 总部管理员 hq_admin 跨校治理学校 B 评论 -> 成功
  env.setOpenid('hq_openid')
  const resHqCross = await adminAction.main({
    action: 'hideComment',
    commentId: 'c_B_1',
    reason: '总部跨校治理'
  })
  assert.equal(resHqCross.success, true)
  assert.equal(resHqCross.data.status, 'banned_by_admin')
  assert.equal(resHqCross.data.removedCount, 1)
})

test('【评论 V2 治理】二、用户举报评论 (jubao V2) 与防刷去重', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u1', userId: 'user_reporter_1', _openid: 'reporter_openid' },
      { _id: 'u2', userId: 'user_target', _openid: 'target_openid' }
    ],
    schools: [{ _id: 'tjarts', schoolId: 'tjarts', status: 'active' }],
    ss: [
      {
        _id: 'post_1',
        schoolId: 'tjarts',
        ss_xx: { schoolId: 'tjarts', lzid: 'author_1', huifunb: 2 }
      }
    ],
    post_comments: [
      {
        _id: 'comm_normal',
        postId: 'post_1',
        schoolId: 'tjarts',
        authorUserId: 'user_target',
        level: 1,
        content: '涉嫌引流内容',
        status: 'normal',
        createdAt: 1000
      },
      {
        _id: 'comm_deleted',
        postId: 'post_1',
        schoolId: 'tjarts',
        authorUserId: 'user_target',
        level: 1,
        content: '已删内容',
        status: 'deleted_by_user',
        createdAt: 2000
      }
    ],
    comment_reports: []
  }, 'reporter_openid')

  const { jubao } = loadCloudModules(env.cloud)
  jubao._private._setTrustedConfig({ commentsV2: true })

  // 1. 成功举报正常评论
  const reportRes1 = await jubao.main({
    commentId: 'comm_normal',
    postId: 'post_1',
    schoolId: 'tjarts',
    reason: '色情低俗'
  })
  assert.equal(reportRes1.success, true)
  assert.equal(reportRes1.code, 'OK')
  assert.equal(env.dbData.comment_reports.length, 1)
  const reportDoc = env.dbData.comment_reports[0]
  assert.equal(reportDoc._id, 'cr_user_reporter_1_comm_normal')
  assert.equal(reportDoc.status, 'pending')
  assert.equal(reportDoc.reason, '色情低俗')

  // 2. 同一用户重复举报同一条评论 -> 拦截 ALREADY_REPORTED
  const dupReportRes = await jubao.main({
    commentId: 'comm_normal',
    postId: 'post_1',
    schoolId: 'tjarts',
    reason: '再次举报'
  })
  assert.equal(dupReportRes.success, false)
  assert.equal(dupReportRes.code, 'ALREADY_REPORTED')

  // 3. 举报已删除的评论 -> 拦截 COMMENT_ALREADY_INACTIVE
  const deletedReportRes = await jubao.main({
    commentId: 'comm_deleted',
    postId: 'post_1',
    schoolId: 'tjarts',
    reason: '举报已删'
  })
  assert.equal(deletedReportRes.success, false)
  assert.equal(deletedReportRes.code, 'COMMENT_ALREADY_INACTIVE')

  // 4. 跨帖参数篡改 -> 拦截 POST_MISMATCH
  const mismatchRes = await jubao.main({
    commentId: 'comm_normal',
    postId: 'wrong_post_id',
    schoolId: 'tjarts',
    reason: '篡改postId'
  })
  assert.equal(mismatchRes.success, false)
  assert.equal(mismatchRes.code, 'POST_MISMATCH')
})

test('【评论 V2 治理】三、评论树与对外可见数 (huifunb) 数学模型深度校验', async () => {
  // 构建用例：
  // 1 条一级评论 root_1 (status: normal, replyCount: 5)
  // 5 条二级回复 rep_1 ~ rep_5 (status: normal)
  // 帖子对外可见数 huifunb 初始为 6 (1 根 + 5 回复)
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_hq', userId: 'user_hq', _openid: 'hq_openid' },
      { _id: 'u_user', userId: 'user_normal', _openid: 'user_openid' }
    ],
    schools: [{ _id: 'tjarts', schoolId: 'tjarts', status: 'active' }],
    admin_roles: [
      { _id: 'r_hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_hq', role: 'hq_admin', schoolId: '*', active: true }
    ],
    ss: [
      {
        _id: 'post_tree',
        schoolId: 'tjarts',
        ss_xx: { schoolId: 'tjarts', lzid: 'author_1', huifunb: 6 }
      }
    ],
    post_comments: [
      {
        _id: 'root_1',
        postId: 'post_tree',
        schoolId: 'tjarts',
        authorUserId: 'user_normal',
        level: 1,
        content: '根评论带5回复',
        status: 'normal',
        replyCount: 5,
        createdAt: 1000
      },
      { _id: 'rep_1', postId: 'post_tree', schoolId: 'tjarts', rootCommentId: 'root_1', level: 2, content: '回复1', status: 'normal', createdAt: 1100 },
      { _id: 'rep_2', postId: 'post_tree', schoolId: 'tjarts', rootCommentId: 'root_1', level: 2, content: '回复2', status: 'normal', createdAt: 1200 },
      { _id: 'rep_3', postId: 'post_tree', schoolId: 'tjarts', rootCommentId: 'root_1', level: 2, content: '回复3', status: 'normal', createdAt: 1300 },
      { _id: 'rep_4', postId: 'post_tree', schoolId: 'tjarts', rootCommentId: 'root_1', level: 2, content: '回复4', status: 'normal', createdAt: 1400 },
      { _id: 'rep_5', postId: 'post_tree', schoolId: 'tjarts', rootCommentId: 'root_1', level: 2, content: '回复5', status: 'normal', createdAt: 1500 }
    ],
    admin_logs: []
  }, 'hq_openid')

  const { adminAction } = loadCloudModules(env.cloud)
  adminAction._private._setTrustedConfig({ commentsV2: true })

  // ----------------------------------------------------
  // 阶段 1：管理员隐藏一级评论 root_1
  // 预期：
  // - 根评论自身为 normal (1) + 其存活子回复 (5) = 对外可见减少 6
  // - 帖子 huifunb 从 6 扣减为 0
  // - 根评论 replyCount 保持 5（保留自身状态，不做物理篡改）
  // ----------------------------------------------------
  const hideRootRes = await adminAction.main({
    action: 'hideComment',
    commentId: 'root_1',
    reason: '整条分支包含严重违规'
  })
  assert.equal(hideRootRes.success, true)
  assert.equal(hideRootRes.data.removedCount, 6)
  assert.equal(hideRootRes.data.nextTotal, 0)
  assert.equal(env.dbData.ss[0].ss_xx.huifunb, 0)
  assert.equal(env.dbData.post_comments[0].status, 'banned_by_admin')
  assert.equal(env.dbData.post_comments[0].replyCount, 5)

  // 审计日志写入
  assert.equal(env.dbData.admin_logs.length, 1)
  assert.equal(env.dbData.admin_logs[0].action, 'hideComment')
  assert.equal(env.dbData.admin_logs[0].target.commentId, 'root_1')

  // ----------------------------------------------------
  // 阶段 2：在父评论处于 banned_by_admin 期间，单独隐藏子回复 rep_1
  // 核心规则：
  // - rep_1 状态更新为 banned_by_admin
  // - 父评论 root_1 的 replyCount 减 1 (从 5 变为 4)
  // - 关键！由于父评论整支对外不可见，帖子 huifunb 变动量为 0（绝对不重复扣减，保持 0）！
  // ----------------------------------------------------
  const hideChildRes = await adminAction.main({
    action: 'hideComment',
    commentId: 'rep_1',
    reason: '父评论已被封期间，单独屏蔽子回复'
  })
  assert.equal(hideChildRes.success, true)
  assert.equal(hideChildRes.data.removedCount, 0)
  assert.equal(hideChildRes.data.nextTotal, 0)
  assert.equal(env.dbData.ss[0].ss_xx.huifunb, 0)
  const rep1Doc = env.dbData.post_comments.find(c => c._id === 'rep_1')
  assert.equal(rep1Doc.status, 'banned_by_admin')
  assert.equal(env.dbData.post_comments[0].replyCount, 4)

  // ----------------------------------------------------
  // 阶段 3：在父评论处于 banned_by_admin 期间，将子回复 rep_1 恢复为 normal
  // 核心规则：
  // - rep_1 状态更新为 normal
  // - 父评论 root_1 的 replyCount 加 1 (从 4 变回 5)
  // - 关键！由于父评论整支对外依然不可见，帖子 huifunb 变动量为 0（保持 0）！
  // ----------------------------------------------------
  const restoreChildRes = await adminAction.main({
    action: 'restoreComment',
    commentId: 'rep_1',
    reason: '恢复子回复为 normal'
  })
  assert.equal(restoreChildRes.success, true)
  assert.equal(restoreChildRes.data.restoredCount, 0)
  assert.equal(restoreChildRes.data.nextTotal, 0)
  assert.equal(env.dbData.ss[0].ss_xx.huifunb, 0)
  assert.equal(rep1Doc.status, 'normal')
  assert.equal(env.dbData.post_comments[0].replyCount, 5)

  // ----------------------------------------------------
  // 阶段 4：管理员恢复一级评论 root_1
  // 核心规则：
  // - 补回数量 = 根评论自身 (1) + 实际可见的正常子回复 (5) = 6
  // - 帖子 huifunb 正确从 0 补回为 6！
  // ----------------------------------------------------
  const restoreRootRes = await adminAction.main({
    action: 'restoreComment',
    commentId: 'root_1',
    reason: '核实无违规，予以恢复'
  })
  assert.equal(restoreRootRes.success, true)
  assert.equal(restoreRootRes.data.status, 'normal')
  assert.equal(restoreRootRes.data.restoredCount, 6)
  assert.equal(restoreRootRes.data.nextTotal, 6)
  assert.equal(env.dbData.ss[0].ss_xx.huifunb, 6)
  assert.equal(env.dbData.post_comments[0].status, 'normal')

  // ----------------------------------------------------
  // 阶段 5：严禁恢复用户自删评论铁律 (deleted_by_user)
  // ----------------------------------------------------
  // 用户自删了 rep_2
  const rep2Doc = env.dbData.post_comments.find(c => c._id === 'rep_2')
  rep2Doc.status = 'deleted_by_user'
  env.dbData.post_comments[0].replyCount = 4
  env.dbData.ss[0].ss_xx.huifunb = 5

  // 管理员尝试恢复已被用户自删的回复 -> 必须直接抛出 CANNOT_RESTORE_USER_DELETED
  const restoreUserDeletedRes = await adminAction.main({
    action: 'restoreComment',
    commentId: 'rep_2',
    reason: '管理员尝试恢复用户自删'
  })
  assert.equal(restoreUserDeletedRes.success, false)
  assert.equal(restoreUserDeletedRes.code, 'CANNOT_RESTORE_USER_DELETED')
  assert.equal(rep2Doc.status, 'deleted_by_user')
  assert.equal(env.dbData.ss[0].ss_xx.huifunb, 5)

  // ----------------------------------------------------
  // 阶段 6：用户自删根评论占位下的子分支被管理员隐藏
  // ----------------------------------------------------
  // 将 root_1 改为用户自删状态 (deleted_by_user)，底下有 4 条存活回复，huifunb 此时为 4
  env.dbData.post_comments[0].status = 'deleted_by_user'
  env.dbData.ss[0].ss_xx.huifunb = 4

  // 管理员隐藏该自删根评论占位
  const hideDeletedPlaceholderRes = await adminAction.main({
    action: 'hideComment',
    commentId: 'root_1',
    reason: '下架包含违规子回复的已删占位'
  })
  assert.equal(hideDeletedPlaceholderRes.success, true)
  assert.equal(hideDeletedPlaceholderRes.data.removedCount, 4)
  assert.equal(hideDeletedPlaceholderRes.data.nextTotal, 0)
  assert.equal(env.dbData.ss[0].ss_xx.huifunb, 0)
  assert.equal(env.dbData.post_comments[0].status, 'banned_by_admin')
})

test('【评论 V2 治理】四、管理员工作台闭环 (listReports / resolveReport)', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_hq', userId: 'user_hq', _openid: 'hq_openid' },
      { _id: 'u_author', userId: 'user_author', _openid: 'author_openid' }
    ],
    schools: [{ _id: 'tjarts', schoolId: 'tjarts', status: 'active' }],
    admin_roles: [
      { _id: 'r_hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_hq', role: 'hq_admin', schoolId: '*', active: true },
      { _id: 'r_hq_legacy', schemaVersion: 1, userId: 'user_hq', role: 'super_admin', active: true }
    ],
    system: [
      { _id: 'system01', system: { glids: ['u_hq'] } }
    ],
    ss: [
      {
        _id: 'post_report_1',
        schoolId: 'tjarts',
        ss_xx: { schoolId: 'tjarts', lzid: 'user_author', huifunb: 2 }
      }
    ],
    post_comments: [
      {
        _id: 'comm_bad_1',
        postId: 'post_report_1',
        schoolId: 'tjarts',
        authorUserId: 'user_author',
        level: 1,
        content: '恶意广告评论',
        status: 'normal',
        replyCount: 0,
        createdAt: 1000
      }
    ],
    comment_reports: [
      {
        _id: 'cr_reporter_comm_bad_1',
        commentId: 'comm_bad_1',
        postId: 'post_report_1',
        schoolId: 'tjarts',
        authorUserId: 'user_author',
        reporterUserId: 'user_reporter',
        reason: '恶意广告',
        status: 'pending',
        createdAt: 2000
      }
    ],
    admin_logs: []
  }, 'hq_openid')

  const { adminAction } = loadCloudModules(env.cloud)
  adminAction._private._setTrustedConfig({ commentsV2: true })

  // 1. 调用 listReports 读取包含评论举报的工作台列表
  const listRes = await adminAction.main({
    action: 'listReports',
    schoolId: 'tjarts'
  })
  assert.equal(listRes.success, true)
  assert.ok(Array.isArray(listRes.data.reports))
  const foundCommentReport = listRes.data.reports.find(r => r.targetType === 'comment' && r.commentId === 'comm_bad_1')
  assert.ok(foundCommentReport)
  assert.equal(foundCommentReport.reportStatus, 'pending')

  // 2. 调用 resolveReport 处理为 resolved (违规下架)
  const resolveRes = await adminAction.main({
    action: 'resolveReport',
    reportId: 'cr_reporter_comm_bad_1',
    status: 'resolved',
    reason: '核实属实，违规广告处理'
  })
  assert.equal(resolveRes.success, true)
  assert.equal(resolveRes.data.reportStatus, 'resolved')

  // 校验举报记录状态更新
  const updatedReport = env.dbData.comment_reports[0]
  assert.equal(updatedReport.status, 'resolved')
  assert.equal(updatedReport.resolvedBy, 'user_hq')
  const afterResolve = await adminAction.main({ action: 'listReports', schoolId: 'tjarts' })
  assert.equal(afterResolve.success, true)
  assert.equal(afterResolve.data.reports.some(r => r.reportId === updatedReport._id), false)

  // 校验评论自动被联动隐藏
  const updatedComment = env.dbData.post_comments[0]
  assert.equal(updatedComment.status, 'banned_by_admin')

  // 校验帖子 huifunb 联动扣减 (从 2 变 1)
  assert.equal(env.dbData.ss[0].ss_xx.huifunb, 1)

  // 校验审计日志写入
  assert.ok(env.dbData.admin_logs.some(l => l.action === 'resolveReport' && l.target.reportId === 'cr_reporter_comm_bad_1'))
})

test('【评论 V2 治理】五、读取端 getComments / getReplies 违规内容严格隔离', async () => {
  const env = createInMemoryCloud({
    schools: [{ _id: 'tjarts', schoolId: 'tjarts', status: 'active' }],
    ss: [
      {
        _id: 'post_read_test',
        schoolId: 'tjarts',
        ss_xx: { schoolId: 'tjarts', lzid: 'author_1', huifunb: 1 }
      }
    ],
    post_comments: [
      {
        _id: 'root_banned',
        postId: 'post_read_test',
        schoolId: 'tjarts',
        authorUserId: 'user_spammer',
        level: 1,
        content: '被封禁的一级评论',
        status: 'banned_by_admin',
        replyCount: 1,
        createdAt: 1000
      },
      {
        _id: 'rep_under_banned',
        postId: 'post_read_test',
        schoolId: 'tjarts',
        rootCommentId: 'root_banned',
        authorUserId: 'user_norm',
        level: 2,
        content: '被封禁根评论下的子回复',
        status: 'normal',
        createdAt: 1100
      },
      {
        _id: 'root_normal',
        postId: 'post_read_test',
        schoolId: 'tjarts',
        authorUserId: 'user_good',
        level: 1,
        content: '正常的一级评论',
        status: 'normal',
        replyCount: 1,
        createdAt: 2000
      },
      {
        _id: 'rep_banned_child',
        postId: 'post_read_test',
        schoolId: 'tjarts',
        rootCommentId: 'root_normal',
        authorUserId: 'user_spammer',
        level: 2,
        content: '正常一级评论下的被封禁子回复',
        status: 'banned_by_admin',
        createdAt: 2100
      }
    ]
  })

  const { getComments } = loadCloudModules(env.cloud)

  // 1. getComments 拉取列表：
  // 预期：root_banned 完全不出现在主时间列表中；root_normal 正常出现；其下预览不包含 rep_banned_child
  const commentsRes = await getComments.main({
    action: 'getComments',
    postId: 'post_read_test',
    schoolId: 'tjarts'
  })
  assert.equal(commentsRes.success, true)
  assert.equal(commentsRes.comments.length, 1)
  assert.equal(commentsRes.comments[0].commentId, 'root_normal')
  assert.equal(commentsRes.comments[0].previewReplies.length, 0) // 违规子回复已被完全过滤

  // 2. getReplies 尝试拉取被封禁一级评论的二级回复：
  // 预期：被拦截，返回 COMMENT_UNAVAILABLE
  const repliesRes = await getComments.main({
    action: 'getReplies',
    postId: 'post_read_test',
    rootCommentId: 'root_banned',
    schoolId: 'tjarts'
  })
  assert.equal(repliesRes.success, false)
  assert.equal(repliesRes.errCode, 'COMMENT_UNAVAILABLE')
})

test('【评论 V2 治理】六、用户删除状态不可逆：自删一级评论 -> 隐藏 -> 恢复，仍为安全占位且计数精准', async () => {
  // 场景：
  // 1. 用户自删一级评论 root_u_del (原本有 5 条回复，huifunb 从 6 变为 5)
  // 2. 管理员执行 hideComment 隐藏该自删评论分支 (huifunb 扣减 5，变为 0)
  // 3. 管理员执行 restoreComment 恢复该分支
  // 验证要求：
  // - 根评论绝不恢复为 normal，必须仍为 deleted_by_user (userDeleted: true)！
  // - 帖子 huifunb 严格补回 5 (只补回复数，根评论本身不计入)
  // - getComments 读取时，根评论严格呈现“该评论已删除”安全占位，原文绝不泄露！
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_hq', userId: 'user_hq', _openid: 'hq_openid' },
      { _id: 'u_author', userId: 'user_author', _openid: 'author_openid' }
    ],
    schools: [{ _id: 'tjarts', schoolId: 'tjarts', status: 'active' }],
    admin_roles: [
      { _id: 'r_hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_hq', role: 'hq_admin', schoolId: '*', active: true }
    ],
    ss: [
      {
        _id: 'post_del_restore',
        schoolId: 'tjarts',
        ss_xx: { schoolId: 'tjarts', lzid: 'user_lz', huifunb: 6 }
      }
    ],
    post_comments: [
      {
        _id: 'root_u_del',
        postId: 'post_del_restore',
        schoolId: 'tjarts',
        authorUserId: 'user_author',
        level: 1,
        content: '这是用户自删的秘密原文内容',
        status: 'normal',
        replyCount: 5,
        createdAt: 1000
      },
      { _id: 'sub_1', postId: 'post_del_restore', schoolId: 'tjarts', rootCommentId: 'root_u_del', level: 2, content: '子评1', status: 'normal', createdAt: 1100 },
      { _id: 'sub_2', postId: 'post_del_restore', schoolId: 'tjarts', rootCommentId: 'root_u_del', level: 2, content: '子评2', status: 'normal', createdAt: 1200 },
      { _id: 'sub_3', postId: 'post_del_restore', schoolId: 'tjarts', rootCommentId: 'root_u_del', level: 2, content: '子评3', status: 'normal', createdAt: 1300 },
      { _id: 'sub_4', postId: 'post_del_restore', schoolId: 'tjarts', rootCommentId: 'root_u_del', level: 2, content: '子评4', status: 'normal', createdAt: 1400 },
      { _id: 'sub_5', postId: 'post_del_restore', schoolId: 'tjarts', rootCommentId: 'root_u_del', level: 2, content: '子评5', status: 'normal', createdAt: 1500 }
    ],
    admin_logs: []
  }, 'author_openid')

  const { adminAction, deleteFunc, getComments } = loadCloudModules(env.cloud)
  adminAction._private._setTrustedConfig({ commentsV2: true })
  deleteFunc._private._setTrustedConfig({ commentsV2: true })

  // 1. 用户自删一级评论 root_u_del
  const userDelRes = await deleteFunc.main({
    action: 'deleteComment',
    commentId: 'root_u_del',
    postId: 'post_del_restore',
    schoolId: 'tjarts'
  })
  assert.equal(userDelRes.success, true)
  assert.equal(env.dbData.post_comments[0].status, 'deleted_by_user')
  assert.equal(env.dbData.post_comments[0].userDeleted, true)
  assert.equal(env.dbData.ss[0].ss_xx.huifunb, 5) // 自删后从 6 扣减为 5

  // 2. 管理员隐藏该分支
  env.setOpenid('hq_openid')
  const hideRes = await adminAction.main({
    action: 'hideComment',
    commentId: 'root_u_del',
    reason: '下架包含违规子回复的已删占位'
  })
  assert.equal(hideRes.success, true)
  assert.equal(hideRes.data.removedCount, 5)
  assert.equal(env.dbData.ss[0].ss_xx.huifunb, 0) // 对外可见数从 5 变为 0
  assert.equal(env.dbData.post_comments[0].status, 'banned_by_admin')
  assert.equal(env.dbData.post_comments[0].userDeleted, true)

  // 3. 管理员恢复该分支
  const restoreRes = await adminAction.main({
    action: 'restoreComment',
    commentId: 'root_u_del',
    reason: '核实后解除屏蔽'
  })
  assert.equal(restoreRes.success, true)
  // 核心铁律断言：状态绝不可变为 normal，必须恢复为 deleted_by_user
  assert.equal(restoreRes.data.status, 'deleted_by_user')
  assert.equal(restoreRes.data.userDeleted, true)
  // 核心计数断言：补回数严格等于存活子回复数 5，帖子 huifunb 严格从 0 补回为 5
  assert.equal(restoreRes.data.restoredCount, 5)
  assert.equal(env.dbData.ss[0].ss_xx.huifunb, 5)
  assert.equal(env.dbData.post_comments[0].status, 'deleted_by_user')

  // 4. getComments 读取检验：绝对不可恢复原文，呈现安全占位
  const readRes = await getComments.main({
    action: 'getComments',
    postId: 'post_del_restore',
    schoolId: 'tjarts'
  })
  assert.equal(readRes.success, true)
  assert.equal(readRes.comments.length, 1)
  const renderedComment = readRes.comments[0]
  assert.equal(renderedComment.status, 'deleted_by_user')
  assert.ok(renderedComment.content === '* 该回复已被本人删除 *' || renderedComment.content === '* 该回复已被作者删除 *' || renderedComment.content === '该评论已删除')
  assert.notEqual(renderedComment.content, '这是用户自删的秘密原文内容')
  assert.equal(renderedComment.canReply, false)
  assert.equal(renderedComment.replyCount, 5)
  assert.equal(renderedComment.previewReplies.length, 3) // 默认拉取前 3 条存活预览
})

test('【评论 V2 治理】七、生命周期交叉：父评论隐藏期间子回复自删与新增限制', async () => {
  // 验证要点：
  // 1. 父评论隐藏期间，用户删除正常二级回复：replyCount 减 1，但 huifunb 绝不重复扣减！
  // 2. 父评论隐藏期间，尝试新增二级回复：fbpl 事务内拦截抛出 PARENT_COMMENT_UNAVAILABLE！
  // 3. 父评论为 deleted_by_user 时，用户删除二级回复：正常扣减 huifunb！
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_hq', userId: 'user_hq', _openid: 'hq_openid', homeSchoolId: 'tjarts', phone: '13800000001', userinfo: { username: '总部', userphoto: '/avatar.png' } },
      { _id: 'u_user_c', userId: 'user_child', _openid: 'child_openid', homeSchoolId: 'tjarts', phone: '13800000002', userinfo: { username: '子评论作者', userphoto: '/avatar.png' } },
      { _id: 'u_user_new', userId: 'user_new', _openid: 'new_openid', homeSchoolId: 'tjarts', phone: '13800000003', userinfo: { username: '新用户', userphoto: '/avatar.png' } }
    ],
    schools: [{ _id: 'tjarts', schoolId: 'tjarts', status: 'active' }],
    admin_roles: [
      { _id: 'r_hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_hq', role: 'hq_admin', schoolId: '*', active: true }
    ],
    ss: [
      {
        _id: 'post_cross',
        schoolId: 'tjarts',
        ss_xx: { schoolId: 'tjarts', lzid: 'user_lz', huifunb: 2 }
      }
    ],
    post_comments: [
      {
        _id: 'root_cross',
        postId: 'post_cross',
        schoolId: 'tjarts',
        authorUserId: 'user_author',
        level: 1,
        content: '根评论',
        status: 'banned_by_admin', // 父评论已被管理员隐藏
        replyCount: 2,
        createdAt: 1000
      },
      {
        _id: 'rep_cross_1',
        postId: 'post_cross',
        schoolId: 'tjarts',
        rootCommentId: 'root_cross',
        authorUserId: 'user_child',
        level: 2,
        content: '子回复1',
        status: 'normal',
        createdAt: 1100
      },
      {
        _id: 'rep_cross_2',
        postId: 'post_cross',
        schoolId: 'tjarts',
        rootCommentId: 'root_cross',
        authorUserId: 'user_child',
        level: 2,
        content: '子回复2',
        status: 'normal',
        createdAt: 1200
      }
    ],
    admin_logs: []
  }, 'child_openid')

  const { deleteFunc, fbpl } = loadCloudModules(env.cloud)
  deleteFunc._private._setTrustedConfig({ commentsV2: true })
  fbpl._private._setTrustedConfig({ commentsV2: true })

  // 1. 父评论隐藏期间，用户删除正常二级回复 rep_cross_1
  // 预期：replyCount 从 2 减为 1，但帖子 huifunb 绝不扣减（保持 2，变动量为 0）
  const delChildRes = await deleteFunc.main({
    action: 'deleteComment',
    commentId: 'rep_cross_1',
    postId: 'post_cross',
    schoolId: 'tjarts'
  })
  assert.equal(delChildRes.success, true)
  assert.equal(delChildRes.remainingReplies, 1)
  assert.equal(env.dbData.post_comments[0].replyCount, 1)
  assert.equal(env.dbData.ss[0].ss_xx.huifunb, 2) // huifunb 未被重复扣减！

  // 2. 父评论隐藏期间，尝试新增二级回复
  // 预期：被拦截，返回 PARENT_COMMENT_UNAVAILABLE
  env.setOpenid('new_openid')
  const addReplyRes = await fbpl.main({
    postId: 'post_cross',
    schoolId: 'tjarts',
    level: 2,
    rootCommentId: 'root_cross',
    content: '想在被封禁的根评论下发言',
    clientToken: 'token_new_rep_1'
  })
  assert.equal(addReplyRes.success, false)
  assert.equal(addReplyRes.errCode, 'PARENT_COMMENT_UNAVAILABLE')

  // 3. 将根评论改为用户已删除但子回复存活状态 (status: 'deleted_by_user')
  env.dbData.post_comments[0].status = 'deleted_by_user'
  env.dbData.post_comments[0].userDeleted = true
  // 此时子回复 rep_cross_2 对外可见，用户删除 rep_cross_2
  env.setOpenid('child_openid')
  const delChildUnderUserDel = await deleteFunc.main({
    action: 'deleteComment',
    commentId: 'rep_cross_2',
    postId: 'post_cross',
    schoolId: 'tjarts'
  })
  assert.equal(delChildUnderUserDel.success, true)
  assert.equal(delChildUnderUserDel.remainingReplies, 0)
  assert.equal(env.dbData.post_comments[0].replyCount, 0)
  assert.equal(env.dbData.ss[0].ss_xx.huifunb, 1) // 正常扣减 1，从 2 变为 1
})

test('14. 管理员违规屏蔽置顶评论时，帖子的 pinnedCommentId 在事务内同步自动清空', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_hq', userId: 'user_hq', _openid: 'openid_hq' },
      { _id: 'u_author', userId: 'user_author', _openid: 'openid_author' }
    ],
    admin_roles: [
      { _id: 'r_hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_hq', role: 'hq_admin', schoolId: '*', active: true }
    ],
    schools: [
      { _id: 'tjarts', schoolId: 'tjarts', status: 'active' }
    ],
    ss: [
      {
        _id: 'post_gov_pin',
        schoolId: 'tjarts',
        pinnedCommentId: 'cmt_pinned_violation',
        ss_xx: { huifunb: 1, pinnedCommentId: 'cmt_pinned_violation' }
      }
    ],
    post_comments: [
      {
        _id: 'cmt_pinned_violation',
        postId: 'post_gov_pin',
        schoolId: 'tjarts',
        authorUserId: 'user_author',
        level: 1,
        status: 'normal',
        replyCount: 0,
        content: '置顶违规内容'
      }
    ]
  }, 'openid_hq')

  const { adminAction } = loadCloudModules(env.cloud)
  adminAction._private._setTrustedConfig({ commentsV2: true })

  const res = await adminAction.main({
    action: 'hideComment',
    postId: 'post_gov_pin',
    commentId: 'cmt_pinned_violation',
    reason: '违规推广',
    schoolId: 'tjarts'
  })
  assert.equal(res.success, true)
  assert.equal(env.dbData.post_comments[0].status, 'banned_by_admin')
  // 关键断言：pinnedCommentId 自动被清空为 null
  assert.equal(env.dbData.ss[0].pinnedCommentId, null)
})



test('【评论 V2 治理】管理员违规删除评论后，作者收到含原因的站内通知', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_hq', userId: 'user_hq', _openid: 'hq_openid', message: [] },
      { _id: 'u_author', userId: 'user_bad', _openid: 'bad_openid', message: [] }
    ],
    schools: [{ _id: 'school-A', schoolId: 'school-A', status: 'active' }],
    admin_roles: [
      { _id: 'r_hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'user_hq', role: 'hq_admin', schoolId: '*', active: true }
    ],
    ss: [{
      _id: 'post_notice',
      schoolId: 'school-A',
      ss_xx: { schoolId: 'school-A', lzid: 'author_A', nr: '原帖标题', huifunb: 1 }
    }],
    post_comments: [{
      _id: 'c_notice',
      postId: 'post_notice',
      schoolId: 'school-A',
      authorUserId: 'user_bad',
      level: 1,
      status: 'normal',
      content: '违规评论内容'
    }]
  })
  const { adminAction } = loadCloudModules(env.cloud)
  env.setOpenid('hq_openid')

  const res = await adminAction.main({
    action: 'deleteComment',
    commentId: 'c_notice',
    postId: 'post_notice',
    schoolId: 'school-A',
    reason: '发布广告'
  })
  assert.equal(res.success, true)

  const author = env.dbData.users.find(u => u.userId === 'user_bad')
  const notices = (author.message || []).filter(m => m && m.type === 'comment_moderation')
  assert.equal(notices.length, 1, '删除评论必须通知作者')
  assert.equal(notices[0].commentId, 'c_notice')
  assert.equal(notices[0].reason, '发布广告')
  assert.equal(notices[0].content, '违规评论内容')
  assert.equal(notices[0].read, false)
})
