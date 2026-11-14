const base = require('./base')
const shared = require('./shared')
const managers = require('./managers')
const { POST_COLLECTIONS, ROLE_PAGE_SIZE, ROLE_PERMISSIONS, _, db, homePin } = base
const { bumpForDocumentId, computeHostMetrics, fail, getMonthRange, ok, roleForSchool, schoolWhere, scopeError, text, v2Context, validV2Grant } = shared

async function dashboard(event, role, requestId) {
  const requestedSchoolId = text(event.schoolId, 64)
  if (role.role !== 'hq_admin' && !requestedSchoolId) {
    return fail('SCHOOL_SCOPE_DENIED', '请指定已授权学校', requestId)
  }
  const denied = requestedSchoolId ? scopeError(role, 'dashboard', requestedSchoolId) : ''
  if (denied) return fail(denied, '请指定已授权学校', requestId)
  const selectedRole = roleForSchool(role, requestedSchoolId) || role
  const scoped = Boolean(requestedSchoolId)
  const usersWhere = scoped ? schoolWhere(requestedSchoolId, {}) : {}
  const users = await db.collection('users').where(usersWhere).count()
  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)
  const todayWhere = { logintime: _.gte(startOfDay.getTime()) }
  const todayLoginUsers = await db.collection('users').where(scoped ? schoolWhere(requestedSchoolId, todayWhere) : todayWhere).count()
  let pendingPosts = 0
  let reports = 0
  for (const collectionName of POST_COLLECTIONS) {
    const pendingBase = { 'ss_xx.checked': _.in([false, 2]), status: _.nin(['hidden', 'deleted']), moderationStatus: _.nin(['hidden', 'deleted']) }
    const pendingWhere = scoped ? schoolWhere(requestedSchoolId, pendingBase) : pendingBase
    const reportWhere = scoped ? schoolWhere(requestedSchoolId, { 'ss_xx.jubao.1': _.gt(0) }) : { 'ss_xx.jubao.1': _.gt(0) }
    pendingPosts += (await db.collection(collectionName).where(pendingWhere).count()).total || 0
    reports += (await db.collection(collectionName).where(reportWhere).count()).total || 0
  }
  return ok({ role: selectedRole.role, schoolIds: role.role === 'hq_admin' ? ['*'] : (role.schoolIds || []), permissions: ROLE_PERMISSIONS[selectedRole.role], schoolId: requestedSchoolId || null, stats: { users: users.total || 0, todayLoginUsers: todayLoginUsers.total || 0, pendingPosts, reports }, todayLoginUsers: todayLoginUsers.total || 0 }, requestId)
}

async function getHqHome(event, actor, roleRecords, requestId) {
  if (!v2Context(roleRecords || [], actor.userId, '').isHqAdmin)
    return fail('PERMISSION_DENIED', '仅总部可查看学校概览', requestId)
  const skip = Number.isInteger(event.skip) ? event.skip : 0
  const limit = Number.isInteger(event.limit) ? event.limit : 6
  if (skip < 0 || limit < 1 || limit > 10) return fail('INVALID_ARGUMENT', '分页参数无效', requestId)
  const now = Date.now()
  const since = now - 7 * 86400000
  const safeCount = (collectionName, query) => {
    try {
      return db.collection(collectionName).where(query).count()
        .then(result => ({ total: result.total || 0, available: true }))
        .catch(() => ({ total: 0, available: false }))
    } catch (_) {
      return Promise.resolve({ total: 0, available: false })
    }
  }
  const schoolsRes = await db.collection('schools').where({ status: 'active' })
    .orderBy('_id', 'asc').skip(skip).limit(limit + 1).get()
  const rows = schoolsRes.data || []
  const schools = await Promise.all(rows.slice(0, limit).map(async school => {
    const schoolId = school.id || school.schoolId || school._id
    const roleRows = []
    for (let offset = 0; ; offset += ROLE_PAGE_SIZE) {
      const page = await db.collection('admin_roles').where({ schemaVersion: 2,
        subjectIdType: 'userId', schoolId, active: true,
        role: _.in(['big_host', 'small_host']) })
        .orderBy('_id', 'asc').skip(offset).limit(ROLE_PAGE_SIZE).get()
      const items = page.data || []
      roleRows.push(...items.filter(item => validV2Grant(item, item.userId, now)))
      if (items.length < ROLE_PAGE_SIZE) break
    }
    const pendingPostReportQuery = schoolWhere(schoolId, _.and([
      { 'ss_xx.jubao.1': _.gt(0) },
      _.or([{ 'ss_xx.reportStatus': _.exists(false) },
        { 'ss_xx.reportStatus': null }, { 'ss_xx.reportStatus': 'pending' }])
    ]))
    // 与 listHostPosts 的隐藏口径保持一致：累计举报达阈值但未写状态的老帖也算
    const hiddenQuery = schoolWhere(schoolId, _.or([
      { status: 'hidden' },
      { moderationStatus: 'hidden' },
      { 'ss_xx.jubao.1': _.gt(9) }
    ]))
    const [users, activeUsers, newPosts, pendingApplications, pendingCampusAuth, postReports,
      commentReports, suggestions, assessmentErrors, appealsCount, hiddenPostsRes] = await Promise.all([
      safeCount('users', { homeSchoolId: schoolId, registrationCompleted: true }),
      safeCount('users', { homeSchoolId: schoolId, registrationCompleted: true, logintime: _.gte(since) }),
      safeCount('ss', schoolWhere(schoolId, { createdAt: _.gte(since) })),
      safeCount('host_applications', { schoolId, status: 'pending', createdAt: _.gt(0) }),
      safeCount('campus_auth', { schoolId, status: 'pending' }),
      safeCount('ss', pendingPostReportQuery),
      safeCount('comment_reports', { schoolId, status: 'pending' }),
      safeCount('moderation_suggestions', { schoolId, status: 'pending' }),
      safeCount('host_assessments', { schoolId, status: 'verification_required' }),
      safeCount('appeals', { schoolId, status: 'pending' }),
      safeCount('ss', hiddenQuery)
    ])
    let pinSeatData = null
    try {
      if (typeof db.collection('admin_roles').doc === 'function') {
        const res = await db.collection('admin_roles').doc(`home_pin_school_${schoolId}`).get().catch(() => ({ data: null }))
        pinSeatData = (res && res.data) || null
      } else if (typeof db.collection('admin_roles').where === 'function') {
        const res = await db.collection('admin_roles').where({ _id: `home_pin_school_${schoolId}` }).limit(1).get().catch(() => ({ data: [] }))
        pinSeatData = (res && res.data && res.data[0]) || null
      }
    } catch (_) {}
    const isPinActive = !!(pinSeatData && homePin && typeof homePin.activePin === 'function' && homePin.activePin(pinSeatData, now))
    const bigHosts = roleRows.filter(item => item.role === 'big_host')
    const smallHosts = roleRows.filter(item => item.role === 'small_host')
    return { schoolId, name: school.name || school.schoolName || schoolId,
      registeredUsers: users.total || 0, activeUsers7d: activeUsers.total || 0,
      newPosts7d: newPosts.total || 0, bigHostOnDuty: bigHosts.length === 1,
      bigHostConflict: bigHosts.length > 1,
      smallHostCount: smallHosts.length, pendingApplications: pendingApplications.total || 0,
      pendingCampusAuth: pendingCampusAuth.total || 0,
      pendingReports: (postReports.total || 0) + (commentReports.total || 0),
      pendingSuggestions: suggestions.total || 0,
      pendingAppeals: appealsCount.total || 0,
      hiddenPostsCount: hiddenPostsRes.total || 0,
      currentPinSummary: isPinActive ? {
        active: true,
        postId: pinSeatData.postId,
        expiresAt: pinSeatData.expiresAt,
        pinnedByName: pinSeatData.pinnedByName || '校园主持人',
        pinnedByUserId: pinSeatData.pinnedByUserId || '',
        hours: pinSeatData.hours || 24
      } : { active: false },
      challengeOpen: bigHosts.some(item => item.challengeOpen === true),
      assessmentErrors: assessmentErrors.total || 0,
      partialData: [users, activeUsers, newPosts, pendingApplications, pendingCampusAuth, postReports,
        commentReports, suggestions, assessmentErrors, appealsCount, hiddenPostsRes].some(item => !item.available) }
  }))
  return ok({ schools, hasMore: rows.length > limit, nextSkip: skip + schools.length }, requestId)
}

async function getAdminTodoSummary(event, actor, roleRecords, requestId) {
  const context = v2Context(roleRecords || [], actor.userId, '')
  if (!context.isHqAdmin) return fail('PERMISSION_DENIED', '仅总部可查看全平台待办', requestId)
  const safeCount = (collectionName, query) => {
    try {
      return db.collection(collectionName).where(query).count().catch(() => ({ total: 0 }))
    } catch (_) {
      return Promise.resolve({ total: 0 })
    }
  }
  let pendingPostReportsQuery = { 'ss_xx.jubao.1': _.gt(0) }
  if (typeof _.or === 'function') {
    pendingPostReportsQuery = _.and([
      { 'ss_xx.jubao.1': _.gt(0) },
      _.or([
        { 'ss_xx.reportStatus': typeof _.exists === 'function' ? _.exists(false) : null },
        { 'ss_xx.reportStatus': null },
        { 'ss_xx.reportStatus': 'pending' }
      ])
    ])
  }
  const [bans, postReports, commentReports, appeals, applications, campusAuth] = await Promise.all([
    safeCount('moderation_requests', { type: 'global_ban', status: 'pending' }),
    safeCount('ss', pendingPostReportsQuery),
    safeCount('comment_reports', { status: 'pending' }),
    safeCount('appeals', { status: 'pending' }),
    safeCount('host_applications', { status: 'pending' }),
    safeCount('campus_auth', { status: 'pending' })
  ])
  return ok({
    bans: bans.total || 0,
    reports: (postReports.total || 0) + (commentReports.total || 0),
    appeals: appeals.total || 0,
    applications: applications.total || 0,
    campusAuth: campusAuth.total || 0
  }, requestId)
}

async function trackGrowthEvent(event, actor, requestId) {
  const schoolId = text(event.schoolId, 64) || (actor && actor.schoolId) || ''
  const source = text(event.source, 64) || 'direct'
  const sourcePostId = text(event.sourcePostId || event.postId, 128) || ''
  const inviterUserId = text(event.inviterUserId || event.operatorId, 128) || ''
  const campaignId = text(event.campaignId, 128) || ''
  const growthAction = text(event.growthAction || event.action, 32) || 'open'
  const userId = (actor && actor.userId) || text(event.userId, 128) || ''
  const now = Date.now()

  const docData = {
    userId,
    schoolId,
    source,
    sourcePostId,
    inviterUserId,
    campaignId,
    growthAction,
    createdAt: now
  }

  try {
    await db.collection('growth_events').add({ data: docData })
  } catch (err) {
    // 容错降级
  }

  return ok({ tracked: true, source, schoolId }, requestId)
}

async function getOperationsDashboard(event, actor, roleRecords, requestId) {
  const requestedSchoolId = text(event.schoolId, 64)
  const context = v2Context(roleRecords || [], actor.userId, requestedSchoolId)
  const isHqAdmin = context.isHqAdmin
  const userRoles = context.schools
  const isBigHostForSchool = context.schools.some(r => r.role === 'big_host' && r.schoolId === requestedSchoolId)
  const isSmallHostForSchool = context.schools.some(r => r.role === 'small_host' && r.schoolId === requestedSchoolId)

  if (requestedSchoolId && !isHqAdmin && !isBigHostForSchool && !isSmallHostForSchool) {
    return fail('PERMISSION_DENIED', '无权访问该校运营数据看板', requestId)
  }
  if (!requestedSchoolId && !isHqAdmin) {
    const firstRole = userRoles.find(r => r.role === 'big_host' || r.role === 'small_host')
    if (!firstRole) {
      return fail('PERMISSION_DENIED', '无权访问运营数据看板', requestId)
    }
  }

  const activeSchoolId = requestedSchoolId || (userRoles[0] && userRoles[0].schoolId) || 'A'
  const isBigHost = isBigHostForSchool || userRoles.some(r => r.role === 'big_host' && (r.schoolId === activeSchoolId || r.schoolId === '*'))
  const isSmallHost = !isHqAdmin && !isBigHost && userRoles.some(r => r.role === 'small_host' && r.schoolId === activeSchoolId)

  const { start, end, monthKey } = getMonthRange(event.month)
  const now = Date.now()
  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)
  const todayStart = startOfDay.getTime()
  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000

  // 1. 小主持视角
  if (isSmallHost && !isBigHost && !isHqAdmin) {
    const metrics = await computeHostMetrics(actor.userId, activeSchoolId, start, end)
    return ok({
      view: 'small_host',
      role: 'small_host',
      schoolId: activeSchoolId,
      month: monthKey,
      myGrowth: {
        totalReferrals: metrics.referrals,
        activeReferrals: metrics.activeReferrals || 0,
        conversionRate: metrics.referrals > 0 ? Math.round(((metrics.activeReferrals || 0) / metrics.referrals) * 100) : 0
      },
      myContributions: {
        posts: metrics.posts,
        suggestions: metrics.suggestions,
        adoptedSuggestions: metrics.adoptedSuggestions
      }
    }, requestId)
  }

  // 2. 本校详细统计 (大主持视角与超管单校下钻)
  const totalUsersRes = await db.collection('users').where(schoolWhere(activeSchoolId, {})).count().catch(() => ({ total: 0 }))
  const todayUsersRes = await db.collection('users').where(schoolWhere(activeSchoolId, { logintime: _.gte(todayStart) })).count().catch(() => ({ total: 0 }))
  const recent7UsersRes = await db.collection('users').where(schoolWhere(activeSchoolId, { createdAt: _.gte(sevenDaysAgo) })).count().catch(() => ({ total: 0 }))

  const totalPostsRes = await db.collection('ss').where(schoolWhere(activeSchoolId, { status: 'active' })).count().catch(() => ({ total: 0 }))
  const totalOrdersRes = await db.collection('ss').where(schoolWhere(activeSchoolId, { postType: 'order', status: 'active' })).count().catch(() => ({ total: 0 }))
  const todayPostsRes = await db.collection('ss').where(schoolWhere(activeSchoolId, { time: _.gte(todayStart) })).count().catch(() => ({ total: 0 }))
  const hiddenPostsRes = await db.collection('ss').where(schoolWhere(activeSchoolId, { moderationStatus: 'hidden' })).count().catch(() => ({ total: 0 }))

  const reportsRes = await db.collection('ss').where(schoolWhere(activeSchoolId, { 'ss_xx.jubao.1': _.gt(0) })).count().catch(() => ({ total: 0 }))
  const aiRisksRes = await db.collection('moderation_suggestions').where(schoolWhere(activeSchoolId, { createdAt: _.gte(start) })).count().catch(() => ({ total: 0 }))

  // 与治理页待办口径保持一致：未处理帖子举报 + 未处理评论举报 + 待复议申诉
  const safeCount = (collectionName, query) => {
    try {
      return db.collection(collectionName).where(query).count().catch(() => ({ total: 0 }))
    } catch (_) {
      return Promise.resolve({ total: 0 })
    }
  }
  let pendingPostReportsPromise = Promise.resolve(reportsRes)
  if (typeof _.or === 'function' && typeof _.and === 'function') {
    const reportStatusPending = typeof _.exists === 'function'
      ? _.or([{ 'ss_xx.reportStatus': _.exists(false) },
        { 'ss_xx.reportStatus': null }, { 'ss_xx.reportStatus': 'pending' }])
      : _.or([{ 'ss_xx.reportStatus': _.in([null, 'pending']) },
        { 'ss_xx.reportStatus': 'pending' }])
    pendingPostReportsPromise = safeCount('ss', schoolWhere(activeSchoolId, _.and([
      { 'ss_xx.jubao.1': _.gt(0) },
      reportStatusPending
    ])))
  }
  const [pendingPostReportsRes, pendingCommentReportsRes, pendingAppealsRes,
    pendingApplicationsRes, pendingCampusAuthRes, pendingSuggestionsRes,
    assessmentErrorsRes] = await Promise.all([
    pendingPostReportsPromise,
    safeCount('comment_reports', { schoolId: activeSchoolId, status: 'pending' }),
    safeCount('appeals', { schoolId: activeSchoolId, status: 'pending' }),
    safeCount('host_applications', { schoolId: activeSchoolId, status: 'pending' }),
    safeCount('campus_auth', { schoolId: activeSchoolId, status: 'pending' }),
    safeCount('moderation_suggestions', { schoolId: activeSchoolId, status: 'pending' }),
    safeCount('host_assessments', { schoolId: activeSchoolId, status: 'verification_required' })
  ])

  const totalRefRes = await db.collection('host_referral_events').where({ schoolId: activeSchoolId }).count().catch(() => ({ total: 0 }))
  const activeRefRes = await db.collection('host_referral_events').where({ schoolId: activeSchoolId, hasActiveBehavior: true }).count().catch(() => ({ total: 0 }))
  const totalRefs = totalRefRes.total || 0
  const activeRefs = activeRefRes.total || 0
  const conversionRate = totalRefs > 0 ? Math.round((activeRefs / totalRefs) * 100) : 0

  const growthEventsRes = await db.collection('growth_events').where({ schoolId: activeSchoolId }).limit(100).get().catch(() => ({ data: [] }))
  const sourcesMap = { host_invite: totalRefs, post_share: 0, school_share: 0, direct: 0 }
  for (const ev of (growthEventsRes.data || [])) {
    const s = ev.source || 'direct'
    if (s !== 'host_invite') {
      sourcesMap[s] = (sourcesMap[s] || 0) + 1
    }
  }
  const totalSources = Object.values(sourcesMap).reduce((a, b) => a + b, 0) || 1
  const growthSources = Object.entries(sourcesMap).map(([key, count]) => ({
    source: key,
    label: key === 'host_invite' ? '主持人邀请' : (key === 'post_share' ? '帖子分享' : (key === 'school_share' ? '主页分享' : '直接访问')),
    count,
    percentage: Math.round((count / totalSources) * 100)
  }))

  const smallHostsRes = await db.collection('admin_roles').where({
    schemaVersion: 2,
    schoolId: activeSchoolId,
    role: 'small_host',
    active: true
  }).limit(50).get().catch(() => ({ data: [] }))
  const hostRankings = []
  for (const grant of (smallHostsRes.data || [])) {
    const m = await computeHostMetrics(grant.userId, activeSchoolId, start, end)
    const uRes = await db.collection('users').where({ userId: grant.userId }).limit(1).get().catch(() => ({ data: [] }))
    const u = uRes.data && uRes.data[0]
    hostRankings.push({
      userId: grant.userId,
      username: (u && u.userinfo && u.userinfo.username) || '小主持人',
      userphoto: (u && u.userinfo && u.userinfo.userphoto) || '',
      referrals: m.referrals,
      activeReferrals: m.activeReferrals || 0,
      posts: m.posts,
      suggestions: m.suggestions
    })
  }
  hostRankings.sort((a, b) => (b.activeReferrals || b.referrals) - (a.activeReferrals || a.referrals))

  // 计算当前大主持（或超管）个人的转发帖子带新与贡献
  const myHostMetrics = await computeHostMetrics(actor.userId, activeSchoolId, start, end)

  const schoolDetail = {
    schoolId: activeSchoolId,
    month: monthKey,
    myGrowth: {
      totalReferrals: myHostMetrics.referrals,
      activeReferrals: myHostMetrics.activeReferrals || 0,
      posts: myHostMetrics.posts,
      suggestions: myHostMetrics.suggestions
    },
    userStats: {
      totalUsers: totalUsersRes.total || 0,
      todayActiveUsers: todayUsersRes.total || 0,
      recent7DaysNewUsers: recent7UsersRes.total || 0
    },
    contentStats: {
      totalPosts: totalPostsRes.total || 0,
      totalOrders: totalOrdersRes.total || 0,
      todayNewPosts: todayPostsRes.total || 0,
      hiddenPostsCount: hiddenPostsRes.total || 0
    },
    governanceStats: {
      totalReports: reportsRes.total || 0,
      pendingReports: (pendingPostReportsRes.total || 0) + (pendingCommentReportsRes.total || 0),
      pendingAppeals: pendingAppealsRes.total || 0,
      pendingSuggestions: pendingSuggestionsRes.total || 0,
      aiRiskDetected: aiRisksRes.total || 0,
      hiddenCount: hiddenPostsRes.total || 0
    },
    operationStats: {
      pendingApplications: pendingApplicationsRes.total || 0,
      pendingCampusAuth: pendingCampusAuthRes.total || 0,
      assessmentErrors: assessmentErrorsRes.total || 0
    },
    growthStats: {
      totalReferrals: totalRefs,
      activeReferrals: activeRefs,
      conversionRate
    },
    growthSources,
    hostRankings
  }

  // 3. 超管视角
  if (isHqAdmin) {
    const schoolsRes = await db.collection('schools').where({}).limit(50).get().catch(() => ({ data: [] }))
    const allSchools = schoolsRes.data && schoolsRes.data.length > 0 ? schoolsRes.data : [{ _id: 'A', status: 'active' }, { _id: 'B', status: 'active' }]
    const multiSchoolList = []
    let hqTotalUsers = 0
    let hqTodayActives = 0
    let hqTotalPosts = 0

    for (const sc of allSchools) {
      const sId = sc._id || sc.schoolId
      const sUsers = (await db.collection('users').where(schoolWhere(sId, {})).count().catch(() => ({ total: 0 }))).total || 0
      const sToday = (await db.collection('users').where(schoolWhere(sId, { logintime: _.gte(todayStart) })).count().catch(() => ({ total: 0 }))).total || 0
      const sPosts = (await db.collection('ss').where(schoolWhere(sId, { status: 'active' })).count().catch(() => ({ total: 0 }))).total || 0
      const sHosts = (await db.collection('admin_roles').where({ schoolId: sId, active: true }).count().catch(() => ({ total: 0 }))).total || 0
      const sRefs = (await db.collection('host_referral_events').where({ schoolId: sId }).count().catch(() => ({ total: 0 }))).total || 0

      hqTotalUsers += sUsers
      hqTodayActives += sToday
      hqTotalPosts += sPosts

      multiSchoolList.push({
        schoolId: sId,
        status: sc.status || 'active',
        userCount: sUsers,
        todayActiveCount: sToday,
        postCount: sPosts,
        hostCount: sHosts,
        referralTotal: sRefs
      })
    }

    return ok({
      view: 'hq_admin',
      role: 'hq_admin',
      month: monthKey,
      selectedSchool: schoolDetail,
      overview: {
        totalUsers: hqTotalUsers,
        todayActiveUsers: hqTodayActives,
        totalPosts: hqTotalPosts,
        totalSchools: allSchools.length
      },
      schoolComparison: multiSchoolList
    }, requestId)
  }

  return ok(Object.assign({ view: 'big_host', role: 'big_host' }, schoolDetail), requestId)
}

module.exports = { dashboard, getHqHome, getAdminTodoSummary, trackGrowthEvent, getOperationsDashboard }
