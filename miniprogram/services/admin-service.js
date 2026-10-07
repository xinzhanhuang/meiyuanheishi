const { callCloudFunction } = require('../utils/cloud-call')

function schoolId() {
  const app = getApp()
  return app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : app && (app.currentSchoolId || app.currentSchool && app.currentSchool.id)
}
function adminAction(action, data) { return callCloudFunction('adminAction', Object.assign({ action, schoolId: schoolId() }, data || {})) }
function getContext() { return adminAction('getContext') }
function getAdminContext() { return getContext() }
function hasPermission(permissions, name) {
  if (permissions === '*' || permissions && permissions.all) return true
  const aliases = { 'content.review': 'reviewPost', 'content:review': 'reviewPost', moderate_content: 'reviewPost', 'user.manage': 'listUsers', 'user:manage': 'listUsers', manage_users: 'listUsers', 'user.restrict_post': 'restrictUser', 'user:restrict_post': 'restrictUser', 'user.restrict_comment': 'restrictUser', 'user:restrict_comment': 'restrictUser', 'user.emergency_freeze': 'emergencyFreeze', 'user:emergency_freeze': 'emergencyFreeze', 'user.global_ban': 'createGlobalBanRequest', 'user:global_ban': 'createGlobalBanRequest', 'audit.view': 'listLogs', 'audit:view': 'listLogs' }
  const wanted = aliases[name] || name
  return Array.isArray(permissions) ? (permissions.indexOf(name) !== -1 || permissions.indexOf(wanted) !== -1) : Boolean(permissions && (permissions[name] || permissions[wanted]))
}
function getDashboard(schoolIdOverride) { return adminAction('dashboard', schoolIdOverride ? { schoolId: schoolIdOverride } : {}) }
function getPendingNearbyPosts() { return adminAction('listPendingPosts').then(r => r.list || r.posts || []) }
function updatePostStatus(id, status, reason) { return adminAction('reviewPost', { postId: id, status: status === 1 ? 'approved' : status === 2 ? 'rejected' : status, reason }) }
function deletePost(id, reason) { return adminAction('softDeletePost', { postId: id, reason }) }
function getRecentUsers(skip = 0, limit = 20) { return adminAction('listUsers', { mode: 'recent', skip, limit }).then(r => r.users || []) }
function searchUsers(keyword) { const text = Array.isArray(keyword) ? keyword.join(' ').trim() : String(keyword || '').trim(); return adminAction('listUsers', { mode: 'search', keyword: text }).then(r => r.users || []) }
function countUsers() { return adminAction('listUsers', { mode: 'count' }).then(r => r.total || 0) }
function countTodayLoginUsers(since) { return adminAction('listUsers', { mode: 'countToday', since }).then(r => r.total || 0) }
function setUserBan(userId, ban, reason) { return adminAction(ban ? 'restrictUser' : 'restoreRestriction', { userId, restrictionType: 'both', reason }) }
function setUserRestriction(userId, restriction, reason) { const type = restriction && restriction.post ? 'post' : restriction && restriction.comment ? 'comment' : 'both'; return adminAction(restriction && (restriction.post === false || restriction.comment === false) ? 'restoreRestriction' : 'restrictUser', { userId, restrictionType: type, reason }) }
function emergencyFreeze(userId, reason, postId) { return adminAction('emergencyFreeze', { userId, postId, reason }) }
function submitGlobalBan(userId, reason, evidencePostIds) { return adminAction('createGlobalBanRequest', { userId, reason, evidencePostIds: evidencePostIds || [] }) }
function getUserById(userId) { return adminAction('getUser', { userId }).then(r => r.user || null) }
function listUserRestrictions(userId) { return adminAction('listUserRestrictions', { userId }).then(r => r.restrictions || r.list || []) }
function restoreRestriction(restrictionId, reason) { return adminAction('restoreRestriction', { restrictionId, reason }) }
function listAdminRoles() { return adminAction('listAdminRoles').then(r => r.roles || r.list || []) }
function createAdminRole(userId, role, schoolIds) { return adminAction('createAdminRole', { userId, role, schoolIds }) }
function deactivateAdminRole(roleId, reason) { return adminAction('deactivateAdminRole', { roleId, reason }) }
function listGlobalBanRequests() { return adminAction('listGlobalBanRequests').then(r => r.requests || r.list || []) }
function approveGlobalBan(moderationRequestId, reason) { return adminAction('approveGlobalBan', { moderationRequestId, reason }) }
function rejectGlobalBan(moderationRequestId, reason) { return adminAction('rejectGlobalBan', { moderationRequestId, reason }) }
function listAppeals() { return adminAction('listAppeals').then(r => r.appeals || r.list || []) }
function processAppeal(appealId, status, reason) { return adminAction('processAppeal', { appealId, status, reason }) }
function listLogs(limit = 100) { return adminAction('listLogs', { limit }).then(r => r.logs || r.list || []) }
function getMyRestrictions(type) { return adminAction('getMyRestrictions', { type }).then(r => r.restrictions || r.list || []) }
function listMyAppeals() { return adminAction('listMyAppeals').then(r => r.appeals || r.list || []) }
function createAppeal(restrictionId, reason, evidence) { return adminAction('createAppeal', { restrictionId, reason, evidence }) }
module.exports = { adminAction, getContext, getAdminContext, hasPermission, getDashboard, getPendingNearbyPosts, updatePostStatus, deletePost, getRecentUsers, searchUsers, countUsers, countTodayLoginUsers, setUserBan, setUserRestriction, emergencyFreeze, submitGlobalBan, getUserById, listUserRestrictions, restoreRestriction, listAdminRoles, createAdminRole, deactivateAdminRole, listGlobalBanRequests, approveGlobalBan, rejectGlobalBan, listAppeals, processAppeal, listLogs, getMyRestrictions, listMyAppeals, createAppeal }
