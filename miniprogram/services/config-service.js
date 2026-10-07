const { callCloudFunction } = require('../utils/cloud-call')

const CACHE_MS = 5 * 60 * 1000
let cached = null
let expiresAt = 0
let pending = null
let currentUserId = ''

function bindCurrentUser(documentId) {
  if (documentId && currentUserId !== documentId) {
    const changed = !!currentUserId
    currentUserId = documentId
    if (changed) { cached = null; expiresAt = 0 }
  }
}

function getClientConfig(options = {}) {
  if (cached && options.refresh !== true && Date.now() < expiresAt) return Promise.resolve(cached)
  if (pending) return pending
  const startedAt = Date.now()
  pending = callCloudFunction('login', { action: 'getClientConfig' }).then(result => {
    cached = result.config || { system: {} }
    expiresAt = Date.now() + CACHE_MS
    console.info('[config-service] getClientConfig 耗时', Date.now() - startedAt, 'ms')
    return cached
  }).finally(() => { pending = null })
  return pending
}

module.exports = { getClientConfig, bindCurrentUser }
