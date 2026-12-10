const { callCloudFunction } = require('../utils/cloud-call')

function currentSchoolId() {
  const app = typeof getApp === 'function' ? getApp() : null
  const current = app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : ''
  if (current) return current
  if (app && app.userInfo && (app.userInfo.homeSchoolId || app.userInfo.schoolId)) {
    return app.userInfo.homeSchoolId || app.userInfo.schoolId
  }
  // 取不到学校时不再默认 tjarts：宁可返回空列表，也不读错学校的数据
  return ''
}

function list(scope, options = {}) {
  const startedAt = Date.now()
  const targetSchoolId = options.schoolId || currentSchoolId()
  return callCloudFunction('getPublicContent', Object.assign({
    action: 'list', scope, schoolId: targetSchoolId
  }, options, { schoolId: targetSchoolId })).then(result => {
    const rows = Array.isArray(result.list) ? result.list : []
    rows.forEach(row => {
      const detail = row && row.ss_xx
      if (detail && Array.isArray(detail.tp) && !Array.isArray(detail.tp2)) {
        detail.tp2 = detail.tp.map(() => ({ loaded: false }))
      }
    })
    console.info('[content-list]', scope, '耗时', Date.now() - startedAt, 'ms', '条数', rows.length)
    return rows
  })
}


function currentApp() {
  return typeof getApp === 'function' ? getApp() : null
}

function queryPosts(options = {}) {
  const { scope, sort = 'time', skip = 0, limit = 20, since = 0, board, subTopic, tag, keyword, contentType, minComments } = options
  if (!['board', 'boardSearch', 'tag', 'discover', 'globalSearch', 'hot', 'pinned'].includes(scope)) {
    return Promise.reject(new Error('INVALID_LIST_SCOPE'))
  }
  return list(scope, {
    sort, skip, limit, since: Number(since) || 0,
    board, subTopic, tag, keyword, contentType, minComments
  }).then(data => ({ data }))
}

function getSearchSuggestions(keyword) {
  const app = currentApp()
  const schoolId = app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : undefined
  return callCloudFunction('getPublicContent', {
    action: 'getSearchSuggestions',
    keyword,
    schoolId
  }).catch(() => {
    return callCloudFunction('getSearchSuggestions', { keyword, schoolId })
  }).then(result => (result && result.list) || [])
}


function getHotBoards(options = {}) {
  const app = currentApp()
  const schoolId = options.schoolId || (app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
  const limit = options.limit || 10
  return callCloudFunction('getPublicContent', {
    action: 'hotBoards',
    schoolId,
    limit
  }).then(result => (result && Array.isArray(result.list)) ? result.list : [])
    .catch(err => {
      console.warn('getHotBoards cloud call failed:', err)
      return []
    })
}

function recordSearch(keyword, schoolId) {
  const app = currentApp()
  const targetSchoolId = schoolId || (app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
  if (!keyword || !targetSchoolId) return Promise.resolve({ success: false })
  return callCloudFunction('getPublicContent', {
    action: 'recordSearch',
    keyword,
    schoolId: targetSchoolId
  }).catch(err => {
    console.warn('recordSearch cloud call failed:', err)
    return { success: false }
  })
}

const PUBLIC_CACHE_TTL_MS = 3 * 60 * 1000
const _publicReadCache = new Map()

function getHotKeywords(options = {}) {
  const app = currentApp()
  const schoolId = options.schoolId || (app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
  const limit = options.limit || 10
  const cacheKey = `hotKeywords:${schoolId}:${limit}`
  const cached = _publicReadCache.get(cacheKey)
  if (!options.force && cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.value)
  }
  return callCloudFunction('getPublicContent', {
    action: 'getHotKeywords',
    schoolId,
    limit
  }).then(result => {
    const list = (result && Array.isArray(result.list)) ? result.list : []
    _publicReadCache.set(cacheKey, { value: list, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS })
    return list
  })
    .catch(err => {
      console.warn('getHotKeywords cloud call failed:', err)
      return []
    })
}

function getBoardPostCounts(options = {}) {
  const app = currentApp()
  const schoolId = options.schoolId || (app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
  const cacheKey = `boardCounts:${schoolId}`
  const cached = _publicReadCache.get(cacheKey)
  if (!options.force && cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.value)
  }
  return callCloudFunction('getPublicContent', {
    action: 'getBoardPostCounts',
    schoolId
  }).then(result => {
    const counts = (result && result.counts) ? result.counts : {}
    _publicReadCache.set(cacheKey, { value: counts, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS })
    return counts
  })
    .catch(err => {
      console.warn('getBoardPostCounts cloud call failed:', err)
      return {}
    })
}

module.exports = { list, queryPosts, getSearchSuggestions, getHotBoards, recordSearch, getHotKeywords, getBoardPostCounts }
