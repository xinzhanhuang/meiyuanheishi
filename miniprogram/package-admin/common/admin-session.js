const adminService = require('../../services/admin-service')

let cached = null
let cachedAt = 0
let inflight = null

function isFresh(ttl) {
  return cached && Date.now() - cachedAt < (ttl || 5 * 60 * 1000)
}

async function load(force) {
  if (!force && isFresh()) return cached
  if (inflight) return inflight
  inflight = adminService.getAdminContext()
    .then(ctx => {
      cached = adminService.parseRoleInfo ? adminService.parseRoleInfo(ctx) : ctx
      cachedAt = Date.now()
      return cached
    })
    .finally(() => { inflight = null })
  return inflight
}

function get() {
  return cached
}

function clear() {
  cached = null
  cachedAt = 0
  inflight = null
  if (adminService.clearContextCache) adminService.clearContextCache()
}

module.exports = { load, get, clear, isFresh }
