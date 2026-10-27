const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const { MIN_POSTS, MIN_COMMENTS, monthKeyAt, monthRange, previousMonth,
  countMonthlyContent, assess } = require('./small-host-monthly-metrics')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const TRIGGER_NAME = 'small_host_monthly_daily'
const PAGE_SIZE = 100
const TYPE = 'small_host_monthly_v2'
const BIG_TYPE = 'big_host_monthly_v1'
const REMINDER_TYPE = 'small_host_monthly_reminder_v1'
const BIG_REMINDER_TYPE = 'big_host_monthly_reminder_v1'

function recordId(type, schoolId, userId, month, appointedAt) {
  return `shm_${crypto.createHash('sha256').update(JSON.stringify([type, schoolId, userId, month, appointedAt || null])).digest('hex')}`
}

function missing(error) {
  return error && ['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST'].includes(error.code)
}

async function document(ref) {
  try { return (await ref.get()).data || null } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

function currentHost(grant, now, role = grant && grant.role) {
  return !!(grant && grant.schemaVersion === 2 && grant.subjectIdType === 'userId' &&
    ['small_host', 'big_host'].includes(role) && grant.role === role &&
    grant.active === true && grant.revokedAt == null &&
    typeof grant.userId === 'string' && grant.userId &&
    typeof grant.schoolId === 'string' && grant.schoolId && grant.schoolId !== '*' &&
    (grant.startsAt == null || (Number.isFinite(grant.startsAt) && grant.startsAt <= now)) &&
    (grant.expiresAt == null || (Number.isFinite(grant.expiresAt) && grant.expiresAt > now)))
}

function currentSmallHost(grant, now) { return currentHost(grant, now, 'small_host') }

function appointmentTime(grant, now) {
  const time = grant && grant.appointedAt
  return Number.isSafeInteger(time) && time > 0 && time <= now ? time : null
}

async function listRole(db, role) {
  const rows = []
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const result = await db.collection('admin_roles').where({
      schemaVersion: 2, subjectIdType: 'userId', role, active: true
    }).orderBy('_id', 'asc').skip(offset).limit(PAGE_SIZE).get()
    const page = Array.isArray(result.data) ? result.data : []
    rows.push(...page)
    if (page.length < PAGE_SIZE) return rows
  }
}

async function userById(db, userId) {
  const result = await db.collection('users').where({ userId }).limit(1).get()
  return result.data && result.data[0] || null
}

function messageFor(record) {
  const base = {
    id: `host_monthly:${record._id}`, type: 'host_assessment',
    schoolId: record.schoolId, time: record.settledAt, month: record.month,
    assessmentStatus: record.status, liuyan: false
  }
  if (record.role === 'big_host') {
    if (record.status === 'passed') return { ...base, name: '大主持人月度考核结果',
      plnr: `上月完成${record.metrics.posts}篇有效帖子、${record.metrics.comments}条有效评论，考核达标。` }
    if (record.status === 'warning') return { ...base, name: '大主持人考核提醒',
      plnr: '上月考核未达标。本月请完成至少5篇有效帖子和5条有效评论。' }
    if (record.status === 'challenge_open') return { ...base, name: '大主持人考核状态提醒',
      plnr: '连续两个月考核未达标，已记录开放挑战状态。现任继续履职，后续由总部决定。' }
  }
  if (record.status === 'passed') return { ...base, name: '小主持人月度考核结果',
    plnr: `你上个月完成了${record.metrics.posts}篇帖子、${record.metrics.comments}条评论，已达到小主持人月度考核要求，感谢你的贡献！` }
  if (record.status === 'warning') return { ...base, name: '小主持人考核提醒',
    plnr: '你上个月的考核未达标。本月请完成至少5篇有效帖子和5条有效评论，继续保持活跃。' }
  if (record.status === 'revoked') return { ...base, name: '小主持人身份撤销通知',
    plnr: '你已连续两个正式考核月未达到每月5篇有效帖子、5条有效评论的要求，本校小主持人身份已撤销。之后仍可重新申请。' }
  return null
}

async function appendMessageInTx(tx, userDocId, message) {
  if (!message) return false
  const ref = tx.collection('users').doc(userDocId)
  const user = await document(ref)
  if (!user || !user.userId) throw new Error('USER_NOT_FOUND')
  const messages = Array.isArray(user.message) ? user.message : []
  if (messages.some(item => item && item.id === message.id)) return false
  await ref.update({ data: { message: [...messages, message] } })
  return true
}

async function bumpSignal(db, userId) {
  try {
    await db.collection('user_notification_signals').doc(userId).update({
      data: { version: db.command.inc(1), updatedAt: Date.now() }
    })
  } catch (error) {
    console.warn('smallHostMonthly notification signal unavailable', error && error.code || 'SIGNAL_FAILED')
  }
}

async function settleOne(db, grant, month, now, startMonth) {
  const role = grant && grant.role
  if (!['small_host', 'big_host'].includes(role)) throw new Error('INVALID_HOST_ROLE')
  const type = role === 'small_host' ? TYPE : BIG_TYPE
  const appointedAt = appointmentTime(grant, now)
  if (!appointedAt || month < monthKeyAt(appointedAt)) return { skipped: 'APPOINTMENT_UNKNOWN_OR_FUTURE' }
  const firstAssessmentMonth = startMonth && startMonth > monthKeyAt(appointedAt)
    ? startMonth : monthKeyAt(appointedAt)
  const id = recordId(type, grant.schoolId, grant.userId, month, appointedAt)
  const existing = await document(db.collection('host_assessments').doc(id))
  if (existing) return { record: existing, created: false }
  const user = await userById(db, grant.userId)
  if (!user || !user._id) throw new Error('USER_NOT_FOUND')
  const metrics = await countMonthlyContent(db, grant.userId, grant.schoolId, month)
  if (metrics.capped) throw new Error('METRICS_SCAN_LIMIT')
  const priorId = recordId(type, grant.schoolId, grant.userId, previousMonth(month), appointedAt)
  let created = false
  const record = await db.runTransaction(async tx => {
    const liveGrant = await document(tx.collection('admin_roles').doc(grant._id))
    if (!currentHost(liveGrant, now, role) || liveGrant.appointedAt !== appointedAt)
      throw new Error('GRANT_CHANGED')
    const ref = tx.collection('host_assessments').doc(id)
    const saved = await document(ref)
    if (saved) return saved
    const prior = await document(tx.collection('host_assessments').doc(priorId))
    if (previousMonth(month) >= firstAssessmentMonth &&
        (!prior || prior.recordType !== type || prior.appointedAt !== appointedAt))
      throw new Error('PREVIOUS_MONTH_PENDING')
    const decision = assess(month, appointedAt, metrics,
      prior && prior.recordType === type ? prior : null, role)
    const result = { _id: id, recordType: type, role,
      userId: grant.userId, schoolId: grant.schoolId, month, appointedAt,
      metrics, ...decision, settledAt: now, createdAt: now }
    await ref.set({ data: result })
    if (role === 'small_host' && decision.status === 'revoked') {
      await tx.collection('admin_roles').doc(grant._id).update({ data: {
        active: false, revokedAt: now, revokedBy: 'system:host_monthly',
        revokeReason: `连续两个正式考核月五帖五评未达标，结算月份 ${month}`,
        updatedAt: now, updatedBy: 'system:host_monthly'
      } })
      await tx.collection('admin_logs').doc(`host_monthly_revoke_${id}`).set({ data: {
        actorId: 'system:host_monthly', actorRole: 'system', action: 'revokeHostMonthly',
        requestId: id, schoolId: grant.schoolId,
        target: { userId: grant.userId, schoolId: grant.schoolId, grantId: grant._id },
        before: { role, active: true }, after: { role, active: false },
        result: { status: decision.status, month }, createdAt: now
      } })
    }
    if (role === 'big_host' && decision.status === 'challenge_open' && !liveGrant.challengeOpen) {
      await tx.collection('admin_roles').doc(grant._id).update({ data: {
        challengeOpen: true, challengeOpenedAt: now, updatedAt: now
      } })
      await tx.collection('admin_logs').doc(`host_monthly_challenge_${id}`).set({ data: {
        actorId: 'system:host_monthly', actorRole: 'system', action: 'openHostChallenge',
        requestId: id, schoolId: grant.schoolId,
        target: { userId: grant.userId, schoolId: grant.schoolId, grantId: grant._id },
        before: { challengeOpen: false }, after: { challengeOpen: true },
        result: { month }, createdAt: now
      } })
    }
    if (role === 'big_host' && decision.status === 'passed' &&
        liveGrant.challengeOpen === true) {
      await tx.collection('admin_roles').doc(grant._id).update({ data: {
        challengeOpen: false, challengeClosedAt: now, updatedAt: now
      } })
      await tx.collection('admin_logs').doc(`host_monthly_challenge_close_${id}`).set({ data: {
        actorId: 'system:host_monthly', actorRole: 'system', action: 'closeHostChallenge',
        requestId: id, schoolId: grant.schoolId,
        target: { userId: grant.userId, schoolId: grant.schoolId, grantId: grant._id },
        before: { challengeOpen: true }, after: { challengeOpen: false },
        result: { month }, createdAt: now
      } })
    }
    await appendMessageInTx(tx, user._id, messageFor(result))
    created = true
    return result
  })
  if (created && record.status !== 'exempt') await bumpSignal(db, grant.userId)
  return { record, created }
}

async function remindOne(db, grant, month, now) {
  const role = grant && grant.role
  if (!['small_host', 'big_host'].includes(role)) throw new Error('INVALID_HOST_ROLE')
  const appointedAt = appointmentTime(grant, now)
  if (!appointedAt || month <= monthKeyAt(appointedAt)) return false
  const type = role === 'small_host' ? REMINDER_TYPE : BIG_REMINDER_TYPE
  const id = recordId(type, grant.schoolId, grant.userId, month, appointedAt)
  if (await document(db.collection('host_assessments').doc(id))) return false
  const metrics = await countMonthlyContent(db, grant.userId, grant.schoolId, month)
  if (metrics.capped) throw new Error('METRICS_SCAN_LIMIT')
  if (metrics.posts >= MIN_POSTS && metrics.comments >= MIN_COMMENTS) return false
  const user = await userById(db, grant.userId)
  if (!user || !user._id) throw new Error('USER_NOT_FOUND')
  let created = false
  await db.runTransaction(async tx => {
    const liveGrant = await document(tx.collection('admin_roles').doc(grant._id))
    if (!currentHost(liveGrant, now, role) || liveGrant.appointedAt !== appointedAt)
      throw new Error('GRANT_CHANGED')
    const ref = tx.collection('host_assessments').doc(id)
    if (await document(ref)) return
    await ref.set({ data: { _id: id, recordType: type,
      userId: grant.userId, schoolId: grant.schoolId, month, appointedAt,
      metrics, createdAt: now } })
    await appendMessageInTx(tx, user._id, {
      id: `host_monthly_reminder:${id}`, type: 'host_assessment',
      schoolId: grant.schoolId, month, time: now, liuyan: false,
      name: `${role === 'big_host' ? '大' : '小'}主持人月度考核进度提醒`,
      plnr: `本月还差${Math.max(0, MIN_POSTS - metrics.posts)}篇有效帖子、${Math.max(0, MIN_COMMENTS - metrics.comments)}条有效评论，请在月底前完成。`
    })
    created = true
  })
  if (created) await bumpSignal(db, grant.userId)
  return created
}

async function notifyHeadquarters(db, record, hqGrants, now) {
  if (!record || !['revoked', 'challenge_open'].includes(record.status)) return 0
  let sent = 0
  const counts = new Map()
  hqGrants.filter(item => item && item.role === 'hq_admin' && item.schoolId === '*' &&
    item.schoolIds == null && item.revokedAt == null &&
    (item.startsAt == null || item.startsAt <= now) &&
    (item.expiresAt == null || item.expiresAt > now))
    .forEach(item => counts.set(item.userId, (counts.get(item.userId) || 0) + 1))
  for (const [userId, count] of counts) {
    if (count !== 1) continue
    const user = await userById(db, userId)
    if (!user || !user._id) continue
    const inserted = await db.runTransaction(async tx => appendMessageInTx(tx, user._id, {
      id: `small_host_monthly_hq:${record._id}:${userId}`, type: 'host_assessment',
      schoolId: record.schoolId, month: record.month, time: now, liuyan: false,
      name: record.status === 'revoked' ? '小主持人自动撤权通知' : '大主持人考核待处理提醒',
      plnr: record.status === 'revoked'
        ? `学校 ${record.schoolId} 的一名小主持人连续两个正式考核月未达标，系统已撤销该校身份。`
        : `学校 ${record.schoolId} 的大主持人连续两个考核月未达标，已记录开放挑战状态，请总部查看并决定后续处理。`,
      targetUserId: record.userId
    }))
    if (inserted) { sent++; await bumpSignal(db, userId) }
  }
  return sent
}

function dueMonths(now, startMonth) {
  const current = monthKeyAt(now)
  const last = previousMonth(current)
  const months = []
  for (let month = last; month >= startMonth && months.length < 240; month = previousMonth(month))
    months.unshift(month)
  if (months.length === 240 && previousMonth(months[0]) >= startMonth)
    throw new Error('ASSESSMENT_BACKLOG_TOO_OLD')
  return months
}

function isReminderWindow(now) {
  const date = new Date(now + 8 * 3600000)
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  return date.getUTCDate() >= lastDay - 2
}

async function runDaily(db, now, startMonth) {
  monthRange(startMonth)
  const grants = await listRole(db, 'small_host')
  const bigGrants = await listRole(db, 'big_host')
  const grouped = new Map()
  grants.filter(grant => currentSmallHost(grant, now)).forEach(grant => {
    const key = JSON.stringify([grant.userId, grant.schoolId])
    grouped.set(key, [...(grouped.get(key) || []), grant])
  })
  bigGrants.filter(grant => currentHost(grant, now, 'big_host')).forEach(grant => {
    const key = JSON.stringify([grant.userId, grant.schoolId])
    grouped.set(key, [...(grouped.get(key) || []), grant])
  })
  const bigBySchool = new Map()
  bigGrants.filter(grant => currentHost(grant, now, 'big_host')).forEach(grant =>
    bigBySchool.set(grant.schoolId, (bigBySchool.get(grant.schoolId) || 0) + 1))
  const months = dueMonths(now, startMonth)
  const current = monthKeyAt(now)
  const reminderWindow = isReminderWindow(now) && current >= startMonth
  const hqGrants = await listRole(db, 'hq_admin')
  const summary = { hosts: grouped.size, settled: 0, exempt: 0, reminders: 0,
    hqNotices: 0, unknownAppointments: 0, duplicateGrants: 0, duplicateBigHosts: 0, failed: 0 }
  for (const pair of grouped.values()) {
    if (pair.length !== 1) { summary.duplicateGrants++; continue }
    const grant = pair[0]
    if (grant.role === 'big_host' && bigBySchool.get(grant.schoolId) !== 1) {
      summary.duplicateBigHosts++; continue
    }
    if (!appointmentTime(grant, now)) { summary.unknownAppointments++; continue }
    let revoked = false
    for (const month of months) {
      if (month < monthKeyAt(grant.appointedAt)) continue
      try {
        const result = await settleOne(db, grant, month, now, startMonth)
        if (result.created) summary.settled++
        if (result.record && result.record.status === 'exempt' && result.created) summary.exempt++
        if (result.record) summary.hqNotices += await notifyHeadquarters(db, result.record, hqGrants, now)
        if (result.record && result.record.status === 'revoked') { revoked = true; break }
      } catch (error) {
        summary.failed++
        console.error('smallHostMonthly settlement failed', error && error.code || error && error.message || 'UNKNOWN')
      }
    }
    if (reminderWindow && !revoked) {
      try { if (await remindOne(db, grant, current, now)) summary.reminders++ }
      catch (error) {
        summary.failed++
        console.error('smallHostMonthly reminder failed', error && error.code || error && error.message || 'UNKNOWN')
      }
    }
  }
  console.info('smallHostMonthly summary', summary)
  return summary
}

exports.main = async event => {
  // CloudBase function-level rule must also deny client invocation. Event fields
  // are not trusted credentials; this check is a second guard for timer runs.
  if (process.env.SMALL_HOST_MONTHLY_ENABLED !== '1')
    return { success: false, code: 'WORKER_DISABLED' }
  let context
  try { context = cloud.getWXContext() }
  catch (_) { return { success: false, code: 'TIMER_CONTEXT_UNAVAILABLE' } }
  if (!context || context.OPENID || !event || event.Type !== 'Timer' || event.TriggerName !== TRIGGER_NAME)
    return { success: false, code: 'TIMER_ONLY' }
  // A new explicit baseline prevents the changed auto-revocation rule from
  // retrospectively processing months assessed under the earlier policy.
  const startMonth = process.env.HOST_ASSESSMENT_V2_START_MONTH
  try {
    monthRange(startMonth)
    const data = await runDaily(cloud.database(), Date.now(), startMonth)
    return { success: data.failed === 0 && data.unknownAppointments === 0 && data.duplicateGrants === 0 && data.duplicateBigHosts === 0,
      code: data.failed || data.unknownAppointments || data.duplicateGrants || data.duplicateBigHosts ? 'PARTIAL_FAILURE' : 'OK', data }
  } catch (error) {
    console.error('smallHostMonthly worker failed', error && error.code || error && error.message || 'UNKNOWN')
    return { success: false, code: 'WORKER_FAILED' }
  }
}

exports._private = { recordId, currentHost, currentSmallHost, appointmentTime, messageFor,
  settleOne, remindOne, notifyHeadquarters, dueMonths, isReminderWindow, runDaily, TRIGGER_NAME }
