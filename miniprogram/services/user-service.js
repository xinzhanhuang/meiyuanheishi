const { callCloudFunction } = require('../utils/cloud-call')

let contactCache = null
let contactPromise = null
let contactUserId = ''
let currentUserPromise = null

function runUserAction(action, data) {
  return callCloudFunction('login', Object.assign({ action }, data))
}

function timedUserAction(action) {
  if (currentUserPromise) return currentUserPromise
  const startedAt = Date.now()
  currentUserPromise = runUserAction(action, {}).then(result => {
    console.info('[user-service]', action, '耗时', Date.now() - startedAt, 'ms')
    return result.user || null
  }).finally(() => { currentUserPromise = null })
  return currentUserPromise
}

function ensureUser() { return timedUserAction('ensureUser') }
function getCurrentUser() { return timedUserAction('getCurrentUser') }

// 旧接口仅返回当前操作者；不允许小程序按自报 OpenID 或文档 ID 读取他人 users 文档。
function getByOpenId(openid) {
  if (!openid) return Promise.resolve(null)
  return getOpenId().then(currentOpenid => currentOpenid === openid ? getCurrentUser() : null)
}
function getById(documentId) {
  return getCurrentUser().then(user => user && user._id === documentId ? user : null)
}

function getSelfContact(options = {}) {
  if (contactCache !== null && options.refresh !== true) return Promise.resolve(contactCache)
  if (contactPromise) return contactPromise
  contactPromise = runUserAction('getSelfContact', {}).then(result => {
    contactCache = result.phone || ''
    return contactCache
  }).finally(() => { contactPromise = null })
  return contactPromise
}

function setCachedSelfContact(phone) { contactCache = String(phone || '') }

function bindCurrentUser(documentId) {
  if (documentId && contactUserId !== documentId) {
    contactUserId = documentId
    contactCache = null
    contactPromise = null
  }
}

function getUserUpdates() {
  return runUserAction('getUserUpdates', {}).then(result => result.user || null)
}

function getOpenId() { return callCloudFunction('login', {}).then(result => result.openid || '') }
function getMainSchool() { return runUserAction('getMainSchool', {}).then(result => result.schoolId || '') }
function setMainSchool(schoolId) { return runUserAction('setMainSchool', { schoolId }).then(result => result.schoolId || '') }

function getSystemConfig() { return require('./config-service').getClientConfig() }
function getAdminConfig() { return require('./config-service').getClientConfig() }

/**
 * 获取公开用户资料 (严格白名单脱敏，保护手机号、openid与马甲关联)
 */
async function getPublicUserProfile(targetUserId, options = {}) {
  const app = typeof getApp === 'function' ? getApp() : null
  const currentUserId = (app && app.userInfo && app.userInfo.userId) || ''

  // 1. 若为马甲主页，仅返回马甲专属公开资料，绝不暴露真实主体
  if (options && options.maskId) {
    const maskId = options.maskId
    return {
      userId: '',
      maskId: maskId,
      isMask: true,
      username: options.maskName || '神秘同学',
      userphoto: options.maskAvatar || '/images/user/default-mask.png',
      gender: '保密',
      zhuanye: [],
      schoolId: options.schoolId || (app && app.getCurrentSchoolId ? app.getCurrentSchoolId() : ''),
      badge: '马甲身份'
    }
  }

  // 2. 若查询本人资料，优先尝试同步获取云端最新访客数据，本地秒开兜底
  if (targetUserId && targetUserId === currentUserId && app && app.userInfo) {
    try {
      const res = await runUserAction('getPublicProfile', { targetUserId })
      if (res && res.success && res.profile) {
        return Object.assign({}, res.profile, { isSelf: true })
      }
    } catch (_) {}

    const u = app.userInfo
    const info = u.userinfo || {}
    const showPersonalInfo = u.showPersonalInfo !== false && info.showPersonalInfo !== false
    const showIdOnProfile = u.showIdOnProfile !== false && info.showIdOnProfile !== false
    const effectiveId = u.userId || currentUserId
    return {
      userId: effectiveId,
      displayId: showIdOnProfile ? effectiveId : '',
      showPersonalInfo,
      showIdOnProfile,
      username: info.username || u.username || '梅院同学',
      userphoto: info.userphoto || u.userphoto || '/images/message/touxiang1.png',
      gender: info.gender || u.gender || '保密',
      zhuanye: !showPersonalInfo ? [] : (Array.isArray(u.zhuanye) ? u.zhuanye : (Array.isArray(info.zhuanye) ? info.zhuanye : [])),
      schoolId: !showPersonalInfo ? '' : (u.schoolId || u.homeSchoolId || ''),
      homeSchoolId: u.homeSchoolId || '',
      role: u.role || 'user',
      recentVisitors: Array.isArray(u.recentVisitors) ? u.recentVisitors : [],
      visitorCount: typeof u.visitorCount === 'number' ? u.visitorCount : 0,
      isSelf: true
    }
  }

  // 3. 查询他人公开资料：通过云函数收敛读取白名单字段
  try {
    const res = await runUserAction('getPublicProfile', { targetUserId })
    if (res && res.success && res.profile) {
      return Object.assign({}, res.profile, { isSelf: false })
    }
    return null
  } catch (err) {
    console.error('获取用户公开资料失败:', err)
    return null
  }
}

/**
 * 记录主页来访足迹
 */
async function recordProfileVisit(targetUserId, schoolId = '') {
  if (!targetUserId) return null
  try {
    const res = await runUserAction('recordProfileVisit', { targetUserId, schoolId })
    return res
  } catch (err) {
    console.error('记录主页来访失败:', err)
    return null
  }
}

/**
 * 获取公开帖子列表 (严格过滤已删除、已隐藏内容，且隔离马甲帖子)
 */
async function getPublicUserPosts(targetUserId, options = {}) {
  const skip = options.skip || 0
  const limit = options.limit || 20

  try {
    const res = await runUserAction('getUserPublicPosts', {
      targetUserId,
      maskId: options.maskId || '',
      skip,
      limit
    })

    const list = (res && res.success && Array.isArray(res.list)) ? res.list : []
    list.forEach(row => {
      const detail = row && row.ss_xx
      if (detail && Array.isArray(detail.tp) && !Array.isArray(detail.tp2)) {
        detail.tp2 = detail.tp.map(() => ({ loaded: false }))
      }
    })
    return list
  } catch (err) {
    console.error('获取用户公开帖子失败:', err)
    return []
  }
}

/**
 * 获取当前登录用户的数据资产统计 (我的发帖数、派单数、收藏数)
 */
async function getUserAssetsCount() {
  const app = typeof getApp === 'function' ? getApp() : null
  const u = app && app.userInfo
  if (!u) return { postCount: 0, orderCount: 0, favCount: 0 }

  const wenzhang = Array.isArray(u.wenzhang) ? u.wenzhang : []
  const postCount = wenzhang.filter(item => item.type !== 'order').length
  const orderCount = wenzhang.filter(item => item.type === 'order').length

  let favCount = 0
  try {
    const res = await runUserAction('getMyFavoritesCount')
    if (res && res.success && typeof res.count === 'number') {
      favCount = res.count
    } else {
      favCount = Array.isArray(u.collection) ? u.collection.length : 0
    }
  } catch (_) {
    favCount = Array.isArray(u.collection) ? u.collection.length : 0
  }

  return { postCount, orderCount, favCount }
}

/**
 * 获取当前登录用户的独立收藏列表 (按收藏时间倒序)
 */
async function getMyFavorites(options = {}) {
  const skip = options.skip || 0
  const limit = options.limit || 20
  try {
    const res = await runUserAction('getMyFavorites', { skip, limit })
    return (res && res.success && Array.isArray(res.list)) ? res.list : []
  } catch (err) {
    console.error('获取我的收藏失败:', err)
    return []
  }
}

module.exports = {
  getByOpenId, getById, getSystemConfig, getAdminConfig, runUserAction,
  getOpenId, ensureUser, getCurrentUser, getSelfContact, setCachedSelfContact, bindCurrentUser,
  getUserUpdates, getMainSchool, setMainSchool,
  getPublicUserProfile, getPublicUserPosts, getUserAssetsCount, getMyFavorites,
  recordProfileVisit
}

