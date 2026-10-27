const cloud = require('wx-server-sdk')
const crypto = require('node:crypto')
const { reviewPublishedPost } = require('./ai-review')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const TRIGGER_NAME = 'retry_ai_review_minutely'
const MAX_ATTEMPTS = 5
const MAX_BATCH = 10
const SCAN_LIMIT = 30
const MAX_RUN_MS = 20000
const LEASE_MS = 120000
const BASE_RETRY_MS = 60000

function reviewMayProceed(post) {
  return !!(post && post.schoolId && post.ss_xx && post.ss_xx.schoolId === post.schoolId &&
    post.status === 'active' && !['hidden', 'deleted'].includes(post.moderationStatus) &&
    !post.moderatedAt && !post.restoredAt && !post.moderationSource)
}

function due(review, now) {
  if (!review) return false
  if (review.status === 'pending') return Number(review.nextAttemptAt) <= now
  if (review.status === 'processing') return Number(review.leaseUntil) > 0 && Number(review.leaseUntil) <= now
  return false
}

function errorCode(error) {
  const code = error && (error.code || error.name) || 'AI_REVIEW_FAILED'
  return /^[A-Z][A-Z0-9_]{0,63}$/.test(code) ? code : 'AI_REVIEW_FAILED'
}

function retryDelay(attempts) {
  return Math.min(BASE_RETRY_MS * Math.pow(2, Math.max(attempts - 1, 0)), 30 * 60000)
}

async function claim(db, postId, now, token) {
  return db.runTransaction(async transaction => {
    const doc = await transaction.collection('ss').doc(postId).get()
    const post = doc.data
    if (!post || !due(post.aiReview, now)) return { claimed: false }
    const previous = post.aiReview
    const attempts = Number.isInteger(previous.attempts) && previous.attempts >= 0 ? previous.attempts : 0
    if (!reviewMayProceed(post) || attempts >= MAX_ATTEMPTS) {
      const status = reviewMayProceed(post) ? 'failed' : 'skipped'
      await transaction.collection('ss').doc(postId).update({ data: { aiReview: {
        ...previous, status, leaseToken: null, leaseUntil: null, nextAttemptAt: null,
        lastErrorCode: status === 'failed' ? 'MAX_ATTEMPTS' : 'POST_STATE_CHANGED', updatedAt: now
      } } })
      return { claimed: false, status }
    }
    await transaction.collection('ss').doc(postId).update({ data: { aiReview: {
      ...previous, status: 'processing', attempts: attempts + 1,
      leaseToken: token, leaseUntil: now + LEASE_MS, lastAttemptAt: now, updatedAt: now
    } } })
    return { claimed: true }
  })
}

async function settleFailure(db, postId, token, code, now) {
  return db.runTransaction(async transaction => {
    const doc = await transaction.collection('ss').doc(postId).get()
    const post = doc.data
    if (!post || !post.aiReview || post.aiReview.status !== 'processing' ||
        post.aiReview.leaseToken !== token) return 'unchanged'
    const previous = post.aiReview
    const attempts = previous.attempts || 1
    const status = !reviewMayProceed(post) ? 'skipped' : attempts >= MAX_ATTEMPTS ? 'failed' : 'pending'
    await transaction.collection('ss').doc(postId).update({ data: { aiReview: {
      ...previous, status, leaseToken: null, leaseUntil: null,
      nextAttemptAt: status === 'pending' ? now + retryDelay(attempts) : null,
      lastErrorCode: status === 'skipped' ? 'POST_STATE_CHANGED' : code,
      lastErrorAt: now, updatedAt: now
    } } })
    return status
  })
}

async function duePosts(db, now) {
  const _ = db.command
  const [pending, expired] = await Promise.all([
    db.collection('ss').where({ 'aiReview.status': 'pending',
      'aiReview.nextAttemptAt': _.lte(now) })
      .orderBy('aiReview.nextAttemptAt', 'asc').limit(SCAN_LIMIT).field({ _id: true }).get(),
    db.collection('ss').where({ 'aiReview.status': 'processing',
      'aiReview.leaseUntil': _.lte(now) })
      .orderBy('aiReview.leaseUntil', 'asc').limit(SCAN_LIMIT).field({ _id: true }).get()
  ])
  return [...new Set([...(pending.data || []), ...(expired.data || [])].map(item => item._id).filter(Boolean))]
}

async function countByStatus(db, status) {
  const result = await db.collection('ss').where({ 'aiReview.status': status }).count()
  return result.total || 0
}

async function runBatch(db, now = Date.now()) {
  const started = Date.now()
  const ids = await duePosts(db, now)
  const result = { scanned: ids.length, claimed: 0, done: 0, pending: 0, failed: 0, skipped: 0 }
  for (const postId of ids) {
    if (result.claimed >= MAX_BATCH || Date.now() - started >= MAX_RUN_MS) break
    const token = crypto.randomBytes(16).toString('hex')
    let acquisition
    try {
      acquisition = await claim(db, postId, now, token)
    } catch (error) {
      // 事务冲突由下一次定时扫描重试；未取得租约时不运行审核。
      console.warn(JSON.stringify({ action: 'aiReviewRetryClaim', code: errorCode(error) }))
      continue
    }
    if (!acquisition.claimed) {
      if (acquisition.status) result[acquisition.status]++
      continue
    }
    result.claimed++
    try {
      const reviewed = await reviewPublishedPost(db, postId, token)
      if (reviewed.success) {
        result.done++
        continue
      }
      const status = await settleFailure(db, postId, token, errorCode({ code: reviewed.code }), now)
      if (result[status] !== undefined) result[status]++
    } catch (error) {
      try {
        const status = await settleFailure(db, postId, token, errorCode(error), now)
        if (result[status] !== undefined) result[status]++
      } catch (settleError) {
        // 租约过期后仍可再次领取；不能让结算失败阻断其他帖子。
        console.warn(JSON.stringify({ action: 'aiReviewRetrySettle', code: errorCode(settleError) }))
      }
    }
  }
  const [pendingCount, processingCount, failedCount] = await Promise.all([
    countByStatus(db, 'pending'), countByStatus(db, 'processing'), countByStatus(db, 'failed')
  ])
  const summary = { ...result, pendingCount, processingCount, failedCount }
  console.info(JSON.stringify({ action: 'aiReviewRetry', ...summary }))
  return summary
}

exports.main = async event => {
  // event.Type/TriggerName 均可由客户端伪造，不是身份凭据。
  // 必须先在 CloudBase 云函数权限规则中设置 aiReviewRetry.invoke=false，
  // 并核实定时器仍可调用，再单独启用服务端环境开关。
  if (process.env.AI_REVIEW_RETRY_ENABLED !== '1') return { success: false, code: 'WORKER_DISABLED' }
  const context = cloud.getWXContext()
  if (!context || context.OPENID || !event || event.Type !== 'Timer' || event.TriggerName !== TRIGGER_NAME)
    return { success: false, code: 'TIMER_ONLY' }
  return { success: true, data: await runBatch(cloud.database()) }
}

exports._private = { runBatch, claim, settleFailure, due, reviewMayProceed, retryDelay,
  MAX_ATTEMPTS, MAX_BATCH, LEASE_MS, TRIGGER_NAME }
