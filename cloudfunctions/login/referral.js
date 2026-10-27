const { isUserId } = require('./identity')

const REFERRAL_PREFIX = 'ref_'

function safeId(value) {
  return typeof value === 'string' && value.length <= 128 && /^[A-Za-z0-9_-]+$/.test(value) ? value : ''
}

function pendingReferral(event, invitee) {
  const inviterUserId = safeId(event && event.inviterUserId)
  const sourcePostId = safeId(event && event.sourcePostId)
  if (!isUserId(inviterUserId) || !sourcePostId || inviterUserId === invitee.userId) return null
  return { inviterUserId, sourcePostId, receivedAt: Date.now() }
}

async function resolveReferral(db, invitee) {
  const pending = invitee && invitee.pendingReferral
  if (!pending || !isUserId(pending.inviterUserId) || !safeId(pending.sourcePostId) ||
      pending.inviterUserId === invitee.userId) return null
  const inviterResult = await db.collection('users').where({ userId: pending.inviterUserId }).limit(2).get()
  const inviters = inviterResult.data || []
  if (inviters.length !== 1 || inviters[0].registrationCompleted !== true) return null
  const postResult = await db.collection('ss').doc(pending.sourcePostId).get().catch(error => {
    if (error && ['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST'].includes(error.code)) return { data: null }
    throw error
  })
  const post = postResult.data
  const schoolId = post && (post.schoolId || post.ss_xx && post.ss_xx.schoolId)
  if (!schoolId || post.status === 'hidden' || post.status === 'deleted' ||
      post.moderationStatus === 'hidden' || post.deletedAt) return null
  return { inviterUserId: pending.inviterUserId, sourcePostId: pending.sourcePostId, schoolId }
}

async function settlePendingReferral(db, user) {
  if (!user || user.registrationCompleted !== true || !user.pendingReferral || !user._id || !isUserId(user.userId)) return false
  const referral = await resolveReferral(db, user)
  if (!referral) {
    await db.collection('users').doc(user._id).update({ data: { pendingReferral: null } })
    return false
  }
  let created = false
  await db.runTransaction(async tx => {
    const userRef = tx.collection('users').doc(user._id)
    const current = (await userRef.get()).data
    if (!current || current.registrationCompleted !== true || current.userId !== user.userId ||
        !current.pendingReferral || current.pendingReferral.inviterUserId !== referral.inviterUserId ||
        current.pendingReferral.sourcePostId !== referral.sourcePostId) return
    const eventRef = tx.collection('host_referral_events').doc(`${REFERRAL_PREFIX}${user.userId}`)
    const existing = await eventRef.get().catch(error => {
      if (error && ['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST'].includes(error.code)) return { data: null }
      throw error
    })
    if (!existing || !existing.data) {
      await eventRef.set({ data: {
        inviteeUserId: user.userId, inviterUserId: referral.inviterUserId,
        sourcePostId: referral.sourcePostId, schoolId: referral.schoolId,
        source: 'post_share', createdAt: Date.now()
      } })
      created = true
    }
    await userRef.update({ data: { pendingReferral: null } })
  })
  return created
}

module.exports = { pendingReferral, settlePendingReferral }
