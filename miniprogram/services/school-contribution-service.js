const { callCloudFunction } = require('../utils/cloud-call')

const cache = new Map()

function beijingDay(now = Date.now()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10)
}

function getRanking(schoolId) {
  const day = beijingDay()
  const key = `${schoolId}:${day}`
  if (cache.has(key)) return cache.get(key)
  const request = callCloudFunction('adminAction', { action: 'getSchoolContribution', schoolId })
    .then(result => result && result.data || { configured: false, ranking: [] })
    .catch(error => { cache.delete(key); throw error })
  cache.clear()
  cache.set(key, request)
  return request
}

module.exports = { getRanking, beijingDay }
