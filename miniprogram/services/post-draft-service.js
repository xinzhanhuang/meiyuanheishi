const DRAFT_STORAGE_KEY = 'postDraft'
const COMMENT_DRAFT_PREFIX = 'comment_draft_'
const COMMENT_DRAFT_INDEX_KEY = 'comment_draft_index'
const MAX_COMMENT_DRAFTS = 30

function getDraftStorageKey(postType) {
  const app = typeof getApp === 'function' ? getApp() : null
  const userId = app && app.userInfo && app.userInfo.userId
  const schoolId = app && app.getCurrentSchoolId && app.getCurrentSchoolId()
  if (!userId || !schoolId) return ''
  return `${DRAFT_STORAGE_KEY}:${postType || 'ss'}:${schoolId}:${userId}`
}

function saveDraft(postType, draft) {
  try {
    const key = getDraftStorageKey(postType)
    if (!key) return
    wx.setStorageSync(key, Object.assign({}, draft, {
      postType: postType || 'ss',
      savedAt: Date.now()
    }))
  } catch (error) {
    console.warn('保存发帖草稿失败', error)
  }
}

function getDraft(postType) {
  try {
    const key = getDraftStorageKey(postType)
    return key ? wx.getStorageSync(key) || null : null
  } catch (error) {
    console.warn('读取发帖草稿失败', error)
    return null
  }
}

function clearDraft(postType) {
  try {
    const key = getDraftStorageKey(postType)
    if (key) wx.removeStorageSync(key)
  } catch (error) {
    console.warn('清理发帖草稿失败', error)
  }
}

/**
 * 保存评论草稿（带 LRU 容量上限淘汰，最多保留最近 30 个帖子的未发草稿，防止孤儿 Key 无限堆积）
 */
function saveCommentDraft(postId, draftData) {
  const id = String(postId || '').trim()
  if (!id || typeof wx === 'undefined' || typeof wx.setStorageSync !== 'function') return
  try {
    const key = COMMENT_DRAFT_PREFIX + id
    const payload = Object.assign({ time: Date.now() }, draftData || {})
    wx.setStorageSync(key, payload)

    const rawIndex = (typeof wx.getStorageSync === 'function' && wx.getStorageSync(COMMENT_DRAFT_INDEX_KEY)) || []
    const list = Array.isArray(rawIndex) ? rawIndex.filter(item => item && item !== id) : []
    list.unshift(id)

    if (list.length > MAX_COMMENT_DRAFTS) {
      const evicted = list.slice(MAX_COMMENT_DRAFTS)
      if (typeof wx.removeStorageSync === 'function') {
        evicted.forEach(oldId => {
          try { wx.removeStorageSync(COMMENT_DRAFT_PREFIX + oldId) } catch (_) {}
        })
      }
    }

    wx.setStorageSync(COMMENT_DRAFT_INDEX_KEY, list.slice(0, MAX_COMMENT_DRAFTS))
  } catch (error) {
    console.warn('保存评论草稿失败', error)
  }
}

function getCommentDraft(postId) {
  const id = String(postId || '').trim()
  if (!id || typeof wx === 'undefined' || typeof wx.getStorageSync !== 'function') return null
  try {
    return wx.getStorageSync(COMMENT_DRAFT_PREFIX + id) || null
  } catch (_) {
    return null
  }
}

function clearCommentDraft(postId) {
  const id = String(postId || '').trim()
  if (!id || typeof wx === 'undefined') return
  try {
    if (typeof wx.removeStorageSync === 'function') {
      wx.removeStorageSync(COMMENT_DRAFT_PREFIX + id)
    }
    if (typeof wx.getStorageSync === 'function' && typeof wx.setStorageSync === 'function') {
      const rawIndex = wx.getStorageSync(COMMENT_DRAFT_INDEX_KEY)
      if (Array.isArray(rawIndex) && rawIndex.includes(id)) {
        wx.setStorageSync(COMMENT_DRAFT_INDEX_KEY, rawIndex.filter(item => item !== id))
      }
    }
  } catch (_) {}
}

module.exports = {
  MAX_COMMENT_DRAFTS,
  COMMENT_DRAFT_PREFIX,
  COMMENT_DRAFT_INDEX_KEY,
  getDraftStorageKey,
  saveDraft,
  getDraft,
  clearDraft,
  saveCommentDraft,
  getCommentDraft,
  clearCommentDraft
}
