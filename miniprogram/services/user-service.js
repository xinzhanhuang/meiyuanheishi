const { callCloudFunction } = require('../utils/cloud-call')

const POLL_INTERVAL_MS = 8000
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

function subscribeCurrentUser(onChange, onError, initialUser, options = {}) {
  const intervalMs = Number(options.intervalMs) > 0 ? Number(options.intervalMs) : POLL_INTERVAL_MS
  let closed = false
  let timer = null
  let inFlight = false
  let fingerprint = JSON.stringify(initialUser || {})
  const poll = () => {
    if (closed || inFlight) return
    inFlight = true
    runUserAction('getUserUpdates', {}).then(result => {
      const user = result.user
      if (!closed && user) {
        const next = JSON.stringify(user)
        if (next !== fingerprint) { fingerprint = next; onChange(user) }
      }
    }).catch(error => {
      if (!closed && onError) onError(error)
    }).finally(() => {
      inFlight = false
      if (!closed) timer = setTimeout(poll, intervalMs)
    })
  }
  timer = setTimeout(poll, intervalMs)
  return { close() { closed = true; if (timer) clearTimeout(timer) } }
}

function getOpenId() { return callCloudFunction('login', {}).then(result => result.openid || '') }
function getMainSchool() { return runUserAction('getMainSchool', {}).then(result => result.schoolId || '') }
function setMainSchool(schoolId) { return runUserAction('setMainSchool', { schoolId }).then(result => result.schoolId || '') }

function getSystemConfig() { return require('./config-service').getClientConfig() }
function getAdminConfig() { return require('./config-service').getClientConfig() }

module.exports = {
  getByOpenId, getById, getSystemConfig, getAdminConfig, runUserAction,
  getOpenId, ensureUser, getCurrentUser, getSelfContact, setCachedSelfContact, bindCurrentUser,
  subscribeCurrentUser, getMainSchool, setMainSchool
}
