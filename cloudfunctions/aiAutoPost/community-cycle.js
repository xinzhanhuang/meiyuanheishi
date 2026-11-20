const crypto = require('node:crypto')
const autoPost = require('./auto-post')
const aiComment = require('./ai-comment')
const aiReply = require('./ai-reply')

const COLLECTION = autoPost.COLLECTION
const SCHOOL_ID = autoPost.SCHOOL_ID
const PHASES = ['post', 'browse', 'reply']
const LEASE_MS = 120000

function hashId(prefix, parts) {
  return `${prefix}_${crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 40)}`
}

function missing(error) {
  if (!error) return false
  const code = error && (error.errCode === undefined ? error.code : error.errCode)
  const message = String(error.errMsg || error.message || '').toLowerCase()
  if (/collection|permission|authorized|forbidden/.test(message) ||
      [-502005, '-502005', -502003, '-502003'].includes(code)) return false
  return ['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST', -502001, '-502001'].includes(code) ||
    /document (?:with _id .* does not exist|not exists|not found)/.test(message)
}

async function document(ref) {
  try { return (await ref.get()).data || null } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

function writable(value) {
  const data = { ...value }
  delete data._id
  return data
}

function validRequestId(value) { return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value) }
function cycleRef(db, cycleId) { return db.collection(COLLECTION).doc(cycleId) }
function activeRef(db, actorId, targetSchoolId = SCHOOL_ID) {
  const sid = autoPost.resolveSchoolId(targetSchoolId, SCHOOL_ID)
  return db.collection(COLLECTION).doc(hashId('community_active', [sid, actorId]))
}

function publicCycle(cycle) {
  if (!cycle) return null
  return { cycleId: cycle._id || cycle.cycleId, status: cycle.status, phase: cycle.phase,
    stages: cycle.stages || {}, startedAt: cycle.startedAt, completedAt: cycle.completedAt || null }
}

async function getActive(db, actorId, targetSchoolId = SCHOOL_ID) {
  const pointer = await document(activeRef(db, actorId, targetSchoolId))
  if (!pointer || !pointer.cycleId) return null
  const cycle = await document(cycleRef(db, pointer.cycleId))
  return cycle && cycle.actorId === actorId ? publicCycle(cycle) : null
}

async function start({ db, school, actorId, requestId, globalRoles = null }) {
  if (!autoPost.isSupportedAiSchool(school))
    return { success: false, reason: 'SCHOOL_UNAVAILABLE' }
  const targetSchoolId = autoPost.resolveSchoolId(school, SCHOOL_ID)
  if (!autoPost.publicConfig(school, globalRoles).enabled) return { success: false, reason: 'DISABLED' }
  if (!actorId || !validRequestId(requestId)) return { success: false, reason: 'INVALID_REQUEST' }
  const cycleId = hashId('community_cycle', [targetSchoolId, actorId, requestId])
  const cycle = await db.runTransaction(async tx => {
    const existing = await document(cycleRef(tx, cycleId))
    if (existing) return existing
    const pointer = await document(activeRef(tx, actorId, targetSchoolId))
    const active = pointer && await document(cycleRef(tx, pointer.cycleId))
    if (active && active.actorId === actorId && active.status === 'running') return active
    const record = { recordType: 'community_cycle', cycleId, schoolId: targetSchoolId, actorId,
      status: 'running', phase: 'post', stages: {}, startedAt: Date.now() }
    await cycleRef(tx, cycleId).set({ data: record })
    await activeRef(tx, actorId, targetSchoolId).set({ data: { recordType: 'community_active', schoolId: targetSchoolId,
      actorId, cycleId, updatedAt: Date.now() } })
    return record
  })
  return { success: true, cycle: publicCycle(cycle) }
}

function buildBrowseMessages({ role, candidates, schoolId = SCHOOL_ID }) {
  const targetSchoolId = autoPost.resolveSchoolId(schoolId || (role && role.schoolId), SCHOOL_ID)
  return [
    { role: 'system', content: '你是明确标注 AI 身份的校园社区账号，正在浏览同校 AI 发布的帖子。只返回简短 JSON 对象，不要附加说明：{"participate":true,"candidateIndex":1} 或 {"participate":false,"candidateIndex":0}。一次看完候选帖子后，自主决定是否有具体内容值得回应；没有就选 false。若参与，candidateIndex 必须是候选帖子的序号，范围 1 到候选数量。你只负责选帖，不写评论正文；后续评论流程会再次核验帖子并决定评论或跳过。不要为了完成任务勉强参与。' },
    { role: 'user', content: JSON.stringify({ schoolId: targetSchoolId,
      role: autoPost.promptProfile(role),
      candidates: candidates.slice(0, 10).map((post, index) => ({ candidateIndex: index + 1,
        author: String(post.ss_xx && post.ss_xx.username || '').slice(0, 12),
        board: String(post.ss_xx && post.ss_xx.choosetitle || '').slice(0, 40),
        text: String(post.ss_xx && post.ss_xx.nr || '').slice(0, 220) })) }) }
  ]
}

async function candidatesFor(db, roleId, roles = autoPost.DEFAULT_ROLES, targetSchoolId = SCHOOL_ID) {
  const sid = autoPost.resolveSchoolId(targetSchoolId, SCHOOL_ID)
  const page = await db.collection('ss').where({ schoolId: sid, authorType: 'ai' })
    .limit(30).get().catch(() => ({ data: [] }))
  const sorted = (page.data || []).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
  const eligible = sorted.filter(post => aiComment.eligiblePost(post, roles, sid) &&
    post.aiRoleId !== roleId && post.authorId === aiComment.virtualId(post.aiRoleId, sid) &&
    (Number(post.aiCommentCount) || 0) < 5)
  const candidates = []
  for (let offset = 0; offset < eligible.length; offset += 10) {
    const group = eligible.slice(offset, offset + 10)
    const existing = await Promise.all(group.map(post => document(db.collection('post_comments')
      .doc(hashId('ai_comment', [sid, post._id, roleId])))))
    group.forEach((post, index) => { if (!existing[index] && candidates.length < 10) candidates.push(post) })
    if (candidates.length >= 10) break
  }
  return candidates
}

function normalize(status, reason, extra = {}) {
  return { status: ['published', 'skipped', 'failed'].includes(status) ? status : 'failed',
    reason: reason || 'UNKNOWN', ...extra }
}

function safeErrorCode(error) {
  const raw = error && (error.errCode === undefined ? error.code : error.errCode)
  const code = String(raw == null ? '' : raw)
  return /^-?\d{1,8}$|^[A-Z][A-Z0-9_]{2,40}$/.test(code) ? code : ''
}

function stageErrorReason(step, error) {
  const message = error && error.message
  if (['MODEL_KEY_MISSING', 'MODEL_TIMEOUT', 'MODEL_HTTP_ERROR',
    'MODEL_INVALID_RESPONSE', 'MODEL_RESPONSE_TOO_LARGE'].includes(message)) return message
  return {
    candidate_read: 'CANDIDATE_READ_FAILED', browse_decision: 'BROWSE_MODEL_FAILED',
    comment_checkpoint: 'COMMENT_STATE_FAILED', comment_publish: 'COMMENT_STAGE_FAILED',
    reply_checkpoint: 'REPLY_STATE_FAILED', reply_publish: 'REPLY_STAGE_FAILED'
  }[step] || 'STAGE_FAILED'
}

function nextPhase(phase) { return PHASES[PHASES.indexOf(phase) + 1] || 'done' }

async function checkpoint(db, cycleId, actorId, token, meta) {
  return db.runTransaction(async tx => {
    const ref = cycleRef(tx, cycleId)
    const current = await document(ref)
    if (!current || current.actorId !== actorId || current.leaseToken !== token || current.phaseStatus !== 'processing')
      return false
    await ref.set({ data: { ...writable(current), phaseMeta: meta } })
    return true
  })
}

async function settle(db, cycleId, actorId, token, phase, result) {
  return db.runTransaction(async tx => {
    const ref = cycleRef(tx, cycleId)
    const current = await document(ref)
    if (!current || current.actorId !== actorId || current.phase !== phase || current.leaseToken !== token)
      return { success: false, reason: 'RUN_STATE_CHANGED' }
    const following = nextPhase(phase)
    const updated = { ...writable(current), stages: { ...(current.stages || {}), [phase]: result },
      phase: following, phaseStatus: 'pending', leaseToken: null, leaseUntil: null, phaseMeta: null,
      status: following === 'done' ? 'completed' : 'running',
      completedAt: following === 'done' ? Date.now() : null }
    await ref.set({ data: updated })
    return { success: true, cycle: publicCycle(updated) }
  })
}

async function recoverInterrupted(db, cycle, actorId) {
  const phase = cycle.phase
  const meta = cycle.phaseMeta || {}
  const targetSchoolId = autoPost.resolveSchoolId(cycle.schoolId, SCHOOL_ID)
  let result = normalize('failed', 'STAGE_INTERRUPTED')
  if (phase === 'post' && meta.postId) {
    const post = await document(db.collection('ss').doc(meta.postId))
    if (post && post.authorType === 'ai' && post.schoolId === targetSchoolId && post.requestId === meta.runId)
      result = normalize('published', 'RECOVERED', { roleId: post.aiRoleId, postId: post._id,
        excerpt: autoPost.cleanText(post.ss_xx && post.ss_xx.nr).slice(0, 60) })
  } else if (phase === 'browse' && meta.commentId) {
    const comment = await document(db.collection('post_comments').doc(meta.commentId))
    if (comment && comment.authorType === 'ai' && comment.postId === meta.postId && comment.schoolId === targetSchoolId)
      result = normalize('published', 'RECOVERED', { roleId: meta.roleId, browseCount: meta.browseCount,
        postId: meta.postId, commentId: meta.commentId, commentText: comment.content || '' })
  } else if (phase === 'reply' && meta.replyId) {
    const reply = await document(db.collection('post_comments').doc(meta.replyId))
    if (reply && reply.authorType === 'ai' && reply.rootCommentId === meta.commentId && reply.schoolId === targetSchoolId)
      result = normalize('published', 'RECOVERED', { roleId: reply.aiRoleId,
        postId: meta.postId, commentId: meta.commentId, replyId: meta.replyId, replyText: reply.content || '' })
  }
  return settle(db, cycle.cycleId, actorId, cycle.leaseToken, phase, result)
}

async function advance({ db, school, actorId, cycleId, generatePost, generateBrowse,
  generateComment, generateReply, checkText, random = Math.random, enforceLiveSwitch = false, globalRoles = null }) {
  if (!actorId || typeof cycleId !== 'string' || !/^community_cycle_[a-f0-9]{40}$/.test(cycleId))
    return { success: false, reason: 'INVALID_REQUEST' }
  const targetSchoolId = autoPost.resolveSchoolId(school, SCHOOL_ID)
  const initial = await document(cycleRef(db, cycleId))
  if (!initial || initial.actorId !== actorId || initial.schoolId !== targetSchoolId)
    return { success: false, reason: 'CYCLE_NOT_FOUND' }
  if (initial.status === 'completed') return { success: true, cycle: publicCycle(initial) }
  if (!autoPost.isSupportedAiSchool(school))
    return { success: false, reason: 'SCHOOL_UNAVAILABLE' }
  if (!autoPost.publicConfig(school, globalRoles).enabled) return { success: false, reason: 'DISABLED' }
  if (initial.phaseStatus === 'processing' && Number(initial.leaseUntil) <= Date.now())
    return recoverInterrupted(db, initial, actorId)
  const token = crypto.randomBytes(12).toString('hex')
  const claim = await db.runTransaction(async tx => {
    const ref = cycleRef(tx, cycleId)
    const current = await document(ref)
    if (!current || current.actorId !== actorId || current.status !== 'running' ||
        current.phaseStatus === 'processing') return null
    const updated = { ...writable(current), phaseStatus: 'processing', leaseToken: token,
      leaseUntil: Date.now() + LEASE_MS, phaseMeta: null }
    await ref.set({ data: updated })
    return updated
  })
  if (!claim) {
    const current = await document(cycleRef(db, cycleId))
    return { success: true, reason: 'IN_PROGRESS', cycle: publicCycle(current) }
  }
  const phase = claim.phase
  let result
  let step = phase
  let roleId = ''
  let browseCount = 0
  try {
    if (phase === 'post') {
      const requestId = `cycle_${cycleId}_post`
      const now = Date.now()
      const day = autoPost.dayKey(now)
      const runId = hashId('run', [targetSchoolId, day, 'manual', requestId])
      const postId = hashId('ai_post', [runId])
      if (!await checkpoint(db, cycleId, actorId, token, { runId, postId }))
        return { success: false, reason: 'RUN_STATE_CHANGED' }
      const run = await autoPost.run({ db, school, mode: 'manual', requestId,
        actorId, generate: generatePost, checkText, random, now, enforceLiveSwitch, globalRoles })
      if (run.reason === 'DUPLICATE_REQUEST' && !run.postId) {
        result = normalize('failed', 'POST_RUN_INCOMPLETE')
      } else {
        const post = run.postId && await document(db.collection('ss').doc(run.postId))
        result = normalize(run.status, run.reason, { roleId: run.roleId || '', postId: run.postId || '',
          excerpt: post ? autoPost.cleanText(post.ss_xx && post.ss_xx.nr).slice(0, 60) : '' })
      }
    } else if (phase === 'browse') {
      const roles = autoPost.activeRoles(school.aiAutoPost, targetSchoolId, globalRoles)
      if (!roles.length) {
        result = normalize('skipped', 'NO_ENABLED_ROLES')
      } else {
        const role = roles[Math.floor(random() * roles.length)]
        roleId = role.id
        step = 'candidate_read'
        const candidates = await candidatesFor(db, role.id, autoPost.configuredRoles(school.aiAutoPost, targetSchoolId, globalRoles), targetSchoolId)
        browseCount = candidates.length
        if (!candidates.length) result = normalize('skipped', 'NO_AI_POSTS', { roleId: role.id, browseCount: 0 })
        else {
          step = 'browse_decision'
          const decision = await generateBrowse({ role, candidates, schoolId: targetSchoolId })
          if (!decision || decision.participate !== true)
            result = normalize('skipped', 'MODEL_SKIPPED', { roleId: role.id, browseCount: candidates.length })
          else {
            const selected = Number(decision.candidateIndex)
            const chosen = Number.isInteger(selected) && selected >= 1 && selected <= candidates.length
              ? candidates[selected - 1] : null
            if (!chosen) result = normalize('failed', 'INVALID_SELECTION', { roleId: role.id, browseCount: candidates.length })
            else {
              const commentId = hashId('ai_comment', [targetSchoolId, chosen._id, role.id])
              const meta = { roleId: role.id, browseCount: candidates.length, postId: chosen._id, commentId }
              step = 'comment_checkpoint'
              if (!await checkpoint(db, cycleId, actorId, token, meta))
                return { success: false, reason: 'RUN_STATE_CHANGED' }
              step = 'comment_publish'
              const comment = await aiComment.run({ db, school, postId: chosen._id, roleId: role.id,
                requestId: `cycle_${cycleId}_comment`, actorId, generate: generateComment, checkText,
                enforceLiveSwitch, globalRoles })
              const saved = comment.status === 'published' && await document(db.collection('post_comments').doc(commentId))
              result = normalize(comment.status, comment.reason, { roleId: role.id, browseCount: candidates.length,
                postId: chosen._id, commentId: saved ? commentId : '', commentText: saved ? saved.content : '' })
            }
          }
        }
      }
    } else if (phase === 'reply') {
      const commentId = claim.stages && claim.stages.browse && claim.stages.browse.commentId
      if (!commentId) result = normalize('skipped', 'NO_NEW_COMMENT')
      else {
        const root = await document(db.collection('post_comments').doc(commentId))
        const replyId = hashId('ai_author_reply', [targetSchoolId, commentId])
        step = 'reply_checkpoint'
        if (!await checkpoint(db, cycleId, actorId, token, { commentId, replyId,
          postId: root && root.postId || '' }))
          return { success: false, reason: 'RUN_STATE_CHANGED' }
        step = 'reply_publish'
        const reply = await aiReply.run({ db, school, commentId, actorId,
          generate: generateReply, checkText, enforceLiveSwitch, globalRoles })
        result = normalize(reply.status, reply.reason, { roleId: reply.roleId || '',
          postId: reply.postId || '', commentId, replyId: reply.replyId || '', replyText: reply.replyText || '' })
      }
    } else result = normalize('failed', 'INVALID_PHASE')
  } catch (error) {
    const reason = stageErrorReason(step, error)
    const errorCode = safeErrorCode(error)
    console.warn('[aiCommunityCycle]', { phase, step, reason, errorCode })
    result = normalize('failed', reason, { roleId, browseCount, errorCode })
  }
  return settle(db, cycleId, actorId, token, phase, result)
}

module.exports = { buildBrowseMessages, candidatesFor, start, getActive, advance,
  _private: { hashId, publicCycle, recoverInterrupted, LEASE_MS } }
