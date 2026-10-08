const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command
const DEFAULT_SCHOOL_ID = 'tjarts'
const ROLES = ['super_admin', 'school_admin', 'school_moderator']
const ROLE_PERMISSIONS = {
  super_admin: ['*'],
  school_admin: [
    'dashboard', 'listUsers', 'getUser', 'listPendingPosts', 'reviewPost', 'hidePost',
    'softDeletePost', 'restorePost', 'listReports', 'resolveReport', 'restrictUser',
    'createGlobalBanRequest', 'emergencyFreeze', 'createAppeal', 'listAppeals', 'listLogs'
  ],
  school_moderator: [
    'dashboard', 'listPendingPosts', 'reviewPost', 'hidePost', 'listReports', 'resolveReport',
    'createGlobalBanRequest'
  ]
}
const POST_COLLECTIONS = ['ss', 'tianmeizhoubian']

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max || 256) : ''
}

function requestIdOf(event, openid, action) {
  return text(event.requestId, 128) || `${openid}:${action || 'unknown'}:${Date.now()}`
}

function validObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
}

function fail(code, message, requestId) {
  return { success: false, code, message: message || '', data: null, requestId }
}

function ok(data, requestId) {
  return { success: true, code: 'OK', message: '', data: data || {}, requestId }
}

function schoolIdOf(value) {
  const schoolId = text(value, 64)
  return schoolId
}

function postSchoolId(post) {
  return schoolIdOf(post && (post.schoolId || (post.ss_xx && post.ss_xx.schoolId)))
}

function targetAuthorId(post) {
  return text(post && (post.authorId || (post.ss_xx && (post.ss_xx.authorId || post.ss_xx.lzid))), 128)
}

function schoolWhere(schoolId, where) {
  return _.and([where || {}, { schoolId }])
}

// 只剔除隐私字段，不把完整 users 记录下发给管理端。
function safe(value) {
  if (Array.isArray(value)) return value.map(safe)
  if (!value || typeof value !== 'object') return value
  const result = {}
  Object.keys(value).forEach(key => {
    if (key === '_openid' || key === 'openid' || key === 'phone' || key === 'mobile') return
    result[key] = safe(value[key])
  })
  return result
}

function safeUser(user) {
  if (!user) return null
  return safe({
    _id: user._id,
    schoolId: schoolIdOf(user.schoolId),
    userinfo: {
      username: text(user.userinfo && user.userinfo.username, 80),
      userphoto: text(user.userinfo && user.userinfo.userphoto, 512),
      gender: text(user.userinfo && user.userinfo.gender, 20)
    },
    ban: user.ban === true,
    violationCount: Number(user.weiguinb) || 0,
    postCount: Array.isArray(user.wenzhang) ? user.wenzhang.length : 0,
    commentCount: Array.isArray(user.pinglunguode) ? user.pinglunguode.length : 0,
    logintime: user.logintime,
    createdAt: user.createdAt
  })
}

function publicRestriction(item) {
  return safe({
    _id: item._id, scopeSchoolId: item.scopeSchoolId, type: item.type, active: item.active === true,
    startsAt: item.startsAt, expiresAt: item.expiresAt, reason: item.reason, createdAt: item.createdAt,
    endedAt: item.endedAt
  })
}

function permission(role, action) {
  const list = ROLE_PERMISSIONS[role] || []
  return list.includes('*') || list.includes(action)
}

function scopeIncludes(roleRecord, schoolId) {
  return roleRecord.role === 'super_admin' ||
    (Array.isArray(roleRecord.schoolIds) && roleRecord.schoolIds.includes(schoolId))
}

function roleForSchool(roleRecord, schoolId) {
  if (!roleRecord || !schoolId) return null
  if (roleRecord.role === 'super_admin') return roleRecord
  const records = roleRecord.roleRecords || [roleRecord]
  return records.find(item => item.role === 'school_admin' && scopeIncludes(item, schoolId)) ||
    records.find(item => item.role === 'school_moderator' && scopeIncludes(item, schoolId)) || null
}

// 保留全部学校范围；具体权限始终由目标学校的角色记录决定。
function mergeRoleRecords(records) {
  const first = records.find(item => item.role === 'school_admin') || records[0]
  const schoolIds = records.reduce((all, item) => all.concat(Array.isArray(item.schoolIds) ? item.schoolIds : []), [])
  return Object.assign({}, first, { schoolIds: Array.from(new Set(schoolIds)), roleRecords: records })
}

async function readActor(openid) {
  const result = await db.collection('users').where({ _openid: openid }).limit(1).get()
  return result.data && result.data[0]
}

async function readRole(actor) {
  if (!actor) return null
  const systemResult = await db.collection('system').doc('system01').get().catch(() => ({ data: null }))
  const legacyIds = systemResult.data && systemResult.data.system && systemResult.data.system.glids
  if (Array.isArray(legacyIds) && legacyIds.includes(actor._id)) {
    return { userId: actor._id, role: 'super_admin', schoolIds: [], source: 'system.glids', active: true }
  }
  const result = await db.collection('admin_roles').where({ userId: actor._id, active: true }).limit(10).get()
  const records = (result.data || []).filter(item => ROLES.includes(item.role))
  if (!records.length) return null
  if (records.some(item => item.role === 'super_admin')) {
    return Object.assign({}, records.find(item => item.role === 'super_admin'), { role: 'super_admin' })
  }
  return mergeRoleRecords(records)
}

function actionSchool(event) {
  return text(event.schoolId, 64)
}

function scopeError(roleRecord, action, schoolId) {
  if (!schoolId) return 'SCHOOL_MISSING'
  if (!roleRecord) return 'PERMISSION_DENIED'
  const schoolRole = roleForSchool(roleRecord, schoolId)
  if (!schoolRole) return 'SCHOOL_SCOPE_DENIED'
  if (!permission(schoolRole.role, action)) return 'PERMISSION_DENIED'
  return ''
}

async function getPost(id) {
  if (!text(id, 128)) return null
  for (const collectionName of POST_COLLECTIONS) {
    try {
      const result = await db.collection(collectionName).doc(id).get()
      if (result.data) return { collectionName, post: result.data }
    } catch (error) {
      // id may belong to the other post collection.
    }
  }
  return null
}

async function getUser(userId) {
  if (!text(userId, 128)) return null
  try {
    const result = await db.collection('users').doc(userId).get()
    return result.data || null
  } catch (error) {
    return null
  }
}

function postSnapshot(post) {
  return safe({
    _id: post && post._id,
    schoolId: postSchoolId(post),
    authorId: targetAuthorId(post),
    status: post && post.status,
    moderationStatus: post && post.moderationStatus,
    checked: post && post.ss_xx && post.ss_xx.checked,
    updatedAt: post && post.updatedAt
  })
}

async function alreadyDone(requestId, actorId) {
  if (!requestId) return null
  const result = await db.collection('admin_logs').where({ requestId, actorId }).limit(1).get()
  const log = result.data && result.data[0]
  return log ? (log.result || { duplicate: true, action: log.action }) : null
}

function logData(actor, role, action, requestId, target, before, after, schoolId, result) {
  return {
    requestId,
    actorId: actor._id,
    actorRole: (roleForSchool(role, schoolId) || role).role,
    action,
    target: target || {},
    schoolId: schoolId || '',
    before: safe(before || null),
    after: safe(after || null),
    result: safe(result || {}),
    createdAt: Date.now()
  }
}

async function appendLog(transaction, values) {
  await transaction.collection('admin_logs').add({ data: values })
}

function duration(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.min(number, 365 * 24 * 60 * 60 * 1000) : fallback
}

function requiredReason(value, message) {
  return text(value, 1000) || message || '请填写处理理由'
}

async function dashboard(event, role, requestId) {
  const requestedSchoolId = text(event.schoolId, 64)
  if (role.role !== 'super_admin' && !requestedSchoolId) {
    return fail('SCHOOL_SCOPE_DENIED', '请指定已授权学校', requestId)
  }
  const denied = requestedSchoolId ? scopeError(role, 'dashboard', requestedSchoolId) : ''
  if (denied) return fail(denied, '请指定已授权学校', requestId)
  const selectedRole = roleForSchool(role, requestedSchoolId) || role
  const scoped = Boolean(requestedSchoolId)
  const usersWhere = scoped ? schoolWhere(requestedSchoolId, {}) : {}
  const users = await db.collection('users').where(usersWhere).count()
  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)
  const todayWhere = { logintime: _.gte(startOfDay.getTime()) }
  const todayLoginUsers = await db.collection('users').where(scoped ? schoolWhere(requestedSchoolId, todayWhere) : todayWhere).count()
  let pendingPosts = 0
  let reports = 0
  for (const collectionName of POST_COLLECTIONS) {
    const pendingBase = { 'ss_xx.checked': _.in([false, 2]), status: _.nin(['hidden', 'deleted']), moderationStatus: _.nin(['hidden', 'deleted']) }
    const pendingWhere = scoped ? schoolWhere(requestedSchoolId, pendingBase) : pendingBase
    const reportWhere = scoped ? schoolWhere(requestedSchoolId, { 'ss_xx.jubao.1': _.gt(0) }) : { 'ss_xx.jubao.1': _.gt(0) }
    pendingPosts += (await db.collection(collectionName).where(pendingWhere).count()).total || 0
    reports += (await db.collection(collectionName).where(reportWhere).count()).total || 0
  }
  return ok({ role: selectedRole.role, schoolIds: role.role === 'super_admin' ? ['*'] : (role.schoolIds || []), permissions: ROLE_PERMISSIONS[selectedRole.role], schoolId: requestedSchoolId || null, stats: { users: users.total || 0, todayLoginUsers: todayLoginUsers.total || 0, pendingPosts, reports }, todayLoginUsers: todayLoginUsers.total || 0 }, requestId)
}

async function checkRestriction(event, actor, role, requestId) {
  const targetId = text(event.userId || event.targetUserId, 128) || actor._id
  const requestedSchoolId = text(event.schoolId, 64)
  if (targetId !== actor._id && (!role || (role.role !== 'super_admin' && scopeError(role, 'getUser', requestedSchoolId)))) return fail('PERMISSION_DENIED', '只能查询本人限制', requestId)
  const target = await getUser(targetId)
  if (!target) return fail('USER_NOT_FOUND', '用户不存在', requestId)
  const now = Date.now()
  const result = await db.collection('user_restrictions').where({ userId: targetId, active: true }).limit(100).get()
  const type = text(event.type, 32)
  const restrictions = (result.data || []).filter(item => {
    const expiresAt = Number(item.expiresAt)
    const inTime = !expiresAt || expiresAt > now
    const inSchool = item.scopeSchoolId === '*' || !requestedSchoolId || item.scopeSchoolId === requestedSchoolId
    const inType = !type || item.type === type || item.type === 'both' || item.type === 'global_ban' || item.type === 'emergency_freeze'
    return inTime && inSchool && inType
  }).map(publicRestriction)
  return ok({ restricted: restrictions.length > 0, restrictions }, requestId)
}

async function createAppeal(event, actor, role, requestId) {
  const targetId = event.targetUserId ? text(event.targetUserId, 128) : actor._id
  if (targetId !== actor._id && (!role || role.role !== 'super_admin')) return fail('PERMISSION_DENIED', '只能为本人申诉', requestId)
  const reason = requiredReason(event.reason, '请填写申诉理由')
  if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', reason, requestId)
  const duplicate = await alreadyDone(requestId, actor._id)
  if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
  const appeal = { targetUserId: targetId, restrictionId: text(event.restrictionId, 128), reason, evidence: safe(event.evidence || null), status: 'pending', createdBy: actor._id, createdAt: Date.now(), requestId }
  let added
  const actorRole = role || { role: 'user', schoolIds: [] }
  await db.runTransaction(async transaction => {
    added = await transaction.collection('appeals').add({ data: appeal })
    await appendLog(transaction, logData(actor, actorRole, 'createAppeal', requestId, { appealId: added._id }, null, { status: 'pending' }, '', { appealId: added._id, status: 'pending' }))
  })
  return ok({ appealId: added._id, status: 'pending' }, requestId)
}

async function getMyRestrictions(actor, requestId) {
  const result = await db.collection('user_restrictions').where({ userId: actor._id }).orderBy('createdAt', 'desc').limit(100).get()
  return ok({ restrictions: (result.data || []).map(publicRestriction) }, requestId)
}

async function listMyAppeals(actor, requestId) {
  const result = await db.collection('appeals').where({ targetUserId: actor._id }).orderBy('createdAt', 'desc').limit(100).get()
  return ok({ appeals: (result.data || []).map(item => safe({
    _id: item._id, restrictionId: item.restrictionId, reason: item.reason, evidence: item.evidence,
    status: item.status, createdAt: item.createdAt, processedAt: item.processedAt, processReason: item.processReason
  })) }, requestId)
}

async function listUsers(event, role, requestId) {
  const schoolId = actionSchool(event)
  const denied = scopeError(role, 'listUsers', schoolId)
  if (denied) return fail(denied, '无权访问该学校', requestId)
  const limit = Math.min(Math.max(Number(event.limit) || 20, 1), 100)
  const skip = Math.max(Number(event.skip) || 0, 0)
  const keyword = text(event.keyword, 64)
  let where = {}
  if (keyword) {
    const regexp = '.*' + keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '.*'
    where = _.or([
      { 'userinfo.username': db.RegExp({ regexp, options: 'i' }) },
      { schoolId: db.RegExp({ regexp, options: 'i' }) }
    ])
  }
  const result = await db.collection('users').where(schoolWhere(schoolId, where))
    .orderBy('logintime', 'desc').skip(skip).limit(limit)
    .field({ _id: true, schoolId: true, 'userinfo.username': true, 'userinfo.userphoto': true, 'userinfo.gender': true, ban: true, logintime: true, createdAt: true }).get()
  return ok({ users: (result.data || []).map(safeUser), schoolId }, requestId)
}

async function listPendingPosts(event, role, requestId) {
  const schoolId = actionSchool(event)
  const denied = scopeError(role, 'listPendingPosts', schoolId)
  if (denied) return fail(denied, '无权访问该学校', requestId)
  const result = []
  for (const collectionName of POST_COLLECTIONS) {
    const query = db.collection(collectionName).where(schoolWhere(schoolId, { 'ss_xx.checked': _.in([false, 2]) })).orderBy('time', 'desc').limit(100)
    const items = await query.get()
    result.push(...(items.data || []).filter(item => !['hidden', 'deleted'].includes(item.moderationStatus)).map(safe))
  }
  return ok({ posts: result.slice(0, 100), schoolId }, requestId)
}

async function main(event = {}, context) {
  const action = text(event.action, 64)
  const openid = cloud.getWXContext().OPENID
  const requestId = requestIdOf(event, openid || 'anonymous', action)
  if (!openid) return fail('UNAUTHENTICATED', '未登录', requestId)
  const actor = await readActor(openid)
  if (!actor) return fail('USER_NOT_FOUND', '用户不存在', requestId)
  const role = await readRole(actor)
  if (action === 'checkRestriction') return checkRestriction(event, actor, role, requestId)
  if (action === 'getMyRestrictions') return getMyRestrictions(actor, requestId)
  if (action === 'listMyAppeals') return listMyAppeals(actor, requestId)
  // 申诉是普通用户能力，必须在管理角色校验之前处理。
  if (action === 'createAppeal') return createAppeal(event, actor, role, requestId)
  if (!role || role.active === false) return fail('PERMISSION_DENIED', '无管理权限', requestId)

  if (action === 'getContext') {
    const schools = role.role === 'super_admin' ? ['*'] : (role.schoolIds || [])
    const requestedSchoolId = actionSchool(event)
    const selectedSchoolId = role.role === 'super_admin' ? requestedSchoolId : (schools.includes(requestedSchoolId) ? requestedSchoolId : schools[0])
    const selectedRole = role.role === 'super_admin' ? role : roleForSchool(role, selectedSchoolId)
    if (!selectedRole || !permission(selectedRole.role, 'dashboard')) return fail('PERMISSION_DENIED', '无管理权限', requestId)
    return ok({ role: selectedRole.role, schoolIds: schools, permissions: ROLE_PERMISSIONS[selectedRole.role] }, requestId)
  }
  if (action === 'dashboard') return dashboard(event, role, requestId)
  if (action === 'listUsers') return listUsers(event, role, requestId)
  if (action === 'getUser') {
    const user = await getUser(event.userId)
    if (!user) return fail('USER_NOT_FOUND', '用户不存在', requestId)
    const denied = scopeError(role, 'getUser', schoolIdOf(user.schoolId))
    return denied ? fail(denied, '无权访问该用户', requestId) : ok({ user: safeUser(user) }, requestId)
  }
  if (action === 'listPendingPosts') return listPendingPosts(event, role, requestId)

  const postActions = ['reviewPost', 'hidePost', 'softDeletePost', 'restorePost']
  if (postActions.includes(action)) {
    if (!text(event.postId || event.id, 128)) return fail('INVALID_ARGUMENT', '缺少帖子 ID', requestId)
    const found = await getPost(event.postId || event.id)
    if (!found) return fail('POST_NOT_FOUND', '帖子不存在', requestId)
    const schoolId = postSchoolId(found.post)
    const denied = scopeError(role, action, schoolId)
    if (denied) return fail(denied, '无权处理该学校帖子', requestId)
    const duplicate = await alreadyDone(requestId, actor._id)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    const before = postSnapshot(found.post)
    const now = Date.now()
    const update = { updatedAt: now }
    if (action === 'reviewPost') {
      const status = event.status === 1 || event.status === 'approved' ? 'approved' : (event.status === 2 || event.status === 'rejected' ? 'rejected' : '')
      if (!status) return fail('INVALID_ARGUMENT', '审核状态无效', requestId)
      if (status === 'rejected' && !text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写拒绝理由', requestId)
      update.moderationStatus = status
      update['ss_xx.checked'] = status === 'approved' ? 1 : 2
    } else if (action === 'hidePost') {
      if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写隐藏理由', requestId)
      update.moderationStatus = 'hidden'
      update.status = 'hidden'
    } else if (action === 'softDeletePost') {
      if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写删除理由', requestId)
      update.moderationStatus = 'deleted'
      update.status = 'deleted'
      update.deletedAt = now
      update.deletedReason = text(event.reason, 500)
    } else {
      update.moderationStatus = 'active'
      update.status = 'active'
      update.restoredAt = now
    }
    const after = Object.assign({}, before, { moderationStatus: update.moderationStatus, status: update.status, checked: update['ss_xx.checked'], updatedAt: now })
    const result = { postId: found.post._id, schoolId, moderationStatus: update.moderationStatus }
    await db.runTransaction(async transaction => {
      await transaction.collection(found.collectionName).doc(found.post._id).update({ data: update })
      await appendLog(transaction, logData(actor, role, action, requestId, { postId: found.post._id }, before, after, schoolId, result))
    })
    return ok(result, requestId)
  }

  if (action === 'listReports' || action === 'resolveReport') {
    const schoolId = actionSchool(event)
    const denied = scopeError(role, action, schoolId)
    if (denied) return fail(denied, '无权处理该学校举报', requestId)
    if (action === 'listReports') {
      const reports = []
      for (const collectionName of POST_COLLECTIONS) {
        const items = await db.collection(collectionName).where(schoolWhere(schoolId, { 'ss_xx.jubao.1': _.gt(0) })).limit(100).get()
        ;(items.data || []).forEach(post => reports.push({ postId: post._id, collectionName, schoolId: postSchoolId(post), reportCount: Number(post.ss_xx && post.ss_xx.jubao && post.ss_xx.jubao[1]) || 0, reportStatus: post.ss_xx && post.ss_xx.reportStatus }))
      }
      return ok({ reports }, requestId)
    }
    const found = await getPost(event.postId || event.id)
    if (!found) return fail('POST_NOT_FOUND', '帖子不存在', requestId)
    const realSchoolId = postSchoolId(found.post)
    if (realSchoolId !== schoolId) return fail('SCHOOL_SCOPE_DENIED', '学校范围不匹配', requestId)
    const decision = ['resolved', 'dismissed', 'escalated'].includes(event.status) ? event.status : ''
    if (!decision) return fail('INVALID_ARGUMENT', '举报处理状态无效', requestId)
    if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写举报处理理由', requestId)
    const duplicate = await alreadyDone(requestId, actor._id)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    const before = { reportStatus: found.post.ss_xx && found.post.ss_xx.reportStatus }
    const after = { reportStatus: decision }
    const result = { postId: found.post._id, reportStatus: decision, schoolId }
    await db.runTransaction(async transaction => {
      await transaction.collection(found.collectionName).doc(found.post._id).update({ data: { 'ss_xx.reportStatus': decision, updatedAt: Date.now() } })
      await appendLog(transaction, logData(actor, role, action, requestId, { postId: found.post._id }, before, after, schoolId, result))
    })
    return ok(result, requestId)
  }

  if (action === 'restrictUser' || action === 'restoreRestriction' || action === 'emergencyFreeze') {
    let target = null
    let existingRestriction = null
    if (action === 'restoreRestriction') {
      const restrictionId = text(event.restrictionId, 128)
      if (!restrictionId) return fail('INVALID_ARGUMENT', '缺少限制 ID', requestId)
      const restrictionResult = await db.collection('user_restrictions').doc(restrictionId).get().catch(() => ({ data: null }))
      existingRestriction = restrictionResult.data
      if (!existingRestriction) return fail('RESTRICTION_NOT_FOUND', '限制不存在', requestId)
      target = await getUser(existingRestriction.userId)
    } else {
      target = await getUser(event.userId)
    }
    if (!target) return fail('USER_NOT_FOUND', '用户不存在', requestId)
    let schoolId = action === 'restoreRestriction' && existingRestriction.scopeSchoolId
      ? existingRestriction.scopeSchoolId
      : actionSchool(event)
    if (action === 'emergencyFreeze') {
      if (!text(event.postId || event.id, 128)) return fail('INVALID_ARGUMENT', '紧急冻结必须提供证据帖子', requestId)
      const evidence = await getPost(event.postId || event.id)
      if (!evidence || targetAuthorId(evidence.post) !== target._id) return fail('EVIDENCE_MISMATCH', '证据帖子作者与目标用户不匹配', requestId)
      schoolId = postSchoolId(evidence.post)
    }
    const permissionAction = action === 'emergencyFreeze' ? 'emergencyFreeze' : 'restrictUser'
    const denied = scopeError(role, permissionAction, schoolId)
    if (denied) return fail(denied, '无权限制该用户', requestId)
    const duplicate = await alreadyDone(requestId, actor._id)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    const now = Date.now()
    const restrictionId = text(event.restrictionId, 128)
    const restriction = {
      userId: target._id,
      scopeSchoolId: action === 'emergencyFreeze' ? '*' : schoolId,
      type: action === 'emergencyFreeze' ? 'emergency_freeze' : (text(event.restrictionType || event.type, 32) || 'both'),
      reason: text(event.reason, 500),
      active: action !== 'restoreRestriction',
      startsAt: now,
      expiresAt: action === 'emergencyFreeze' ? now + 24 * 60 * 60 * 1000 : (event.expiresAt ? Number(event.expiresAt) : now + duration(event.durationMs, 7 * 24 * 60 * 60 * 1000)),
      createdBy: actor._id,
      createdAt: now,
      requestId
    }
    if (!text(event.reason, 500)) return fail('INVALID_ARGUMENT', requiredReason('', action === 'restoreRestriction' ? '请填写解除理由' : '请填写限制理由'), requestId)
    const result = { restrictionId: restrictionId || null, userId: target._id, scopeSchoolId: restriction.scopeSchoolId, type: restriction.type, active: restriction.active, expiresAt: restriction.expiresAt }
    await db.runTransaction(async transaction => {
      if (action === 'restoreRestriction' && restrictionId) {
        await transaction.collection('user_restrictions').doc(restrictionId).update({ data: { active: false, endedAt: now, endedBy: actor._id, updatedAt: now } })
      } else {
        const added = await transaction.collection('user_restrictions').add({ data: restriction })
        result.restrictionId = added._id
      }
      await appendLog(transaction, logData(actor, role, action, requestId, { userId: target._id }, null, result, schoolId, result))
    })
    return ok(result, requestId)
  }

  if (action === 'createGlobalBanRequest') {
    const target = await getUser(event.userId)
    if (!target) return fail('USER_NOT_FOUND', '用户不存在', requestId)
    let schoolId = actionSchool(event)
    if (event.postId || event.id) {
      const found = await getPost(event.postId || event.id)
      if (found) schoolId = postSchoolId(found.post)
    }
    const denied = scopeError(role, 'createGlobalBanRequest', schoolId)
    if (denied) return fail(denied, '无权提交该学校封禁申请', requestId)
    const duplicate = await alreadyDone(requestId, actor._id)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写全平台封禁申请理由', requestId)
    const request = { type: 'global_ban', targetUserId: target._id, sourceSchoolId: schoolId, evidencePostIds: Array.isArray(event.evidencePostIds) ? event.evidencePostIds.map(id => text(id, 128)).filter(Boolean).slice(0, 20) : [], reason: text(event.reason, 500), status: 'pending', createdBy: actor._id, createdAt: Date.now(), requestId }
    let added
    await db.runTransaction(async transaction => {
      added = await transaction.collection('moderation_requests').add({ data: request })
      await appendLog(transaction, logData(actor, role, 'createGlobalBanRequest', requestId, { requestId: added._id, userId: target._id }, null, { status: 'pending' }, schoolId, { moderationRequestId: added._id, status: 'pending' }))
    })
    return ok({ moderationRequestId: added._id, status: 'pending' }, requestId)
  }

  if (action === 'approveGlobalBan' || action === 'rejectGlobalBan') {
    if (!permission(role.role, 'manageAdminRoles') || role.role !== 'super_admin') return fail('PERMISSION_DENIED', '仅超级管理员可审批', requestId)
    const duplicate = await alreadyDone(requestId, actor._id)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    const moderationRequestId = text(event.moderationRequestId || event.requestIdTarget, 128)
    if (!moderationRequestId) return fail('INVALID_ARGUMENT', '缺少申请 ID', requestId)
    const decision = action === 'approveGlobalBan' ? 'approved' : 'rejected'
    if (decision === 'rejected' && !text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写驳回理由', requestId)
    const reqResult = await db.collection('moderation_requests').doc(moderationRequestId).get().catch(() => ({ data: null }))
    const request = reqResult.data
    if (!request) return fail('REQUEST_NOT_FOUND', '申请不存在', requestId)
    if (request.status !== 'pending') return fail('REQUEST_ALREADY_PROCESSED', '申请已处理', requestId)
    const result = { moderationRequestId, status: decision, targetUserId: request.targetUserId }
    await db.runTransaction(async transaction => {
      await transaction.collection('moderation_requests').doc(moderationRequestId).update({ data: { status: decision, processedBy: actor._id, processedAt: Date.now(), processReason: text(event.reason, 500) } })
      if (decision === 'approved') {
        await transaction.collection('user_restrictions').add({ data: { userId: request.targetUserId, scopeSchoolId: '*', type: 'global_ban', active: true, startsAt: Date.now(), expiresAt: event.expiresAt ? Number(event.expiresAt) : null, reason: request.reason, sourceRequestId: moderationRequestId, createdBy: actor._id, createdAt: Date.now(), requestId } })
      }
      await appendLog(transaction, logData(actor, role, action, requestId, { moderationRequestId }, { status: 'pending' }, { status: decision }, '', result))
    })
    return ok(result, requestId)
  }

  if (action === 'listAppeals' || action === 'processAppeal') {
    if (role.role !== 'super_admin') return fail('PERMISSION_DENIED', '仅超级管理员可处理申诉', requestId)
    if (action === 'listAppeals') {
      const result = await db.collection('appeals').orderBy('createdAt', 'desc').limit(100).get()
      return ok({ appeals: (result.data || []).map(safe) }, requestId)
    }
    const appealId = text(event.appealId, 128)
    const decision = ['approved', 'rejected'].includes(event.status) ? event.status : ''
    if (!appealId || !decision) return fail('INVALID_ARGUMENT', '申诉参数无效', requestId)
    if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写申诉处理理由', requestId)
    const duplicate = await alreadyDone(requestId, actor._id)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    const appealResult = await db.collection('appeals').doc(appealId).get().catch(() => ({ data: null }))
    if (!appealResult.data) return fail('APPEAL_NOT_FOUND', '申诉不存在', requestId)
    const result = { appealId, status: decision }
    await db.runTransaction(async transaction => {
      await transaction.collection('appeals').doc(appealId).update({ data: { status: decision, processedBy: actor._id, processedAt: Date.now(), processReason: text(event.reason, 500) } })
      if (decision === 'approved' && appealResult.data.restrictionId) {
        await transaction.collection('user_restrictions').doc(appealResult.data.restrictionId).update({ data: { active: false, endedAt: Date.now(), endedBy: actor._id } }).catch(() => {})
      }
      await appendLog(transaction, logData(actor, role, action, requestId, { appealId }, { status: appealResult.data.status }, { status: decision }, '', result))
    })
    return ok(result, requestId)
  }

  if (action === 'listLogs') {
    const schoolId = text(event.schoolId, 64)
    if (role.role !== 'super_admin' && !schoolId) return fail('SCHOOL_SCOPE_DENIED', '请指定已授权学校', requestId)
    if (schoolId) {
      const denied = scopeError(role, 'listLogs', schoolId)
      if (denied) return fail(denied, '无权查看该学校日志', requestId)
    } else if (!permission(role.role, 'listLogs')) return fail('PERMISSION_DENIED', '无权查看日志', requestId)
    const where = role.role === 'super_admin' && !schoolId ? {} : { schoolId }
    const result = await db.collection('admin_logs').where(where).orderBy('createdAt', 'desc').limit(Math.min(Math.max(Number(event.limit) || 100, 1), 100)).get()
    return ok({ logs: (result.data || []).map(safe) }, requestId)
  }

  if (action === 'listAdminRoles') {
    if (role.role !== 'super_admin') return fail('PERMISSION_DENIED', '仅超级管理员可查看管理员授权', requestId)
    const where = event.active === undefined ? {} : { active: event.active === true }
    const result = await db.collection('admin_roles').where(where).orderBy('createdAt', 'desc').limit(100).get()
    return ok({ roles: (result.data || []).map(item => safe({ _id: item._id, userId: item.userId, role: item.role, schoolIds: item.schoolIds || [], active: item.active === true, createdAt: item.createdAt, updatedAt: item.updatedAt })) }, requestId)
  }

  if (action === 'listGlobalBanRequests') {
    if (role.role !== 'super_admin') return fail('PERMISSION_DENIED', '仅超级管理员可查看全平台封禁申请', requestId)
    const where = ['pending', 'approved', 'rejected'].includes(event.status) ? { type: 'global_ban', status: event.status } : { type: 'global_ban' }
    const result = await db.collection('moderation_requests').where(where).orderBy('createdAt', 'desc').limit(100).get()
    return ok({ requests: (result.data || []).map(safe) }, requestId)
  }

  if (action === 'listUserRestrictions') {
    const targetUserId = text(event.userId || event.targetUserId, 128)
    const requestedSchoolId = text(event.schoolId, 64)
    if (requestedSchoolId) {
      const denied = scopeError(role, 'getUser', requestedSchoolId)
      if (denied) return fail(denied, '无权查看该学校用户限制', requestId)
    } else if (role.role !== 'super_admin' && !targetUserId) {
      return fail('INVALID_ARGUMENT', '请指定用户或学校', requestId)
    }
    let where = {}
    let targetSchoolId = ''
    if (targetUserId) {
      const target = await getUser(targetUserId)
      if (!target) return fail('USER_NOT_FOUND', '用户不存在', requestId)
      targetSchoolId = schoolIdOf(target.schoolId)
      if (role.role !== 'super_admin') {
        const denied = scopeError(role, 'getUser', requestedSchoolId || schoolIdOf(target.schoolId))
        if (denied) return fail(denied, '无权查看该用户限制', requestId)
      }
      where.userId = targetUserId
    } else if (requestedSchoolId) {
      where.scopeSchoolId = requestedSchoolId
    }
    const result = await db.collection('user_restrictions').where(where).orderBy('createdAt', 'desc').limit(100).get()
    const visibleScope = requestedSchoolId || (targetUserId && role.role !== 'super_admin' ? targetSchoolId : '')
    const visible = role.role === 'super_admin' || !visibleScope
      ? (result.data || [])
      : (result.data || []).filter(item => item.scopeSchoolId === visibleScope)
    return ok({ restrictions: visible.map(safe) }, requestId)
  }

  if (action === 'createAdminRole' || action === 'deactivateAdminRole') {
    if (role.role !== 'super_admin') return fail('PERMISSION_DENIED', '仅超级管理员可管理管理员', requestId)
    const duplicate = await alreadyDone(requestId, actor._id)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    const roleId = text(event.roleId, 128)
    if (action === 'deactivateAdminRole') {
      if (!roleId) return fail('INVALID_ARGUMENT', '缺少角色 ID', requestId)
      const current = await db.collection('admin_roles').doc(roleId).get().catch(() => ({ data: null }))
      if (!current.data) return fail('ROLE_NOT_FOUND', '角色不存在', requestId)
      await db.runTransaction(async transaction => { await transaction.collection('admin_roles').doc(roleId).update({ data: { active: false, updatedAt: Date.now(), updatedBy: actor._id } }); await appendLog(transaction, logData(actor, role, action, requestId, { roleId }, { active: true }, { active: false }, '', { roleId, active: false })) })
      return ok({ roleId, active: false }, requestId)
    }
    const userId = text(event.userId, 128)
    if (!userId) return fail('INVALID_ARGUMENT', '缺少用户 ID', requestId)
    const target = await getUser(userId)
    if (!target) return fail('USER_NOT_FOUND', '用户不存在', requestId)
    const assignedRole = text(event.role, 32)
    const schoolIds = Array.isArray(event.schoolIds) ? event.schoolIds.map(schoolIdOf).filter(Boolean).slice(0, 50) : []
    if (!['school_admin', 'school_moderator'].includes(assignedRole) || !schoolIds.length) return fail('INVALID_ARGUMENT', '管理员角色或学校范围无效', requestId)
    let added
    await db.runTransaction(async transaction => { added = await transaction.collection('admin_roles').add({ data: { userId, role: assignedRole, schoolIds, active: true, createdBy: actor._id, createdAt: Date.now(), updatedAt: Date.now() } }); await appendLog(transaction, logData(actor, role, action, requestId, { roleId: added._id, userId }, null, { role: assignedRole, schoolIds, active: true }, '', { roleId: added._id, active: true })) })
    return ok({ roleId: added._id, userId, role: assignedRole, schoolIds, active: true }, requestId)
  }

  return fail('UNKNOWN_ACTION', '不支持的管理操作', requestId)
}

exports.main = async (event = {}, context) => {
  try {
    return await main(validObject(event) ? event : {})
  } catch (error) {
    console.error('adminAction failed', error)
    const requestId = requestIdOf(event || {}, cloud.getWXContext().OPENID || 'anonymous', event && event.action)
    return fail('INTERNAL_ERROR', '管理操作失败', requestId)
  }
}

exports._private = { ROLE_PERMISSIONS, postSchoolId, safe, schoolIdOf, mergeRoleRecords, roleForSchool, scopeError }
