const db = wx.cloud.database()
const command = db.command
const { callCloudFunction } = require('../utils/cloud-call')
const schoolQueryPolicy = require('./school-query-policy')

function currentApp() {
  return typeof getApp === 'function' ? getApp() : null
}

// Keep list-specific filters in pages; this service owns the shared ss query plumbing.
function queryPosts(options) {
  options = options || {}
  let query = db.collection('ss').where(
    schoolQueryPolicy.withSchoolFilter(schoolQueryPolicy.withPostVisibilityFilter(options.where || {}, command), currentApp(), command)
  )
  if (options.limit !== undefined && options.limitBeforeOrderBy) query = query.limit(options.limit)
  if (options.orderBy) query = query.orderBy(options.orderBy, options.orderDirection || 'desc')
  if (options.limit !== undefined && !options.limitBeforeOrderBy) query = query.limit(options.limit)
  if (options.field) query = query.field(options.field)
  if (options.skip !== undefined) query = query.skip(options.skip)
  return query.get()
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

module.exports = { command, queryPosts, getSearchSuggestions, getTagPostCounts }
