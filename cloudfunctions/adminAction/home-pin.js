const HOURS = [1, 3, 6, 12, 24]
const SHANGHAI_OFFSET = 8 * 60 * 60 * 1000

function pinSeatId(schoolId) { return `home_pin_school_${schoolId}` }

function weekStartAt(now) {
  const local = new Date(now + SHANGHAI_OFFSET)
  const day = (local.getUTCDay() + 6) % 7 // Monday = 0
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - day) - SHANGHAI_OFFSET
}

function weeklyLimit(role) {
  return role === 'small_host' ? 1 : role === 'big_host' ? 2 : role === 'hq_admin' ? null : 0
}

function usedThisWeek(grant, now) {
  return grant && grant.pinWeekStartAt === weekStartAt(now) && Number.isInteger(grant.pinWeekUsed)
    ? Math.max(0, grant.pinWeekUsed) : 0
}

function activePin(pin, now) {
  return pin && typeof pin.postId === 'string' && pin.postId &&
    Number.isFinite(pin.expiresAt) && pin.expiresAt > now
}

function visibleOrdinaryPost(post) {
  if (!post || post.postType === 'order' || post.ss_xx && (post.ss_xx.sstype === true ||
      post.ss_xx.orderdetail && post.ss_xx.orderdetail.openlocationtitle)) return false
  if (['hidden', 'deleted'].includes(post.status) || ['hidden', 'deleted'].includes(post.moderationStatus)) return false
  const reports = Number(post.ss_xx && Array.isArray(post.ss_xx.jubao) && post.ss_xx.jubao[1]) || 0
  if (reports < 10) return true
  const restoredAt = Number(post.restoredAt) || 0
  const moderatedAt = Number(post.moderatedAt) || 0
  return post.status === 'active' && post.moderationStatus === 'active' &&
    restoredAt > 0 && (!moderatedAt || restoredAt >= moderatedAt)
}

module.exports = { HOURS, pinSeatId, weekStartAt, weeklyLimit, usedThisWeek, activePin, visibleOrdinaryPost }
