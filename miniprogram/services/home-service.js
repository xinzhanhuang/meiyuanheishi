const db = wx.cloud.database()
const command = db.command
const schoolQueryPolicy = require('./school-query-policy')
const contentListService = require('./content-list-service')
const { callCloudFunction } = require('../utils/cloud-call')

function currentApp() {
  return typeof getApp === 'function' ? getApp() : null
}

function schoolWhere(where) {
  return schoolQueryPolicy.withSchoolFilter(where, currentApp(), command)
}

function getHomeExtras(params) {
  const p = params || {}
  const app = currentApp()
  const schoolId = p.schoolId ||
    (app && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()) ||
    (app && app.currentSchool && (app.currentSchool.id || app.currentSchool.schoolId)) || ''
  return callCloudFunction('getPublicContent', {
    action: 'homeExtras',
    schoolId,
    schoolName: p.schoolName || '',
    hotSince: p.hotSince || 0,
    onlineSince: p.onlineSince || 0
  })
}

function getHotSearches(since, limit = 15) {
  return db.collection('searchLogs').aggregate()
    .match(schoolWhere({ timestamp: command.gte(since) }))
    .group({ _id: '$searchText', count: { $sum: 1 } })
    .sort({ count: -1 }).limit(limit).end()
    .then(result => result.list || [])
}

function getOnlineCount(since) {
  return db.collection('users').where(schoolWhere({ logintime: command.gte(since) })).count()
    .then(result => result.total || 0)
}

function getPinnedPosts(since) {
  return contentListService.list('pinned', { since, sort: 'likes', limit: 5, skip: 0 })
}

function getHomePinPosts(limit = 3) {
  const safeLimit = Math.min(3, Math.max(1, Number(limit) || 3))
  return contentListService.list('homePin', { sort: 'time', limit: safeLimit, skip: 0 })
    .then(rows => Array.isArray(rows) ? rows : [])
}

function getHomePinPost() {
  return getHomePinPosts(1).then(rows => rows[0] || null)
}

const BANNER_CACHE_TTL_MS = 30 * 60 * 1000
const _bannerCache = new Map()

function getBannerConfig(schoolType) {
  const app = currentApp()
  const schoolId = (app && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()) ||
    (app && app.currentSchool && (app.currentSchool.id || app.currentSchool.schoolId)) ||
    String(schoolType || 'default')
  const cached = _bannerCache.get(schoolId)
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.data)
  }
  // 统一从运营位 announcements 获取 banner
  return db.collection('announcements')
    .where(schoolWhere({ type: 'banner', status: 'active' }))
    .orderBy('order', 'asc')
    .limit(1)
    .get()
    .then(res => {
      const data = (res && res.data && res.data[0]) || null
      _bannerCache.set(schoolId, { data, expiresAt: Date.now() + BANNER_CACHE_TTL_MS })
      return data
    })
    .catch(() => null)
}

function getPosts(options) {
  options = options || {}
  var orderMode = options.orderMode
  var payload = {
    sort: 'time',
    contentType: orderMode === 0 ? 'all' : 'order',
    since: orderMode === 0 ? 0 : Number(options.since) || 0,
    skip: options.skip || 0,
    limit: 20
  }
  if (options.bypassCache === true) payload.bypassCache = true
  return contentListService.list('home', payload)
}

function checkNewPosts(sinceTime) {
  if (!sinceTime || isNaN(Number(sinceTime))) return Promise.resolve(0)
  const app = currentApp()
  const schoolId = (app && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()) ||
    (app && app.currentSchool && (app.currentSchool.id || app.currentSchool.schoolId)) || ''
  if (!schoolId) return Promise.resolve(0)
  return callCloudFunction('getPublicContent', {
    action: 'newPostCount',
    schoolId,
    since: Number(sinceTime)
  }).then(res => (res && Number.isFinite(Number(res.count))) ? Number(res.count) : 0).catch(() => 0)
}

module.exports = { getHomeExtras, getHotSearches, getOnlineCount, getPinnedPosts, getHomePinPost, getHomePinPosts, getBannerConfig, getPosts, checkNewPosts }
