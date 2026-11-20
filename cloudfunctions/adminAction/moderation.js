const base = require('./base')
const shared = require('./shared')
const managers = require('./managers')
const { getCommentGovernance } = managers
const { POST_COLLECTIONS, _, db } = base
const { actionSchool, appendLog, fail, generateFingerprint, logData, ok, readAllowedSchools, safe, safeAnnouncement, schoolIdOf, schoolWhere, scopeError, text, v2Context, validV2Grant } = shared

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

async function handleHideCommentV2(event, actor, role, roleRecords, requestId) {
  return getCommentGovernance().handleHideCommentV2(event, actor, role, roleRecords, requestId)
}

async function handleRestoreCommentV2(event, actor, role, roleRecords, requestId) {
  return getCommentGovernance().handleRestoreCommentV2(event, actor, role, roleRecords, requestId)
}

async function handleDeleteComment(event, actor, role, roleRecords, requestId) {
  return getCommentGovernance().handleDeleteComment(event, actor, role, roleRecords, requestId)
}

async function handleAnnouncementAction(event, actor, role, roleRecords, requestId, action) {
  const allowedSchools = await readAllowedSchools().catch(() => new Set())
  const validV2 = (roleRecords || []).filter(item => item && item.schemaVersion === 2 &&
    (item.role === 'hq_admin' || allowedSchools.has(item.schoolId)) && validV2Grant(item, actor.userId, Date.now()))
  const context = v2Context(validV2, actor.userId, '')
  const isHqAdmin = context.isHqAdmin
  const hostGrants = context.schools.filter(item => item.role === 'big_host')

  if (!isHqAdmin && hostGrants.length === 0) {
    return fail('PERMISSION_DENIED', '仅总部管理员或本校大主持可管理校园公告', requestId)
  }

  if (action === 'listSchoolAnnouncementsAdmin') {
    const schoolId = actionSchool(event) || schoolIdOf(event.schoolId)
    if (!schoolId) return fail('INVALID_ARGUMENT', '缺少学校参数', requestId)
    const isAllowed = isHqAdmin || hostGrants.some(s => s.schoolId === schoolId)
    if (!isAllowed) {
      return fail('SCHOOL_SCOPE_DENIED', '无权查看该校管理公告', requestId)
    }
    const skip = Math.max(0, parseInt(event.skip, 10) || 0)
    const limit = Math.min(50, Math.max(1, parseInt(event.limit, 10) || 20))
    const query = { schoolId }
    if (event.type && (event.type === 'banner' || event.type === 'notice')) {
      query.type = event.type
    }
    const totalRes = await db.collection('announcements').where(query).count().catch(() => ({ total: 0 }))
    const total = totalRes.total || 0
    const listRes = await db.collection('announcements')
      .where(query)
      .orderBy('createdAt', 'desc')
      .skip(skip)
      .limit(limit)
      .get()
      .catch(() => ({ data: [] }))
    const announcements = (listRes.data || []).map(safeAnnouncement)
    return ok({
      announcements,
      total,
      skip,
      limit,
      hasMore: (skip + announcements.length) < total
    }, requestId)
  }

  if (action === 'createSchoolAnnouncement') {
    const schoolId = actionSchool(event) || schoolIdOf(event.schoolId)
    if (!schoolId) return fail('INVALID_ARGUMENT', '缺少学校参数', requestId)
    const isAllowed = isHqAdmin || hostGrants.some(s => s.schoolId === schoolId)
    if (!isAllowed) {
      return fail('SCHOOL_SCOPE_DENIED', '无权发布该校公告', requestId)
    }
    const type = event.type === 'banner' ? 'banner' : 'notice'
    const title = text(event.title, 100).trim()
    if (!title && type === 'notice') return fail('INVALID_ARGUMENT', '公告标题不能为空（1-100字）', requestId)
    const content = text(event.content, 2000).trim()
    if (!content && type === 'notice') return fail('INVALID_ARGUMENT', '公告正文不能为空（1-2000字）', requestId)
    const imageUrl = typeof event.imageUrl === 'string' ? event.imageUrl.trim() : (typeof event.img === 'string' ? event.img.trim() : '')
    if (type === 'banner' && !imageUrl) return fail('INVALID_ARGUMENT', '轮播图必须提供图片地址 imageUrl', requestId)
    const targetUrl = typeof event.targetUrl === 'string' ? event.targetUrl.trim() : (typeof event.url === 'string' ? event.url.trim() : '')
    const targetType = event.targetType === 'miniprogram' ? 'miniprogram' : (event.targetType === 'h5' ? 'h5' : 'post')
    const appId = typeof event.appId === 'string' ? event.appId.trim() : (typeof event.Appid === 'string' ? event.Appid.trim() : '')
    const slot = typeof event.slot === 'string' ? event.slot.trim() : 'home_top'
    const startAt = Number(event.startAt) || null
    const endAt = Number(event.endAt) || null
    const order = typeof event.order === 'number' ? event.order : 0

    const schoolDoc = await db.collection('schools').doc(schoolId).get().catch(() => ({ data: null }))
    if (!schoolDoc || !schoolDoc.data) {
      return fail('SCHOOL_NOT_FOUND', '学校不存在', requestId)
    }

    const now = Date.now()
    const prefix = type === 'banner' ? 'ban' : 'ann'
    const announcementId = `${prefix}_${schoolId}_${now}_${Math.random().toString(36).slice(2, 8)}`
    // 遵从微信云开发规范：doc(id).set({ data }) 中的 data 严禁包含 _id 字段，否则报 [-501007 不能更新_id的值]
    const record = {
      id: announcementId,
      schoolId,
      type,
      slot,
      title: title || (type === 'banner' ? '首页横幅' : ''),
      content: content || '',
      imageUrl,
      targetUrl,
      targetType,
      appId,
      order,
      startAt,
      endAt,
      status: 'active',
      publisherUserId: actor.userId,
      publisherRole: isHqAdmin ? 'hq_admin' : 'big_host',
      createdAt: now,
      updatedAt: now,
      updatedBy: actor.userId
    }

    await db.runTransaction(async transaction => {
      await transaction.collection('announcements').doc(announcementId).set({ data: record })
      await appendLog(transaction, logData(actor, { role: isHqAdmin ? 'hq_admin' : 'big_host' }, 'createAnnouncement', requestId,
        { announcementId, schoolId, title: record.title, type }, null, { _id: announcementId, ...record }, schoolId, { success: true }))
    })

    return ok({ announcementId, schoolId, type, status: 'active', success: true }, requestId)
  }

  if (action === 'updateSchoolAnnouncement') {
    const announcementId = text(event.announcementId || event.id, 64).trim()
    if (!announcementId) return fail('INVALID_ARGUMENT', '缺少公告 ID', requestId)

    const existing = await db.collection('announcements').doc(announcementId).get().catch(() => ({ data: null }))
    const current = existing && existing.data
    if (!current) return fail('ANNOUNCEMENT_NOT_FOUND', '公告不存在', requestId)

    const realSchoolId = current.schoolId
    const isAllowed = isHqAdmin || hostGrants.some(s => s.schoolId === realSchoolId)
    if (!isAllowed) {
      return fail('SCHOOL_SCOPE_DENIED', '无权编辑该校公告', requestId)
    }

    const title = event.title !== undefined ? text(event.title, 100).trim() : current.title
    const content = event.content !== undefined ? text(event.content, 2000).trim() : current.content
    if (!title) return fail('INVALID_ARGUMENT', '公告标题不能为空', requestId)
    if (!content) return fail('INVALID_ARGUMENT', '公告正文不能为空', requestId)

    const now = Date.now()
    const updateData = {
      title,
      content,
      updatedAt: now,
      updatedBy: actor.userId
    }

    const beforeSnapshot = {
      title: current.title,
      content: current.content
    }

    await db.runTransaction(async transaction => {
      await transaction.collection('announcements').doc(announcementId).update({ data: updateData })
      await appendLog(transaction, logData(actor, { role: isHqAdmin ? 'hq_admin' : 'big_host' }, 'updateAnnouncement', requestId,
        { announcementId, schoolId: realSchoolId }, beforeSnapshot, updateData, realSchoolId, { success: true }))
    })

    return ok({ announcementId, schoolId: realSchoolId, success: true }, requestId)
  }

  if (action === 'setSchoolAnnouncementStatus') {
    const announcementId = text(event.announcementId || event.id, 64).trim()
    if (!announcementId) return fail('INVALID_ARGUMENT', '缺少公告 ID', requestId)

    const targetStatus = text(event.status, 32).trim()
    if (!['active', 'offline'].includes(targetStatus)) {
      return fail('INVALID_ARGUMENT', '状态仅限 active 或 offline', requestId)
    }
    const reason = text(event.reason, 500).trim()
    if (!reason) {
      return fail('INVALID_ARGUMENT', '请填写状态变更理由', requestId)
    }

    const existing = await db.collection('announcements').doc(announcementId).get().catch(() => ({ data: null }))
    const current = existing && existing.data
    if (!current) return fail('ANNOUNCEMENT_NOT_FOUND', '公告不存在', requestId)

    const realSchoolId = current.schoolId
    const isAllowed = isHqAdmin || hostGrants.some(s => s.schoolId === realSchoolId)
    if (!isAllowed) {
      return fail('SCHOOL_SCOPE_DENIED', '无权操作该校公告', requestId)
    }

    if (current.status === targetStatus) {
      return ok({ announcementId, schoolId: realSchoolId, status: targetStatus, unchanged: true }, requestId)
    }

    const now = Date.now()
    const updateData = {
      status: targetStatus,
      updatedAt: now,
      updatedBy: actor.userId
    }
    if (targetStatus === 'offline') {
      updateData.offlineAt = now
      updateData.offlineReason = reason
    } else {
      updateData.reopenedAt = now
      updateData.reopenReason = reason
    }

    await db.runTransaction(async transaction => {
      await transaction.collection('announcements').doc(announcementId).update({ data: updateData })
      await appendLog(transaction, logData(actor, { role: isHqAdmin ? 'hq_admin' : 'big_host' }, 'setAnnouncementStatus', requestId,
        { announcementId, schoolId: realSchoolId, status: targetStatus, reason }, { status: current.status }, updateData, realSchoolId, { success: true }))
    })

    return ok({ announcementId, schoolId: realSchoolId, previousStatus: current.status, status: targetStatus, success: true }, requestId)
  }

  return fail('UNKNOWN_ACTION', '未知的公告管理操作', requestId)
}

async function listPublicAnnouncements(event, requestId) {
  const schoolId = actionSchool(event) || schoolIdOf(event.schoolId)
  if (!schoolId) return fail('INVALID_ARGUMENT', '缺少学校参数', requestId)

  const baseQuery = { schoolId }
  if (event.type && (event.type === 'banner' || event.type === 'notice')) {
    baseQuery.type = event.type
  }
  const totalCountRes = await db.collection('announcements').where(baseQuery).count().catch(() => ({ total: 0 }))
  const enabledV2 = Boolean(totalCountRes && totalCountRes.total > 0)

  const listQuery = { schoolId, status: 'active' }
  if (event.type && (event.type === 'banner' || event.type === 'notice')) {
    listQuery.type = event.type
  }

  const listRes = await db.collection('announcements')
    .where(listQuery)
    .orderBy('order', 'asc')
    .orderBy('createdAt', 'desc')
    .limit(20)
    .get()
    .catch(() => ({ data: [] }))

  const announcements = (listRes.data || []).map(safeAnnouncement)
  return ok({
    announcements,
    enabledV2,
    total: announcements.length,
    schoolId
  }, requestId)
}

async function handleSpamSampleAction(event, actor, role, roleRecords, requestId, action) {
  const allowedSchools = await readAllowedSchools().catch(() => new Set())
  const validV2 = (roleRecords || []).filter(item => item && item.schemaVersion === 2 &&
    (item.role === 'hq_admin' || allowedSchools.has(item.schoolId)) && validV2Grant(item, actor.userId, Date.now()))
  const context = v2Context(validV2, actor.userId, '')
  const isHqAdmin = context.isHqAdmin
  const hostGrants = context.schools.filter(item => item.role === 'big_host')
  const isHost = isHqAdmin || context.schools.length > 0

  if (!isHost) {
    return fail('PERMISSION_DENIED', '无垃圾样本库管理权限', requestId)
  }

  const requestedSchoolId = actionSchool(event)

  if (action === 'listSpamSamples') {
    if (!isHqAdmin && requestedSchoolId && !context.schools.some(item => item.schoolId === requestedSchoolId)) {
      return fail('SCHOOL_SCOPE_DENIED', '无该校样本查看权限', requestId)
    }
    const targetSchool = requestedSchoolId || (hostGrants[0] && hostGrants[0].schoolId) || ''
    const where = targetSchool
      ? { scope: _.in([targetSchool, '*']) }
      : (isHqAdmin ? {} : { scope: '*' })
    const limit = Number.isInteger(event.limit) ? Math.min(event.limit, 100) : 50
    const res = await db.collection('spam_samples').where(where).orderBy('createdAt', 'desc').limit(limit).get().catch(() => ({ data: [] }))
    return ok({ samples: res.data || [], schoolId: targetSchool }, requestId)
  }

  if (!isHqAdmin && !hostGrants.length) {
    return fail('PERMISSION_DENIED', '仅大主持或超管可维护垃圾样本库', requestId)
  }

  if (action === 'createSpamSample') {
    const rawContent = text(event.content, 1000)
    if (!rawContent) return fail('INVALID_ARGUMENT', '样本内容不能为空', requestId)
    const reason = text(event.reason, 200) || '高频违规模板'
    const category = text(event.category, 32) || 'spam'
    const sourcePostId = text(event.sourcePostId, 128) || null

    let scope = text(event.scope, 64)
    if (!isHqAdmin) {
      if (!requestedSchoolId || !hostGrants.some(item => item.schoolId === requestedSchoolId)) {
        return fail('SCHOOL_SCOPE_DENIED', '大主持仅可维护本校垃圾样本', requestId)
      }
      scope = requestedSchoolId
    } else {
      scope = scope || '*'
    }

    const now = Date.now()
    const fingerprint = generateFingerprint(rawContent)
    const sampleRecord = {
      content: rawContent,
      fingerprint,
      category,
      scope,
      matchStrategy: text(event.matchStrategy, 32) || 'similarity',
      threshold: Number.isFinite(event.threshold) ? event.threshold : 0.75,
      reason,
      status: 'active',
      sourcePostId,
      addedByUserId: actor.userId,
      addedByRole: isHqAdmin ? 'hq_admin' : 'big_host',
      createdAt: now,
      updatedAt: now
    }

    let added
    await db.runTransaction(async transaction => {
      added = await transaction.collection('spam_samples').add({ data: sampleRecord })
      await appendLog(transaction, logData(actor, { role: isHqAdmin ? 'hq_admin' : 'big_host' }, 'createSpamSample', requestId,
        { sampleId: added._id, scope, category }, null, sampleRecord, scope === '*' ? '' : scope, { sampleId: added._id }))
    })

    return ok({ sampleId: added._id, scope, status: 'active' }, requestId)
  }

  if (action === 'toggleSpamSampleStatus') {
    const sampleId = text(event.sampleId, 128)
    if (!sampleId) return fail('INVALID_ARGUMENT', '缺少样本 ID', requestId)
    const newStatus = event.status === 'disabled' ? 'disabled' : 'active'
    const reason = text(event.reason, 200) || (newStatus === 'disabled' ? '停用样本' : '启用样本')

    const docRes = await db.collection('spam_samples').doc(sampleId).get().catch(() => ({ data: null }))
    const sample = docRes.data
    if (!sample) return fail('SAMPLE_NOT_FOUND', '样本不存在', requestId)

    if (!isHqAdmin) {
      if (sample.scope === '*' || !hostGrants.some(item => item.schoolId === sample.scope)) {
        return fail('SCHOOL_SCOPE_DENIED', '大主持无权修改全局或其他校区样本', requestId)
      }
    }

    const now = Date.now()
    await db.runTransaction(async transaction => {
      await transaction.collection('spam_samples').doc(sampleId).update({ data: { status: newStatus, updatedAt: now } })
      await appendLog(transaction, logData(actor, { role: isHqAdmin ? 'hq_admin' : 'big_host' }, 'toggleSpamSampleStatus', requestId,
        { sampleId, status: newStatus, reason }, { status: sample.status }, { status: newStatus }, sample.scope === '*' ? '' : sample.scope, { success: true }))
    })

    return ok({ sampleId, status: newStatus }, requestId)
  }

  return fail('UNKNOWN_ACTION', '未知的样本库操作', requestId)
}

module.exports = { listPendingPosts, handleHideCommentV2, handleRestoreCommentV2, handleDeleteComment, handleAnnouncementAction, listPublicAnnouncements, handleSpamSampleAction }
