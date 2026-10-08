const db = wx.cloud.database()
const command = db.command
const { callCloudFunction } = require('../utils/cloud-call')
const contentListService = require('./content-list-service')

function currentApp() {
  return typeof getApp === 'function' ? getApp() : null
}

function queryPosts(options = {}) {
  const { scope, sort = 'time', skip = 0, limit = 20, since = 0, board, keyword, contentType, minComments } = options
  if (!['board', 'boardSearch', 'discover', 'globalSearch', 'hot', 'pinned'].includes(scope)) {
    return Promise.reject(new Error('INVALID_LIST_SCOPE'))
  }
  return contentListService.list(scope, {
    sort, skip, limit, since: Number(since) || 0,
    board, keyword, contentType, minComments
  }).then(data => ({ data }))
}

function queryAround(options = {}) {
  return contentListService.list('around', options).then(data => ({ data }))
}

function getSearchSuggestions(keyword) {
  const app = currentApp()
  return callCloudFunction('getSearchSuggestions', {
    keyword,
    schoolId: app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : undefined
  })
    .then(result => result.list || [])
}

function getTagPostCounts(tags) {
  const app = currentApp()
  return callCloudFunction('getTagPostCount', {
    tags,
    schoolId: app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : undefined
  })
}

module.exports = { command, queryPosts, queryAround, getSearchSuggestions, getTagPostCounts }
