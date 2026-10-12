const { callCloudFunction } = require('../utils/cloud-call')

function schoolId() {
  const app = typeof getApp === 'function' ? getApp() : null
  return app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : app && (app.currentSchoolId || app.currentSchool && app.currentSchool.id)
}
function adminAction(action, data) {
  try {
    return Promise.resolve(callCloudFunction('adminAction', Object.assign({ action, schoolId: schoolId() }, data || {})))
  } catch (err) {
    return Promise.reject(err)
  }
}
function getContext(schoolIdOverride) { return adminAction('getContext', schoolIdOverride ? { schoolId: schoolIdOverride } : {}) }
function getAdminContext(schoolIdOverride) { return getContext(schoolIdOverride) }
const contextCache = new Map()
function getContextCached(schoolIdOverride) {
  const app = getApp()
  const userId = app && app.userInfo && app.userInfo.userId
  if (!userId) return Promise.reject(new Error('当前用户身份尚未就绪'))
  // A school-free context contains all granted schools and survives normal browsing switches.
  const targetSchool = schoolIdOverride || ''
  const key = `${userId}:${targetSchool}`
  const cached = contextCache.get(key)
  if (cached && (!cached.expiresAt || cached.expiresAt > Date.now())) return cached.promise
  if (cached) contextCache.delete(key)
  const promise = adminAction('getContext', { schoolId: targetSchool }).then(context => {
    if (!app.userInfo || app.userInfo.userId !== userId) throw new Error('用户身份已变化')
    return context
  }).catch(error => {
    if (contextCache.get(key)?.promise === promise) {
      if (error && (error.code === 'PERMISSION_DENIED' || error.code === 'SCHOOL_SCOPE_DENIED'))
        contextCache.get(key).expiresAt = Date.now() + 60 * 1000
      else contextCache.delete(key)
    }
    throw error
  })
  contextCache.set(key, { promise })
  return promise
}
function clearContextCache() { contextCache.clear() }
function hasPermission(permissions, name) {
  if (permissions === '*' || permissions && permissions.all) return true
  const aliases = { 'content.review': 'reviewPost', 'content:review': 'reviewPost', moderate_content: 'reviewPost', 'user.manage': 'listUsers', 'user:manage': 'listUsers', manage_users: 'listUsers', 'user.restrict_post': 'restrictUser', 'user:restrict_post': 'restrictUser', 'user.restrict_comment': 'restrictUser', 'user:restrict_comment': 'restrictUser', 'user.emergency_freeze': 'emergencyFreeze', 'user:emergency_freeze': 'emergencyFreeze', 'user.global_ban': 'createGlobalBanRequest', 'user:global_ban': 'createGlobalBanRequest', 'audit.view': 'listLogs', 'audit:view': 'listLogs' }
  const wanted = aliases[name] || name
  return Array.isArray(permissions) ? (permissions.includes('*') || permissions.includes(name) || permissions.includes(wanted)) : Boolean(permissions && (permissions[name] || permissions[wanted]))
}
function getDashboard(schoolIdOverride) { return adminAction('dashboard', schoolIdOverride ? { schoolId: schoolIdOverride } : {}) }
function getPendingNearbyPosts() { return adminAction('listPendingPosts').then(r => r.list || r.posts || []) }
function updatePostStatus(id, status, reason) { return adminAction('reviewPost', { postId: id, status: status === 1 ? 'approved' : status === 2 ? 'rejected' : status, reason }) }
function deletePost(id, reason) { return adminAction('softDeletePost', { postId: id, reason }) }
function getRecentUsers(skip = 0, limit = 20, schoolIdOverride) { return adminAction('listUsers', { mode: 'recent', skip, limit, ...(schoolIdOverride ? { schoolId: schoolIdOverride } : {}) }).then(r => r.users || []) }
function searchUsers(keyword, schoolIdOverride) { const text = Array.isArray(keyword) ? keyword.join(' ').trim() : String(keyword || '').trim(); return adminAction('listUsers', { mode: 'search', keyword: text, ...(schoolIdOverride ? { schoolId: schoolIdOverride } : {}) }).then(r => r.users || []) }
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
function listHostGrants(schoolId, skip = 0, limit = 20) { return adminAction('listHostGrants', { schoolId, skip, limit, status: 'active' }).then(r => r.grants || []) }
function listHostGrantsPage(schoolId, skip = 0, limit = 20) { return adminAction('listHostGrants', { schoolId, skip, limit, status: 'active' }).then(r => ({ grants: r.grants || [], nextSkip: r.nextSkip || 0, hasMore: !!r.hasMore })) }
function appointHost(userId, schoolId, role, reason) { return adminAction('appointHost', { userId, schoolId, role, reason }) }
function revokeHost(userId, schoolId, reason) { return adminAction('revokeHost', { userId, schoolId, reason }) }
function listGlobalBanRequests() { return adminAction('listGlobalBanRequests').then(r => r.requests || r.list || []) }
function approveGlobalBan(moderationRequestId, reason) { return adminAction('approveGlobalBan', { moderationRequestId, reason }) }
function rejectGlobalBan(moderationRequestId, reason) { return adminAction('rejectGlobalBan', { moderationRequestId, reason }) }
function listAppeals() { return adminAction('listAppeals').then(r => r.appeals || r.list || []) }
function processAppeal(appealId, status, reason) { return adminAction('processAppeal', { appealId, status, reason }) }
function listLogs(limit = 100) { return adminAction('listLogs', { limit }).then(r => r.logs || r.list || []) }
function getMyRestrictions(type) { return adminAction('getMyRestrictions', { type }).then(r => r.restrictions || r.list || []) }
function listMyAppeals() { return adminAction('listMyAppeals').then(r => r.appeals || r.list || []) }
function createAppeal(restrictionId, reason, evidence) { return adminAction('createAppeal', { restrictionId, reason, evidence }) }
function createPostAppeal(postId, reason, schoolId) { return adminAction('createAppeal', { postId, reason, schoolId, targetType: 'post' }) }
function suggestHostPost(postId, schoolId, reason) { return adminAction('suggestHostPost', { postId, schoolId, reason }) }
function listHostSuggestions(schoolId, options = {}) { return adminAction('listHostSuggestions', { schoolId, ...options }) }
function resolveHostSuggestion(suggestionId, decision, reviewReason) { return adminAction('resolveHostSuggestion', { suggestionId, decision, reviewReason }) }
function listMyHostSuggestions(schoolId) { return adminAction('listMyHostSuggestions', schoolId ? { schoolId } : {}) }
function listPublicHosts(schoolIdOverride) { return adminAction('listPublicHosts', schoolIdOverride ? { schoolId: schoolIdOverride } : {}).then(r => r.hosts || []).catch(() => []) }
function getMyHostKpi(schoolIdOverride, month) { return adminAction('getMyHostKpi', { ...(schoolIdOverride ? { schoolId: schoolIdOverride } : {}), ...(month ? { month } : {}) }) }
function listSchoolHostKpis(schoolIdOverride, month) { return adminAction('listSchoolHostKpis', { ...(schoolIdOverride ? { schoolId: schoolIdOverride } : {}), ...(month ? { month } : {}) }).then(r => r.list || []) }
function settleHostMonthlyAssessment(schoolIdOverride, month) { return adminAction('settleHostMonthlyAssessment', { ...(schoolIdOverride ? { schoolId: schoolIdOverride } : {}), ...(month ? { month } : {}) }) }
function getPublicElection(schoolIdOverride) { return adminAction('getPublicElection', schoolIdOverride ? { schoolId: schoolIdOverride } : {}).then(r => r.election || null).catch(() => null) }
function castHostElectionVote(electionId, candidateUserId) { return adminAction('castHostElectionVote', { electionId, candidateUserId }) }
function createHostElection(schoolIdOverride, title, candidateUserIds, startTime, endTime) { return adminAction('createHostElection', { ...(schoolIdOverride ? { schoolId: schoolIdOverride } : {}), title, candidateUserIds, startTime, endTime }) }
function resolveHostElection(electionId, decision, winnerUserId, reason) { return adminAction('resolveHostElection', { electionId, decision, winnerUserId, reason }) }
module.exports = { adminAction, getContext, getAdminContext, getContextCached, clearContextCache, hasPermission, getDashboard, getPendingNearbyPosts, updatePostStatus, deletePost, getRecentUsers, searchUsers, countUsers, countTodayLoginUsers, setUserBan, setUserRestriction, emergencyFreeze, submitGlobalBan, getUserById, listUserRestrictions, restoreRestriction, listAdminRoles, createAdminRole, deactivateAdminRole, listHostGrants, listHostGrantsPage, appointHost, revokeHost, listGlobalBanRequests, approveGlobalBan, rejectGlobalBan, listAppeals, processAppeal, listLogs, getMyRestrictions, listMyAppeals, createAppeal, createPostAppeal, suggestHostPost, listHostSuggestions, resolveHostSuggestion, listMyHostSuggestions, listPublicHosts, getMyHostKpi, listSchoolHostKpis, settleHostMonthlyAssessment, getPublicElection, castHostElectionVote, createHostElection, resolveHostElection }
