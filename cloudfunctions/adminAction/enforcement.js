/**
 * 处罚单：一次处罚一条主记录，处罚、解封、全平台封禁申请共用。
 * user_restrictions 仍负责“当前是否生效”，本集合负责完整上下文与时间线。
 */

const CASE_COLLECTION = 'enforcement_cases'

function caseIdForRestriction(restrictionId) {
  return `case_${restrictionId}`
}

function scopeOf(schoolId) {
  return schoolId === '*' ? 'global' : 'school'
}

function buildRestrictionCase({ restriction, target, actor, schoolId, requestId, now }) {
  return {
    _id: caseIdForRestriction(restriction._id || ''),
    caseType: 'account_enforcement',
    targetUserId: target.userId,
    targetName: target.nickName || target.name || '',
    scope: scopeOf(restriction.scopeSchoolId),
    schoolId: restriction.scopeSchoolId === '*' ? '' : (schoolId || ''),
    type: restriction.type,
    status: restriction.active ? 'active' : 'revoked',
    reason: restriction.reason || '',
    evidence: { postIds: [], commentIds: [], reportIds: [] },
    startsAt: restriction.startsAt,
    expiresAt: restriction.expiresAt,
    restrictionId: restriction._id || '',
    createdBy: actor.userId,
    createdAt: now,
    updatedAt: now,
    requestId,
    timeline: [{
      at: now,
      by: actor.userId,
      action: 'created',
      note: restriction.reason || '发起处罚'
    }]
  }
}

function buildGlobalBanCase({ request, target, actor, schoolId, requestId, moderationRequestId, now }) {
  return {
    _id: `case_req_${moderationRequestId}`,
    caseType: 'global_ban_request',
    targetUserId: request.targetUserId,
    targetName: target.nickName || target.name || '',
    scope: 'global',
    schoolId: schoolId || '',
    type: 'global_ban',
    status: 'pending',
    reason: request.reason || '',
    evidence: {
      postIds: Array.isArray(request.evidencePostIds) ? request.evidencePostIds : [],
      commentIds: [],
      reportIds: []
    },
    startsAt: now,
    expiresAt: 0,
    restrictionId: '',
    moderationRequestId,
    createdBy: actor.userId,
    createdAt: now,
    updatedAt: now,
    requestId,
    timeline: [{
      at: now,
      by: actor.userId,
      action: 'requested',
      note: request.reason || '提交全平台封禁申请'
    }]
  }
}

async function ensureCollection(db) {
  if (db && typeof db.createCollection === 'function') {
    try {
      await db.createCollection(CASE_COLLECTION).catch(() => {})
    } catch (_) {}
  }
}

async function addCase(db, caseDoc) {
  if (!caseDoc || !caseDoc._id) return null
  try {
    const added = await db.collection(CASE_COLLECTION).add({ data: caseDoc })
    return added && added._id ? added._id : caseDoc._id
  } catch (err) {
    // 集合尚未创建时不阻断处罚主流程；集合就绪后自动补记。
    return null
  }
}

async function closeCase(db, restriction, actor, reason, now) {
  if (!restriction) return
  const caseId = restriction.enforcementCaseId || caseIdForRestriction(restriction._id || '')
  if (!caseId) return
  try {
    const res = await db.collection(CASE_COLLECTION).doc(caseId).get()
    const current = res && res.data
    if (!current) return
    const timeline = Array.isArray(current.timeline) ? current.timeline : []
    await db.collection(CASE_COLLECTION).doc(caseId).update({
      data: {
        status: 'revoked',
        updatedAt: now,
        endedAt: now,
        endedBy: actor.userId,
        timeline: timeline.concat([{ at: now, by: actor.userId, action: 'revoked', note: reason || '解除处罚' }])
      }
    })
  } catch (_) {
    // 历史处罚可能没有处罚单；解封不能被追溯记录阻断。
  }
}

async function updateCaseStatus(db, caseId, status, actor, note, now) {
  if (!caseId) return
  try {
    const currentRes = await db.collection(CASE_COLLECTION).doc(caseId).get()
    const current = currentRes && currentRes.data
    if (!current) return
    const timeline = Array.isArray(current.timeline) ? current.timeline : []
    await db.collection(CASE_COLLECTION).doc(caseId).update({
      data: {
        status,
        updatedAt: now,
        timeline: timeline.concat([{ at: now, by: actor.userId, action: status, note: note || '' }])
      }
    })
  } catch (_) {}
}

module.exports = {
  CASE_COLLECTION,
  caseIdForRestriction,
  buildRestrictionCase,
  buildGlobalBanCase,
  ensureCollection,
  addCase,
  closeCase,
  updateCaseStatus
}
