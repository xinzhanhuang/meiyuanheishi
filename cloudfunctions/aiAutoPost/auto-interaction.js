const crypto = require('node:crypto')

const COLLECTION = 'ai_auto_post_state'
const LEASE_MS = 180000
const MAX_FAILURES = 2
const PLAN_WEIGHTS = [1, 2, 2, 2, 3, 3, 3, 4, 4, 5]
const DEFAULT_RUN_DUE_BATCH = 1

function startOfTodayMs(now) {
  const bj = new Date(now + 8 * 3600000)
  return Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate()) - 8 * 3600000
}

function hashId(prefix, parts) {
  return `${prefix}_${crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 40)}`
}

function missing(error) {
  const code = error && (error.errCode === undefined ? error.code : error.errCode)
  const message = String(error && (error.errMsg || error.message) || '').toLowerCase()
  return ['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST', -502001, '-502001'].includes(code) ||
    /document (?:with _id .* does not exist|not exists|not found)/.test(message)
}

async function document(ref) {
  try { return (await ref.get()).data || null } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

function writable(value) { const data = { ...value }; delete data._id; return data }
function taskId(kind, schoolId, sourceId) { return hashId(`ai_auto_${kind}`, [schoolId, sourceId]) }
function delayMs(min, max, random) { return (min + Math.floor(Math.max(0, Math.min(0.999999, random())) * (max - min + 1))) * 60000 }
function plannedAttempts(random) { return PLAN_WEIGHTS[Math.floor(Math.max(0, Math.min(0.999999, random())) * PLAN_WEIGHTS.length)] }
function taskFailure(error, task) {
  const code = error && (error.code || error.errCode)
  console.warn('[aiAutoInteraction]', { taskId: task._id || '', schoolId: task.schoolId,
    kind: task.kind, code: typeof code === 'string' || typeof code === 'number' ? code : 'UNEXPECTED_ERROR' })
  const safeCode = String(code || error && error.message || '')
  return { status: 'failed', reason: /^[A-Z][A-Z0-9_]{2,50}$/.test(safeCode)
    ? safeCode : 'TASK_EXECUTION_FAILED' }
}

async function enqueuePost(tx, schoolId, postId, now, random = Math.random) {
  const planned = plannedAttempts(random)
  await tx.collection(COLLECTION).doc(taskId('comment', schoolId, postId)).set({ data: {
    recordType: 'auto_interaction', kind: 'comment', schoolId, postId,
    status: planned ? 'pending' : 'completed', reason: planned ? 'WAITING' : 'ZERO_COMMENT_PLAN',
    planned, attempts: 0, successes: 0, failures: 0,
    nextAt: planned ? now + delayMs(1, 10, random) : null,
    createdAt: now, updatedAt: now
  } })
}

function chooseCommenter(roles, post, comments, random = Math.random, recent = [], now = Date.now()) {
  const used = new Set(comments.map(item => item.aiRoleId))
  const cooled = new Set(recent.filter(item => now - Number(item.createdAt) < 20 * 60000)
    .map(item => item.aiRoleId))
  const text = String(post.ss_xx && post.ss_xx.nr || '').toLowerCase()
  const choices = roles.filter(role => role.enabled && role.id !== post.aiRoleId &&
    !used.has(role.id) && !cooled.has(role.id))
  const weights = choices.map(role => {
    const interests = String(role.interests || '').split(/[、,，\s]+/).filter(word => word.length >= 2)
    return (Number(role.commentWeight) > 0 ? Number(role.commentWeight) : 1) *
      (interests.some(word => text.includes(word.toLowerCase())) ? 1.5 : 1)
  })
  let position = Math.max(0, Math.min(0.999999, random())) * weights.reduce((sum, weight) => sum + weight, 0)
  return choices.find((_, index) => (position -= weights[index]) < 0) || null
}

async function claimTask(db, id, now) {
  const token = crypto.randomBytes(12).toString('hex')
  const task = await db.runTransaction(async tx => {
    const ref = tx.collection(COLLECTION).doc(id)
    const current = await document(ref)
    if (!current || !['comment', 'reply'].includes(current.kind) ||
        !((current.status === 'pending' && Number(current.nextAt) <= now) ||
          (current.status === 'processing' && Number(current.leaseUntil) <= now))) return null
    const updated = { ...writable(current), status: 'processing', leaseToken: token,
      leaseUntil: now + LEASE_MS, lastStartedAt: now, updatedAt: now }
    await ref.set({ data: updated })
    return updated
  })
  return task ? { task, token } : null
}

async function saveChoice(db, id, token, roleId, requestId) {
  return db.runTransaction(async tx => {
    const ref = tx.collection(COLLECTION).doc(id)
    const current = await document(ref)
    if (!current || current.status !== 'processing' || current.leaseToken !== token) return false
    await ref.set({ data: { ...writable(current), roleId, requestId } })
    return true
  })
}

async function settle(db, id, token, update, replyTask = null) {
  return db.runTransaction(async tx => {
    const ref = tx.collection(COLLECTION).doc(id)
    const current = await document(ref)
    if (!current || current.status !== 'processing' || current.leaseToken !== token) return false
    const completedAt = Date.now()
    const isFailed = update.status === 'failed'
    await ref.set({ data: { ...writable(current), ...update,
      leaseToken: null, leaseUntil: null, lastFinishedAt: completedAt,
      failedAt: isFailed ? completedAt : (current.failedAt || null),
      failReason: isFailed ? (update.reason || '') : (current.failReason || ''),
      lastDurationMs: Math.max(0, completedAt - (Number(current.lastStartedAt) || completedAt)),
      updatedAt: completedAt } })
    if (replyTask) {
      const replyRef = tx.collection(COLLECTION).doc(replyTask.id)
      if (!await document(replyRef)) await replyRef.set({ data: replyTask.data })
    }
    return true
  })
}

async function processOne({ db, school, id, generateComment, generateReply, checkText,
  now = Date.now(), random = Math.random, globalRoles = null }) {
  const autoPost = require('./auto-post')
  const aiComment = require('./ai-comment')
  const aiReply = require('./ai-reply')
  const schoolId = autoPost.resolveSchoolId(school)
  let effectiveGlobalRoles = globalRoles
  if (!effectiveGlobalRoles && db) {
    try {
      const globalDoc = await document(db.collection(COLLECTION).doc(autoPost.GLOBAL_ROLES_DOC_ID))
      if (globalDoc && globalDoc.roles && typeof globalDoc.roles === 'object') {
        effectiveGlobalRoles = globalDoc.roles
      }
    } catch (_) {}
  }
  if (!autoPost.isSupportedAiSchool(school) || !autoPost.publicConfig(school, effectiveGlobalRoles).enabled)
    return { status: 'skipped', reason: 'DISABLED_OR_SCHOOL_UNAVAILABLE' }
  const claimed = await claimTask(db, id, now)
  if (!claimed) return { status: 'skipped', reason: 'NOT_DUE_OR_CLAIMED' }
  const { task, token } = claimed
  if (task.schoolId !== schoolId) {
    await settle(db, id, token, { status: 'failed', reason: 'SCHOOL_MISMATCH' })
    return { status: 'failed', reason: 'SCHOOL_MISMATCH' }
  }
  const post = await document(db.collection('ss').doc(task.postId))
  const knownRoles = autoPost.configuredRoles(school.aiAutoPost, schoolId, effectiveGlobalRoles)
  if (!aiComment.hasBasicEligibility(post, knownRoles, schoolId) ||
      post.authorId !== aiComment.virtualId(post.aiRoleId, schoolId)) {
    await settle(db, id, token, { status: 'completed', reason: 'POST_UNAVAILABLE' })
    return { status: 'skipped', reason: 'POST_UNAVAILABLE' }
  }
  // 限制只评论/回复当天发布的帖子，隔夜或历史积压老帖直接结束任务，避免挖坟
  const postCreatedAt = Number(post.time) || Number(post.createdAt) || Number(post.ss_xx && post.ss_xx.firsttime) || 0
  if (postCreatedAt > 0 && autoPost.dayKey(postCreatedAt) !== autoPost.dayKey(now)) {
    await settle(db, id, token, { status: 'completed', reason: 'POST_NOT_TODAY', nextAt: null })
    return { status: 'skipped', reason: 'POST_NOT_TODAY' }
  }
  if (!post.aiReview || !post.aiReview.status) {
    await settle(db, id, token, { status: 'failed', reason: 'REVIEW_STATUS_UNKNOWN' })
    return { status: 'failed', reason: 'REVIEW_STATUS_UNKNOWN' }
  }
  if (post.aiReview.status !== 'done') {
    if (['rejected', 'hidden', 'deleted'].includes(post.aiReview.status)) {
      await settle(db, id, token, { status: 'completed', reason: 'POST_REJECTED' })
      return { status: 'skipped', reason: 'POST_REJECTED' }
    }
    const waits = Number(task.reviewWaits) || 0
    await settle(db, id, token, waits >= 24
      ? { status: 'failed', reason: 'REVIEW_NOT_COMPLETED', reviewWaits: waits + 1 }
      : { status: 'pending', reason: 'WAITING_REVIEW', reviewWaits: waits + 1, nextAt: now + 5 * 60000 })
    return waits >= 24 ? { status: 'failed', reason: 'REVIEW_NOT_COMPLETED' }
      : { status: 'skipped', reason: 'WAITING_REVIEW' }
  }
  if (task.kind === 'reply') {
    const root = await document(db.collection('post_comments').doc(task.commentId))
    if (!aiReply.eligibleRoot(root, post, knownRoles, schoolId)) {
      await settle(db, id, token, { status: 'completed', reason: 'REPLY_TARGET_UNAVAILABLE' })
      return { status: 'skipped', reason: 'REPLY_TARGET_UNAVAILABLE' }
    }
    let result
    try { result = await aiReply.run({ db, school, commentId: task.commentId, replyRoleId: task.replyRoleId || '',
      parentReplyId: task.parentReplyId || '',
      generate: generateReply, checkText, enforceLiveSwitch: true, globalRoles: effectiveGlobalRoles }) } catch (error) { result = taskFailure(error, task) }
    const failures = (Number(task.failures) || 0) + (result.status === 'failed' ? 1 : 0)
    const retry = result.status === 'failed' && failures <= MAX_FAILURES
    let nextRoundReplyTask = null
    // 楼中楼第 2 回合来回拉扯：当第 1 回合二级回复成功时，约 30% 概率触发 1 楼评论者（或楼主）再追回一句
    if (!task.parentReplyId && result.status === 'published' && result.replyId && random() < 0.30) {
      const round2RoleId = (result.roleId && result.roleId !== root.aiRoleId) ? root.aiRoleId : post.aiRoleId
      if (round2RoleId && round2RoleId !== result.roleId) {
        nextRoundReplyTask = {
          id: taskId('reply_r2', schoolId, result.replyId),
          data: {
            recordType: 'auto_interaction', kind: 'reply', schoolId, postId: task.postId, commentId: task.commentId,
            parentReplyId: result.replyId, replyRoleId: round2RoleId,
            status: 'pending', reason: 'WAITING', failures: 0, nextAt: now + delayMs(3, 20, random),
            createdAt: now, updatedAt: now
          }
        }
      }
    }
    await settle(db, id, token, { status: retry ? 'pending' : result.status === 'failed' ? 'failed' : 'completed',
      reason: result.reason, failures, nextAt: retry ? now + (2 ** failures) * 60000 : null }, nextRoundReplyTask)
    return result
  }
  const commentsPage = await db.collection('post_comments').where({ postId: task.postId,
    level: 1, status: 'normal', authorType: 'ai' }).limit(6).get()
  const comments = commentsPage.data || []
  if (comments.length >= 5 || Number(post.aiCommentCount) >= 5 || task.attempts >= task.planned) {
    await settle(db, id, token, { status: 'completed', reason: 'COMMENT_PLAN_COMPLETE' })
    return { status: 'skipped', reason: 'COMMENT_PLAN_COMPLETE' }
  }
  let roleId = task.roleId
  if (!roleId) {
    const recentPage = await db.collection('post_comments').where({ schoolId, authorType: 'ai',
      level: 1, status: 'normal' }).orderBy('createdAt', 'desc').limit(20).get()
    const role = chooseCommenter(knownRoles, post, comments, random, recentPage.data || [], now)
    if (!role) {
      if (!knownRoles.some(item => item.enabled && item.id !== post.aiRoleId &&
        !comments.some(comment => comment.aiRoleId === item.id))) {
        await settle(db, id, token, { status: 'completed', reason: 'NO_COMMENTER' })
        return { status: 'skipped', reason: 'NO_COMMENTER' }
      }
      const waits = Number(task.cooldownWaits) || 0
      await settle(db, id, token, waits < 6
        ? { status: 'pending', reason: 'COMMENTER_COOLDOWN', cooldownWaits: waits + 1,
          nextAt: now + 10 * 60000 }
        : { status: 'completed', reason: 'NO_COMMENTER', cooldownWaits: waits + 1 })
      return { status: 'skipped', reason: waits < 6 ? 'COMMENTER_COOLDOWN' : 'NO_COMMENTER' }
    }
    roleId = role.id
  }
  const requestId = task.requestId || hashId('auto_comment_request', [id, task.attempts, task.failures, roleId])
  if (!await saveChoice(db, id, token, roleId, requestId)) return { status: 'failed', reason: 'TASK_CHANGED' }
  const commentId = hashId('ai_comment', [schoolId, task.postId, roleId])
  let result
  const saved = await document(db.collection('post_comments').doc(commentId))
  if (saved && saved.authorType === 'ai' && saved.postId === task.postId) {
    result = { status: 'published', reason: 'RECOVERED', commentId }
  } else {
    try { result = await aiComment.run({ db, school, postId: task.postId, roleId,
      requestId, generate: generateComment, checkText, enforceLiveSwitch: true }) }
    catch (error) { result = taskFailure(error, task) }
  }
  const successful = result.status === 'published' ||
    (result.reason === 'ALREADY_COMMENTED' && !!await document(db.collection('post_comments').doc(commentId)))
  const failures = (Number(task.failures) || 0) + (result.status === 'failed' ? 1 : 0)
  const attempts = (Number(task.attempts) || 0) + (result.status === 'failed' ? 0 : 1)
  const retry = result.status === 'failed' && failures <= MAX_FAILURES
  const continueComments = successful && attempts < task.planned && comments.length + 1 < 5
  let replyTask = null
  if (successful) {
    const replyRoll = random()
    if (replyRoll < 0.40) {
      let chosenReplyRoleId = post.aiRoleId
      if (replyRoll >= 0.24) {
        const peerCandidates = knownRoles.filter(item => item.enabled && item.id !== post.aiRoleId && item.id !== roleId)
        if (peerCandidates.length > 0) {
          chosenReplyRoleId = peerCandidates[Math.floor(random() * peerCandidates.length)].id
        }
      }
      replyTask = {
        id: taskId('reply', schoolId, commentId),
        data: {
          recordType: 'auto_interaction', kind: 'reply', schoolId, postId: task.postId, commentId,
          replyRoleId: chosenReplyRoleId,
          status: 'pending', reason: 'WAITING', failures: 0, nextAt: now + delayMs(3, 20, random),
          createdAt: now, updatedAt: now
        }
      }
    }
  }
  await settle(db, id, token, { status: retry || continueComments ? 'pending'
    : result.status === 'failed' ? 'failed' : 'completed',
    reason: result.reason, failures, attempts, successes: (Number(task.successes) || 0) + (successful ? 1 : 0),
    nextAt: retry ? now + (2 ** failures) * 60000
      : continueComments ? now + delayMs(8, 40, random) : null,
    roleId: retry ? roleId : '', requestId: '' }, replyTask)
  return result
}

async function runDue({ db, school, generateComment, generateReply, checkText, now = Date.now(), random = Math.random, globalRoles = null, maxTasks = DEFAULT_RUN_DUE_BATCH }) {
  const autoPost = require('./auto-post')
  const schoolId = autoPost.resolveSchoolId(school)
  if (!autoPost.isSupportedAiSchool(school) || !autoPost.publicConfig(school, globalRoles).enabled)
    return { status: 'skipped', reason: 'DISABLED_OR_SCHOOL_UNAVAILABLE' }
  const todayStart = startOfTodayMs(now)
  const limitCount = Math.max(1, Math.min(5, Number(maxTasks) || DEFAULT_RUN_DUE_BATCH))
  const candidates = []
  const seenIds = new Set()

  // 1. 优先捞取因超时或异常中断的 processing 任务，避免恢复饥饿
  const stale = await db.collection(COLLECTION).where({ recordType: 'auto_interaction', schoolId,
    status: 'processing', leaseUntil: db.command.lte(now) }).orderBy('leaseUntil', 'desc').limit(10).get()
  for (const item of (stale.data || [])) {
    if (!item || !item._id || seenIds.has(item._id)) continue
    if (Number(item.createdAt) > 0 && Number(item.createdAt) < todayStart) continue
    seenIds.add(item._id)
    candidates.push(item)
  }

  // 2. 按 nextAt 降序捞取最新到期任务，彻底避免历史跨日 POST_NOT_TODAY 任务阻塞队列头
  const pending = await db.collection(COLLECTION).where({ recordType: 'auto_interaction', schoolId,
    status: 'pending', nextAt: db.command.lte(now) }).orderBy('nextAt', 'desc').limit(20).get()
  const todayPending = (pending.data || [])
    .filter(item => item && item._id && !seenIds.has(item._id) && !(Number(item.createdAt) > 0 && Number(item.createdAt) < todayStart))
    .sort((a, b) => (Number(a.nextAt) || 0) - (Number(b.nextAt) || 0))
  for (const item of todayPending) {
    seenIds.add(item._id)
    candidates.push(item)
  }

  if (!candidates.length) {
    return { status: 'skipped', reason: 'NO_DUE_TASK' }
  }

  const results = []
  let effectiveRuns = 0
  for (const task of candidates) {
    if (effectiveRuns >= limitCount) break
    const res = await processOne({ db, school, id: task._id, generateComment, generateReply,
      checkText, now, random, globalRoles })
    results.push(res)
    // 遇到过期老帖跳过时不消耗本次有效处理配额
    if (res && res.reason !== 'POST_NOT_TODAY' && res.reason !== 'NOT_DUE_OR_CLAIMED') {
      effectiveRuns += 1
    }
  }

  if (!results.length) return { status: 'skipped', reason: 'NO_DUE_TASK' }
  const primary = results.find(r => r && r.status === 'published') || results[0]
  return results.length > 1 ? { ...primary, batchResults: results } : primary
}

module.exports = { enqueuePost, processOne, runDue, plannedAttempts, chooseCommenter, taskId, hashId,
  _private: { claimTask, settle, LEASE_MS, MAX_FAILURES } }
