const cloud = require('wx-server-sdk')
const crypto = require('crypto')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command
const DEFAULT_SCHOOL_ID = 'tjarts'
const ROLES = ['super_admin', 'school_admin', 'school_moderator']
const V2_ROLES = ['hq_admin', 'big_host', 'small_host']
const V2_CONTEXT_PERMISSION = 'context.view'
const V2_CONTENT_ACTIONS = [
  'listHostPosts', 'getHostPost', 'hideHostPost', 'restoreHostPost', 'listHostPostLogs',
  'suggestHostPost', 'listHostSuggestions', 'resolveHostSuggestion', 'listMyHostSuggestions'
]
const ROLE_PAGE_SIZE = 100
const ROLE_PERMISSIONS = {
  super_admin: ['*'],
  school_admin: [
    'dashboard', 'listUsers', 'getUser', 'listPendingPosts', 'reviewPost', 'hidePost',
    'softDeletePost', 'restorePost', 'listReports', 'resolveReport', 'restrictUser',
    'createGlobalBanRequest', 'createAppeal', 'listAppeals', 'listLogs'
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
    userId: user.userId,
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

async function readActiveRoleRecords(userId) {
  const records = []
  for (let offset = 0; ; offset += ROLE_PAGE_SIZE) {
    const page = await db.collection('admin_roles').where({ userId, active: true })
      .orderBy('_id', 'asc').skip(offset).limit(ROLE_PAGE_SIZE).get()
    const items = Array.isArray(page.data) ? page.data : []
    records.push(...items)
    if (items.length < ROLE_PAGE_SIZE) return records
  }
}

function validV2Grant(record, userId, now) {
  if (!record || record.active !== true || record.schemaVersion !== 2 ||
      record.subjectIdType !== 'userId' || record.userId !== userId ||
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
    .map(([schoolId, grants]) => ({ schoolId, role: grants[0].role, permissions: [V2_CONTEXT_PERMISSION,
      'listHostPosts', 'getHostPost', 'listHostPostLogs',
      ...(grants[0].role === 'big_host' ? ['hideHostPost', 'restoreHostPost'] : [])] }))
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

async function syncAuthorModerationState(db, _, { postId, authorId, action, reason, schoolId, appealId, decision, now }) {
  if (!authorId) return
  try {
    const authorResult = await db.collection('users').where({ userId: authorId }).limit(1).get()
    const owner = authorResult.data && authorResult.data[0]
    if (!owner) return

    const articles = Array.isArray(owner.wenzhang) ? owner.wenzhang.slice() : []
    const article = articles.find(item => item && (item.id === postId || item.postId === postId))
    const isHide = action === 'hideHostPost' || (action === 'resolveHostSuggestion' && decision === 'adopt')
    const isRestore = action === 'restoreHostPost' || (action === 'processAppeal' && decision === 'approved')

    if (article) {
      if (isHide) {
        article.weigui = true
        article.moderationStatus = 'hidden'
        article.moderationReason = reason || ''
      } else if (isRestore) {
        article.weigui = false
        article.moderationStatus = 'active'
        article.moderationReason = ''
      }
    }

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
        name: decision === 'approved' ? '申诉已通过' : '申诉未通过',
        plnr: reason, liuyan: false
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
        name: isHide ? '帖子已隐藏' : '帖子已恢复',
        plnr: reason, liuyan: false
      }
      if (existingIdx !== -1) {
        messages[existingIdx] = notification
      } else {
        messages.push(notification)
      }
    }

    await db.collection('users').doc(owner._id).update({ data: { wenzhang: articles, message: messages } })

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

async function hostContentAction(event, actor, legacyHq, roleRecords, requestId, action) {
  const requestedSchoolId = actionSchool(event)
  const allowedSchools = await readAllowedSchools()
  const v2 = v2Context(roleRecords.filter(item => item && item.schemaVersion === 2 &&
    (item.role === 'hq_admin' || allowedSchools.has(item.schoolId))), actor.userId, requestedSchoolId)
  if (action === 'listHostPosts' || action === 'listHostPostLogs') {
    if (!requestedSchoolId || requestedSchoolId !== event.schoolId || !allowedSchools.has(requestedSchoolId))
      return fail('INVALID_SCHOOL', '请指定有效学校', requestId)
    if (!legacyHq && !v2Permission(v2, action, requestedSchoolId)) return fail('SCHOOL_SCOPE_DENIED', '无该校管理权限', requestId)
    if (action === 'listHostPostLogs') {
      const page = await db.collection('admin_logs').where({ schoolId: requestedSchoolId,
        action: _.in(['hideHostPost', 'restoreHostPost']) }).orderBy('createdAt', 'desc').limit(30).get()
      return ok({ logs: (page.data || []).map(item => ({ action: item.action, createdAt: item.createdAt,
        postId: item.target && item.target.postId, actorRole: item.actorRole })) }, requestId)
    }
    const limit = Number.isInteger(event.limit) ? event.limit : 20
    const skip = Number.isInteger(event.skip) ? event.skip : 0
    if (limit < 1 || limit > 50 || skip < 0) return fail('INVALID_ARGUMENT', '分页参数无效', requestId)
    const rows = []
    let offset = skip
    let exhausted = false
    // Query only hidden content; the report-count branch also covers old posts without a status field.
    const hiddenWhere = _.and([{ schoolId: requestedSchoolId }, _.or([
      { status: 'hidden' }, { moderationStatus: 'hidden' }, { 'ss_xx.jubao.1': _.gt(9) }
    ])])
    // Scan bounded pages so orders never enter the host response, including old rows without postType.
    while (rows.length < limit && !exhausted && offset - skip < 500) {
      const page = await db.collection('ss').where(hiddenWhere)
        .orderBy('time', 'desc').skip(offset).limit(50)
        .field({ _id: true, schoolId: true, postType: true, time: true, status: true,
          moderationStatus: true, moderationReasonPublic: true, moderatedAt: true, hostHiddenByRole: true, 'ss_xx.jubao': true,
          'ss_xx.schoolId': true, 'ss_xx.nr': true, 'ss_xx.tp': true,
          'ss_xx.username': true, 'ss_xx.userphoto': true, 'ss_xx.checked': true,
          'ss_xx.orderdetail.openlocationtitle': true }).get()
      const items = page.data || []
      for (const item of items) {
        offset++
        if (ordinaryHostPost(item)) rows.push({ ...hostPostView(item),
          canRestore: (legacyHq || v2.isHqAdmin || item.hostHiddenByRole === 'big_host') &&
            Number(Array.isArray(item.ss_xx && item.ss_xx.jubao) && item.ss_xx.jubao[1]) < 10 &&
            item.status === 'hidden' && item.moderationStatus === 'hidden' })
        if (rows.length >= limit) break
      }
      exhausted = items.length < 50
    }
    return ok({ posts: rows, schoolId: requestedSchoolId, nextSkip: offset, hasMore: !exhausted }, requestId)
  }
  if (action === 'listHostSuggestions') {
    if (!requestedSchoolId || requestedSchoolId !== event.schoolId || !allowedSchools.has(requestedSchoolId))
      return fail('INVALID_SCHOOL', '请指定有效学校', requestId)
    if (!legacyHq && !v2Permission(v2, 'listHostSuggestions', requestedSchoolId))
      return fail('SCHOOL_SCOPE_DENIED', '无该校大主持人权限', requestId)
    const limit = Number.isInteger(event.limit) ? event.limit : 20
    const skip = Number.isInteger(event.skip) ? event.skip : 0
    if (limit < 1 || limit > 50 || skip < 0) return fail('INVALID_ARGUMENT', '分页参数无效', requestId)
    const status = text(event.status, 32) || 'pending'
    const where = { schoolId: requestedSchoolId }
    if (status !== 'all') where.status = status
    const page = await db.collection('moderation_suggestions').where(where)
      .orderBy('createdAt', 'desc').skip(skip).limit(limit).get()
    const items = page.data || []
    return ok({ suggestions: items, schoolId: requestedSchoolId, nextSkip: skip + items.length, hasMore: items.length === limit }, requestId)
  }
  if (action === 'listMyHostSuggestions') {
    const where = { suggestedByUserId: actor.userId }
    if (requestedSchoolId && allowedSchools.has(requestedSchoolId)) where.schoolId = requestedSchoolId
    const page = await db.collection('moderation_suggestions').where(where)
      .orderBy('createdAt', 'desc').limit(50).get()
    return ok({ suggestions: page.data || [] }, requestId)
  }
  if (action === 'resolveHostSuggestion') {
    const suggestionId = text(event.suggestionId, 128)
    if (!suggestionId) return fail('INVALID_ARGUMENT', '缺少建议 ID', requestId)
    const decision = text(event.decision, 32)
    if (!['adopt', 'ignore'].includes(decision)) return fail('INVALID_ARGUMENT', '裁决类型无效', requestId)

    const sugResult = await db.collection('moderation_suggestions').doc(suggestionId).get().catch(error => {
      if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
      throw error
    })
    const suggestion = sugResult && sugResult.data
    if (!suggestion) return fail('SUGGESTION_NOT_FOUND', '建议记录不存在', requestId)
    const realSchoolId = suggestion.schoolId
    if (!realSchoolId || !allowedSchools.has(realSchoolId)) return fail('INVALID_SCHOOL', '建议学校无效', requestId)
    if (requestedSchoolId && requestedSchoolId !== realSchoolId) return fail('SCHOOL_SCOPE_DENIED', '建议学校不匹配', requestId)
    if (!legacyHq && !v2Permission(v2, 'resolveHostSuggestion', realSchoolId)) return fail('SCHOOL_SCOPE_DENIED', '无权裁决该校建议', requestId)

    if (suggestion.status !== 'pending') {
      if (suggestion.decision === decision) {
        return ok({ suggestionId, decision, status: suggestion.status, duplicate: true }, requestId)
      }
      return fail('ALREADY_RESOLVED', '该建议已被处理', requestId)
    }

    const reviewReason = text(event.reviewReason || event.reason, 500) || (decision === 'adopt' ? suggestion.reason : '')
    if (decision === 'adopt' && !reviewReason) return fail('INVALID_ARGUMENT', '采纳建议需填写处理原因', requestId)

    const now = Date.now()
    const actorRole = legacyHq || { role: v2.isHqAdmin ? 'hq_admin' : 'big_host' }

    if (decision === 'adopt') {
      const postRes = await db.collection('ss').doc(suggestion.postId).get().catch(error => {
        if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
        throw error
      })
      const targetPost = postRes && postRes.data
      if (targetPost && ordinaryHostPost(targetPost)) {
        const isAlreadyHidden = targetPost.status === 'hidden' && targetPost.moderationStatus === 'hidden'
        if (!isAlreadyHidden) {
          const hideUpdate = {
            status: 'hidden', moderationStatus: 'hidden',
            hostHiddenByRole: actorRole.role,
            hostHiddenByUserId: actor.userId,
            moderationSource: 'small_host_suggestion',
            moderationReasonPublic: reviewReason,
            moderatedAt: now,
            updatedAt: now
          }
          try {
            await db.runTransaction(async transaction => {
              await transaction.collection('ss').doc(suggestion.postId).update({ data: hideUpdate })
              await appendLog(transaction, logData(actor, actorRole, 'hideHostPost', requestId,
                { postId: suggestion.postId }, { moderationStatus: targetPost.moderationStatus }, { moderationStatus: 'hidden' }, realSchoolId, { postId: suggestion.postId, schoolId: realSchoolId, moderationStatus: 'hidden', reason: reviewReason }))
            })
            await syncAuthorModerationState(db, _, {
              postId: suggestion.postId,
              authorId: targetAuthorId(targetPost),
              action: 'resolveHostSuggestion',
              decision: 'adopt',
              reason: reviewReason,
              schoolId: realSchoolId,
              now
            })
          } catch (txError) {
            console.error('采纳隐藏帖子事务失败', txError)
          }
        }
      }
    }

    const update = {
      status: decision === 'adopt' ? 'adopted' : 'ignored',
      decision,
      reviewReason: reviewReason || (decision === 'ignore' ? '核实无需处理' : ''),
      reviewedByUserId: actor.userId,
      reviewedByRole: actorRole.role,
      reviewedAt: now,
      updatedAt: now
    }
    await db.collection('moderation_suggestions').doc(suggestionId).update({ data: update })
    await appendLog(db, logData(actor, actorRole, 'resolveHostSuggestion', requestId,
      { suggestionId, postId: suggestion.postId, decision },
      { status: suggestion.status },
      { status: update.status, decision },
      realSchoolId,
      { success: true }))

    return ok({ suggestionId, decision, status: update.status, postId: suggestion.postId }, requestId)
  }
  const postId = text(event.postId, 128)
  if (!postId) return fail('INVALID_ARGUMENT', '缺少帖子 ID', requestId)
  const postResult = await db.collection('ss').doc(postId).get().catch(error => {
    if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
    throw error
  })
  const post = postResult.data
  if (!post || !ordinaryHostPost(post)) return fail('POST_NOT_FOUND', '普通帖子不存在', requestId)
  const realSchoolId = postSchoolId(post)
  if (!realSchoolId || !allowedSchools.has(realSchoolId)) return fail('INVALID_SCHOOL', '帖子学校无效', requestId)
  if (requestedSchoolId && requestedSchoolId !== realSchoolId) return fail('SCHOOL_SCOPE_DENIED', '帖子学校不匹配', requestId)
  if (!legacyHq && !v2Permission(v2, action, realSchoolId)) return fail('SCHOOL_SCOPE_DENIED', '无该校管理权限', requestId)
  if (action === 'suggestHostPost') {
    if (['hidden', 'deleted'].includes(post.status) || ['hidden', 'deleted'].includes(post.moderationStatus) ||
        Number(post.ss_xx && Array.isArray(post.ss_xx.jubao) && post.ss_xx.jubao[1]) >= 10) {
      return fail('INVALID_STATE', '帖子已隐藏或删除', requestId)
    }
    const reason = text(event.reason, 500)
    if (!reason) return fail('INVALID_ARGUMENT', '请填写建议处理原因', requestId)

    const existing = await db.collection('moderation_suggestions')
      .where({ postId, suggestedByUserId: actor.userId, status: 'pending' }).limit(1).get()
    if (existing.data && existing.data.length > 0) {
      return ok({ suggestionId: existing.data[0]._id, postId, schoolId: realSchoolId, duplicate: true, message: '已有待处理建议' }, requestId)
    }

    const now = Date.now()
    const detail = post.ss_xx || {}
    const actorRole = legacyHq || (v2.isHqAdmin ? { role: 'hq_admin' } : (v2.schools.find(s => s.schoolId === realSchoolId) || { role: 'small_host' }))
    const suggestionData = {
      postId,
      schoolId: realSchoolId,
      sourceType: 'small_host_suggestion',
      suggestedByUserId: actor.userId,
      suggestedByName: text(actor.nickName || actor.username || '小主持人', 50),
      reason,
      status: 'pending',
      postSummary: {
        nr: text(detail.nr, 140),
        tp: Array.isArray(detail.tp) ? detail.tp.slice(0, 3) : [],
        authorName: text(detail.username, 40),
        authorPhoto: text(detail.userphoto, 512),
        time: post.time
      },
      createdAt: now,
      updatedAt: now
    }
    const inserted = await db.collection('moderation_suggestions').add({ data: suggestionData })
    await appendLog(db, logData(actor, actorRole, 'suggestHostPost', requestId,
      { postId, suggestionId: inserted._id }, null, { status: 'pending', reason }, realSchoolId, { success: true }))

    return ok({ suggestionId: inserted._id, postId, schoolId: realSchoolId, status: 'pending' }, requestId)
  }
  if (action === 'getHostPost') {
    const canManage = !!legacyHq || v2Permission(v2, 'hideHostPost', realSchoolId)
    return ok({ post: hostPostView(post),
      canHide: canManage && Number(post.ss_xx && Array.isArray(post.ss_xx.jubao) && post.ss_xx.jubao[1]) < 10 &&
        !['hidden', 'deleted'].includes(post.moderationStatus) &&
        !['hidden', 'deleted'].includes(post.status),
      canRestore: canManage && post.moderationStatus === 'hidden' && post.status === 'hidden' &&
        Number(post.ss_xx && Array.isArray(post.ss_xx.jubao) && post.ss_xx.jubao[1]) < 10 &&
        (!!legacyHq || v2.isHqAdmin || post.hostHiddenByRole === 'big_host') }, requestId)
  }
  if (action === 'restoreHostPost' && Number(post.ss_xx && Array.isArray(post.ss_xx.jubao) && post.ss_xx.jubao[1]) >= 10)
    return fail('REPORT_THRESHOLD_REVIEW_REQUIRED', '累计举报隐藏帖需先完成总部复核', requestId)
  if (action === 'restoreHostPost' && (post.moderationStatus !== 'hidden' || post.status !== 'hidden'))
    return fail('INVALID_STATE', '仅可恢复隐藏帖子', requestId)
  if (action === 'restoreHostPost' && !legacyHq && !v2.isHqAdmin && post.hostHiddenByRole !== 'big_host')
    return fail('PERMISSION_DENIED', '非本校主持人隐藏的帖子须由总部恢复', requestId)
  if (action === 'hideHostPost' && (['hidden', 'deleted'].includes(post.moderationStatus) ||
      ['hidden', 'deleted'].includes(post.status) ||
      Number(post.ss_xx && Array.isArray(post.ss_xx.jubao) && post.ss_xx.jubao[1]) >= 10))
    return fail('INVALID_STATE', '帖子已隐藏或删除', requestId)
  const reason = text(event.reason, 1000)
  if (!reason) return fail('INVALID_ARGUMENT', '请填写处理原因', requestId)
  const now = Date.now()
  const update = action === 'hideHostPost'
    ? { status: 'hidden', moderationStatus: 'hidden', hostHiddenByRole: legacyHq || v2.isHqAdmin ? 'hq_admin' : 'big_host',
      hostHiddenByUserId: actor.userId,
      moderationSource: 'host_action', moderationReasonPublic: reason, moderatedAt: now, updatedAt: now }
    : { status: 'active', moderationStatus: 'active', hostHiddenByRole: null, hostHiddenByUserId: null,
      moderationSource: null, moderationReasonPublic: null, restoredAt: now, updatedAt: now }
  const result = { postId, schoolId: realSchoolId, moderationStatus: update.moderationStatus, reason }
  const actorRole = legacyHq || { role: v2.isHqAdmin ? 'hq_admin' : 'big_host' }
  try {
    await db.runTransaction(async transaction => {
      const current = await transaction.collection('ss').doc(postId).get()
      if (!current.data || postSchoolId(current.data) !== realSchoolId || !ordinaryHostPost(current.data) ||
          current.data.status !== post.status ||
          current.data.moderationStatus !== post.moderationStatus ||
          current.data.hostHiddenByRole !== post.hostHiddenByRole) throw new Error('POST_STATE_CHANGED')
      await transaction.collection('ss').doc(postId).update({ data: update })
      await appendLog(transaction, logData(actor, actorRole, action, requestId,
        { postId }, { moderationStatus: post.moderationStatus }, { moderationStatus: update.moderationStatus }, realSchoolId, result))
    })
    await syncAuthorModerationState(db, _, {
      postId,
      authorId: targetAuthorId(post),
      action,
      reason,
      schoolId: realSchoolId,
      now
    })
  } catch (error) {
    if (error && error.message === 'POST_STATE_CHANGED')
      return fail('POST_STATE_CHANGED', '帖子状态已变化，请刷新后重试', requestId)
    throw error
  }
  return ok(result, requestId)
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

function hostGrantSummary(record, now = Date.now()) {
  const status = record.revokedAt != null || record.active === false ? 'revoked'
    : Number.isFinite(record.expiresAt) && record.expiresAt <= now ? 'expired'
      : Number.isFinite(record.startsAt) && record.startsAt > now ? 'pending'
        : validV2Grant(record, record.userId, now) ? 'active' : 'invalid'
  return {
    grantId: record._id, userId: record.userId, schoolId: record.schoolId,
    role: record.role, status, createdAt: record.createdAt || null,
    startsAt: record.startsAt || null, expiresAt: record.expiresAt || null,
    revokedAt: record.revokedAt || null
  }
}

async function listHostGrants(event, actor, legacyHq, roleRecords, requestId) {
  const v2 = v2Context(roleRecords.filter(item => item && item.schemaVersion === 2), actor.userId, '')
  if (!legacyHq && !v2.isHqAdmin) return fail('PERMISSION_DENIED', '仅总部可查询主持人授权', requestId)
  const schoolId = actionSchool(event)
  if (event.schoolId != null && (!schoolId || schoolId !== event.schoolId)) {
    return fail('INVALID_ARGUMENT', '学校参数无效', requestId)
  }
  const limit = Number.isInteger(event.limit) ? event.limit : 20
  const skip = Number.isInteger(event.skip) ? event.skip : 0
  if (limit < 1 || limit > 100 || skip < 0) return fail('INVALID_ARGUMENT', '分页参数无效', requestId)
  const status = event.status == null ? '' : text(event.status, 16)
  if (status && !['active', 'revoked', 'expired', 'pending', 'invalid'].includes(status)) return fail('INVALID_ARGUMENT', '授权状态无效', requestId)
  const where = { schemaVersion: 2, subjectIdType: 'userId', role: _.in(['big_host', 'small_host']) }
  if (schoolId) where.schoolId = schoolId
  if (status === 'revoked') where.active = false
  // Expiry is time-dependent, so collect filtered rows before applying the public offset.
  const matches = []
  for (let offset = 0; ; offset += ROLE_PAGE_SIZE) {
    const page = await db.collection('admin_roles').where(where).orderBy('_id', 'asc')
      .skip(offset).limit(ROLE_PAGE_SIZE).get()
    const rows = Array.isArray(page.data) ? page.data : []
    rows.forEach(row => {
      if (row.schoolIds != null || !row.schoolId || row.schoolId === '*' ||
          typeof row.userId !== 'string' || !row.userId.trim()) return
      const summary = hostGrantSummary(row)
      if (!status || summary.status === status) matches.push(summary)
    })
    if (rows.length < ROLE_PAGE_SIZE) break
  }
  return ok({ grants: matches.slice(skip, skip + limit), hasMore: matches.length > skip + limit,
    nextSkip: skip + Math.min(limit, Math.max(matches.length - skip, 0)) }, requestId)
}

function hostSeatId(userId, schoolId) {
  return `host_v2_${crypto.createHash('sha256').update(JSON.stringify([userId, schoolId])).digest('hex')}`
}

async function activeHostGrants(userId, schoolId) {
  const rows = []
  for (let offset = 0; ; offset += ROLE_PAGE_SIZE) {
    const page = await db.collection('admin_roles').where({ userId, schoolId, schemaVersion: 2,
      subjectIdType: 'userId', active: true, role: _.in(['big_host', 'small_host']) })
      .orderBy('_id', 'asc').skip(offset).limit(ROLE_PAGE_SIZE).get()
    const items = page.data || []
    rows.push(...items)
    if (items.length < ROLE_PAGE_SIZE) return rows
  }
}

async function changeHostGrant(event, actor, legacyHq, roleRecords, requestId, action) {
  const v2 = v2Context(roleRecords.filter(item => item && item.schemaVersion === 2), actor.userId, '')
  if (!legacyHq && !v2.isHqAdmin) return fail('PERMISSION_DENIED', '仅总部可任免主持人', requestId)
  const userId = text(event.userId, 128)
  const schoolId = actionSchool(event)
  const reason = text(event.reason, 1000)
  if (!userId || !schoolId || schoolId !== event.schoolId || !reason) return fail('INVALID_ARGUMENT', '用户、学校和原因必填', requestId)
  const roleName = text(event.role, 32)
  if (action === 'appointHost' && !['big_host', 'small_host'].includes(roleName)) return fail('INVALID_ARGUMENT', '主持人角色无效', requestId)
  const allowedSchools = await readAllowedSchools()
  if (!allowedSchools.has(schoolId)) return fail('INVALID_SCHOOL', '学校不存在或状态不可用', requestId)
  const target = await getUser(userId)
  if (!target || target.userId !== userId) return fail('USER_NOT_FOUND', '用户不存在', requestId)
  if (action === 'appointHost' && target.registrationCompleted !== true) {
    return fail('REGISTRATION_REQUIRED', '目标用户尚未完成注册', requestId)
  }
  const seatId = hostSeatId(userId, schoolId)
  // Older non-seat v2 records cannot be silently overwritten. The deterministic seat
  // serializes every new appointment/revocation for the same user and school.
  const active = await activeHostGrants(userId, schoolId)
  if (active.some(item => item._id !== seatId)) return fail('GRANT_CONFLICT', '该校已有非标准主持人授权，需单独核查', requestId)
  const actorRole = legacyHq || { role: 'hq_admin' }
  let result
  await db.runTransaction(async transaction => {
    const seatRef = transaction.collection('admin_roles').doc(seatId)
    const currentResult = await seatRef.get().catch(error => {
      if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
      throw error
    })
    const current = currentResult && currentResult.data
    if (current && (current.schemaVersion !== 2 || current.subjectIdType !== 'userId' ||
        current.userId !== userId || current.schoolId !== schoolId ||
        !['big_host', 'small_host'].includes(current.role))) throw new Error('HOST_SEAT_CONFLICT')
    if (action === 'appointHost') {
      if (current && current.active === true && current.revokedAt == null) {
        if (current.role !== roleName) { result = { conflict: true }; return }
        result = { grantId: seatId, userId, schoolId, role: roleName, active: true, alreadyAppointed: true }
        return
      }
      const now = Date.now()
      const data = { schemaVersion: 2, subjectIdType: 'userId', userId, schoolId,
        role: roleName, active: true, createdAt: current && current.createdAt || now,
        updatedAt: now, createdBy: current && current.createdBy || actor.userId,
        updatedBy: actor.userId, revokedAt: null, revokedBy: null, revokeReason: null }
      await seatRef.set({ data })
      result = { grantId: seatId, userId, schoolId, role: roleName, active: true }
      await appendLog(transaction, logData(actor, actorRole, action, requestId,
        { userId, schoolId, grantId: seatId }, current && { role: current.role, active: current.active },
        { role: roleName, active: true }, schoolId, result))
    } else {
      if (!current || current.active !== true || current.revokedAt != null) {
        result = { grantId: seatId, userId, schoolId, active: false, alreadyRevoked: true }
        return
      }
      const now = Date.now()
      await seatRef.update({ data: { active: false, revokedAt: now, revokedBy: actor.userId,
        revokeReason: reason, updatedAt: now, updatedBy: actor.userId } })
      result = { grantId: seatId, userId, schoolId, role: current.role, active: false }
      await appendLog(transaction, logData(actor, actorRole, action, requestId,
        { userId, schoolId, grantId: seatId }, { role: current.role, active: true },
        { role: current.role, active: false }, schoolId, result))
    }
  })
  if (result && result.conflict) return fail('ROLE_CHANGE_REQUIRED', '请先撤职，再任命另一角色', requestId)
  return ok(result, requestId)
}

async function readLegacyHq(actor) {
  const systemResult = await db.collection('system').doc('system01').get().catch(() => ({ data: null }))
  const legacyIds = systemResult.data && systemResult.data.system && systemResult.data.system.glids
  if (Array.isArray(legacyIds) && legacyIds.includes(actor._id)) {
    return { userId: actor.userId, role: 'super_admin', schoolIds: [], source: 'system.glids', active: true }
  }
  return null
}

async function readRole(actor, roleRecords) {
  if (!actor || !actor.userId) return null
  const records = (roleRecords || await readActiveRoleRecords(actor.userId)).filter(item =>
    ROLES.includes(item.role) && item.schemaVersion !== 2)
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
  const result = await db.collection('users').where({ userId }).limit(1).get()
  return result.data && result.data[0] || null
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
  const targetId = text(event.userId || event.targetUserId, 128) || actor.userId
  const requestedSchoolId = text(event.schoolId, 64)
  if (targetId !== actor.userId && (!role || (role.role !== 'super_admin' && scopeError(role, 'getUser', requestedSchoolId)))) return fail('PERMISSION_DENIED', '只能查询本人限制', requestId)
  const target = await getUser(targetId)
  if (!target) return fail('USER_NOT_FOUND', '用户不存在', requestId)
  if (!target.userId) return fail('USER_ID_MISSING', '目标用户缺少永久 ID', requestId)
  const now = Date.now()
  const result = await db.collection('user_restrictions').where({ userId: target.userId, active: true }).limit(100).get()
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
  const targetId = event.targetUserId ? text(event.targetUserId, 128) : actor.userId
  if (targetId !== actor.userId && (!role || role.role !== 'super_admin')) return fail('PERMISSION_DENIED', '只能为本人申诉', requestId)
  const reason = requiredReason(event.reason, '请填写申诉理由')
  if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', reason, requestId)
  const duplicate = await alreadyDone(requestId, actor.userId)
  if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)

  const postId = text(event.postId, 128)
  let appealSchoolId = text(event.schoolId, 64)
  let originalModeratorUserId = null
  if (postId) {
    let postDoc = await db.collection('ss').doc(postId).get().catch(err => {
      if (err && (err.code === 'DOCUMENT_NOT_FOUND' || err.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
      throw err
    })
    let postData = postDoc.data
    if (!postData) {
      const zbDoc = await db.collection('tianmeizhoubian').doc(postId).get().catch(err => {
        if (err && (err.code === 'DOCUMENT_NOT_FOUND' || err.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
        throw err
      })
      postData = zbDoc.data
    }
    if (!postData) return fail('POST_NOT_FOUND', '帖子不存在', requestId)
    const authorId = targetAuthorId(postData)
    if (authorId !== actor.userId && (!role || role.role !== 'super_admin')) {
      return fail('PERMISSION_DENIED', '只能为自己的帖子申诉', requestId)
    }
    const isHidden = ['hidden', 'deleted'].includes(postData.status) ||
                     ['hidden', 'deleted'].includes(postData.moderationStatus) ||
                     Number(Array.isArray(postData.ss_xx && postData.ss_xx.jubao) && postData.ss_xx.jubao[1]) >= 10 ||
                     (postData.ss_xx && [false, 2].includes(postData.ss_xx.checked))
    if (!isHidden) return fail('INVALID_STATE', '该帖子未被隐藏或封禁，无需申诉', requestId)
    appealSchoolId = postSchoolId(postData) || postData.schoolId || appealSchoolId || ''

    originalModeratorUserId = (postData && (postData.hostHiddenByUserId || (postData.ss_xx && postData.ss_xx.hostHiddenByUserId))) || null

    const existingAppeal = await db.collection('appeals').where({
      targetUserId: actor.userId,
      postId: postId,
      status: 'pending'
    }).limit(1).get()
    if (existingAppeal.data && existingAppeal.data.length > 0) {
      return fail('APPEAL_ALREADY_PENDING', '该帖子已有申诉正在处理中', requestId)
    }
  }

  const appeal = {
    targetUserId: targetId,
    targetType: postId ? 'post' : 'restriction',
    restrictionId: text(event.restrictionId, 128),
    postId: postId || null,
    schoolId: appealSchoolId || null,
    originalModeratorUserId: postId ? (originalModeratorUserId || null) : null,
    reason,
    evidence: safe(event.evidence || null),
    status: 'pending',
    createdBy: actor.userId,
    createdAt: Date.now(),
    requestId
  }
  let added
  const actorRole = role || { role: 'user', schoolIds: [] }
  await db.runTransaction(async transaction => {
    added = await transaction.collection('appeals').add({ data: appeal })
    await appendLog(transaction, logData(actor, actorRole, 'createAppeal', requestId, { appealId: added._id }, null, { status: 'pending' }, '', { appealId: added._id, status: 'pending' }))
  })
  return ok({ appealId: added._id, status: 'pending', postId: postId || null }, requestId)
}

async function getMyRestrictions(actor, requestId) {
  const result = await db.collection('user_restrictions').where({ userId: actor.userId }).orderBy('createdAt', 'desc').limit(100).get()
  return ok({ restrictions: (result.data || []).map(publicRestriction) }, requestId)
}

async function listMyAppeals(actor, requestId) {
  const result = await db.collection('appeals').where({ targetUserId: actor.userId }).orderBy('createdAt', 'desc').limit(100).get()
  return ok({ appeals: (result.data || []).map(item => safe({
    _id: item._id, restrictionId: item.restrictionId, targetType: item.targetType || (item.postId ? 'post' : 'restriction'),
    postId: item.postId || null, schoolId: item.schoolId || null, reason: item.reason, evidence: item.evidence,
    status: item.status, createdAt: item.createdAt, processedAt: item.processedAt, processReason: item.processReason
  })) }, requestId)
}

async function handleAppealsAction(event, actor, role, legacyHq, roleRecords, requestId, action) {
  const allowedSchools = await readAllowedSchools().catch(() => new Set())
  const validV2 = (roleRecords || []).filter(item => item && item.schemaVersion === 2 &&
    (item.role === 'hq_admin' || allowedSchools.has(item.schoolId)) && validV2Grant(item, actor.userId, Date.now()))
  const isLegacySuper = role && role.role === 'super_admin'
  const isHqAdmin = isLegacySuper || (legacyHq && legacyHq.role === 'super_admin') || validV2.some(item => item.role === 'hq_admin')
  const hostGrants = validV2.filter(item => item.role === 'big_host')

  if (!isHqAdmin && !hostGrants.length) {
    return fail('PERMISSION_DENIED', '无申诉处理权限', requestId)
  }

  if (action === 'listAppeals') {
    const requestedSchoolId = actionSchool(event)
    const where = {}
    if (!isHqAdmin) {
      if (!requestedSchoolId || !hostGrants.some(g => g.schoolId === requestedSchoolId)) {
        return fail('SCHOOL_SCOPE_DENIED', '无该校申诉查看权限', requestId)
      }
      where.schoolId = requestedSchoolId
      where.targetType = 'post'
    } else {
      if (requestedSchoolId && requestedSchoolId !== '*') {
        where.schoolId = requestedSchoolId
      }
    }
    const result = await db.collection('appeals').where(where).orderBy('createdAt', 'desc').limit(100).get()
    return ok({ appeals: (result.data || []).map(safe) }, requestId)
  }

  const appealId = text(event.appealId, 128)
  const decision = ['approved', 'rejected'].includes(event.status) ? event.status : ''
  if (!appealId || !decision) return fail('INVALID_ARGUMENT', '申诉参数无效', requestId)

  const duplicate = await alreadyDone(requestId, actor.userId)
  if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)

  const appealResult = await db.collection('appeals').doc(appealId).get().catch(() => ({ data: null }))
  const appealData = appealResult.data
  if (!appealData) return fail('APPEAL_NOT_FOUND', '申诉不存在', requestId)

  const isPostAppeal = appealData.targetType === 'post' || !!appealData.postId
  const appealSchoolId = appealData.schoolId || ''

  if (!isHqAdmin) {
    if (!isPostAppeal) return fail('PERMISSION_DENIED', '账号处罚申诉须由总部处理', requestId)
    if (!appealSchoolId || !hostGrants.some(g => g.schoolId === appealSchoolId)) {
      return fail('SCHOOL_SCOPE_DENIED', '无权处理该校申诉', requestId)
    }
  }

  if (appealData.status !== 'pending') {
    if (appealData.status === decision) return ok({ appealId, status: decision, duplicate: true }, requestId)
    return fail('ALREADY_RESOLVED', '该申诉已被处理', requestId)
  }

  const processReason = text(event.reason, 1000)
  if (!processReason) return fail('INVALID_ARGUMENT', '请填写申诉处理理由', requestId)

  if (isPostAppeal) {
    let originalModeratorUserId = appealData.originalModeratorUserId
    if (!originalModeratorUserId && appealData.postId) {
      const pDoc = await db.collection('ss').doc(appealData.postId).get().catch(() => ({ data: null }))
      originalModeratorUserId = pDoc.data && (pDoc.data.hostHiddenByUserId || (pDoc.data.ss_xx && pDoc.data.ss_xx.hostHiddenByUserId))
    }
    if (originalModeratorUserId && originalModeratorUserId === actor.userId && !isHqAdmin) {
      return fail('SELF_REVIEW_DENIED', '原处理人须回避，请由其他大主持人或总部复核', requestId)
    }
  }

  const now = Date.now()
  const actorRole = isHqAdmin ? { role: 'hq_admin' } : { role: 'big_host' }

  let postToRestore = null
  if (decision === 'approved' && isPostAppeal && appealData.postId) {
    const postRes = await db.collection('ss').doc(appealData.postId).get().catch(() => ({ data: null }))
    postToRestore = postRes.data
    if (postToRestore && postToRestore.status === 'hidden') {
      const jubaoCount = Number(postToRestore.ss_xx && Array.isArray(postToRestore.ss_xx.jubao) && postToRestore.ss_xx.jubao[1]) || 0
      if (!isHqAdmin && jubaoCount >= 10) {
        return fail('REPORT_THRESHOLD_REVIEW_REQUIRED', '累计举报隐藏帖需先完成总部复核', requestId)
      }
      if (!isHqAdmin && postToRestore.hostHiddenByRole !== 'big_host') {
        return fail('PERMISSION_DENIED', '非本校主持人隐藏的帖子须由总部恢复', requestId)
      }
    }
  }

  const result = { appealId, status: decision, postId: appealData.postId || null }
  let notifiedOwner = ''

  await db.runTransaction(async transaction => {
    await transaction.collection('appeals').doc(appealId).update({
      data: {
        status: decision,
        processedBy: actor.userId,
        processedByRole: actorRole.role,
        processedAt: now,
        processReason
      }
    })

    if (decision === 'approved' && appealData.restrictionId) {
      await transaction.collection('user_restrictions').doc(appealData.restrictionId).update({
        data: { active: false, endedAt: now, endedBy: actor.userId }
      }).catch(() => {})
    }

    if (isPostAppeal && appealData.postId) {
      if (decision === 'approved') {
        await transaction.collection('ss').doc(appealData.postId).update({
          data: {
            status: 'active', moderationStatus: 'active',
            hostHiddenByRole: null, hostHiddenByUserId: null,
            moderationSource: null, moderationReasonPublic: null,
            restoredAt: now, updatedAt: now
          }
        })
      }
    }

    await appendLog(transaction, logData(actor, actorRole, action, requestId,
      { appealId, postId: appealData.postId || null },
      { status: appealData.status },
      { status: decision },
      appealSchoolId, result))
  })

  if (isPostAppeal && appealData.postId) {
    await syncAuthorModerationState(db, _, {
      postId: appealData.postId,
      authorId: appealData.targetUserId || (postToRestore && targetAuthorId(postToRestore)),
      action: 'processAppeal',
      decision,
      appealId,
      reason: processReason,
      schoolId: appealSchoolId,
      now
    })
  }

  return ok(result, requestId)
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
    .field({ userId: true, schoolId: true, 'userinfo.username': true, 'userinfo.userphoto': true, 'userinfo.gender': true, ban: true, logintime: true, createdAt: true }).get()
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

async function listPublicHosts(event, requestId) {
  const schoolId = actionSchool(event)
  if (!schoolId) return fail('INVALID_ARGUMENT', '缺少学校参数', requestId)
  const rolesRes = await db.collection('admin_roles').where({
    schemaVersion: 2,
    schoolId,
    active: true,
    role: _.in(['big_host', 'small_host'])
  }).limit(50).get().catch(() => ({ data: [] }))

  const grants = rolesRes.data || []
  if (!grants.length) {
    return ok({ hosts: [], schoolId }, requestId)
  }

  const hosts = []
  for (const grant of grants) {
    const uRes = await db.collection('users').where({ userId: grant.userId }).limit(1).get().catch(() => ({ data: [] }))
    const u = uRes.data && uRes.data[0]
    hosts.push({
      userId: grant.userId,
      role: grant.role,
      roleName: grant.role === 'big_host' ? '大主持人' : '小主持人',
      username: u && u.userinfo && u.userinfo.username || '校园主持人',
      userphoto: u && u.userinfo && u.userinfo.userphoto || '',
      schoolId
    })
  }
  return ok({ hosts, schoolId }, requestId)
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
  const refRes = await db.collection('host_referral_events').where({
    inviterUserId: userId,
    schoolId,
    createdAt: _.and(_.gte(start), _.lt(end))
  }).count().catch(() => ({ total: 0 }))
  const referrals = refRes.total || 0

  const postRes = await db.collection('ss').where({
    authorId: userId,
    schoolId,
    status: 'active',
    moderationStatus: 'active',
    time: _.and(_.gte(start), _.lt(end))
  }).count().catch(() => ({ total: 0 }))
  const posts = postRes.total || 0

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

  return { referrals, posts, suggestions, adoptedSuggestions }
}

async function handleHostKpiAction(event, actor, legacyHq, roleRecords, requestId, action) {
  const schoolId = actionSchool(event)
  if (!schoolId) return fail('INVALID_ARGUMENT', '缺少学校参数', requestId)
  const isHqAdmin = !!legacyHq || (roleRecords && roleRecords.some(r => r.role === 'hq_admin' && r.active === true))
  const userRoles = (roleRecords || []).filter(r => r.active === true && (r.schoolId === schoolId || r.schoolId === '*'))
  const isBigHost = userRoles.some(r => r.role === 'big_host' && r.schoolId === schoolId)
  const isSmallHost = userRoles.some(r => r.role === 'small_host' && r.schoolId === schoolId)

  const { start, end, monthKey } = getMonthRange(event.month)

  if (action === 'getMyHostKpi') {
    if (!isHqAdmin && !isBigHost && !isSmallHost) {
      return fail('PERMISSION_DENIED', '非本校主持人无权查看KPI', requestId)
    }
    const currentRole = isHqAdmin ? 'hq_admin' : (isBigHost ? 'big_host' : 'small_host')
    const metrics = await computeHostMetrics(actor.userId, schoolId, start, end)

    const historyRes = await db.collection('host_assessments').where({
      userId: actor.userId,
      schoolId
    }).orderBy('month', 'desc').limit(12).get().catch(() => ({ data: [] }))

    return ok({
      userId: actor.userId,
      schoolId,
      role: currentRole,
      month: monthKey,
      metrics,
      rule: { minReferrals: 10, minPosts: 5, minSuggestions: 2 },
      history: historyRes.data || []
    }, requestId)
  }

  if (action === 'listSchoolHostKpis') {
    if (!isHqAdmin && !isBigHost) {
      return fail('PERMISSION_DENIED', '仅大主持或总部可查看本校KPI列表', requestId)
    }
    const smallHostsRes = await db.collection('admin_roles').where({
      schemaVersion: 2,
      schoolId,
      role: 'small_host',
      active: true
    }).limit(100).get().catch(() => ({ data: [] }))

    const list = []
    for (const grant of (smallHostsRes.data || [])) {
      const metrics = await computeHostMetrics(grant.userId, schoolId, start, end)
      const uRes = await db.collection('users').where({ userId: grant.userId }).limit(1).get().catch(() => ({ data: [] }))
      const u = uRes.data && uRes.data[0]
      list.push({
        userId: grant.userId,
        username: u && u.userinfo && u.userinfo.username || '小主持人',
        userphoto: u && u.userinfo && u.userinfo.userphoto || '',
        metrics,
        grantCreatedAt: grant.createdAt
      })
    }
    return ok({ list, schoolId, month: monthKey }, requestId)
  }

  if (action === 'settleHostMonthlyAssessment') {
    if (!isHqAdmin) return fail('PERMISSION_DENIED', '仅总部可执行月度结算', requestId)
    const smallHostsRes = await db.collection('admin_roles').where({
      schemaVersion: 2,
      schoolId,
      role: 'small_host',
      active: true
    }).limit(100).get().catch(() => ({ data: [] }))

    const settled = []
    const now = Date.now()
    for (const grant of (smallHostsRes.data || [])) {
      const metrics = await computeHostMetrics(grant.userId, schoolId, start, end)
      const assessId = `assess_${schoolId}_${grant.userId}_${monthKey}`
      const passed = metrics.referrals >= 10 && metrics.posts >= 5 && metrics.suggestions >= 2
      const status = passed ? 'pass' : 'fail'
      const record = {
        _id: assessId,
        userId: grant.userId,
        schoolId,
        role: 'small_host',
        month: monthKey,
        metrics,
        status,
        settledBy: actor.userId,
        settledAt: now
      }
      await db.collection('host_assessments').doc(assessId).set({ data: record }).catch(err => {
        console.warn('保存月结记录异常:', err)
      })
      settled.push(record)
    }
    return ok({ settled, schoolId, month: monthKey, count: settled.length }, requestId)
  }

  return fail('UNKNOWN_ACTION', '未知的KPI操作', requestId)
}

async function getPublicElection(event, actor, requestId) {
  const schoolId = actionSchool(event)
  if (!schoolId) return fail('INVALID_ARGUMENT', '缺少学校参数', requestId)
  const eleRes = await db.collection('host_elections').where({
    schoolId,
    status: 'open'
  }).orderBy('createdAt', 'desc').limit(1).get().catch(() => ({ data: [] }))

  const election = eleRes.data && eleRes.data[0]
  if (!election) {
    return ok({ election: null, schoolId }, requestId)
  }

  const candidates = []
  for (const cUserId of (election.candidateUserIds || [])) {
    const voteCountRes = await db.collection('host_election_votes').where({
      electionId: election._id,
      candidateUserId: cUserId
    }).count().catch(() => ({ total: 0 }))
    const uRes = await db.collection('users').where({ userId: cUserId }).limit(1).get().catch(() => ({ data: [] }))
    const u = uRes.data && uRes.data[0]
    candidates.push({
      userId: cUserId,
      username: u && u.userinfo && u.userinfo.username || '候选人',
      userphoto: u && u.userinfo && u.userinfo.userphoto || '',
      voteCount: voteCountRes.total || 0
    })
  }

  let hasVoted = false
  let votedCandidateUserId = null
  if (actor && actor.userId) {
    const myVoteRes = await db.collection('host_election_votes').where({
      electionId: election._id,
      voterUserId: actor.userId
    }).limit(1).get().catch(() => ({ data: [] }))
    if (myVoteRes.data && myVoteRes.data.length > 0) {
      hasVoted = true
      votedCandidateUserId = myVoteRes.data[0].candidateUserId
    }
  }

  return ok({
    election: {
      _id: election._id,
      schoolId: election.schoolId,
      title: election.title,
      status: election.status,
      startTime: election.startTime,
      endTime: election.endTime,
      candidates,
      hasVoted,
      votedCandidateUserId
    },
    schoolId
  }, requestId)
}

async function castHostElectionVote(event, actor, requestId) {
  const electionId = text(event.electionId, 128)
  const candidateUserId = text(event.candidateUserId, 128)
  if (!electionId || !candidateUserId) return fail('INVALID_ARGUMENT', '竞选ID和候选人必填', requestId)

  const eleDoc = await db.collection('host_elections').doc(electionId).get().catch(() => ({ data: null }))
  const election = eleDoc.data
  if (!election || election.status !== 'open') return fail('INVALID_STATE', '该竞选未处于开放投票期', requestId)

  const now = Date.now()
  if (election.startTime && now < election.startTime) return fail('INVALID_STATE', '竞选投票尚未开始', requestId)
  if (election.endTime && now > election.endTime) return fail('INVALID_STATE', '竞选投票已经截止', requestId)

  if (!election.candidateUserIds || !election.candidateUserIds.includes(candidateUserId)) {
    return fail('INVALID_ARGUMENT', '所投候选人不在候选名单中', requestId)
  }

  if (actor.registrationCompleted !== true) {
    return fail('REGISTRATION_REQUIRED', '请先完成学生认证注册后再投票', requestId)
  }
  const actorSchool = actor.schoolId || actor.homeSchoolId
  if (!actorSchool || actorSchool !== election.schoolId) {
    return fail('SCHOOL_SCOPE_DENIED', '仅本校认证学生可参与本校竞选投票', requestId)
  }

  const voteId = `vote_${electionId}_${actor.userId}`
  const existingVote = await db.collection('host_election_votes').doc(voteId).get().catch(() => ({ data: null }))
  if (existingVote.data) {
    return fail('ALREADY_VOTED', '每位同学每场竞选限投一票', requestId)
  }

  await db.collection('host_election_votes').doc(voteId).set({
    data: {
      electionId,
      schoolId: election.schoolId,
      voterUserId: actor.userId,
      candidateUserId,
      createdAt: now
    }
  })

  return ok({ electionId, candidateUserId, success: true }, requestId)
}

async function handleElectionAdminAction(event, actor, legacyHq, roleRecords, requestId, action) {
  const isHqAdmin = !!legacyHq || (roleRecords && roleRecords.some(r => r.role === 'hq_admin' && r.active === true))
  if (!isHqAdmin) return fail('PERMISSION_DENIED', '仅总部可发起或决议竞选', requestId)

  const now = Date.now()
  if (action === 'createHostElection') {
    const schoolId = actionSchool(event)
    const title = text(event.title, 100) || '校园大主持人竞选'
    const candidateUserIds = Array.isArray(event.candidateUserIds) ? event.candidateUserIds.map(id => text(id, 128)).filter(Boolean) : []
    if (!schoolId || !candidateUserIds.length) return fail('INVALID_ARGUMENT', '学校与候选人列表必填', requestId)

    for (const cUserId of candidateUserIds) {
      const grantRes = await db.collection('admin_roles').where({
        schemaVersion: 2,
        schoolId,
        userId: cUserId,
        role: 'small_host',
        active: true
      }).limit(1).get()
      if (!grantRes.data || !grantRes.data.length) {
        return fail('CANDIDATE_NOT_QUALIFIED', `候选人 ${cUserId} 须为本校有效小主持人`, requestId)
      }
    }

    const electionId = `elec_${schoolId}_${now}`
    const electionData = {
      _id: electionId,
      schoolId,
      title,
      candidateUserIds,
      status: 'open',
      startTime: Number(event.startTime) || now,
      endTime: Number(event.endTime) || (now + 7 * 24 * 3600 * 1000),
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now
    }

    await db.collection('host_elections').doc(electionId).set({ data: electionData })
    await appendLog(db, logData(actor, { role: 'hq_admin' }, 'createHostElection', requestId,
      { electionId, schoolId }, null, { status: 'open' }, schoolId, { success: true }))

    return ok({ electionId, schoolId, status: 'open' }, requestId)
  }

  if (action === 'resolveHostElection') {
    const electionId = text(event.electionId, 128)
    const decision = text(event.decision, 32)
    const winnerUserId = text(event.winnerUserId, 128)
    const reason = text(event.reason, 1000)
    if (!electionId || !['appoint_candidate', 'keep_incumbent', 'cancel'].includes(decision) || !reason) {
      return fail('INVALID_ARGUMENT', '决议参数无效', requestId)
    }

    const eleDoc = await db.collection('host_elections').doc(electionId).get().catch(() => ({ data: null }))
    const election = eleDoc.data
    if (!election || election.status !== 'open') return fail('INVALID_STATE', '该竞选未处于开放状态', requestId)
    const schoolId = election.schoolId

    if (decision === 'appoint_candidate') {
      if (!winnerUserId || !election.candidateUserIds.includes(winnerUserId)) {
        return fail('INVALID_ARGUMENT', '胜出者须在候选名单中', requestId)
      }

      const currentBigHosts = await db.collection('admin_roles').where({
        schemaVersion: 2,
        schoolId,
        role: 'big_host',
        active: true
      }).limit(10).get()

      for (const oldBig of (currentBigHosts.data || [])) {
        if (oldBig.userId !== winnerUserId) {
          await db.collection('admin_roles').doc(oldBig._id).update({
            data: { role: 'small_host', updatedAt: now, updatedBy: actor.userId }
          })
        }
      }

      const winnerOldRoles = await db.collection('admin_roles').where({
        schemaVersion: 2,
        schoolId,
        userId: winnerUserId,
        active: true
      }).limit(10).get().catch(() => ({ data: [] }))

      const seatId = hostSeatId(winnerUserId, schoolId)
      for (const oldRole of (winnerOldRoles.data || [])) {
        if (oldRole._id !== seatId) {
          await db.collection('admin_roles').doc(oldRole._id).update({
            data: { active: false, updatedAt: now, updatedBy: actor.userId }
          })
        }
      }

      await db.collection('admin_roles').doc(seatId).set({
        data: {
          schemaVersion: 2,
          subjectIdType: 'userId',
          userId: winnerUserId,
          schoolId,
          role: 'big_host',
          active: true,
          createdAt: now,
          updatedAt: now,
          createdBy: actor.userId,
          updatedBy: actor.userId
        }
      })
    }

    const update = {
      status: 'closed',
      decision,
      winnerUserId: decision === 'appoint_candidate' ? winnerUserId : null,
      resolvedBy: actor.userId,
      resolveReason: reason,
      resolvedAt: now,
      updatedAt: now
    }
    await db.collection('host_elections').doc(electionId).update({ data: update })
    await appendLog(db, logData(actor, { role: 'hq_admin' }, 'resolveHostElection', requestId,
      { electionId, schoolId, decision }, { status: 'open' }, { status: 'closed', decision }, schoolId, { success: true }))

    return ok({ electionId, decision, winnerUserId: update.winnerUserId, status: 'closed' }, requestId)
  }

  return fail('UNKNOWN_ACTION', '未知竞选操作', requestId)
}

async function main(event = {}, context) {
  const action = text(event.action, 64)
  const openid = cloud.getWXContext().OPENID
  const requestId = requestIdOf(event, openid || 'anonymous', action)
  if (action === 'listPublicHosts') return listPublicHosts(event, requestId)
  if (!openid) return fail('UNAUTHENTICATED', '未登录', requestId)
  const actor = await readActor(openid)
  if (!actor) return fail('USER_NOT_FOUND', '用户不存在', requestId)
  if (!actor.userId) return fail('USER_ID_MISSING', '当前用户缺少永久 ID', requestId)
  if (action === 'getPublicElection') return getPublicElection(event, actor, requestId)
  if (action === 'castHostElectionVote') return castHostElectionVote(event, actor, requestId)

  // Only getContext reads v2 grants in V1-1. Legacy actions continue to use legacy roles.
  const legacyHq = await readLegacyHq(actor)
  let roleRecords = null
  if (action === 'getContext' || action === 'listHostGrants' || action === 'appointHost' || action === 'revokeHost' || action === 'listAppeals' || action === 'processAppeal' || action === 'getMyHostKpi' || action === 'listSchoolHostKpis' || action === 'settleHostMonthlyAssessment' || action === 'createHostElection' || action === 'resolveHostElection' || V2_CONTENT_ACTIONS.includes(action)) {
    try { roleRecords = await readActiveRoleRecords(actor.userId) } catch (error) {
      if (!legacyHq) throw error
      // Optional v2 context must not disable the established system.glids HQ path.
      roleRecords = []
    }
  }
  const role = legacyHq || await readRole(actor, roleRecords)
  if (action === 'listHostGrants') return listHostGrants(event, actor, legacyHq, roleRecords, requestId)
  if (action === 'appointHost' || action === 'revokeHost') return changeHostGrant(event, actor, legacyHq, roleRecords, requestId, action)
  if (action === 'createHostElection' || action === 'resolveHostElection') return handleElectionAdminAction(event, actor, legacyHq, roleRecords, requestId, action)
  if (V2_CONTENT_ACTIONS.includes(action)) return hostContentAction(event, actor, legacyHq, roleRecords, requestId, action)
  if (action === 'checkRestriction') return checkRestriction(event, actor, role, requestId)
  if (action === 'getMyRestrictions') return getMyRestrictions(actor, requestId)
  if (action === 'listMyAppeals') return listMyAppeals(actor, requestId)
  // 申诉是普通用户能力，必须在管理角色校验之前处理。
  if (action === 'createAppeal') return createAppeal(event, actor, role, requestId)
  if (action === 'listAppeals' || action === 'processAppeal') return handleAppealsAction(event, actor, role, legacyHq, roleRecords, requestId, action)
  if (action === 'getMyHostKpi' || action === 'listSchoolHostKpis' || action === 'settleHostMonthlyAssessment') {
    return handleHostKpiAction(event, actor, legacyHq, roleRecords, requestId, action)
  }
  if (action === 'getContext') {
    const requestedSchoolId = actionSchool(event)
    const v2Records = roleRecords.filter(item => item && item.schemaVersion === 2)
    const allowedSchools = v2Records.some(item => item.role !== 'hq_admin')
      ? await readAllowedSchools().catch(error => { if (legacyHq) return new Set(); throw error })
      : new Set()
    const v2 = v2Context(v2Records.filter(item => item.role === 'hq_admin' || allowedSchools.has(item.schoolId)), actor.userId, requestedSchoolId)
    if (!role || role.active === false) {
      if (!v2Permission(v2, V2_CONTEXT_PERMISSION, requestedSchoolId) && !(!requestedSchoolId && v2.schools.length)) {
        return fail(v2.schools.length ? 'SCHOOL_SCOPE_DENIED' : 'PERMISSION_DENIED', '无权访问管理上下文', requestId)
      }
      const selected = v2.selectedRole ? v2.schools.find(item => item.schoolId === requestedSchoolId) : v2.schools[0]
      return ok({ role: v2.isHqAdmin ? 'hq_admin' : selected && selected.role,
        schoolIds: v2.schools.map(item => item.schoolId), permissions: [], v2 }, requestId)
    }
    const schools = role.role === 'super_admin' ? ['*'] : (role.schoolIds || [])
    const selectedSchoolId = role.role === 'super_admin' ? requestedSchoolId : (schools.includes(requestedSchoolId) ? requestedSchoolId : schools[0])
    const selectedRole = role.role === 'super_admin' ? role : roleForSchool(role, selectedSchoolId)
    if (!selectedRole || !permission(selectedRole.role, 'dashboard')) return fail('PERMISSION_DENIED', '无管理权限', requestId)
    return ok({ role: selectedRole.role, schoolIds: schools, permissions: ROLE_PERMISSIONS[selectedRole.role], v2 }, requestId)
  }
  if (!role || role.active === false) return fail('PERMISSION_DENIED', '无管理权限', requestId)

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
    const duplicate = await alreadyDone(requestId, actor.userId)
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
    const duplicate = await alreadyDone(requestId, actor.userId)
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
      if (!evidence || targetAuthorId(evidence.post) !== target.userId) return fail('EVIDENCE_MISMATCH', '证据帖子作者与目标用户不匹配', requestId)
      schoolId = postSchoolId(evidence.post)
    }
    const permissionAction = action === 'emergencyFreeze' ? 'emergencyFreeze' : 'restrictUser'
    const denied = scopeError(role, permissionAction, schoolId)
    if (denied) return fail(denied, '无权限制该用户', requestId)
    const duplicate = await alreadyDone(requestId, actor.userId)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    const now = Date.now()
    const restrictionId = text(event.restrictionId, 128)
    const restriction = {
      userId: target.userId,
      scopeSchoolId: action === 'emergencyFreeze' ? '*' : schoolId,
      type: action === 'emergencyFreeze' ? 'emergency_freeze' : (text(event.restrictionType || event.type, 32) || 'both'),
      reason: text(event.reason, 500),
      active: action !== 'restoreRestriction',
      startsAt: now,
      expiresAt: action === 'emergencyFreeze' ? now + 24 * 60 * 60 * 1000 : (event.expiresAt ? Number(event.expiresAt) : now + duration(event.durationMs, 7 * 24 * 60 * 60 * 1000)),
      createdBy: actor.userId,
      createdAt: now,
      requestId
    }
    if (!text(event.reason, 500)) return fail('INVALID_ARGUMENT', requiredReason('', action === 'restoreRestriction' ? '请填写解除理由' : '请填写限制理由'), requestId)
    const result = { restrictionId: restrictionId || null, userId: target.userId, scopeSchoolId: restriction.scopeSchoolId, type: restriction.type, active: restriction.active, expiresAt: restriction.expiresAt }
    await db.runTransaction(async transaction => {
      if (action === 'restoreRestriction' && restrictionId) {
        await transaction.collection('user_restrictions').doc(restrictionId).update({ data: { active: false, endedAt: now, endedBy: actor.userId, updatedAt: now } })
      } else {
        const added = await transaction.collection('user_restrictions').add({ data: restriction })
        result.restrictionId = added._id
      }
      await appendLog(transaction, logData(actor, role, action, requestId, { userId: target.userId }, null, result, schoolId, result))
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
    const duplicate = await alreadyDone(requestId, actor.userId)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写全平台封禁申请理由', requestId)
    const request = { type: 'global_ban', targetUserId: target.userId, sourceSchoolId: schoolId, evidencePostIds: Array.isArray(event.evidencePostIds) ? event.evidencePostIds.map(id => text(id, 128)).filter(Boolean).slice(0, 20) : [], reason: text(event.reason, 500), status: 'pending', createdBy: actor.userId, createdAt: Date.now(), requestId }
    let added
    await db.runTransaction(async transaction => {
      added = await transaction.collection('moderation_requests').add({ data: request })
      await appendLog(transaction, logData(actor, role, 'createGlobalBanRequest', requestId, { requestId: added._id, userId: target.userId }, null, { status: 'pending' }, schoolId, { moderationRequestId: added._id, status: 'pending' }))
    })
    return ok({ moderationRequestId: added._id, status: 'pending' }, requestId)
  }

  if (action === 'approveGlobalBan' || action === 'rejectGlobalBan') {
    if (!permission(role.role, 'manageAdminRoles') || role.role !== 'super_admin') return fail('PERMISSION_DENIED', '仅超级管理员可审批', requestId)
    const duplicate = await alreadyDone(requestId, actor.userId)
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
      await transaction.collection('moderation_requests').doc(moderationRequestId).update({ data: { status: decision, processedBy: actor.userId, processedAt: Date.now(), processReason: text(event.reason, 500) } })
      if (decision === 'approved') {
        await transaction.collection('user_restrictions').add({ data: { userId: request.targetUserId, scopeSchoolId: '*', type: 'global_ban', active: true, startsAt: Date.now(), expiresAt: event.expiresAt ? Number(event.expiresAt) : null, reason: request.reason, sourceRequestId: moderationRequestId, createdBy: actor.userId, createdAt: Date.now(), requestId } })
      }
      await appendLog(transaction, logData(actor, role, action, requestId, { moderationRequestId }, { status: 'pending' }, { status: decision }, '', result))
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
      where.userId = target.userId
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
    const duplicate = await alreadyDone(requestId, actor.userId)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    const roleId = text(event.roleId, 128)
    if (action === 'deactivateAdminRole') {
      if (!roleId) return fail('INVALID_ARGUMENT', '缺少角色 ID', requestId)
      const current = await db.collection('admin_roles').doc(roleId).get().catch(() => ({ data: null }))
      if (!current.data) return fail('ROLE_NOT_FOUND', '角色不存在', requestId)
      if (current.data.schemaVersion === 2) return fail('PERMISSION_DENIED', '新版授权不能通过旧入口撤销', requestId)
      await db.runTransaction(async transaction => { await transaction.collection('admin_roles').doc(roleId).update({ data: { active: false, updatedAt: Date.now(), updatedBy: actor.userId } }); await appendLog(transaction, logData(actor, role, action, requestId, { roleId }, { active: true }, { active: false }, '', { roleId, active: false })) })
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
    if (!target.userId) return fail('USER_ID_MISSING', '目标用户缺少永久 ID', requestId)
    await db.runTransaction(async transaction => { added = await transaction.collection('admin_roles').add({ data: { userId: target.userId, role: assignedRole, schoolIds, active: true, createdBy: actor.userId, createdAt: Date.now(), updatedAt: Date.now() } }); await appendLog(transaction, logData(actor, role, action, requestId, { roleId: added._id, userId: target.userId }, null, { role: assignedRole, schoolIds, active: true }, '', { roleId: added._id, active: true })) })
    return ok({ roleId: added._id, userId: target.userId, role: assignedRole, schoolIds, active: true }, requestId)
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

exports._private = { ROLE_PERMISSIONS, postSchoolId, safe, schoolIdOf, mergeRoleRecords, roleForSchool, scopeError, validV2Grant, v2Context, v2Permission }
