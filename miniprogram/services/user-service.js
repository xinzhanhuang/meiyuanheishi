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

/**
 * 获取公开用户资料 (严格白名单脱敏，保护手机号、openid与马甲关联)
 */
async function getPublicUserProfile(targetUserId, options = {}) {
  const app = typeof getApp === 'function' ? getApp() : null
  const u = (app && app.userInfo) || {}
  const info = u.userinfo || {}

  // 1. 若为马甲主页，通过云函数查询该马甲独立公开资料与访客，绝不暴露真实主体
  if (options && options.maskId) {
    const maskId = options.maskId
    const fallbackSchoolId = options.schoolId || (app && app.getCurrentSchoolId ? app.getCurrentSchoolId() : '')
    try {
      const res = await runUserAction('getPublicProfile', {
        maskId: maskId,
        maskName: options.maskName || '',
        maskAvatar: options.maskAvatar || '',
        schoolId: fallbackSchoolId
      })
      if (res && res.success && res.profile) {
        return Object.assign({}, res.profile, { isSelf: false })
      }
    } catch (_) {}
    return {
      userId: '',
      maskId: maskId,
      isMask: true,
      username: options.maskName || '校园同学',
      userphoto: options.maskAvatar || '/images/message/touxiang1.png',
      gender: '保密',
      mbti: '',
      hometown: '',
      zhuanye: [],
      schoolId: fallbackSchoolId,
      recentVisitors: [],
      visitorCount: 0
    }
  }

  // 2. 精准判断是否为当前登录用户本人
  const isSelf = !!(
    (targetUserId && (targetUserId === u.userId || targetUserId === u._id || targetUserId === u._openid)) ||
    (!targetUserId && !options.maskId)
  )

  if (isSelf && app && app.userInfo) {
    try {
      const res = await runUserAction('getPublicProfile', { targetUserId: targetUserId || u.userId || u._id })
      if (res && res.success && res.profile) {
        const merged = Object.assign({}, res.profile, { isSelf: true })
        // 关键：优先继承本地 Storage 或内存中最新的隐私设置，避免云端异步未落盘
        const storedShowPersonal = typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' ? wx.getStorageSync('showPersonalInfo') : undefined
        if (typeof storedShowPersonal === 'boolean') {
          merged.showPersonalInfo = storedShowPersonal
        } else if (typeof u.showPersonalInfo === 'boolean') {
          merged.showPersonalInfo = u.showPersonalInfo
        } else if (typeof info.showPersonalInfo === 'boolean') {
          merged.showPersonalInfo = info.showPersonalInfo
        }

        const storedShowId = typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' ? wx.getStorageSync('showIdOnProfile') : undefined
        if (typeof storedShowId === 'boolean') {
          merged.showIdOnProfile = storedShowId
        } else if (typeof u.showIdOnProfile === 'boolean') {
          merged.showIdOnProfile = u.showIdOnProfile
        } else if (typeof info.showIdOnProfile === 'boolean') {
          merged.showIdOnProfile = info.showIdOnProfile
        }

        if (merged.showPersonalInfo === false) {
          merged.gender = '保密'
          merged.mbti = ''
          merged.hometown = ''
          merged.schoolId = ''
          merged.zhuanye = []
        } else {
          // 关键：若云端 性别/MBTI/家乡未及时刷新，使用本地最新编辑值兜底
          const localGender = (info.gender && info.gender !== '保密') ? info.gender : (u.gender && u.gender !== '保密' ? u.gender : '')
          if ((!merged.gender || merged.gender === '保密') && localGender) {
            merged.gender = localGender
          }
          if (!merged.mbti && (u.mbti || info.mbti)) merged.mbti = u.mbti || info.mbti
          if (!merged.hometown && (u.hometown || info.hometown)) merged.hometown = u.hometown || info.hometown
          if (merged.mbti && !merged.mbtiBadgeStyle) {
            try {
              const utils = require('../utils/util')
              merged.mbtiBadgeStyle = utils.getMbtiBadgeStyle(merged.mbti)
            } catch (_) {}
          }
        }
        return merged
      }
    } catch (_) {}

    // 本地秒开兜底
    const showPersonalInfo = u.showPersonalInfo !== false && info.showPersonalInfo !== false
    const showIdOnProfile = u.showIdOnProfile !== false && info.showIdOnProfile !== false
    const effectiveId = u.userId || u._id || targetUserId || ''
    const localMbti = u.mbti || info.mbti || ''
    const localHometown = u.hometown || info.hometown || ''
    let mbtiBadgeStyle = ''
    if (localMbti) {
      try {
        const utils = require('../utils/util')
        mbtiBadgeStyle = utils.getMbtiBadgeStyle(localMbti)
      } catch (_) {}
    }

    return {
      userId: effectiveId,
      displayId: showIdOnProfile ? effectiveId : '',
      showPersonalInfo,
      showIdOnProfile,
      username: info.username || u.username || '梅院同学',
      userphoto: info.userphoto || u.userphoto || '/images/message/touxiang1.png',
      gender: (info.gender && info.gender !== '保密') ? info.gender : (u.gender || info.gender || '保密'),
      mbti: localMbti,
      mbtiBadgeStyle,
      hometown: localHometown,
      department: !showPersonalInfo ? '' : (u.department || info.department || ''),
      educationLevel: !showPersonalInfo ? '' : (u.educationLevel || info.educationLevel || ''),
      isGraduated: !showPersonalInfo ? false : Boolean(u.isGraduated || info.isGraduated),
      isCampusVerified: Boolean(u.isCampusVerified || info.isCampusVerified),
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
      const p = Object.assign({}, res.profile, { isSelf: false })
      if (p.mbti && !p.mbtiBadgeStyle) {
        try {
          const utils = require('../utils/util')
          p.mbtiBadgeStyle = utils.getMbtiBadgeStyle(p.mbti)
        } catch (_) {}
      }
      return p
    }
    return null
  } catch (err) {
    console.error('获取用户公开资料失败:', err)
    return null
  }
}

/**
 * 记录主页来访足迹（支持主账号、AI 角色与马甲主页）
 */
async function recordProfileVisit(targetUserId, schoolId = '', options = {}) {
  const maskId = (options && options.maskId) || ''
  if (!targetUserId && !maskId) return null
  try {
    const res = await runUserAction('recordProfileVisit', {
      targetUserId: targetUserId || '',
      maskId: maskId,
      schoolId
    })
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
  try {
    const res = await runUserAction('getMyAssetsCount')
    if (res && res.success) {
      return {
        postCount: Number(res.postCount) || 0,
        orderCount: Number(res.orderCount) || 0,
        favCount: Number(res.favCount) || 0
      }
    }
  } catch (_) {}
  return { postCount: 0, orderCount: 0, favCount: 0 }
}

// 我的发布：按 authorId 查询，替代 users.wenzhang 内嵌索引
function getMyPosts(params) {
  const query = Object.assign({ limit: 50 }, params || {})
  return runUserAction('getMyPosts', query).then(res => (res && Array.isArray(res.list) ? res.list : []))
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

async function updateProfile(profile = {}) {
  try {
    return await runUserAction('updateProfile', { profile })
  } catch (err) {
    console.error('更新用户资料失败:', err)
    return { success: false, errMsg: err.message }
  }
}

let appConfig = null
try {
  appConfig = require('../config/app-config')
} catch (_) {}

/**
 * 校验用户个人核心必填项：头像、昵称、电话、学校
 * @param {Object} user 用户对象（如 app.userInfo）
 * @param {string} [optionalPhone] 显式传入的电话（可选）
 * @param {Object} [options] 扩展控制选项，例如 { strict: true }
 * @returns {{ isComplete: boolean, isStrict: boolean, strictComplete: boolean, hasAvatar: boolean, hasNickname: boolean, hasPhone: boolean, hasSchool: boolean, missing: string[], missingText: string }}
 */
function checkRequiredProfile(user, optionalPhone, options = {}) {
  const u = user || {}
  const info = u.userinfo || {}

  // 1. 头像校验：非空且不是默认占位头像
  const photo = (info.userphoto || u.userphoto || u.avatarUrl || u.tx || '').trim()
  const hasAvatar = Boolean(photo && photo !== '/images/message/touxiang1.png' && !photo.includes('touxiang1.png'))

  // 2. 昵称校验：非空且不是默认占位名
  const name = (info.username || u.username || u.nickname || '').trim()
  const invalidNames = ['校园用户', '微信用户', '未登陆', '请设置昵称']
  const hasNickname = Boolean(name && !invalidNames.includes(name))

  // 3. 电话校验：优先传入，其次检查字段、缓存、hasPhone标记或已完成注册标识
  const phone = (optionalPhone != null ? optionalPhone : (u.phone || info.phone || contactCache || '')).toString().trim()
  const hasPhone = Boolean(
    (phone && phone.length >= 7) ||
    u.hasPhone === true ||
    info.hasPhone === true ||
    u.registrationCompleted === true ||
    info.registrationCompleted === true
  )

  // 4. 学校校验：常驻学校或当前学校
  const appObj = typeof getApp === 'function' ? getApp() : null
  const school = (u.homeSchoolId || u.schoolId || info.homeSchoolId || info.schoolId || (appObj && (appObj.homeSchoolId || appObj.currentSchoolId)) || '').toString().trim()
  const hasSchool = Boolean(school)

  const missing = []
  if (!hasAvatar) missing.push('头像')
  if (!hasNickname) missing.push('昵称')
  if (!hasPhone) missing.push('电话')
  if (!hasSchool) missing.push('学校')

  const strictComplete = missing.length === 0

  // [FEATURE_FLAG: STRICT_PROFILE_CHECK]
  // 控制是否强制拦截发帖/评论/派单。
  // 若 options.strict 显式指定则优先采用（保证单元测试对严格规则的断言准确性）；
  // 未显式指定时，遵循全局配置 ENABLE_STRICT_PROFILE_CHECK。
  const isStrict = (options && options.strict !== undefined)
    ? Boolean(options.strict)
    : Boolean(appConfig && appConfig.ENABLE_STRICT_PROFILE_CHECK === true)

  const isComplete = isStrict ? strictComplete : true

  return {
    isComplete,
    isStrict,
    strictComplete,
    hasAvatar,
    hasNickname,
    hasPhone,
    hasSchool,
    missing,
    missingText: missing.join('、')
  }
}

function getCampusAuthStatus() {
  return runUserAction('getCampusAuthStatus', {})
}

function submitCampusAuth(params) {
  return runUserAction('submitCampusAuth', params)
}

function fetchPhoneNumber(params) {
  return callCloudFunction('getphone', params)
}

function isStrictProfileCheckEnabled() {
  return Boolean(appConfig && appConfig.ENABLE_STRICT_PROFILE_CHECK === true)
}

module.exports = { runUserAction, getOpenId, ensureUser, getCurrentUser, getSelfContact, setCachedSelfContact, bindCurrentUser, getUserUpdates, getMainSchool, setMainSchool, getPublicUserProfile, getPublicUserPosts, getUserAssetsCount, getMyPosts, getMyFavorites, recordProfileVisit, updateProfile, checkRequiredProfile, isStrictProfileCheckEnabled, getCampusAuthStatus, submitCampusAuth, fetchPhoneNumber }

