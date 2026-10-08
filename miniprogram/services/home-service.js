const db = wx.cloud.database()
const command = db.command
const schoolQueryPolicy = require('./school-query-policy')
const configService = require('./config-service')
const contentListService = require('./content-list-service')

function currentApp() {
  return typeof getApp === 'function' ? getApp() : null
}

function schoolWhere(where) {
  return schoolQueryPolicy.withSchoolFilter(where, currentApp(), command)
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

function getSystemConfig() {
  return configService.getClientConfig()
}

function getPinnedPosts(since) {
  return contentListService.list('pinned', { since, sort: 'likes', limit: 5, skip: 0 })
}

function getBannerConfig(schoolType) {
  return db.collection('lunbotu3').where(schoolWhere({ schooltype: schoolType })).limit(1).get()
    .then(result => result.data && result.data[0] || null)
}

function getPosts(options) {
  options = options || {}
  var orderMode = options.orderMode
  return contentListService.list('home', {
    sort: 'time',
    contentType: orderMode === 0 ? 'all' : 'order',
    since: orderMode === 0 ? 0 : Number(options.since) || 0,
    skip: options.skip || 0,
    limit: 20
  })
}

module.exports = { getHotSearches, getOnlineCount, getSystemConfig, getPinnedPosts, getBannerConfig, getPosts }
