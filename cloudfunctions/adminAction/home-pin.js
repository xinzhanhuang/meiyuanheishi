const HOURS = [1, 3, 6, 12, 24]
const MAX_PINS = 3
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

// 兼容读取多条置顶（优先读 pins 数组；无数组时回退旧版顶层单条字段）
function activePins(seat, now) {
  if (!seat) return []
  const rawList = Array.isArray(seat.pins)
    ? seat.pins
    : (activePin(seat, now) ? [{
      postId: seat.postId,
      pinnedByUserId: seat.pinnedByUserId || '',
      startedAt: Number(seat.startedAt) || 0,
      expiresAt: seat.expiresAt
    }] : [])
  const seen = new Set()
  const list = []
  for (const item of rawList) {
    if (!activePin(item, now)) continue
    if (seen.has(item.postId)) continue
    seen.add(item.postId)
    list.push({
      postId: item.postId,
      pinnedByUserId: item.pinnedByUserId || '',
      startedAt: Number(item.startedAt) || 0,
      expiresAt: item.expiresAt
    })
  }
  list.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
  return list.slice(0, MAX_PINS)
}

// 构建单文档槽位数据：同时维护 pins 数组与顶层最新一条字段（向后兼容）
function buildSeatData(schoolId, pins, now, extra = {}) {
  const list = Array.isArray(pins) ? pins.slice(0, MAX_PINS) : []
  const top = list[0] || null
  return Object.assign({
    recordType: 'home_pin_school_seat',
    schoolId,
    pins: list,
    postId: top ? top.postId : '',
    pinnedByUserId: top ? (top.pinnedByUserId || '') : '',
    startedAt: top ? (Number(top.startedAt) || now) : 0,
    expiresAt: top ? top.expiresAt : now
  }, extra)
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

module.exports = { HOURS, MAX_PINS, pinSeatId, weekStartAt, weeklyLimit, usedThisWeek, activePin, activePins, buildSeatData, visibleOrdinaryPost }
