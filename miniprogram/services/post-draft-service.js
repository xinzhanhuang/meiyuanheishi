const DRAFT_STORAGE_KEY = 'postDraft'

function getDraftStorageKey(postType) {
  const app = getApp()
  const userId = app.userInfo && app.userInfo._id || 'anonymous'
  const schoolId = app.getCurrentSchoolId ? app.getCurrentSchoolId() : 'default'
  return `${DRAFT_STORAGE_KEY}:${postType || 'ss'}:${schoolId}:${userId}`
}

function saveDraft(postType, draft) {
  try {
    wx.setStorageSync(getDraftStorageKey(postType), Object.assign({}, draft, {
      postType: postType || 'ss',
      savedAt: Date.now()
    }))
  } catch (error) {
    console.warn('保存发帖草稿失败', error)
  }
}

function getDraft(postType) {
  try {
    return wx.getStorageSync(getDraftStorageKey(postType)) || null
  } catch (error) {
    console.warn('读取发帖草稿失败', error)
    return null
  }
}

function clearDraft(postType) {
  try {
    wx.removeStorageSync(getDraftStorageKey(postType))
  } catch (error) {
    console.warn('清理发帖草稿失败', error)
  }
}

module.exports = { getDraftStorageKey, saveDraft, getDraft, clearDraft }
