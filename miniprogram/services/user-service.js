const { callCloudFunction } = require('../utils/cloud-call')
const { DEFAULT_SCHOOL_ID } = require('../config/schools')
const schoolQueryPolicy = require('./school-query-policy')

const db = wx.cloud.database()

function getByOpenId(openid) {
  if (!openid) return Promise.resolve(null)
  return db.collection('users').where({ _openid: openid }).limit(1).get()
    .then(result => result.data && result.data[0] || null)
}

function getById(userId) {
  if (!userId) return Promise.resolve(null)
  const app = typeof getApp === 'function' ? getApp() : null
  return db.collection('users')
    .where(schoolQueryPolicy.withSchoolFilter({ _id: userId }, app, db.command))
    .limit(1).get().then(result => result.data && result.data[0] || null)
}

function getSystemConfig() {
  return db.collection('system').doc('001').get().then(result => result.data || null)
}

function getAdminConfig() {
  return db.collection('system').doc('system01').get().then(result => result.data || null)
}

function runUserAction(action, data) {
  return callCloudFunction('login', Object.assign({ action }, data))
}

function getOpenId() {
  return callCloudFunction('login', {}).then(result => result.openid || '')
}

function ensureUser() {
  return runUserAction('ensureUser', {}).then(result => result.user || null)
}

// Current actor is resolved by the cloud function from WeChat context.
// Future display identities can be added here without changing the business userId.
function getCurrentUser() {
  return runUserAction('getCurrentUser', {}).then(result => result.user || null)
}

function getMainSchool() {
  return runUserAction('getMainSchool', {}).then(result => result.schoolId || DEFAULT_SCHOOL_ID)
}

function setMainSchool(schoolId) {
  return runUserAction('setMainSchool', { schoolId }).then(result => result.schoolId || DEFAULT_SCHOOL_ID)
}

module.exports = {
  getByOpenId,
  getById,
  getSystemConfig,
  getAdminConfig,
  runUserAction,
  getOpenId,
  ensureUser,
  getCurrentUser,
  getMainSchool,
  setMainSchool
}
