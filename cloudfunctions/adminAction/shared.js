const base = require('./base')
const { authorize, canRoleAction } = require('./capabilities')
const { POST_COLLECTIONS, ROLE_PAGE_SIZE, ROLE_PERMISSIONS, V2_CONTENT_ACTIONS, V2_CONTEXT_PERMISSION, V2_ROLES, _, bumpForDocumentId, commentCount, db } = base

function text(value, max) {
  if (value === null || value === undefined) return ''
  const str = String(value).trim()
  return str.slice(0, max || 256)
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

function isCollectionNotExistError(error) {
  if (!error) return false
  const errCode = error.errCode !== undefined ? error.errCode : error.code
  const rawMsg = String((error && (error.errMsg || error.message)) || error || '').toLowerCase()
  return errCode === -502005 || errCode === '-502005' || errCode === 'DATABASE_COLLECTION_NOT_EXIST' ||
    rawMsg.includes('-502005') || rawMsg.includes('collection not exist') || rawMsg.includes('table not exist') ||
    rawMsg.includes('resourcenotfound')
}

async function ensureCollection(db, collectionName) {
  if (db && typeof db.createCollection === 'function') {
    try {
      await db.createCollection(collectionName).catch(() => {})
    } catch (_) {}
  }
}

function schoolIdOf(value) {
  const schoolId = text(value, 64)
  return schoolId
}

function postSchoolId(post) {
  return schoolIdOf(post && (post.schoolId || (post.ss_xx && post.ss_xx.schoolId)))
}

function targetAuthorId(post) {
  return text(post && (post.userId || post.authorId || (post.ss_xx && (post.ss_xx.userId || post.ss_xx.authorId || post.ss_xx.lzid))), 128)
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
    userId: user.userId,
    schoolId: schoolIdOf(user.schoolId),
    userinfo: {
      username: text(user.userinfo && user.userinfo.username, 80),
      userphoto: text(user.userinfo && user.userinfo.userphoto, 512),
      gender: text(user.userinfo && user.userinfo.gender, 20)
    },
    violationCount: Number(user.weiguinb) || 0,
    postCount: 0,
    commentCount: Array.isArray(user.pinglunguode) ? user.pinglunguode.length : 0,
    logintime: user.logintime,
    createdAt: user.createdAt
  })
}

// 到期判定：active=true 但 expiresAt 已过，视为已过期（不再生效）
function expiryState(item) {
  const now = Date.now()
  const expiresAt = Number(item && item.expiresAt)
  const expired = Boolean(item && item.active === true && expiresAt > 0 && expiresAt <= now)
  return { expired, effectiveActive: Boolean(item && item.active === true) && !expired }
}

function publicRestriction(item) {
  const state = expiryState(item)
  return safe({
    _id: item._id, scopeSchoolId: item.scopeSchoolId, type: item.type, active: item.active === true,
    expired: state.expired, effectiveActive: state.effectiveActive,
    startsAt: item.startsAt, expiresAt: item.expiresAt, reason: item.reason, createdAt: item.createdAt,
    endedAt: item.endedAt
  })
}

async function activeGlobalRestriction(userId) {
  let result
  try {
    result = await db.collection('user_restrictions').where({ userId, active: true }).limit(100).get()
  } catch (error) {
    return null
  }
  const now = Date.now()
  return (result.data || []).find(item => (item.scopeSchoolId === '*' || !item.scopeSchoolId) &&
    ['global_ban', 'emergency_freeze'].includes(item.type) && (!Number(item.expiresAt) || Number(item.expiresAt) > now)) || null
}

function permission(role, action) {
  const { capabilityForAction, hasCapability } = require('./capabilities')
  if (capabilityForAction(action)) return hasCapability(role, action)
  const list = ROLE_PERMISSIONS[role] || []
  return list.includes(action)
}

function roleForSchool(roleRecord, schoolId) {
  if (!roleRecord) return null
  if (roleRecord.role === 'hq_admin') return roleRecord
  const list = Array.isArray(roleRecord.schoolRoles) ? roleRecord.schoolRoles : []
  const matched = list.find(item => item && item.schoolId === schoolId)
  return matched ? { userId: roleRecord.userId, role: matched.role, schoolId: matched.schoolId, active: true } : null
}

async function readActor(openid) {
  const result = await db.collection('users').where({ _openid: openid }).limit(1).get()
  return result.data && result.data[0]
}

// 控制台手工维护记录时常见 userId / schemaVersion 存成数字或字符串不一致，
// 这里统一做类型归一化，避免同一份授权因为类型不同被判为无权限。

function normalizeRoleRecord(record) {
  if (!record || typeof record !== 'object') return record
  const out = Object.assign({}, record)
  if (out.schemaVersion != null && typeof out.schemaVersion !== 'number') {
    const version = Number(out.schemaVersion)
    if (Number.isFinite(version)) out.schemaVersion = version
  }
  if (out.userId != null && typeof out.userId !== 'string') out.userId = String(out.userId)
  if (out.schoolId != null && typeof out.schoolId !== 'string') out.schoolId = String(out.schoolId)
  if (out.active === 'true') out.active = true
  if (out.startAt != null && out.startsAt == null) out.startsAt = Number(out.startAt)
  return out
}

async function readActiveRoleRecords(userId, actor) {
  const fetchPage = async (targetUserId) => {
    const records = []
    for (let offset = 0; ; offset += ROLE_PAGE_SIZE) {
      const page = await db.collection('admin_roles').where({ userId: targetUserId, active: true })
        .orderBy('_id', 'asc').skip(offset).limit(ROLE_PAGE_SIZE).get()
      const items = Array.isArray(page.data) ? page.data : []
      records.push(...items)
      if (items.length < ROLE_PAGE_SIZE) return records
    }
  }
  let records = await fetchPage(userId)
  if (!records.length) {
    // userId 在库里可能是数字也可能是字符串，补一次另一种类型
    const alternate = typeof userId === 'string' && /^\d+$/.test(userId)
      ? Number(userId)
      : (typeof userId === 'number' ? String(userId) : null)
    if (alternate !== null && alternate !== userId && !Number.isNaN(alternate)) {
      records = await fetchPage(alternate)
    }
  }
  return records.map(normalizeRoleRecord)
}

function validV2Grant(record, userId, now) {
  if (!record || record.active !== true || Number(record.schemaVersion) !== 2 ||
      record.subjectIdType !== 'userId' || String(record.userId || '') !== String(userId || '') ||
      !V2_ROLES.includes(record.role) || record.revokedAt != null) return false
  if (record.startsAt != null && (!Number.isFinite(record.startsAt) || record.startsAt > now)) return false
  if (record.expiresAt != null && (!Number.isFinite(record.expiresAt) || record.expiresAt <= now)) return false
  if (record.schoolIds != null) return false
  if (record.role === 'hq_admin') return record.schoolId === '*'
  return typeof record.schoolId === 'string' && record.schoolId.trim() === record.schoolId &&
    record.schoolId.length > 0 && record.schoolId !== '*'
}

function v2Context(records, userId, requestedSchoolId, now = Date.now()) {
  const valid = records.filter(record => validV2Grant(record, userId, now))
  const hq = valid.filter(record => record.role === 'hq_admin')
  const bySchool = new Map()
  valid.filter(record => record.role !== 'hq_admin').forEach(record => {
    const list = bySchool.get(record.schoolId) || []
    list.push(record)
    bySchool.set(record.schoolId, list)
  })
  // Ambiguous active grants fail closed for that school, including same-role duplicates.
  const schools = Array.from(bySchool.entries())
    .filter(([, grants]) => grants.length === 1)
    .map(([schoolId, grants]) => ({ schoolId, role: grants[0].role, permissions: [
      V2_CONTEXT_PERMISSION,
      // 小主持只需要置顶能力；内容治理读取权限只给大主持，避免权限大于界面
      'getHostPinStatus', 'pinHostPost', 'cancelHostPin',
      ...(grants[0].role === 'big_host'
        ? ['listHostPosts', 'getHostPost', 'listHostPostLogs', 'hideHostPost', 'restoreHostPost']
        : [])] }))
    .sort((a, b) => a.schoolId.localeCompare(b.schoolId))
  const selected = schools.find(item => item.schoolId === requestedSchoolId) || null
  return { isHqAdmin: hq.length === 1, schools, selectedSchoolId: selected && selected.schoolId || null,
    selectedRole: selected && selected.role || null,
    permissions: hq.length === 1 ? [V2_CONTEXT_PERMISSION, ...V2_CONTENT_ACTIONS]
      : selected ? selected.permissions : [] }
}

function v2Permission(context, permissionName, schoolId) {
  if (!context || ![V2_CONTEXT_PERMISSION, ...V2_CONTENT_ACTIONS].includes(permissionName)) return false
  if (context.isHqAdmin === true) return true
  if (permissionName === 'listHostPinHistory') {
    return context.isHqAdmin === true || context.schools.some(item => item.schoolId === schoolId)
  }
  if (permissionName === 'suggestHostPost') {
    return context.schools.some(item => item.schoolId === schoolId && ['small_host', 'big_host'].includes(item.role))
  }
  if (permissionName === 'listHostSuggestions' || permissionName === 'resolveHostSuggestion') {
    return context.schools.some(item => item.schoolId === schoolId && item.role === 'big_host')
  }
  if (permissionName === 'listMyHostSuggestions') {
    return context.schools.some(item => !schoolId || item.schoolId === schoolId)
  }
  return context.schools.some(item => item.schoolId === schoolId && item.permissions.includes(permissionName))
}

function ordinaryHostPost(post) {
  const detail = post && post.ss_xx || {}
  return post && post.postType !== 'order' && !text(detail.orderdetail && detail.orderdetail.openlocationtitle, 128)
}

function hostPostView(post) {
  const detail = post.ss_xx || {}
  const hiddenByReports = Number(Array.isArray(detail.jubao) && detail.jubao[1]) >= 10
  return { _id: post._id, schoolId: postSchoolId(post), postType: post.postType || 'post',
    time: post.time || null, status: post.status || (hiddenByReports ? 'hidden' : ''),
    moderationStatus: post.moderationStatus || (hiddenByReports ? 'hidden' : ''),
    moderationReasonPublic: text(post.moderationReasonPublic || (hiddenByReports ? '累计举报达到10次，帖子已隐藏' : ''), 500) || '',
    moderatedAt: Number.isInteger(post.moderatedAt) ? post.moderatedAt : null,
    checked: detail.checked, ss_xx: { nr: text(detail.nr, 20000),
      tp: Array.isArray(detail.tp) ? detail.tp.slice(0, 9) : [],
      username: text(detail.username, 80), userphoto: text(detail.userphoto, 512) } }
}

async function syncAuthorModerationState(db, _, { postId, authorId, action, reason, schoolId, appealId, decision, now, content }) {
  if (!authorId) return
  try {
    const authorResult = await db.collection('users').where({ userId: authorId }).limit(1).get()
    const owner = authorResult.data && authorResult.data[0]
    if (!owner) return

    const isHide = action === 'hideHostPost' || action === 'hidePost' || (action === 'resolveHostSuggestion' && decision === 'adopt')
    const isRestore = action === 'restoreHostPost' || action === 'restorePost' || (action === 'processAppeal' && decision === 'approved')

    const postContent = text(content, 2000) || ''

    const messages = Array.isArray(owner.message) ? owner.message.slice() : []
    let notification = null
    let eventId = ''

    if (action === 'processAppeal') {
      eventId = `appeal:${appealId}:${decision}`
      const existingIdx = messages.findIndex(m => m && m.id === eventId)
      notification = {
        id: eventId, type: 'post_moderation',
        postId, ssid: postId, postType: 'ss', schoolId: schoolId || '', time: now || Date.now(),
        moderationAction: decision === 'approved' ? 'appeal_approved' : 'appeal_rejected',
        moderationReason: reason,
        name: decision === 'approved' ? '帖子已恢复展示' : '帖子申诉未通过',
        plnr: reason, ywnr: postContent, nr: postContent
      }
      if (existingIdx !== -1) {
        messages[existingIdx] = notification
      } else {
        messages.push(notification)
      }
    } else if (isHide || isRestore) {
      const modAction = isHide ? 'hideHostPost' : 'restoreHostPost'
      eventId = `mod:${postId}:${modAction}`
      const existingIdx = messages.findIndex(m => m && (m.id === eventId || (m.postId === postId && m.type === 'post_moderation' && m.moderationAction === (isHide ? 'hidden' : 'restored'))))
      notification = {
        id: eventId, type: 'post_moderation',
        postId, ssid: postId, postType: 'ss', schoolId: schoolId || '', time: now || Date.now(),
        moderationAction: isHide ? 'hidden' : 'restored',
        moderationReason: reason,
        name: isHide ? '帖子已隐藏' : '帖子已恢复展示',
        plnr: reason, ywnr: postContent, nr: postContent
      }
      if (existingIdx !== -1) {
        messages[existingIdx] = notification
      } else {
        messages.push(notification)
      }
    }

    await db.collection('users').doc(owner._id).update({ data: { message: messages.slice(-99) } })

    try {
      await db.collection('user_notification_signals').doc(owner.userId).update({
        data: { version: _.inc(1), updatedAt: Date.now() }
      })
    } catch (sigError) {
      // 容错降级
    }
  } catch (err) {
    console.warn('作者数据同步及通知写入已容错降级:', err && err.message || err)
  }
}

async function notifyUserAppealResult(db, _, { targetUserId, appealId, decision, reason, restrictionId, schoolId, now }) {
  if (!targetUserId) return
  try {
    const userRes = await db.collection('users').where({ userId: targetUserId }).limit(1).get()
    const owner = userRes.data && userRes.data[0]
    if (!owner) return

    const messages = Array.isArray(owner.message) ? owner.message.slice() : []
    const eventId = `appeal_user:${appealId}:${decision}`
    const existingIdx = messages.findIndex(m => m && m.id === eventId)

    const isApprove = decision === 'approved'
    let appealDurationText = ''
    if (!isApprove && restrictionId) {
      try {
        const rDoc = await db.collection('user_restrictions').doc(restrictionId).get().catch(() => ({ data: null }))
        const rData = rDoc && rDoc.data
        if (rData) {
          if (rData.durationText) {
            appealDurationText = rData.durationText
          } else if (rData.expiresAt) {
            if (rData.expiresAt > 4000000000000) {
              appealDurationText = '永久封禁'
            } else {
              const diffMs = Math.max(0, rData.expiresAt - (rData.startsAt || rData.createdAt || (now || Date.now())))
              const days = Math.round(diffMs / (24 * 60 * 60 * 1000))
              appealDurationText = days >= 1 ? `维持封禁${days}天` : '维持封禁限制'
            }
          }
        }
      } catch (_) {}
    }
    const notification = {
      id: eventId,
      type: 'user_restriction',
      subType: isApprove ? 'appeal_approved' : 'appeal_rejected',
      appealDecision: decision,
      appealId,
      restrictionId: restrictionId || '',
      schoolId: schoolId || (owner.homeSchoolId || owner.schoolId || 'all'),
      name: isApprove ? '账号已恢复正常' : '账号申诉未通过',
      reason: reason || (isApprove ? '经复核符合规范，已恢复权限' : '未符合解除条件，维持原有管控决定'),
      scopeDesc: isApprove ? '全部发帖与互动功能已恢复正常' : '校园社区互动与发帖功能受限中',
      durationText: appealDurationText,
      plnr: isApprove
        ? `您的账号已恢复正常：${reason || '管理员已恢复正常权限'}`
        : `您的账号申诉未通过：${reason || '未符合解除条件，维持原有管控决定'}${appealDurationText ? `（${appealDurationText}）` : ''}`,
      content: isApprove ? '全部发帖与互动功能已恢复正常' : '校园社区互动与发帖功能受限中',
      moderationReason: reason || '',
      time: now || Date.now(),
      read: false
    }

    if (existingIdx !== -1) {
      messages[existingIdx] = notification
    } else {
      messages.push(notification)
    }

    await db.collection('users').doc(owner._id).update({
      data: { message: messages.slice(-99) }
    })

    if (typeof bumpForDocumentId === 'function') {
      bumpForDocumentId(db, owner._id).catch(() => {})
    }
  } catch (err) {
    console.warn('账号申诉结果通知写入已容错降级:', err && err.message || err)
  }
}

async function notifyUserCommentAppealResult(db, _, { targetUserId, commentId, postId, appealId, decision, reason, schoolId, now }) {
  if (!targetUserId) return
  try {
    const userRes = await db.collection('users').where({ userId: targetUserId }).limit(1).get()
    const owner = userRes.data && userRes.data[0]
    if (!owner) return

    const messages = Array.isArray(owner.message) ? owner.message.slice() : []
    const eventId = `comment_appeal:${appealId}:${decision}`
    const existingIdx = messages.findIndex(m => m && m.id === eventId)

    const isApprove = decision === 'approved'
    const notification = {
      id: eventId,
      type: 'comment_moderation',
      subType: isApprove ? 'appeal_approved' : 'appeal_rejected',
      moderationAction: isApprove ? 'restored' : 'appeal_rejected',
      appealDecision: decision,
      appealId,
      commentId: commentId || '',
      postId: postId || '',
      schoolId: schoolId || (owner.homeSchoolId || owner.schoolId || ''),
      name: isApprove ? '评论已恢复展示' : '评论申诉未通过',
      reason: reason || (isApprove ? '经复核符合规范，已恢复展示' : '未符合解除条件，维持原有处置决定'),
      moderationReason: reason || (isApprove ? '经复核符合规范，已恢复展示' : '未符合解除条件，维持原有处置决定'),
      plnr: isApprove ? `您的评论已恢复展示：${reason || '管理员已恢复正常权限'}` : `您的评论申诉未通过：${reason || '维持原有处置决定'}`,
      content: isApprove ? '评论已恢复正常展示' : '维持原有处置决定',
      time: now || Date.now(),
      read: false
    }

    if (existingIdx !== -1) {
      messages[existingIdx] = notification
    } else {
      messages.push(notification)
    }

    await db.collection('users').doc(owner._id).update({
      data: { message: messages.slice(-99) }
    })

    try {
      await db.collection('user_notification_signals').doc(owner.userId).update({
        data: { version: _.inc(1), updatedAt: Date.now() }
      })
    } catch (_) {}

    if (typeof bumpForDocumentId === 'function') {
      bumpForDocumentId(db, owner._id).catch(() => {})
    }
  } catch (err) {
    console.warn('评论申诉结果通知写入已容错降级:', err && err.message || err)
  }
}

async function notifyCommentAuthorModerated(db, _, { authorUserId, commentId, postId, postTitle, commentContent, reason, isReply, targetName, imgs, schoolId, now }) {
  if (!authorUserId) return
  try {
    const userRes = await db.collection('users').where({ userId: authorUserId }).limit(1).get()
    const owner = userRes.data && userRes.data[0]
    if (!owner) return

    const messages = Array.isArray(owner.message) ? owner.message.slice() : []
    const eventId = `comment_mod:${commentId}:banned`
    const existingIdx = messages.findIndex(m => m && m.id === eventId)

    const notification = {
      id: eventId,
      type: 'comment_moderation',
      subType: 'comment_banned',
      commentId,
      postId,
      schoolId: schoolId || (owner.homeSchoolId || owner.schoolId || ''),
      name: isReply ? '回复违规下架' : '评论违规下架',
      moderationAction: 'hidden',
      reason: reason || '经审核含有违规内容，已下架处理',
      moderationReason: reason || '经审核含有违规内容，已下架处理',
      content: commentContent || '',
      plnr: commentContent || '',
      draftText: commentContent || '',
      postTitle: postTitle || '原帖内容',
      ywnr: postTitle || '原帖内容',
      isReply: Boolean(isReply),
      replyTargetName: targetName || '',
      imgs: Array.isArray(imgs) ? imgs : [],
      time: now || Date.now(),
      read: false
    }

    if (existingIdx !== -1) {
      messages[existingIdx] = notification
    } else {
      messages.push(notification)
    }

    await db.collection('users').doc(owner._id).update({
      data: { message: messages.slice(-99) }
    })

    try {
      await db.collection('user_notification_signals').doc(owner.userId).update({
        data: { version: _.inc(1), updatedAt: Date.now() }
      })
    } catch (_) {}

    if (typeof bumpForDocumentId === 'function') {
      bumpForDocumentId(db, owner._id).catch(() => {})
    }
  } catch (err) {
    console.warn('评论作者违规下架通知写入已容错降级:', err && err.message || err)
  }
}

async function readAllowedSchools() {
  const ids = new Set()
  for (let offset = 0; ; offset += ROLE_PAGE_SIZE) {
    const result = await db.collection('schools').where({ status: _.in(['active', 'preparing']) })
      .orderBy('_id', 'asc').skip(offset).limit(ROLE_PAGE_SIZE).get()
    const rows = Array.isArray(result.data) ? result.data : []
    rows.forEach(row => {
      const id = row && (row.id || row.schoolId || row._id)
      if (typeof id === 'string' && id) ids.add(id)
    })
    if (rows.length < ROLE_PAGE_SIZE) return ids
  }
}

async function readRole(actor, roleRecords) {
  if (!actor || !actor.userId) return null
  const records = roleRecords || await readActiveRoleRecords(actor.userId)
  const hasSchoolGrant = records.some(item => item && item.schemaVersion === 2 && item.role !== 'hq_admin')
  const allowedSchools = hasSchoolGrant ? await readAllowedSchools().catch(() => new Set()) : new Set()
  const context = v2Context(records.filter(item => item && item.schemaVersion === 2 &&
    (item.role === 'hq_admin' || allowedSchools.has(item.schoolId))), actor.userId, '')
  if (context.isHqAdmin) return { userId: actor.userId, role: 'hq_admin', schoolIds: ['*'], active: true }
  if (context.schools.length > 0) {
    const primary = context.schools.find(item => item.role === 'big_host') || context.schools[0]
    return {
      userId: actor.userId,
      role: primary.role,
      schoolRoles: context.schools,
      schoolIds: context.schools.map(item => item.schoolId),
      active: true
    }
  }
  return null
}

function actionSchool(event) {
  return text(event.schoolId, 64)
}

function scopeError(roleRecord, action, schoolId) {
  return authorize(roleRecord, action, schoolId)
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
  if (userId === null || userId === undefined || userId === '') return null
  const queryId = String(userId).trim().slice(0, 128)
  if (!queryId) return null

  // 1. 若是 AI 虚拟角色，非真实用户
  if (queryId.startsWith('ai:')) {
    return null
  }

  // 2. 优先通过文档主键 _id 读取 (针对旧数据或以 _id 作为发帖人标识的情况，必须用 doc)
  try {
    const docResult = await db.collection('users').doc(queryId).get()
    if (docResult && docResult.data) return docResult.data
  } catch (_) {}

  // 3. 字段复合匹配：userId, _openid, openid (兼容新旧多版本数据)
  const asNumber = Number(queryId)
  const isNumeric = !isNaN(asNumber) && String(asNumber) === queryId

  const orConditions = [
    { userId: queryId },
    { _openid: queryId },
    { openid: queryId }
  ]
  if (isNumeric) {
    orConditions.push({ userId: asNumber })
  }

  try {
    const result = await db.collection('users').where(_.or(orConditions)).limit(1).get()
    if (result && result.data && result.data[0]) return result.data[0]
  } catch (_) {}

  return null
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
    actorId: actor.userId,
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

function safeAnnouncement(item) {
  if (!item) return null
  return {
    _id: item._id || item.id,
    id: item._id || item.id,
    schoolId: schoolIdOf(item.schoolId),
    type: item.type === 'banner' ? 'banner' : 'notice',
    slot: typeof item.slot === 'string' ? item.slot.trim() : '',
    title: text(item.title, 100),
    content: text(item.content, 2000),
    imageUrl: typeof item.imageUrl === 'string' ? item.imageUrl.trim() : (typeof item.img === 'string' ? item.img.trim() : ''),
    targetUrl: typeof item.targetUrl === 'string' ? item.targetUrl.trim() : (typeof item.url === 'string' ? item.url.trim() : ''),
    targetType: item.targetType === 'miniprogram' ? 'miniprogram' : (item.targetType === 'h5' ? 'h5' : 'post'),
    appId: typeof item.appId === 'string' ? item.appId.trim() : (typeof item.Appid === 'string' ? item.Appid.trim() : ''),
    order: typeof item.order === 'number' ? item.order : 0,
    excludedSchools: Array.isArray(item.excludedSchools) ? item.excludedSchools.map(s => String(s).trim()).filter(Boolean) : [],
    startAt: Number(item.startAt) || null,
    endAt: Number(item.endAt) || null,
    status: item.status || 'active',
    publisherRole: item.publisherRole || 'big_host',
    publisherUserId: item.publisherUserId || '',
    createdAt: item.createdAt || null,
    updatedAt: item.updatedAt || null,
    offlineAt: item.offlineAt || null,
    offlineReason: item.offlineReason ? text(item.offlineReason, 500) : '',
    reopenedAt: item.reopenedAt || null,
    reopenReason: item.reopenReason ? text(item.reopenReason, 500) : ''
  }
}

function generateFingerprint(content = '') {
  return String(content || '')
    .toLowerCase()
    .replace(/[^\u4e00-\u9fa5a-z0-9]/g, '')
    .slice(0, 200)
}

function getMonthRange(monthStr) {
  let year, month
  if (monthStr && /^\d{4}-\d{2}$/.test(monthStr)) {
    const parts = monthStr.split('-')
    year = Number(parts[0])
    month = Number(parts[1]) - 1
  } else {
    const now = new Date()
    year = now.getFullYear()
    month = now.getMonth()
  }
  const start = new Date(Date.UTC(year, month, 1, 0, 0, 0)).getTime()
  const end = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0)).getTime()
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`
  return { start, end, monthKey }
}

async function computeHostMetrics(userId, schoolId, start, end) {
  // 1. 真实拉新与转化
  const refRes = await db.collection('host_referral_events').where({
    inviterUserId: userId,
    schoolId,
    createdAt: _.and(_.gte(start), _.lt(end))
  }).count().catch(() => ({ total: 0 }))
  const referrals = refRes.total || 0

  const activeRefRes = await db.collection('host_referral_events').where({
    inviterUserId: userId,
    schoolId,
    hasActiveBehavior: true,
    createdAt: _.and(_.gte(start), _.lt(end))
  }).count().catch(() => ({ total: 0 }))
  const activeReferrals = activeRefRes.total || 0

  // 2. 统计周期内发帖数量、互助派单数量及获得互动（评论与点赞）
  const postsQuery = {
    authorId: userId,
    schoolId,
    status: 'active',
    moderationStatus: 'active',
    time: _.and(_.gte(start), _.lt(end))
  }
  const postRes = await db.collection('ss').where(postsQuery).count().catch(() => ({ total: 0 }))
  let totalPosts = postRes.total || 0

  let ordinaryPosts = 0
  let orders = 0
  let receivedLikes = 0
  let receivedComments = 0

  try {
    const queryObj = db.collection('ss').where(postsQuery)
    if (typeof queryObj.limit === 'function') {
      const postsList = []
      let skip = 0
      const pageSize = 100
      const maxScan = 500
      while (skip < maxScan) {
        let page
        if (typeof queryObj.skip === 'function') {
          page = await queryObj.skip(skip).limit(pageSize).get()
        } else {
          page = await queryObj.limit(pageSize).get()
        }
        const data = (page && Array.isArray(page.data)) ? page.data : []
        if (data.length === 0) break
        postsList.push(...data)
        if (data.length < pageSize || postsList.length >= totalPosts || typeof queryObj.skip !== 'function') break
        skip += data.length
      }
      if (totalPosts === 0 && postsList.length > 0) {
        totalPosts = postsList.length
      }
      for (const p of postsList) {
        if (p && p.postType === 'order') {
          orders++
        } else {
          ordinaryPosts++
        }
        const detail = (p && p.ss_xx) || {}
        const likes = (detail.dianzannb !== undefined && detail.dianzannb !== null && !Number.isNaN(Number(detail.dianzannb)))
          ? Math.max(0, Number(detail.dianzannb))
          : 0
        const comments = (detail.huifunb !== undefined && detail.huifunb !== null && !Number.isNaN(Number(detail.huifunb)))
          ? Math.max(0, Number(detail.huifunb))
          : 0
        receivedLikes += likes
        receivedComments += comments
      }
      if (totalPosts > (ordinaryPosts + orders)) {
        ordinaryPosts += (totalPosts - (ordinaryPosts + orders))
      }
    } else {
      ordinaryPosts = totalPosts
    }
  } catch (err) {
    ordinaryPosts = totalPosts
  }

  // 3. 治理互动
  const sugRes = await db.collection('moderation_suggestions').where({
    suggestedByUserId: userId,
    schoolId,
    createdAt: _.and(_.gte(start), _.lt(end))
  }).count().catch(() => ({ total: 0 }))
  const suggestions = sugRes.total || 0

  const adoptRes = await db.collection('moderation_suggestions').where({
    suggestedByUserId: userId,
    schoolId,
    decision: 'adopt',
    reviewedAt: _.and(_.gte(start), _.lt(end))
  }).count().catch(() => ({ total: 0 }))
  const adoptedSuggestions = adoptRes.total || 0

  return {
    referrals,
    activeReferrals,
    posts: totalPosts,
    ordinaryPosts,
    orders,
    receivedLikes,
    receivedComments,
    suggestions,
    adoptedSuggestions
  }
}

// Natural-month assessments are independent from the legacy KPI/manual evaluation.

module.exports = { text, requestIdOf, validObject, fail, ok, isCollectionNotExistError, ensureCollection, schoolIdOf, postSchoolId, targetAuthorId, schoolWhere, safe, safeUser, publicRestriction, expiryState, activeGlobalRestriction, permission, roleForSchool, readActor, normalizeRoleRecord, readActiveRoleRecords, validV2Grant, v2Context, v2Permission, ordinaryHostPost, hostPostView, syncAuthorModerationState, notifyUserAppealResult, notifyUserCommentAppealResult, notifyCommentAuthorModerated, readAllowedSchools, readRole, actionSchool, scopeError, getPost, getUser, postSnapshot, alreadyDone, logData, appendLog, duration, requiredReason, safeAnnouncement, generateFingerprint, getMonthRange, computeHostMetrics }
