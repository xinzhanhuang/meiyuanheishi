const base = require('./base')
const shared = require('./shared')
const host = require('./host')
const moderation = require('./moderation')
const user = require('./user')
const ops = require('./ops')
const managers = require('./managers')

const {
  ROLE_PERMISSIONS, POST_COLLECTIONS, ROLE_PAGE_SIZE, V2_ROLES, V2_CONTENT_ACTIONS,
  HOST_PIN_ACTIONS, DISABLED_ELECTION_ACTIONS, DEFAULT_SCHOOL_ID
} = base
const {
  text, ok, fail, safe, schoolIdOf, postSchoolId, targetAuthorId, schoolWhere,
  roleForSchool, scopeError, validV2Grant, v2Context, v2Permission, safeAnnouncement
} = shared
const {
  submitHostApplication, getMyHostApplication, listHostApplicationsAdmin,
  resolveHostApplication, applyHostGrantInTx
} = host
const { getHqHome } = ops
const { handleHideCommentV2, handleRestoreCommentV2 } = moderation

const _private = {
  ROLE_PERMISSIONS, postSchoolId, safe, schoolIdOf, roleForSchool, scopeError,
  validV2Grant, v2Context, v2Permission, safeAnnouncement, applyHostGrantInTx, submitHostApplication,
  getHqHome,
  getMyHostApplication, listHostApplicationsAdmin, resolveHostApplication,
  handleHideCommentV2, handleRestoreCommentV2,
  _setTrustedConfig: () => {}, isCommentsV2Enabled: () => true
}

module.exports = _private
