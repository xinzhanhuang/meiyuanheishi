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
function getContextSync(schoolIdOverride) {
  const app = typeof getApp === 'function' ? getApp() : null
  const userId = app && app.userInfo && app.userInfo.userId
  if (!userId) return null
  const targetSchool = schoolIdOverride || ''
  const key = `${userId}:${targetSchool}`
  const cached = contextCache.get(key)
  if (cached && cached.value !== undefined && (!cached.expiresAt || cached.expiresAt > Date.now())) {
    return cached.value
  }
  return null
}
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
  const entry = { promise: null, value: undefined }
  const promise = adminAction('getContext', { schoolId: targetSchool }).then(context => {
    if (!app.userInfo || app.userInfo.userId !== userId) throw new Error('用户身份已变化')
    if (contextCache.get(key) === entry) {
      entry.value = context
    }
    return context
  }).catch(error => {
    if (contextCache.get(key)?.promise === promise) {
      if (error && (error.code === 'PERMISSION_DENIED' || error.code === 'SCHOOL_SCOPE_DENIED')) {
        entry.value = null
        contextCache.get(key).expiresAt = Date.now() + 30 * 60 * 1000
      } else {
        contextCache.delete(key)
      }
    }
    throw error
  })
  entry.promise = promise
  contextCache.set(key, entry)
  return promise
}
function clearContextCache() { contextCache.clear() }
function hasPermission(permissions, name) {
  if (permissions === '*' || permissions && permissions.all) return true
  const aliases = { 'content.review': 'reviewPost', 'content:review': 'reviewPost', moderate_content: 'reviewPost', 'user.manage': 'listUsers', 'user:manage': 'listUsers', manage_users: 'listUsers', 'user.restrict_post': 'restrictUser', 'user:restrict_post': 'restrictUser', 'user.restrict_comment': 'restrictUser', 'user:restrict_comment': 'restrictUser', 'user.emergency_freeze': 'emergencyFreeze', 'user:emergency_freeze': 'emergencyFreeze', 'user.global_ban': 'createGlobalBanRequest', 'user:global_ban': 'createGlobalBanRequest', 'audit.view': 'listLogs', 'audit:view': 'listLogs' }
  const wanted = aliases[name] || name
  return Array.isArray(permissions) ? (permissions.includes('*') || permissions.includes(name) || permissions.includes(wanted)) : Boolean(permissions && (permissions[name] || permissions[wanted]))
}
const V2_CONTENT_ROLE_PERMISSIONS = {
  big_host: ['hideHostPost', 'restoreHostPost', 'suggestHostPost', 'pinHostPost', 'cancelHostPin'],
  small_host: ['suggestHostPost', 'pinHostPost', 'cancelHostPin']
}
const V2_LEGACY_ROLE_PERMISSIONS = {
  big_host: ['restrictUser', 'restoreRestriction', 'emergencyFreeze', 'listUserRestrictions', 'createGlobalBanRequest'],
  small_host: []
}
function hasSchoolPermission(ctx, targetSchoolId, permissionName) {
  if (!ctx || typeof ctx !== 'object') return false
  const v2 = ctx.v2 || {}
  if (v2.isHqAdmin === true) return true
  if (targetSchoolId && Array.isArray(v2.schools)) {
    const grant = v2.schools.find(s => s && s.schoolId === targetSchoolId)
    if (!grant) return false
    if (hasPermission(grant.permissions, permissionName)) return true
    if ((V2_CONTENT_ROLE_PERMISSIONS[grant.role] || []).includes(permissionName)) return true
    const allowedLegacy = (V2_LEGACY_ROLE_PERMISSIONS[grant.role] || []).includes(permissionName)
    if (!allowedLegacy) return false
    const mismatchedSelectedSchool = v2.schools.length > 1 && v2.selectedSchoolId && v2.selectedSchoolId !== targetSchoolId
    if (mismatchedSelectedSchool) return true
    if (Array.isArray(ctx.permissions)) return hasPermission(ctx.permissions, permissionName)
    return true
  }
  return hasPermission(ctx.permissions, permissionName)
}
function isMaskPostRecord(post) {
  if (!post || typeof post !== 'object') return false
  const detail = post.ss_xx || {}
  return Boolean(post.isMask || detail.isMask || post.identityId || detail.identityId || post.maskId || detail.maskId || detail.niming1)
}
function getHqHome(skip = 0) { return adminAction('getHqHome', { skip, limit: 6 }) }
function getAdminTodoSummary() { return adminAction('getAdminTodoSummary') }
function aiAutoPost(action, data = {}) { return callCloudFunction('aiAutoPost', { action, ...data }) }
function deletePost(id, reason) { return adminAction('softDeletePost', { postId: id, reason }) }
function deleteComment(data) { return adminAction('deleteComment', data) }
function setUserRestriction(userId, restriction, reason, durationDays, identityId) { const type = restriction && restriction.post ? 'post' : restriction && restriction.comment ? 'comment' : 'both'; const days = Number(durationDays); const payload = identityId ? { identityId } : { userId }; payload.restrictionType = type; payload.reason = reason; if ([3, 7, 30].includes(days)) payload.durationDays = days; return adminAction(restriction && (restriction.post === false || restriction.comment === false) ? 'restoreRestriction' : 'restrictUser', payload) }
function emergencyFreeze(userId, reason, postId, identityId) { return adminAction('emergencyFreeze', { userId, ...(identityId ? { identityId } : {}), postId, reason }) }
function listUserRestrictions(userId, identityId) { return adminAction('listUserRestrictions', identityId ? { identityId } : { userId }).then(r => r.restrictions || r.list || []) }
function restoreRestriction(restrictionId, reason) { return adminAction('restoreRestriction', { restrictionId, reason }) }
function listHostGrants(schoolId, skip = 0, limit = 20) { return adminAction('listHostGrants', { schoolId, skip, limit, status: 'active' }).then(r => r.grants || []) }
function listHostGrantsPage(schoolId, skip = 0, limit = 20) { return adminAction('listHostGrants', { schoolId, skip, limit, status: 'active' }).then(r => ({ grants: r.grants || [], nextSkip: r.nextSkip || 0, hasMore: !!r.hasMore })) }
function appointHost(userId, schoolId, role, reason) { return adminAction('appointHost', { userId, schoolId, role, reason }) }
function revokeHost(userId, schoolId, reason) { return adminAction('revokeHost', { userId, schoolId, reason }) }
function listGlobalBanRequests() { return adminAction('listGlobalBanRequests').then(r => r.requests || r.list || []) }
function approveGlobalBan(moderationRequestId, reason) { return adminAction('approveGlobalBan', { moderationRequestId, reason }) }
function rejectGlobalBan(moderationRequestId, reason) { return adminAction('rejectGlobalBan', { moderationRequestId, reason }) }
function resolveReport(payload) { return adminAction('resolveReport', payload || {}) }
function listReports(schoolId, options = {}) {
  const payload = {}
  if (schoolId) payload.schoolId = schoolId
  if (options.limit != null) payload.limit = options.limit
  if (options.skip != null) payload.skip = options.skip
  return adminAction('listReports', payload).then(r => r.reports || [])
}
function listAppeals(schoolId, options = {}) {
  const payload = {}
  if (schoolId) payload.schoolId = schoolId
  if (options.status === 'pending') payload.status = 'pending'
  if (options.keyword) payload.keyword = options.keyword
  if (options.limit != null) payload.limit = options.limit
  if (options.skip != null) payload.skip = options.skip
  return adminAction('listAppeals', payload).then(r => r.appeals || r.list || [])
}
function processAppeal(appealId, status, reason) { return adminAction('processAppeal', { appealId, status, reason }) }
function listLogsPage(limit = 20, skip = 0) {
  return adminAction('listLogs', { limit, skip }).then(r => ({
    logs: r.logs || r.list || [],
    total: Number(r.total) || 0,
    hasMore: typeof r.hasMore === 'boolean'
      ? r.hasMore
      : ((r.logs || r.list || []).length >= limit)
  }))
}
function listLogs(limit = 30) { return listLogsPage(limit, 0).then(r => r.logs) }
function getMyRestrictions(type) { return adminAction('getMyRestrictions', { type }).then(r => r.restrictions || r.list || []) }
function listMyAppeals() { return adminAction('listMyAppeals').then(r => r.appeals || r.list || []) }
function createAppeal(restrictionId, reason, evidence) { return adminAction('createAppeal', { restrictionId, reason, evidence }) }
function createPostAppeal(postId, reason, schoolId) { return adminAction('createAppeal', { postId, reason, schoolId, targetType: 'post' }) }
function createCommentAppeal(commentId, postId, reason, schoolId) { return adminAction('createAppeal', { commentId, postId, reason, schoolId, targetType: 'comment' }) }
function suggestHostPost(postId, schoolId, reason) { return adminAction('suggestHostPost', { postId, schoolId, reason }) }
function listHostSuggestions(schoolId, options = {}) { return adminAction('listHostSuggestions', { schoolId, ...options }) }
function resolveHostSuggestion(suggestionId, decision, reviewReason) { return adminAction('resolveHostSuggestion', { suggestionId, decision, reviewReason }) }
function listMyHostSuggestions(schoolId) { return adminAction('listMyHostSuggestions', schoolId ? { schoolId } : {}) }
function listPublicHosts(schoolIdOverride) { return adminAction('listPublicHosts', schoolIdOverride ? { schoolId: schoolIdOverride } : {}).then(r => r.hosts || []) }
function getSmallHostMonthlyProgress(schoolId) {
  return adminAction('getSmallHostMonthlyProgress', { schoolId })
}
function listSmallHostMonthlyResults(schoolId, month, skip = 0) {
  return adminAction('listSmallHostMonthlyResults', { schoolId, month, skip, limit: 20 })
}
function getBigHostMonthlyProgress(schoolId) {
  return adminAction('getBigHostMonthlyProgress', { schoolId })
}
function listBigHostMonthlyResults(schoolId, month, skip = 0) {
  return adminAction('listBigHostMonthlyResults', { schoolId, month, skip, limit: 20 })
}
function listHostPosts(schoolId, options = {}) {
  return adminAction('listHostPosts', { schoolId, ...options }).then(r => ({ posts: r.posts || [], hasMore: !!r.hasMore, nextSkip: r.nextSkip || 0 }))
}
function hideHostPost(postId, schoolId, reason) {
  return adminAction('hideHostPost', { postId, schoolId, reason })
}

async function moderatePostAndAuthor({ postId, schoolId, userId, identityId, reason, tier, durationDays }) {
  if (!postId) throw new Error('缺少帖子ID')
  const effectiveReason = reason || '违反校园社区公约'
  const hideRes = await hideHostPost(postId, schoolId, effectiveReason)

  if (tier === 'hide_only' || (!userId && !identityId)) {
    return { success: true, hideRes, restrictionRes: null }
  }

  let restrictionRes = null
  if (tier === 'hide_and_restrict') {
    const days = Number(durationDays) || 7
    restrictionRes = await adminAction('restrictUser', {
      userId,
      ...(identityId ? { identityId } : {}),
      ...(schoolId ? { schoolId } : {}),
      restrictionType: 'both',
      durationDays: days,
      reason: effectiveReason
    })
  } else if (tier === 'hide_and_freeze') {
    restrictionRes = await emergencyFreeze(userId, effectiveReason, postId, identityId)
  }

  return { success: true, hideRes, restrictionRes }
}

async function moderateCommentAndAuthor({ postId, commentId, schoolId, userId, identityId, reason, tier, durationDays }) {
  if (!commentId) throw new Error('缺少评论ID')
  const effectiveReason = reason || '违反校园社区公约'
  const deleteRes = await deleteComment({
    postId,
    commentId,
    reason: effectiveReason,
    schoolId
  })

  if (tier === 'hide_only' || (!userId && !identityId)) {
    return { success: true, deleteRes, restrictionRes: null }
  }

  let restrictionRes = null
  if (tier === 'hide_and_restrict') {
    const days = Number(durationDays) || 7
    restrictionRes = await adminAction('restrictUser', {
      userId,
      ...(identityId ? { identityId } : {}),
      ...(schoolId ? { schoolId } : {}),
      restrictionType: 'both',
      durationDays: days,
      reason: effectiveReason,
      postId
    })
  } else if (tier === 'hide_and_freeze') {
    restrictionRes = await emergencyFreeze(userId, effectiveReason, postId, identityId)
  }

  return { success: true, deleteRes, restrictionRes }
}
function restoreHostPost(postId, schoolId, reason) {
  return adminAction('restoreHostPost', { postId, schoolId, reason })
}
function getHostPinStatus(postId, schoolId) {
  return adminAction('getHostPinStatus', { postId, schoolId })
}
function pinHostPost(postId, schoolId, hours, replaceExisting = false) {
  return adminAction('pinHostPost', { postId, schoolId, hours, replaceExisting })
}
function cancelHostPin(postId, schoolId, force = true) {
  return adminAction('cancelHostPin', { postId, schoolId, force })
}
function listHostPinHistory(schoolId) {
  return adminAction('listHostPinHistory', { schoolId })
}

function listSpamSamples(schoolId) {
  return adminAction('listSpamSamples', schoolId ? { schoolId } : {}).then(r => r.samples || [])
}
function createSpamSample(content, category, reason, scope, sourcePostId) {
  return adminAction('createSpamSample', { content, category, reason, scope, sourcePostId })
}
function toggleSpamSampleStatus(sampleId, status, reason) {
  return adminAction('toggleSpamSampleStatus', { sampleId, status, reason })
}

function getMyModeratedPosts() {
  const app = typeof getApp === 'function' ? getApp() : null
  const userInfo = (app && app.userInfo) || {}
  const wenzhang = Array.isArray(userInfo.wenzhang) ? userInfo.wenzhang : []
  const messages = Array.isArray(userInfo.message) ? userInfo.message : []
  const moderated = []
  const seenPostIds = new Set()

  wenzhang.forEach(item => {
    if (!item) return
    const pid = item.id || item.postId
    if (!pid || seenPostIds.has(pid)) return
    if (item.weigui === true || item.moderationStatus === 'hidden' || item.status === 'hidden') {
      seenPostIds.add(pid)
      moderated.push({
        postId: pid,
        postType: item.type || item.postType || 'post',
        schoolId: item.schoolId || '',
        reason: item.moderationReason || item.reason || '违反校园规范被隐藏',
        time: item.time || null,
        nr: item.nr || '',
        tp: Array.isArray(item.tp) ? item.tp : []
      })
    }
  })

  messages.forEach(msg => {
    if (!msg || msg.type !== 'post_moderation') return
    const pid = msg.postId || msg.ssid
    if (!pid || seenPostIds.has(pid)) return
    if (msg.moderationAction === 'hidden') {
      seenPostIds.add(pid)
      moderated.push({
        postId: pid,
        postType: msg.postType || 'post',
        schoolId: msg.schoolId || '',
        reason: msg.moderationReason || msg.plnr || '违反校园规范被隐藏',
        time: msg.time || null,
        nr: msg.nr || msg.name || '',
        tp: []
      })
    }
  })

  return Promise.resolve(moderated)
}

function parseRoleInfo(context) {
  if (!context) return { hasRole: false, role: 'user', roleTitle: '', isHq: false, isBigHost: false, isSmallHost: false, schoolIds: [] }
  const v2 = context.v2 || {}
  const role = context.role || (v2.isHqAdmin ? 'hq_admin' : (v2.selectedRole ? v2.selectedRole.role : 'user'))
  const isHq = Boolean(v2.isHqAdmin)
  const isBigHost = role === 'big_host' || (Array.isArray(v2.schools) && v2.schools.some(s => s.role === 'big_host'))
  const isSmallHost = role === 'small_host' || (Array.isArray(v2.schools) && v2.schools.some(s => s.role === 'small_host'))
  const hasRole = isHq || isBigHost || isSmallHost
  let roleTitle = ''
  if (isHq) roleTitle = '平台管理员'
  else if (isBigHost) roleTitle = '校园大主持'
  else if (isSmallHost) roleTitle = '校园小主持'

  const schoolIds = Array.isArray(context.schoolIds) ? context.schoolIds : (Array.isArray(v2.schools) ? v2.schools.map(s => s.schoolId) : [])
  return { hasRole, role, roleTitle, isHq, isBigHost, isSmallHost, schoolIds }
}

function getOperationsDashboard(schoolId, month) {
  return adminAction('getOperationsDashboard', { schoolId, month })
}


function listSchoolsAdmin() {
  return adminAction('listSchoolsAdmin')
}

function createSchool(data) {
  return adminAction('createSchool', data)
}

function updateSchoolConfig(data) {
  return adminAction('updateSchoolConfig', data)
}

function setSchoolStatus(schoolId, status, reason) {
  return adminAction('setSchoolStatus', { schoolId, status, reason })
}

function listPublicAnnouncements(schoolIdOverride) {
  return adminAction('listPublicAnnouncements', schoolIdOverride ? { schoolId: schoolIdOverride } : {})
}

function listSchoolAnnouncementsAdmin(schoolId, skip = 0, limit = 20) {
  return adminAction('listSchoolAnnouncementsAdmin', { schoolId, skip, limit })
}

function createSchoolAnnouncement(data) {
  return adminAction('createSchoolAnnouncement', data)
}

function updateSchoolAnnouncement(data) {
  return adminAction('updateSchoolAnnouncement', data)
}

function setSchoolAnnouncementStatus(announcementId, status, reason) {
  return adminAction('setSchoolAnnouncementStatus', { announcementId, status, reason })
}

function submitHostApplication(schoolId, data = {}) {
  return adminAction('submitHostApplication', Object.assign({}, data, { schoolId }))
}

function getMyHostApplication(schoolId) {
  return adminAction('getMyHostApplication', schoolId ? { schoolId } : {})
}

function listHostApplicationsAdmin(params = {}) {
  return adminAction('listHostApplicationsAdmin', params)
}

function resolveHostApplication(applicationId, decision, reviewReason) {
  return adminAction('resolveHostApplication', { applicationId, decision, reviewReason })
}

function listCampusAuthTodos(params = {}) {
  return adminAction('listCampusAuthTodos', params)
}

function reviewCampusAuth(authId, decision, rejectReason) {
  return adminAction('reviewCampusAuth', { authId, decision, rejectReason })
}

module.exports = { adminAction, getContext, getAdminContext, getContextCached, getContextSync, clearContextCache, hasPermission, hasSchoolPermission, isMaskPostRecord, getAdminTodoSummary, deletePost, deleteComment, setUserRestriction, emergencyFreeze, listUserRestrictions, restoreRestriction, listHostGrants, listHostGrantsPage, appointHost, revokeHost, listGlobalBanRequests, approveGlobalBan, rejectGlobalBan, listAppeals, processAppeal, resolveReport, listReports, listLogs, listLogsPage, getMyRestrictions, listMyAppeals, createAppeal, createPostAppeal, createCommentAppeal, getMyModeratedPosts, suggestHostPost, listHostSuggestions, resolveHostSuggestion, listMyHostSuggestions, listPublicHosts, getSmallHostMonthlyProgress, listSmallHostMonthlyResults, getBigHostMonthlyProgress, listBigHostMonthlyResults, listHostPosts, hideHostPost, restoreHostPost, getHostPinStatus, pinHostPost, cancelHostPin, listHostPinHistory, listSpamSamples, createSpamSample, toggleSpamSampleStatus, getOperationsDashboard, parseRoleInfo, listSchoolsAdmin, createSchool, updateSchoolConfig, setSchoolStatus, listPublicAnnouncements, listSchoolAnnouncementsAdmin, createSchoolAnnouncement, updateSchoolAnnouncement, setSchoolAnnouncementStatus, submitHostApplication, getMyHostApplication, listHostApplicationsAdmin, resolveHostApplication, listCampusAuthTodos, reviewCampusAuth }
module.exports.getHqHome = getHqHome
module.exports.aiAutoPost = aiAutoPost
module.exports.moderatePostAndAuthor = moderatePostAndAuthor
module.exports.moderateCommentAndAuthor = moderateCommentAndAuthor

