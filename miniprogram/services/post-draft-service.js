const DRAFT_STORAGE_KEY = 'postDraft'

function getDraftStorageKey(postType) {
  const app = getApp()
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

module.exports = { getDraftStorageKey, saveDraft, getDraft, clearDraft }
