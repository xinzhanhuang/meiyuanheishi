const { DEFAULT_SCHOOL_ID } = require('../config/schools')
const { getSchoolQueryPolicy, matchesSchoolRecord } = require('./school-query-policy')

function records(value) {
  return Array.isArray(value) ? value : []
}

function filterMessages(value, app) {
  const policy = getSchoolQueryPolicy(app)
  return records(value).filter(message => matchesSchoolRecord(message, policy.schoolId, {
    // Messages are user-scoped, but the browse school is still a hard boundary.
    strictFilterEnabled: true,
    allowLegacyMissing: policy.schoolId === DEFAULT_SCHOOL_ID
  }))
}

function isVisibleMessage(message, app) {
  return filterMessages([message], app).length === 1
}

function removeMessage(value, id, app) {
  return records(value).filter(message => !(message && message.id === id && isVisibleMessage(message, app)))
}

function clearMessages(value, app) {
  return records(value).filter(message => !isVisibleMessage(message, app))
}

function getVisibleUserMessages(user, app) {
  return {
    message: filterMessages(user && user.message, app),
    dzmessage: filterMessages(user && user.dzmessage, app)
  }
}

module.exports = { filterMessages, getVisibleUserMessages, removeMessage, clearMessages }
