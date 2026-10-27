const STORAGE_KEY = 'pendingPostReferralV1'
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

function capture(options) {
  const source = options && (options.query || options) || {}
  const inviterUserId = String(source.inviterUserId || '')
  const sourcePostId = String(source.postId || source.id || '')
  if (source.source !== 'share' || !/^usr_[0-9a-f]{32}$/.test(inviterUserId) ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(sourcePostId)) return false
  wx.setStorageSync(STORAGE_KEY, { inviterUserId, sourcePostId, receivedAt: Date.now() })
  return true
}

function pending() {
  const value = wx.getStorageSync(STORAGE_KEY)
  if (!value || !Number.isFinite(value.receivedAt) || Date.now() - value.receivedAt > MAX_AGE_MS) return null
  return { inviterUserId: value.inviterUserId, sourcePostId: value.sourcePostId }
}

function clear() { wx.removeStorageSync(STORAGE_KEY) }

module.exports = { capture, pending, clear }
