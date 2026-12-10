const base = require('./base')
const shared = require('./shared')
const managers = require('./managers')
const host = require('./host')
const moderation = require('./moderation')
const user = require('./user')
const ops = require('./ops')
const permissions = require('./permissions')
const { canRoleAction } = require('./capabilities')

const {
  db, _, crypto, cloud, DEFAULT_SCHOOL_ID, V2_ROLES, DISABLED_ELECTION_ACTIONS,
  V2_CONTEXT_PERMISSION, V2_CONTENT_ACTIONS, HOST_PIN_ACTIONS, ROLE_PAGE_SIZE,
  ROLE_PERMISSIONS, POST_COLLECTIONS, smallHostMonthly, schoolContribution,
  homePin, bumpForDocumentId, commentCount
} = base
const {
  text, requestIdOf, validObject, fail, ok, isCollectionNotExistError, ensureCollection,
  schoolIdOf, postSchoolId, targetAuthorId, schoolWhere, safe, safeUser, publicRestriction,
  activeGlobalRestriction, permission, roleForSchool, readActor, readActiveRoleRecords,
  validV2Grant, v2Context, v2Permission, ordinaryHostPost, hostPostView, syncAuthorModerationState,
  notifyUserAppealResult, notifyUserCommentAppealResult, notifyCommentAuthorModerated,
  readAllowedSchools, readRole, actionSchool, scopeError, getPost, getUser, postSnapshot,
  alreadyDone, logData, appendLog, duration, requiredReason, safeAnnouncement,
  generateFingerprint, getMonthRange, computeHostMetrics, expiryState
} = shared
const {
  schoolForPin, missingPinDocument, canCancelHostPin, hostPinAction, hostContentAction,
  hostGrantSummary, listHostGrants, hostSeatId, bigHostSchoolSeatId, activeBigHosts,
  activeHostGrants, applyHostGrantInTx, changeHostGrant, handleHostMonthlyAction,
  sendHostApplicationNotification, sendDirectHostGrantNotification, submitHostApplication,
  getMyHostApplication, listHostApplicationsAdmin, resolveHostApplication, listPublicHosts
} = host
const {
  listPendingPosts, handleHideCommentV2, handleRestoreCommentV2, handleDeleteComment,
  handleAnnouncementAction, listPublicAnnouncements, handleSpamSampleAction
} = moderation
const {
  readAppealPost, appealPostDecision, appealDecisionUnchanged, appealFailure,
  readAppealedRestriction, createAppeal, getMyRestrictions, listMyAppeals,
  handleAppealsAction, checkRestriction, listUsers
} = user
const { dashboard, getHqHome, getAdminTodoSummary, trackGrowthEvent, getOperationsDashboard } = ops
const { getHostApplicationManager, getCampusAuthGovernance, getCommentGovernance } = managers

managers.configure({ activeHostGrants, applyHostGrantInTx })

async function main(event = {}, context) {
  const action = text(event.action, 64)
  const openid = cloud.getWXContext().OPENID
  const requestId = requestIdOf(event, openid || 'anonymous', action)
  // 竞选未验收：服务端统一拒绝，不能通过旧总部或新版角色路径修改真实授权。
  if (DISABLED_ELECTION_ACTIONS.includes(action))
    return fail('FEATURE_NOT_AVAILABLE', '主持人竞选暂未开放', requestId)
  if (action === 'listPublicHosts') return listPublicHosts(event, requestId)
  if (action === 'getSchoolContribution') {
    const schoolId = actionSchool(event)
    if (!schoolId || !(await readAllowedSchools()).has(schoolId))
      return fail('INVALID_SCHOOL', '学校不存在或状态不可用', requestId)
    return ok(await schoolContribution(db, schoolId), requestId)
  }
  if (action === 'listPublicAnnouncements') return listPublicAnnouncements(event, requestId)
  if (action === 'trackGrowthEvent') {
    const actor = openid ? await readActor(openid).catch(() => null) : null
    return trackGrowthEvent(event, actor, requestId)
  }
  if (!openid) return fail('UNAUTHENTICATED', '未登录', requestId)
  const actor = await readActor(openid)
  if (!actor) return fail('USER_NOT_FOUND', '用户不存在', requestId)
  if (!actor.userId) return fail('USER_ID_MISSING', '当前用户缺少永久 ID', requestId)
  const USER_SELF_ACTIONS = [
    'checkRestriction', 'getMyRestrictions', 'listMyAppeals', 'createAppeal',
    'trackGrowthEvent', 'listPublicHosts',
    'listPublicAnnouncements', 'submitHostApplication', 'getMyHostApplication',
    'getContext', 'getHqHome', 'listUserRestrictions', 'restoreRestriction', 'restrictUser',
    'listAppeals', 'processAppeal', 'dashboard', 'listUsers', 'getUser'
  ]

  let roleRecords = null
  const needRoleCheck = permissions.needsRoleCheck(action)

  if (needRoleCheck) {
    roleRecords = await readActiveRoleRecords(actor.userId)
  }

  if (!USER_SELF_ACTIONS.includes(action)) {
    if (await activeGlobalRestriction(actor.userId)) {
      return fail('ACCOUNT_RESTRICTED', '管理员账号已被限制，无法执行管理操作', requestId)
    }
  }
  const role = await readRole(actor, roleRecords)
  if (action === 'submitHostApplication') return submitHostApplication(event, actor, requestId)
  if (action === 'getMyHostApplication') return getMyHostApplication(event, actor, requestId)
  if (action === 'listHostApplicationsAdmin') return listHostApplicationsAdmin(event, actor, roleRecords, requestId)
  if (action === 'resolveHostApplication') return resolveHostApplication(event, actor, roleRecords, requestId)
  if (action === 'listCampusAuthTodos') return getCampusAuthGovernance().listCampusAuthTodos(event, actor, roleRecords, requestId)
  if (action === 'reviewCampusAuth') return getCampusAuthGovernance().reviewCampusAuth(event, actor, roleRecords, requestId)
  if (action === 'getHqHome') return getHqHome(event, actor, roleRecords, requestId)
  if (action === 'getAdminTodoSummary') return getAdminTodoSummary(event, actor, roleRecords, requestId)
  if (action === 'getOperationsDashboard') {
    return getOperationsDashboard(event, actor, roleRecords, requestId)
  }
  if (action === 'listHostGrants') return listHostGrants(event, actor, roleRecords, requestId)
  if (action === 'appointHost' || action === 'revokeHost') return changeHostGrant(event, actor, roleRecords, requestId, action)
  if (action === 'listSpamSamples' || action === 'createSpamSample' || action === 'toggleSpamSampleStatus') {
    return handleSpamSampleAction(event, actor, role, roleRecords, requestId, action)
  }
  if (action === 'hideComment') return handleHideCommentV2(event, actor, role, roleRecords, requestId)
  if (action === 'deleteComment') return handleDeleteComment(event, actor, role, roleRecords, requestId)
  if (action === 'restoreComment') return handleRestoreCommentV2(event, actor, role, roleRecords, requestId)
  if (['listSchoolAnnouncementsAdmin', 'createSchoolAnnouncement', 'updateSchoolAnnouncement', 'setSchoolAnnouncementStatus'].includes(action)) {
    return handleAnnouncementAction(event, actor, role, roleRecords, requestId, action)
  }
  if (HOST_PIN_ACTIONS.includes(action)) return hostPinAction(event, actor, roleRecords, requestId, action)
  if (V2_CONTENT_ACTIONS.includes(action)) return hostContentAction(event, actor, roleRecords, requestId, action)
  if (action === 'checkRestriction') return checkRestriction(event, actor, role, requestId)
  if (action === 'getMyRestrictions') return getMyRestrictions(actor, requestId)
  if (action === 'listMyAppeals') return listMyAppeals(actor, requestId)
  // 申诉是普通用户能力，必须在管理角色校验之前处理。
  if (action === 'createAppeal') return createAppeal(event, actor, role, requestId)
  if (action === 'listAppeals' || action === 'processAppeal') return handleAppealsAction(event, actor, role, roleRecords, requestId, action)
  if (['getSmallHostMonthlyProgress', 'listSmallHostMonthlyResults',
    'getBigHostMonthlyProgress', 'listBigHostMonthlyResults'].includes(action)) {
    return handleHostMonthlyAction(event, actor, roleRecords, requestId, action)
  }
  if (action === 'getContext') {
    const requestedSchoolId = actionSchool(event)
    const allowedSchools = roleRecords.some(item => item && item.schemaVersion === 2 && item.role !== 'hq_admin')
      ? await readAllowedSchools() : new Set()
    const v2 = v2Context(roleRecords.filter(item => item && item.schemaVersion === 2 &&
      (item.role === 'hq_admin' || allowedSchools.has(item.schoolId))), actor.userId, requestedSchoolId)
    if (!v2.isHqAdmin && !v2.schools.length) {
      const debugPayload = {
        userId: actor.userId,
        recordCount: roleRecords.length,
        records: roleRecords.map(item => ({
          id: item && item._id,
          userId: item && item.userId,
          userIdType: typeof (item && item.userId),
          role: item && item.role,
          schoolId: item && item.schoolId,
          active: item && item.active,
          schemaVersion: item && item.schemaVersion,
          schemaVersionType: typeof (item && item.schemaVersion),
          subjectIdType: item && item.subjectIdType,
          revokedAt: item && item.revokedAt,
          startsAt: item && item.startsAt,
          expiresAt: item && item.expiresAt,
          schoolIds: item && item.schoolIds
        }))
      }
      console.warn('[getContext] 无管理权限', JSON.stringify(debugPayload))
      // 同一用户只回传自己的授权记录摘要，便于在小程序端直接定位脏字段
      return Object.assign(fail('PERMISSION_DENIED', '无管理权限', requestId), { debug: debugPayload })
    }
    if (!v2.isHqAdmin && requestedSchoolId && !v2Permission(v2, V2_CONTEXT_PERMISSION, requestedSchoolId))
      return fail('SCHOOL_SCOPE_DENIED', '无该校管理权限', requestId)
    const selected = v2.schools.find(item => item.schoolId === requestedSchoolId) ||
      (!requestedSchoolId && v2.schools.find(item => item.role === 'big_host')) ||
      v2.schools[0]
    const topPermissions = v2.isHqAdmin
      ? ROLE_PERMISSIONS.hq_admin
      : ((selected && selected.role && ROLE_PERMISSIONS[selected.role]) || [])
    return ok({ role: v2.isHqAdmin ? 'hq_admin' : selected.role,
      schoolIds: v2.isHqAdmin ? ['*'] : v2.schools.map(item => item.schoolId),
      permissions: topPermissions, v2 }, requestId)
  }
  if (!role || role.active === false) return fail('PERMISSION_DENIED', '无管理权限', requestId)
  if (!canRoleAction(role, action)) {
    return fail('PERMISSION_DENIED', '无管理权限', requestId)
  }

  if (action === 'dashboard') return dashboard(event, role, requestId)
  if (action === 'listUsers') return listUsers(event, role, requestId)
  if (action === 'getUser') {
    const user = await getUser(event.userId)
    if (!user) return fail('USER_NOT_FOUND', '用户不存在', requestId)
    const denied = scopeError(role, 'getUser', schoolIdOf(user.schoolId))
    return denied ? fail(denied, '无权访问该用户', requestId) : ok({ user: safeUser(user) }, requestId)
  }
  if (action === 'listPendingPosts') return listPendingPosts(event, role, requestId)

  const postActions = ['reviewPost', 'hidePost', 'softDeletePost', 'restorePost']
  if (postActions.includes(action)) {
    if (!text(event.postId || event.id, 128)) return fail('INVALID_ARGUMENT', '缺少帖子 ID', requestId)
    const found = await getPost(event.postId || event.id)
    if (!found) return fail('POST_NOT_FOUND', '帖子不存在', requestId)
    const schoolId = postSchoolId(found.post)
    const denied = scopeError(role, action, schoolId)
    if (denied) return fail(denied, '无权处理该学校帖子', requestId)
    const duplicate = await alreadyDone(requestId, actor.userId)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    const before = postSnapshot(found.post)
    const now = Date.now()
    const update = { updatedAt: now }
    if (action === 'reviewPost') {
      const status = event.status === 1 || event.status === 'approved' ? 'approved' : (event.status === 2 || event.status === 'rejected' ? 'rejected' : '')
      if (!status) return fail('INVALID_ARGUMENT', '审核状态无效', requestId)
      if (status === 'rejected' && !text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写拒绝理由', requestId)
      update.moderationStatus = status
      update['ss_xx.checked'] = status === 'approved' ? 1 : 2
    } else if (action === 'hidePost') {
      if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写隐藏理由', requestId)
      update.moderationStatus = 'hidden'
      update.status = 'hidden'
      update['ss_xx.reportStatus'] = 'resolved'
      update['ss_xx.reportResolvedAt'] = now
    } else if (action === 'softDeletePost') {
      if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写删除理由', requestId)
      update.moderationStatus = 'deleted'
      update.status = 'deleted'
      update.deletedAt = now
      update['ss_xx.reportStatus'] = 'resolved'
      update['ss_xx.reportResolvedAt'] = now
      update.deletedReason = text(event.reason, 500)
    } else {
      update.moderationStatus = 'active'
      update.status = 'active'
      update.restoredAt = now
      update['ss_xx.isModeratedHidden'] = false
      update['ss_xx.moderationNotice'] = ''
    }
    const after = Object.assign({}, before, { moderationStatus: update.moderationStatus, status: update.status, checked: update['ss_xx.checked'], updatedAt: now })
    const result = { postId: found.post._id, schoolId, moderationStatus: update.moderationStatus }
    await db.runTransaction(async transaction => {
      await transaction.collection(found.collectionName).doc(found.post._id).update({ data: update })
      await appendLog(transaction, logData(actor, role, action, requestId, { postId: found.post._id }, before, after, schoolId, result))
    })
    if (action === 'restorePost') {
      try {
        const pendingAppealsRes = await db.collection('appeals').where({ postId: found.post._id, status: 'pending' }).limit(10).get()
        const pendingAppeals = (pendingAppealsRes && pendingAppealsRes.data) || []
        for (const ap of pendingAppeals) {
          await db.collection('appeals').doc(ap._id).update({
            data: {
              status: 'approved',
              processedBy: actor.userId,
              processedByRole: role.role || 'hq_admin',
              processedAt: now,
              processReason: text(event.reason, 1000) || '总部管理员已恢复该内容'
            }
          }).catch(() => {})
        }
      } catch (_) {}
      await syncAuthorModerationState(db, _, {
        postId: found.post._id,
        authorId: targetAuthorId(found.post),
        action,
        reason: text(event.reason, 1000) || '帖子已恢复正常展示',
        schoolId,
        now,
        content: (found.post.ss_xx && found.post.ss_xx.nr) || found.post.title || ''
      }).catch(() => {})
    }
    return ok(result, requestId)
  }

  if (action === 'listReports' || action === 'resolveReport') {
    let schoolId = actionSchool(event)
    if (action === 'listReports') {
      const isHqReportReader = role.role === 'hq_admin'
      if (!schoolId && !isHqReportReader) return fail('SCHOOL_MISSING', '请指定学校', requestId)
      if (schoolId) {
        const denied = scopeError(role, action, schoolId)
        if (denied) return fail(denied, '无权处理该学校举报', requestId)
      }
      const reports = []
      const reportBase = _.and([
        { 'ss_xx.jubao.1': _.gt(0) },
        _.or([{ 'ss_xx.reportStatus': _.exists(false) },
          { 'ss_xx.reportStatus': null }, { 'ss_xx.reportStatus': 'pending' }]),
      ])
      for (const collectionName of POST_COLLECTIONS) {
        const pending = schoolId ? schoolWhere(schoolId, reportBase) : reportBase
        const items = await db.collection(collectionName).where(pending).limit(100).get()
        ;(items.data || []).forEach(post => {
          // 已下架/删除的帖子转入内容治理，不再显示为「普通举报」
          if (['hidden', 'deleted'].includes(post.status) || ['hidden', 'deleted'].includes(post.moderationStatus)) return
          const detail = (post && post.ss_xx) || {}
          const reportCount = Number(detail.jubao && detail.jubao[1]) || 0
          const reason = detail.lastReportReason || detail.reportReason || detail.jubaoReason ||
            post.reportReason || post.moderationReasonPublic ||
            (reportCount >= 10 ? `累计被 ${reportCount} 位同学举报（达到自动隐藏阈值）` : `被同学举报（累计 ${reportCount} 次），请核实内容`)
          const postText = detail.nr || post.nr || post.title || detail.title || post.content || detail.content || (detail.orderdetail && (detail.orderdetail.desc || detail.orderdetail.title)) || detail.wbnr || ''
          const postImages = Array.isArray(detail.tp) ? detail.tp.slice(0, 3) : (Array.isArray(post.tp) ? post.tp.slice(0, 3) : (Array.isArray(detail.images) ? detail.images.slice(0, 3) : []))
          reports.push({
            _id: `rep_${post._id}`,
            postId: post._id,
            targetId: post._id,
            targetType: 'post',
            collectionName,
            schoolId: postSchoolId(post),
            reportCount,
            reportStatus: 'pending',
            status: 'pending',
            postText,
            targetContent: postText,
            postImages,
            authorName: detail.username || detail.name || '校园同学',
            authorAvatar: detail.userphoto || detail.avatarUrl || '',
            postTime: post.time || detail.time || '',
            time: detail.lastReportTime || post.time || '',
            createdAt: detail.lastReportTime || post.time || '',
            reason,
            postSummary: {
              nr: postText,
              tp: postImages,
              username: detail.username || detail.name || '校园同学'
            }
          })
        })
      }
      try {
        const commentQuery = schoolId ? { schoolId, status: 'pending' } : { status: 'pending' }
        const cReportsRes = await db.collection('comment_reports').where(commentQuery).limit(100).get()
        const commentReports = cReportsRes.data || []
        const commentIds = commentReports.map(cr => cr.commentId).filter(Boolean)
        const postIds = commentReports.map(cr => cr.postId).filter(Boolean)
        const commentsMap = {}
        const postsMap = {}
        if (commentIds.length) {
          try {
            const commRes = await db.collection('post_comments').where({ _id: _.in(commentIds) }).limit(100).get()
            ;(commRes.data || []).forEach(cm => {
              commentsMap[cm._id] = cm
            })
          } catch (_) {}
        }
        if (postIds.length) {
          try {
            const pRes = await db.collection('ss').where({ _id: _.in(postIds) }).limit(100).get()
            ;(pRes.data || []).forEach(p => {
              postsMap[p._id] = p
            })
          } catch (_) {}
        }
        commentReports.forEach(cr => {
          const relatedComm = commentsMap[cr.commentId] || {}
          // 评论已被下架/删除时，举报项转入评论治理，不再显示为「被举报」
          if (['hidden', 'deleted', 'banned_by_admin', 'deleted_by_user'].includes(relatedComm.status)) return
          const relatedPost = postsMap[cr.postId] || {}
          const commentText = cr.commentContent || relatedComm.content || relatedComm.nr || relatedComm.text || ''
          const postText = (relatedPost.ss_xx && relatedPost.ss_xx.nr) || relatedPost.title || relatedPost.content || ''
          const targetContent = commentText ? `违规评论：${commentText}` : (postText ? `原帖：${postText}` : '')
          const postImages = Array.isArray(relatedComm.images) && relatedComm.images.length ? relatedComm.images.slice(0, 3) : (Array.isArray(relatedPost.ss_xx && relatedPost.ss_xx.tp) ? relatedPost.ss_xx.tp.slice(0, 3) : [])
          reports.push({
            reportId: cr._id,
            _id: cr._id,
            targetType: 'comment',
            commentId: cr.commentId,
            postId: cr.postId,
            schoolId: cr.schoolId,
            authorUserId: cr.authorUserId,
            ...(isHqReportReader ? { reporterUserId: cr.reporterUserId } : {}),
            reason: cr.reason,
            reportStatus: cr.status,
            status: cr.status,
            createdAt: cr.createdAt,
            time: cr.createdAt,
            targetContent,
            postText,
            postImages,
            authorName: relatedComm.username || relatedComm.authorName || '校园同学',
            postSummary: {
              nr: targetContent || postText,
              tp: postImages,
              username: relatedComm.username || relatedComm.authorName || '校园同学'
            }
          })
        })
      } catch (_) {}
      const hasPagination = event.limit != null || event.skip != null
      const limit = Math.min(Math.max(Number(event.limit) || 20, 1), 100)
      const skip = Math.max(Number(event.skip) || 0, 0)
      const pagedReports = hasPagination ? reports.slice(skip, skip + limit) : reports
      return ok({ reports: pagedReports, total: reports.length, hasMore: (skip + limit) < reports.length }, requestId)
    }

    const isCommentReport = event.targetType === 'comment' || (event.reportId && String(event.reportId).startsWith('cr_')) || (event.commentId && !event.postId)
    if (isCommentReport) {
      const reportId = text(event.reportId, 128)
      let report = null
      if (reportId) {
        const rRes = await db.collection('comment_reports').doc(reportId).get().catch(() => ({ data: null }))
        report = rRes.data
      } else if (event.commentId) {
        const rRes = await db.collection('comment_reports').where({ commentId: text(event.commentId, 128) }).limit(1).get().catch(() => ({ data: [] }))
        report = rRes.data && rRes.data[0]
      }
      if (!report) return fail('REPORT_NOT_FOUND', '举报记录不存在', requestId)
      const realSchoolId = report.schoolId
      if (schoolId && schoolId !== realSchoolId) {
        return fail('SCHOOL_SCOPE_DENIED', '学校范围不匹配', requestId)
      }
      const denied = scopeError(role, action, realSchoolId)
      if (denied) return fail(denied, '无权处理该学校举报', requestId)

      const rawStatus = event.status === 'removed' ? 'resolved' : (event.status === 'ignored' ? 'dismissed' : event.status)
      const decision = ['resolved', 'dismissed', 'escalated'].includes(rawStatus) ? rawStatus : ''
      if (!decision) return fail('INVALID_ARGUMENT', '举报处理状态无效', requestId)
      const reasonText = text(event.reason, 500)
      if (!reasonText) return fail('INVALID_ARGUMENT', '请填写举报处理理由', requestId)

      const duplicate = await alreadyDone(requestId, actor.userId)
      if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)

      const now = Date.now()
      const collectionName = 'ss'
      const isHqAdmin = Boolean(role && role.role === 'hq_admin')
      const actorRole = isHqAdmin ? { role: 'hq_admin' } : (roleForSchool(role, realSchoolId) || { role: 'big_host' })

      let result = null
      let commentNoticePayload = null
      try {
        await db.runTransaction(async transaction => {
          const curReportRes = await transaction.collection('comment_reports').doc(report._id).get()
          const curReport = curReportRes.data
          if (!curReport) throw new Error('REPORT_NOT_FOUND')

          if (curReport.status === decision) {
            result = { reportId: report._id, commentId: report.commentId, reportStatus: decision, schoolId: realSchoolId, idempotent: true }
            return
          }

          const before = { reportStatus: curReport.status }
          const after = { reportStatus: decision }
          let commentOutcome = null

          if (decision === 'resolved') {
            const curCommentRes = await transaction.collection('post_comments').doc(curReport.commentId).get().catch(() => ({ data: null }))
            const curComment = curCommentRes && curCommentRes.data
            if (curComment && curComment.status !== 'banned_by_admin') {
              const curPostRes = await transaction.collection(collectionName).doc(curReport.postId).get()
              const curPost = curPostRes.data
              if (!curPost) throw new Error('POST_NOT_FOUND')

              const postTitle = (curPost && (curPost.title || (curPost.ss_xx && (curPost.ss_xx.title || curPost.ss_xx.nr)))) || '原帖内容'
              commentNoticePayload = {
                authorUserId: curComment.authorUserId || '',
                commentId: curReport.commentId,
                postId: curReport.postId,
                postTitle,
                commentContent: curComment.content || curComment.text || '',
                reason: reasonText,
                isReply: curComment.level === 2,
                targetName: curComment.replyTargetName || '',
                imgs: curComment.imgs || [],
                schoolId: realSchoolId,
                now
              }

              const curHuifunb = Number(curPost.ss_xx && curPost.ss_xx.huifunb || 0)
              let removedCount = 0

              if (curComment.level === 1) {
                const activeReplyCount = Math.max(0, Number(curComment.replyCount || 0))
                if (curComment.status === 'normal') {
                  removedCount = 1 + activeReplyCount
                } else if (curComment.status === 'deleted_by_user') {
                  removedCount = activeReplyCount
                }
                if (curHuifunb < removedCount) throw new Error('COUNTER_INCONSISTENT')
                const nextHuifunb = Math.max(0, curHuifunb - removedCount)

                const wasUserDeleted = curComment.status === 'deleted_by_user' || curComment.userDeleted === true
                await transaction.collection('post_comments').doc(curReport.commentId).update({
                  data: {
                    status: 'banned_by_admin',
                    userDeleted: wasUserDeleted,
                    bannedAt: now,
                    bannedBy: actor.userId,
                    bannedReason: reasonText,
                    updatedAt: now
                  }
                })

                await transaction.collection(collectionName).doc(curReport.postId).update({
                  data: Object.assign({ updatedAt: now }, commentCount.postCommentCountPatch(_, curHuifunb, nextHuifunb))
                })

                commentOutcome = { removedCount, nextTotal: nextHuifunb }
              } else {
                const rootCommentId = curComment.rootCommentId
                if (!rootCommentId) throw new Error('CORRUPTED_COMMENT_DATA')
                const curRootRes = await transaction.collection('post_comments').doc(rootCommentId).get()
                const curRoot = curRootRes.data
                if (!curRoot) throw new Error('ROOT_COMMENT_NOT_FOUND')

                const curReplyCount = Math.max(0, Number(curRoot.replyCount || 0))
                const wasReplyNormal = curComment.status === 'normal'

                let nextReplyCount = curReplyCount
                if (wasReplyNormal) {
                  if (curReplyCount < 1) throw new Error('COUNTER_INCONSISTENT')
                  nextReplyCount = curReplyCount - 1
                }

                let nextHuifunb = curHuifunb
                if (wasReplyNormal && (curRoot.status === 'normal' || curRoot.status === 'deleted_by_user') &&
                  curRoot.status !== 'banned_by_admin' && curRoot.status !== 'hidden') {
                  removedCount = 1
                  if (curHuifunb < 1) throw new Error('COUNTER_INCONSISTENT')
                  nextHuifunb = curHuifunb - 1
                }

                await transaction.collection('post_comments').doc(curReport.commentId).update({
                  data: {
                    status: 'banned_by_admin',
                    bannedAt: now,
                    bannedBy: actor.userId,
                    bannedReason: reasonText,
                    updatedAt: now
                  }
                })

                if (nextReplyCount !== curReplyCount) {
                  await transaction.collection('post_comments').doc(rootCommentId).update({
                    data: { replyCount: nextReplyCount, updatedAt: now }
                  })
                }

                if (nextHuifunb !== curHuifunb) {
                  await transaction.collection(collectionName).doc(curReport.postId).update({
                    data: Object.assign({ updatedAt: now }, commentCount.postCommentCountPatch(_, curHuifunb, nextHuifunb))
                  })
                }

                commentOutcome = { removedCount, nextTotal: nextHuifunb }
              }
            }
          }

          await transaction.collection('comment_reports').doc(report._id).update({
            data: {
              status: decision,
              resolvedAt: now,
              resolvedBy: actor.userId,
              resolutionReason: reasonText,
              updatedAt: now
            }
          })

          result = { reportId: report._id, commentId: report.commentId, reportStatus: decision, schoolId: realSchoolId, commentOutcome }
          await appendLog(transaction, logData(
            actor,
            actorRole,
            'resolveReport',
            requestId,
            { reportId: report._id, commentId: report.commentId, postId: report.postId, targetType: 'comment' },
            before,
            after,
            realSchoolId,
            result
          ))
        })

        if (commentNoticePayload && commentNoticePayload.authorUserId) {
          notifyCommentAuthorModerated(db, _, commentNoticePayload).catch(() => {})
        }

        return ok(result, requestId)
      } catch (txErr) {
        const msg = txErr && txErr.message || String(txErr)
        if (msg === 'REPORT_NOT_FOUND') return fail('REPORT_NOT_FOUND', '举报记录不存在', requestId)
        if (msg === 'POST_NOT_FOUND') return fail('POST_NOT_FOUND', '帖子不存在', requestId)
        if (msg === 'COUNTER_INCONSISTENT') return fail('COUNTER_INCONSISTENT', '计数状态不一致，操作已终止', requestId)
        throw txErr
      }
    }

    const found = await getPost(event.postId || event.id)
    if (!found) return fail('POST_NOT_FOUND', '帖子不存在', requestId)
    const realSchoolId = postSchoolId(found.post)
    if (schoolId && realSchoolId !== schoolId) return fail('SCHOOL_SCOPE_DENIED', '学校范围不匹配', requestId)
    const denied = scopeError(role, action, realSchoolId)
    if (denied) return fail(denied, '无权处理该学校举报', requestId)
    const rawStatus = event.status === 'removed' ? 'resolved' : (event.status === 'ignored' ? 'dismissed' : event.status)
    const decision = ['resolved', 'dismissed', 'escalated'].includes(rawStatus) ? rawStatus : ''
    if (!decision) return fail('INVALID_ARGUMENT', '举报处理状态无效', requestId)
    if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写举报处理理由', requestId)
    const duplicate = await alreadyDone(requestId, actor.userId)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    const before = { reportStatus: found.post.ss_xx && found.post.ss_xx.reportStatus }
    const after = { reportStatus: decision }
    const postActorRole = (role && role.role === 'hq_admin')
      ? { role: 'hq_admin' }
      : (roleForSchool(role, realSchoolId) || { role: 'big_host' })
    const result = { postId: found.post._id, reportStatus: decision, schoolId: realSchoolId }
    const reasonText = text(event.reason, 500)
    const now = Date.now()
    await db.runTransaction(async transaction => {
      const updateData = { 'ss_xx.reportStatus': decision, updatedAt: now }
      if (decision === 'resolved') {
        updateData.status = 'hidden'
        updateData.moderationStatus = 'hidden'
        updateData.moderationSource = 'host_action'
        updateData.hostHiddenByRole = postActorRole.role
        updateData.hostHiddenByUserId = actor.userId
        updateData.moderationReasonPublic = reasonText
        updateData.moderatedAt = now
      }
      await transaction.collection(found.collectionName).doc(found.post._id).update({ data: updateData })
      await appendLog(transaction, logData(actor, role, action, requestId, { postId: found.post._id }, before, after, realSchoolId, result))
    })
    if (decision === 'resolved') {
      await syncAuthorModerationState(db, _, {
        postId: found.post._id,
        authorId: targetAuthorId(found.post),
        action: 'hideHostPost',
        reason: reasonText,
        schoolId: realSchoolId,
        now
      })
    }
    return ok(result, requestId)
  }

  if (action === 'restrictUser' || action === 'restoreRestriction' || action === 'emergencyFreeze') {
    let target = null
    let existingRestriction = null
    if (action === 'restoreRestriction') {
      const restrictionId = text(event.restrictionId, 128)
      if (!restrictionId) return fail('INVALID_ARGUMENT', '缺少限制 ID', requestId)
      const restrictionResult = await db.collection('user_restrictions').doc(restrictionId).get().catch(() => ({ data: null }))
      existingRestriction = restrictionResult.data
      if (!existingRestriction) return fail('RESTRICTION_NOT_FOUND', '限制不存在', requestId)
      target = await getUser(existingRestriction.userId)
    } else if (text(event.identityId, 128)) {
      // 马甲处罚：按 identityId 反查主账号，处罚仍落在主账号 userId 上，
      // 因此该账号的所有马甲会同时失效（写入链路统一按 userId 校验）。
      const identityId = text(event.identityId, 128)
      if (identityId.startsWith('ai:')) return fail('AI_ACCOUNT_NOT_PUNISHABLE', 'AI 账号不支持账号处罚', requestId)
      const maskResult = await db.collection('users')
        .where({ 'masks.identityId': identityId })
        .limit(3).get().catch(() => ({ data: [] }))
      const owners = (maskResult.data || []).filter(item => item && item.userId && item._id)
      if (!owners.length) return fail('IDENTITY_NOT_FOUND', '未找到该马甲对应的主账号', requestId)
      if (owners.length > 1) return fail('IDENTITY_AMBIGUOUS', '该马甲对应多个账号，请联系总部排查', requestId)
      target = owners[0]
    } else {
      target = await getUser(event.userId)
    }
    if (!target) return fail('USER_NOT_FOUND', '用户不存在', requestId)
    let schoolId = action === 'restoreRestriction' && existingRestriction.scopeSchoolId
      ? existingRestriction.scopeSchoolId
      : actionSchool(event)
    if (action === 'emergencyFreeze') {
      if (!text(event.postId || event.id, 128)) return fail('INVALID_ARGUMENT', '紧急冻结必须提供证据帖子', requestId)
      const evidence = await getPost(event.postId || event.id)
      if (!evidence || targetAuthorId(evidence.post) !== target.userId) return fail('EVIDENCE_MISMATCH', '证据帖子作者与目标用户不匹配', requestId)
      schoolId = postSchoolId(evidence.post)
    }
    if (action !== 'restoreRestriction') {
      if (target.userId === actor.userId) {
        return fail('SELF_PUNISH_FORBIDDEN', '不能处罚自己', requestId)
      }
      if (role.role !== 'hq_admin') {
        const targetAdminRes = await db.collection('admin_roles')
          .where({ userId: target.userId, active: true }).limit(1).get().catch(() => ({ data: [] }))
        if ((targetAdminRes.data || []).length > 0) {
          return fail('TARGET_IS_ADMIN', '不能处罚管理员账号，请转交总部处理', requestId)
        }
      }
    }
    const permissionAction = action === 'emergencyFreeze' ? 'emergencyFreeze' : 'restrictUser'
    const denied = scopeError(role, permissionAction, schoolId)
    if (denied) return fail(denied, '无权限制该用户', requestId)
    if (!text(event.reason, 500)) return fail('INVALID_ARGUMENT', requiredReason('', action === 'restoreRestriction' ? '请填写解除理由' : '请填写限制理由'), requestId)
    const duplicate = await alreadyDone(requestId, actor.userId)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    const now = Date.now()
    const restrictionId = text(event.restrictionId, 128)
    const rawDurationDays = event.durationDays !== undefined ? event.durationDays : event.days
    const effectiveDuration = action === 'emergencyFreeze'
      ? 24 * 60 * 60 * 1000
      : (event.expiresAt ? (Number(event.expiresAt) - now) : duration(event.durationMs || (rawDurationDays ? Number(rawDurationDays) * 24 * 60 * 60 * 1000 : null), 7 * 24 * 60 * 60 * 1000))
    const requestedType = text(event.restrictionType || event.type, 32) || 'both'
    const normalizedType = action === 'emergencyFreeze'
      ? 'emergency_freeze'
      : (['post', 'comment', 'both'].includes(requestedType) ? requestedType : 'both')
    const restriction = {
      userId: target.userId,
      sourceIdentityId: text(event.identityId, 128) || undefined,
      scopeSchoolId: action === 'emergencyFreeze' ? '*' : schoolId,
      type: normalizedType,
      reason: text(event.reason, 500),
      active: action !== 'restoreRestriction',
      startsAt: now,
      expiresAt: action === 'emergencyFreeze' ? now + 24 * 60 * 60 * 1000 : (event.expiresAt ? Number(event.expiresAt) : now + effectiveDuration),
      createdBy: actor.userId,
      createdAt: now,
      requestId
    }

    let banDurationText = '永久封禁'
    if (action === 'emergencyFreeze') {
      banDurationText = '紧急冻结24小时'
    } else if (restriction.expiresAt && restriction.expiresAt < 4000000000000) {
      const diffMs = Math.max(0, restriction.expiresAt - restriction.startsAt)
      const days = Math.round(diffMs / (24 * 60 * 60 * 1000))
      if (days >= 1) {
        banDurationText = `封禁${days}天`
      } else {
        const hours = Math.max(1, Math.round(diffMs / (60 * 60 * 1000)))
        banDurationText = `封禁${hours}小时`
      }
    }

    const scopeDesc = (() => {
      if (restriction.type === 'emergency_freeze') return '全平台发帖、派单与互动权限紧急冻结24小时，已提交总部复核'
      const scopePrefix = restriction.scopeSchoolId === '*' ? '全平台' : '本校区'
      if (restriction.type === 'comment') return `${scopePrefix}评论与回复权限受限中（发帖与浏览不受影响）`
      if (restriction.type === 'post') return `${scopePrefix}发帖、派单及接单权限受限中（浏览不受影响）`
      return `${scopePrefix}发帖、派单、接单及评论权限受限中`
    })()

    let existingPendingGlobalBanId = ''
    if (action === 'emergencyFreeze') {
      await ensureCollection(db, 'moderation_requests')
      try {
        const existingReqRes = await db.collection('moderation_requests')
          .where({ type: 'global_ban', targetUserId: target.userId, status: 'pending' })
          .limit(1)
          .get()
        if (existingReqRes && existingReqRes.data && existingReqRes.data[0]) {
          existingPendingGlobalBanId = existingReqRes.data[0]._id || ''
        }
      } catch (_) {}
    }

    const result = {
      restrictionId: restrictionId || null,
      userId: target.userId,
      scopeSchoolId: restriction.scopeSchoolId,
      type: restriction.type,
      active: restriction.active,
      expiresAt: restriction.expiresAt,
      durationText: banDurationText,
      sourceIdentityId: restriction.sourceIdentityId || ''
    }
    await db.runTransaction(async transaction => {
      if (action === 'restoreRestriction' && restrictionId) {
        await transaction.collection('user_restrictions').doc(restrictionId).update({ data: { active: false, endedAt: now, endedBy: actor.userId, updatedAt: now } })
        const targetUserDoc = await transaction.collection('users').doc(target._id).get().catch(() => ({ data: null }))
        if (targetUserDoc && targetUserDoc.data) {
          const userMsgs = Array.isArray(targetUserDoc.data.message) ? targetUserDoc.data.message : []
          const unbanNotice = {
            id: `${now}_unban`,
            type: 'user_restriction',
            subType: 'unban',
            restrictionId,
            restrictionType: existingRestriction ? (existingRestriction.type || '') : '',
            schoolId: restriction.scopeSchoolId === '*' ? (target.homeSchoolId || target.schoolId || 'all') : restriction.scopeSchoolId,
            name: '账号已恢复正常',
            reason: event.reason || '管理员已恢复正常权限',
            scopeDesc: '全部发帖与互动功能已恢复正常',
            plnr: `您的账号已恢复正常：${event.reason || '管理员已恢复正常权限'}`,
            content: '全部发帖与互动功能已恢复正常',
            time: now,
            read: false
          }
          await transaction.collection('users').doc(target._id).update({ data: { message: [...userMsgs, unbanNotice].slice(-99) } })
        }
      } else {
        const added = await transaction.collection('user_restrictions').add({ data: restriction })
        result.restrictionId = added._id
        if (action === 'emergencyFreeze') {
          if (existingPendingGlobalBanId) {
            result.moderationRequestId = existingPendingGlobalBanId
          } else {
            const evidenceId = text(event.postId || event.id, 128)
            const freezeReq = {
              type: 'global_ban',
              targetUserId: target.userId,
              sourceSchoolId: schoolId,
              evidencePostIds: evidenceId ? [evidenceId] : [],
              reason: text(event.reason, 500),
              sourceAction: 'emergencyFreeze',
              sourceRestrictionId: added._id || '',
              status: 'pending',
              createdBy: actor.userId,
              createdAt: now,
              requestId
            }
            const addedReq = await transaction.collection('moderation_requests').add({ data: freezeReq })
            result.moderationRequestId = addedReq && addedReq._id ? addedReq._id : null
          }
        }
        const targetUserDoc = await transaction.collection('users').doc(target._id).get().catch(() => ({ data: null }))
        if (targetUserDoc && targetUserDoc.data) {
          const userMsgs = Array.isArray(targetUserDoc.data.message) ? targetUserDoc.data.message : []
          const banNotice = {
            id: `${now}_ban`,
            type: 'user_restriction',
            restrictionId: added._id || '',
            restrictionType: restriction.type,
            schoolId: restriction.scopeSchoolId === '*' ? (target.homeSchoolId || target.schoolId || 'all') : restriction.scopeSchoolId,
            name: '账号处罚通知',
            reason: restriction.reason || '违反社区规范',
            scopeDesc,
            durationText: banDurationText,
            durationMs: Math.max(0, restriction.expiresAt - restriction.startsAt),
            startsAt: restriction.startsAt,
            expiresAt: restriction.expiresAt,
            plnr: `账号受到限制：${restriction.reason || '违反社区规范'}（${banDurationText}）`,
            content: scopeDesc,
            time: now,
            read: false
          }
          await transaction.collection('users').doc(target._id).update({ data: { message: [...userMsgs, banNotice].slice(-99) } })
        }
      }
      await appendLog(transaction, logData(actor, role, action, requestId, { userId: target.userId }, null, result, schoolId, result))
    })
    if (typeof bumpForDocumentId === 'function') {
      bumpForDocumentId(db, target._id).catch(() => {})
    }
    return ok(result, requestId)
  }

  if (action === 'createGlobalBanRequest') {
    const target = await getUser(event.userId)
    if (!target) return fail('USER_NOT_FOUND', '用户不存在', requestId)
    let schoolId = actionSchool(event)
    if (event.postId || event.id) {
      const found = await getPost(event.postId || event.id)
      if (found) schoolId = postSchoolId(found.post)
    }
    const denied = scopeError(role, 'createGlobalBanRequest', schoolId)
    if (denied) return fail(denied, '无权提交该学校封禁申请', requestId)
    const duplicate = await alreadyDone(requestId, actor.userId)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写全平台封禁申请理由', requestId)
    const request = { type: 'global_ban', targetUserId: target.userId, sourceSchoolId: schoolId, evidencePostIds: Array.isArray(event.evidencePostIds) ? event.evidencePostIds.map(id => text(id, 128)).filter(Boolean).slice(0, 20) : [], reason: text(event.reason, 500), status: 'pending', createdBy: actor.userId, createdAt: Date.now(), requestId }
    let added
    await db.runTransaction(async transaction => {
      added = await transaction.collection('moderation_requests').add({ data: request })
      await appendLog(transaction, logData(actor, role, 'createGlobalBanRequest', requestId, { requestId: added._id, userId: target.userId }, null, { status: 'pending' }, schoolId, { moderationRequestId: added._id, status: 'pending' }))
    })
    return ok({ moderationRequestId: added._id, status: 'pending' }, requestId)
  }

  if (action === 'approveGlobalBan' || action === 'rejectGlobalBan') {
    if (!permission(role.role, action)) return fail('PERMISSION_DENIED', '仅总部管理员可审批', requestId)
    const duplicate = await alreadyDone(requestId, actor.userId)
    if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)
    const moderationRequestId = text(event.moderationRequestId || event.requestIdTarget, 128)
    if (!moderationRequestId) return fail('INVALID_ARGUMENT', '缺少申请 ID', requestId)
    const decision = action === 'approveGlobalBan' ? 'approved' : 'rejected'
    if (decision === 'rejected' && !text(event.reason, 1000)) return fail('INVALID_ARGUMENT', '请填写驳回理由', requestId)
    const reqResult = await db.collection('moderation_requests').doc(moderationRequestId).get().catch(() => ({ data: null }))
    const request = reqResult.data
    if (!request) return fail('REQUEST_NOT_FOUND', '申请不存在', requestId)
    if (request.status !== 'pending') return fail('REQUEST_ALREADY_PROCESSED', '申请已处理', requestId)
    const isFreezeRequest = request.sourceAction === 'emergencyFreeze' || Boolean(request.sourceRestrictionId)
    const freezeIdsSet = new Set()
    if (decision === 'approved' || isFreezeRequest) {
      if (request.sourceRestrictionId) {
        const srcDoc = await db.collection('user_restrictions').doc(request.sourceRestrictionId).get().catch(() => ({ data: null }))
        if (srcDoc && srcDoc.data && srcDoc.data.active === true && srcDoc.data.type === 'emergency_freeze') {
          freezeIdsSet.add(srcDoc.data._id)
        }
      }
      const activeFreezes = await db.collection('user_restrictions')
        .where({ userId: request.targetUserId, type: 'emergency_freeze', active: true })
        .limit(50)
        .get()
        .catch(() => ({ data: [] }))
      ;(activeFreezes.data || []).forEach(r => {
        if (r && r._id) freezeIdsSet.add(r._id)
      })
    }
    const freezeIdsToClose = Array.from(freezeIdsSet)
    const now = Date.now()
    const processReasonText = text(event.reason, 500)
    const result = {
      moderationRequestId,
      status: decision,
      targetUserId: request.targetUserId,
      unfrozenRestrictionIds: decision === 'rejected' && isFreezeRequest ? freezeIdsToClose : []
    }
    let createdGlobalBanId = ''
    let targetPhoneForBan = ''
    let targetDocIdForBan = ''
    if (decision === 'approved') {
      await ensureCollection(db, 'banned_phones')
    }
    await db.runTransaction(async transaction => {
      await transaction.collection('moderation_requests').doc(moderationRequestId).update({ data: { status: decision, processedBy: actor.userId, processedAt: now, processReason: processReasonText } })
      if (decision === 'approved') {
        const createdGlobalBan = await transaction.collection('user_restrictions').add({ data: { userId: request.targetUserId, scopeSchoolId: '*', type: 'global_ban', active: true, startsAt: now, expiresAt: event.expiresAt ? Number(event.expiresAt) : null, reason: request.reason, sourceRequestId: moderationRequestId, createdBy: actor.userId, createdAt: now, requestId } })
        createdGlobalBanId = (createdGlobalBan && createdGlobalBan._id) || ''
        for (const rid of freezeIdsToClose) {
          await transaction.collection('user_restrictions').doc(rid).update({ data: { active: false, endedAt: now, endedBy: actor.userId, endReason: '已升级为全平台封禁', updatedAt: now } })
        }
        const targetUser = await getUser(request.targetUserId)
        targetDocIdForBan = (targetUser && targetUser._id) || ''
        targetPhoneForBan = (targetUser && targetUser.phone) || ''
        if (targetUser && targetUser._id) {
          const targetDoc = await transaction.collection('users').doc(targetUser._id).get().catch(() => ({ data: null }))
          if (targetDoc && targetDoc.data) {
            const userMsgs = Array.isArray(targetDoc.data.message) ? targetDoc.data.message : []
            const banNotice = {
              id: `${now}_global_ban`,
              type: 'user_restriction',
              restrictionType: 'global_ban',
              schoolId: targetUser.homeSchoolId || targetUser.schoolId || 'all',
              name: '系统安全中心',
              reason: request.reason || '违反社区规范',
              scopeDesc: '全平台所有学校发帖、评论、接单与互动功能均已永久限制',
              durationText: '永久封禁',
              plnr: `账号已被全平台封禁：${request.reason || '违反社区规范'}`,
              content: `账号已被全平台封禁：${request.reason || '违反社区规范'}`,
              time: now,
              read: false
            }
            await transaction.collection('users').doc(targetUser._id).update({ data: { message: [...userMsgs, banNotice].slice(-99) } })
          }
        }
      } else if (isFreezeRequest && freezeIdsToClose.length > 0) {
        for (const rid of freezeIdsToClose) {
          await transaction.collection('user_restrictions').doc(rid).update({ data: { active: false, endedAt: now, endedBy: actor.userId, endReason: processReasonText || '总部审核驳回冻结', updatedAt: now } })
        }
        const targetUser = await getUser(request.targetUserId)
        if (targetUser && targetUser._id) {
          const targetDoc = await transaction.collection('users').doc(targetUser._id).get().catch(() => ({ data: null }))
          if (targetDoc && targetDoc.data) {
            const userMsgs = Array.isArray(targetDoc.data.message) ? targetDoc.data.message : []
            const restoreReason = processReasonText || '经总部审核驳回本次冻结，账号权限已恢复'
            const unbanNotice = {
              id: `${now}_unban_freeze`,
              type: 'user_restriction',
              subType: 'unban',
              action: 'restoreRestriction',
              restrictionId: freezeIdsToClose[0],
              restrictionType: 'emergency_freeze',
              schoolId: targetUser.homeSchoolId || targetUser.schoolId || 'all',
              name: '账号已恢复正常',
              reason: restoreReason,
              scopeDesc: '全部发帖与互动功能已恢复正常',
              plnr: `您的账号已恢复正常：${restoreReason}`,
              content: '全部发帖与互动功能已恢复正常',
              time: now,
              read: false
            }
            await transaction.collection('users').doc(targetUser._id).update({ data: { message: [...userMsgs, unbanNotice].slice(-99) } })
          }
        }
      }
      await appendLog(transaction, logData(actor, role, action, requestId, { moderationRequestId }, { status: 'pending' }, { status: decision }, '', result))
    })
    if ((decision === 'approved' || (isFreezeRequest && freezeIdsToClose.length > 0)) && typeof bumpForDocumentId === 'function') {
      getUser(request.targetUserId).then(u => u && bumpForDocumentId(db, u._id)).catch(() => {})
    }
    if (decision === 'approved' && targetPhoneForBan) {
      try {
        await db.collection('banned_phones').doc(String(targetPhoneForBan)).set({
          data: {
            phone: String(targetPhoneForBan),
            userId: request.targetUserId,
            userDocId: targetDocIdForBan,
            restrictionId: createdGlobalBanId,
            reason: request.reason || '',
            active: true,
            createdAt: now,
            createdBy: actor.userId
          }
        })
        result.phoneBanned = true
      } catch (error) {
        console.warn('手机号拉黑失败:', error && error.message || error)
      }
    }
    return ok(result, requestId)
  }



  if (action === 'listLogs') {
    const schoolId = text(event.schoolId, 64)
    if (role.role !== 'hq_admin' && !schoolId) return fail('SCHOOL_SCOPE_DENIED', '请指定已授权学校', requestId)
    if (schoolId) {
      const denied = scopeError(role, 'listLogs', schoolId)
      if (denied) return fail(denied, '无权查看该学校日志', requestId)
    } else if (!permission(role.role, 'listLogs')) return fail('PERMISSION_DENIED', '无权查看日志', requestId)
    const where = role.role === 'hq_admin' && !schoolId ? {} : { schoolId }
    const skip = Math.max(Number(event.skip) || 0, 0)
    const limit = Math.min(Math.max(Number(event.limit) || 20, 1), 100)
    const result = await db.collection('admin_logs').where(where).orderBy('createdAt', 'desc').skip(skip).limit(limit).get()
    const totalRes = await db.collection('admin_logs').where(where).count().catch(() => ({ total: 0 }))
    const total = totalRes.total || 0
    const logs = (result.data || []).map(safe)
    return ok({ logs, total, hasMore: total > 0 ? skip + logs.length < total : logs.length >= limit }, requestId)
  }

  if (action === 'listGlobalBanRequests') {
    if (role.role !== 'hq_admin') return fail('PERMISSION_DENIED', '仅总部管理员可查看全平台封禁申请', requestId)
    const where = ['pending', 'approved', 'rejected'].includes(event.status) ? { type: 'global_ban', status: event.status } : { type: 'global_ban' }
    const result = await db.collection('moderation_requests').where(where).orderBy('createdAt', 'desc').limit(100).get()
    const requests = (result.data || []).map(safe)

    const userIds = Array.from(new Set(requests.map(item => text(item.targetUserId, 128)).filter(Boolean)))
    if (userIds.length) {
      try {
        const uRes = await db.collection('users').where({ userId: _.in(userIds) }).limit(100).get()
        const usersMap = {}
        ;(uRes.data || []).forEach(u => {
          usersMap[u.userId] = {
            userId: u.userId,
            nickName: u.nickName || u.name || u.username || '校园同学',
            avatarUrl: u.avatarUrl || u.avatar || '',
            numericId: u.numericId || ''
          }
        })
        requests.forEach(item => {
          if (item.targetUserId && usersMap[item.targetUserId]) {
            item.targetUserInfo = usersMap[item.targetUserId]
          }
        })
      } catch (_) {}
    }

    const schoolIds = Array.from(new Set(requests.map(item => text(item.sourceSchoolId, 64)).filter(Boolean)))
    if (schoolIds.length) {
      try {
        const sRes = await db.collection('schools').where({ _id: _.in(schoolIds) }).limit(100).get()
        const schoolNameMap = {}
        ;(sRes.data || []).forEach(s => {
          if (s && s._id) schoolNameMap[s._id] = s.name || s.shortName || s._id
        })
        requests.forEach(item => {
          if (item.sourceSchoolId && schoolNameMap[item.sourceSchoolId]) {
            item.sourceSchoolName = schoolNameMap[item.sourceSchoolId]
          }
        })
      } catch (_) {}
    }

    // 关联证据帖子：让总部在审核卡片内直接看到被举报/违规内容。
    try {
      const evidenceIds = Array.from(new Set(
        requests.flatMap(item => Array.isArray(item.evidencePostIds) ? item.evidencePostIds : [])
          .map(id => text(id, 128)).filter(Boolean)
      ))
      if (evidenceIds.length) {
        const postRes = await db.collection('ss').where({ _id: _.in(evidenceIds) }).limit(100).get()
        const postMap = {}
        ;(postRes.data || []).forEach(post => {
          const detail = post.ss_xx || {}
          const images = Array.isArray(detail.tp) ? detail.tp.filter(Boolean).slice(0, 3)
            : (Array.isArray(post.images) ? post.images.filter(Boolean).slice(0, 3) : [])
          postMap[post._id] = {
            postId: post._id,
            text: String(detail.nr || post.content || post.title || '').slice(0, 200),
            images,
            createdAt: Number(post.createdAt) || 0
          }
        })
        requests.forEach(item => {
          const ids = Array.isArray(item.evidencePostIds) ? item.evidencePostIds : []
          item.evidencePosts = ids.map(id => postMap[id]).filter(Boolean).slice(0, 3)
        })
      }
    } catch (_) {}

    // 关联账号申诉：封禁申请可能来自冻结/处罚，总部审核时需要看到用户申诉原文。
    try {
      const restrictionIds = Array.from(new Set(requests.map(item => text(item.sourceRestrictionId, 128)).filter(Boolean)))
      const targetIds = Array.from(new Set(requests.map(item => text(item.targetUserId, 128)).filter(Boolean)))
      const appealMap = {}
      const collect = (list) => {
        ;(list || []).forEach(appeal => {
          if (!appeal || !appeal._id) return
          if (appeal.targetType === 'post' || appeal.postId) return
          const item = {
            _id: appeal._id,
            reason: appeal.reason || '',
            status: appeal.status || 'pending',
            createdAt: appeal.createdAt || 0,
            restrictionId: appeal.restrictionId || '',
            targetUserId: appeal.targetUserId || appeal.createdBy || ''
          }
          if (item.restrictionId) appealMap[`r:${item.restrictionId}`] = item
          if (item.targetUserId) {
            const key = `u:${item.targetUserId}`
            if (!appealMap[key] || Number(item.createdAt) > Number(appealMap[key].createdAt || 0)) appealMap[key] = item
          }
        })
      }
      if (restrictionIds.length) {
        const rAppeals = await db.collection('appeals').where({ restrictionId: _.in(restrictionIds) }).limit(100).get().catch(() => ({ data: [] }))
        collect(rAppeals.data)
      }
      if (targetIds.length) {
        const uAppeals = await db.collection('appeals').where({ targetUserId: _.in(targetIds) }).limit(100).get().catch(() => ({ data: [] }))
        collect(uAppeals.data)
      }
      requests.forEach(item => {
        const byRestriction = item.sourceRestrictionId ? appealMap[`r:${item.sourceRestrictionId}`] : null
        const byUser = item.targetUserId ? appealMap[`u:${item.targetUserId}`] : null
        item.appeal = byRestriction || byUser || null
      })
    } catch (_) {}

    const pendingCount = requests.filter(item => item.status === 'pending').length
    return ok({ requests, pendingCount }, requestId)
  }

  if (action === 'listUserRestrictions') {
    let targetUserId = text(event.userId || event.targetUserId, 128)
    if (!targetUserId && text(event.identityId, 128)) {
      // 马甲主页：按 identityId 反查主账号，返回该账号的处罚记录
      const identityId = text(event.identityId, 128)
      const maskResult = await db.collection('users')
        .where({ 'masks.identityId': identityId })
        .limit(3).get().catch(() => ({ data: [] }))
      const owners = (maskResult.data || []).filter(item => item && item.userId && item._id)
      if (!owners.length) return fail('IDENTITY_NOT_FOUND', '未找到该马甲对应的主账号', requestId)
      if (owners.length > 1) return fail('IDENTITY_AMBIGUOUS', '该马甲对应多个账号，请联系总部排查', requestId)
      targetUserId = owners[0].userId
    }
    const requestedSchoolId = text(event.schoolId, 64)
    if (requestedSchoolId) {
      const denied = scopeError(role, 'listUserRestrictions', requestedSchoolId)
      if (denied) return fail(denied, '无权查看该学校用户限制', requestId)
    } else if (role.role !== 'hq_admin' && !targetUserId) {
      return fail('INVALID_ARGUMENT', '请指定用户或学校', requestId)
    }
    let where = {}
    let targetSchoolId = ''
    if (targetUserId) {
      const target = await getUser(targetUserId)
      if (!target) return fail('USER_NOT_FOUND', '用户不存在', requestId)
      targetSchoolId = schoolIdOf(target.schoolId)
      if (role.role !== 'hq_admin') {
        const denied = scopeError(role, 'listUserRestrictions', requestedSchoolId || schoolIdOf(target.schoolId))
        if (denied) return fail(denied, '无权查看该用户限制', requestId)
      }
      where.userId = target.userId
    } else if (requestedSchoolId) {
      where.scopeSchoolId = requestedSchoolId
    }
    const result = await db.collection('user_restrictions').where(where).orderBy('createdAt', 'desc').limit(100).get()
    const visibleScope = requestedSchoolId || (targetUserId && role.role !== 'hq_admin' ? targetSchoolId : '')
    const visible = role.role === 'hq_admin' || !visibleScope
      ? (result.data || [])
      : (result.data || []).filter(item => item.scopeSchoolId === visibleScope || item.scopeSchoolId === '*')
    return ok({ restrictions: visible.map(item => safe(Object.assign({}, item, expiryState(item)))) }, requestId)
  }

  if (['listSchoolsAdmin', 'createSchool', 'updateSchoolConfig', 'setSchoolStatus'].includes(action)) {
    const allowedSchools = await readAllowedSchools().catch(() => new Set())
    const v2 = v2Context((roleRecords || []).filter(item => item && item.schemaVersion === 2 &&
      (item.role === 'hq_admin' || allowedSchools.has(item.schoolId))), actor.userId, '')
    const isHqAdmin = v2.isHqAdmin === true
    if (!isHqAdmin) return fail('PERMISSION_DENIED', '仅总部管理员可管理院校', requestId)

    if (action === 'listSchoolsAdmin') {
      const schoolsRes = await db.collection('schools').where({}).limit(100).get().catch(() => ({ data: [] }))
      const rawList = schoolsRes.data || []
      const rolesRes = await db.collection('admin_roles').where({ role: 'big_host', active: true }).limit(200).get().catch(() => ({ data: [] }))
      const bigHostSchools = new Set((rolesRes.data || []).map(r => r.schoolId).filter(Boolean))

      const schools = rawList.map(s => {
        const id = s.id || s.schoolId || s._id
        const hasBigHost = bigHostSchools.has(id)
        const hasQrCode = !!(s.communityQrCode && String(s.communityQrCode).trim())
        const hasDescription = !!(s.description && String(s.description).trim())
        const hasSections = true
        const sectionsNote = '系统默认配置'
        const checklist = {
          hasBigHost,
          hasQrCode,
          hasDescription,
          hasSections,
          sectionsNote,
          allReady: hasBigHost && hasQrCode && hasDescription
        }
        return {
          id,
          _id: s._id || id,
          name: s.name || '',
          shortName: s.shortName || s.name || id,
          status: s.status || 'preparing',
          city: s.city || '',
          logo: s.logo || '',
          description: s.description || '',
          contact: s.contact || '',
          communityQrCode: s.communityQrCode || '',
          createdAt: s.createdAt || null,
          updatedAt: s.updatedAt || null,
          checklist
        }
      })
      return ok({ schools, total: schools.length }, requestId)
    }

    if (action === 'createSchool') {
      const id = text(event.id || event.schoolId, 64).trim().toLowerCase()
      if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
        return fail('INVALID_ARGUMENT', '学校 ID 格式不合规（1-64位英文字母、数字、下划线或短横线）', requestId)
      }
      const name = text(event.name, 100).trim()
      if (!name) return fail('INVALID_ARGUMENT', '请输入学校全称', requestId)
      const shortName = text(event.shortName, 50).trim() || name
      const city = text(event.city, 50).trim()
      const logo = text(event.logo, 500).trim()
      const description = text(event.description, 2000).trim()
      const contact = text(event.contact, 100).trim()
      const communityQrCode = text(event.communityQrCode, 500).trim()

      const existing = await db.collection('schools').doc(id).get().catch(() => ({ data: null }))
      if (existing && existing.data) return fail('SCHOOL_EXISTS', '该学校 ID 已存在', requestId)

      const now = Date.now()
      // 遵从微信云开发规范：doc(id).set({ data }) 中的 data 严禁包含 _id 字段，否则报 [-501007 不能更新_id的值]
      const record = {
        id,
        schoolId: id,
        name,
        shortName,
        status: 'preparing',
        city,
        logo,
        description,
        contact,
        communityQrCode,
        createdAt: now,
        updatedAt: now,
        createdBy: actor.userId
      }

      await db.runTransaction(async transaction => {
        await transaction.collection('schools').doc(id).set({ data: record })
        await appendLog(transaction, logData(actor, { role: 'hq_admin' }, 'createSchool', requestId,
          { schoolId: id, name }, null, { _id: id, ...record }, id, { schoolId: id, status: 'preparing' }))
      })

      return ok({ schoolId: id, status: 'preparing', success: true }, requestId)
    }

    if (action === 'updateSchoolConfig') {
      const schoolId = text(event.schoolId || event.id, 64).trim()
      if (!schoolId) return fail('INVALID_ARGUMENT', '缺少学校 ID', requestId)
      const existing = await db.collection('schools').doc(schoolId).get().catch(() => ({ data: null }))
      const current = existing && existing.data
      if (!current) return fail('SCHOOL_NOT_FOUND', '学校不存在', requestId)

      const name = text(event.name, 100).trim() || current.name
      const shortName = text(event.shortName, 50).trim() || current.shortName || name
      const city = event.city !== undefined ? text(event.city, 50).trim() : (current.city || '')
      const logo = event.logo !== undefined ? text(event.logo, 500).trim() : (current.logo || '')
      const description = event.description !== undefined ? text(event.description, 2000).trim() : (current.description || '')
      const contact = event.contact !== undefined ? text(event.contact, 100).trim() : (current.contact || '')
      const communityQrCode = event.communityQrCode !== undefined ? text(event.communityQrCode, 500).trim() : (current.communityQrCode || '')

      const now = Date.now()
      const updateData = {
        name,
        shortName,
        city,
        logo,
        description,
        contact,
        communityQrCode,
        updatedAt: now,
        updatedBy: actor.userId
      }

      const beforeSnapshot = {
        name: current.name,
        shortName: current.shortName,
        city: current.city,
        logo: current.logo,
        description: current.description,
        contact: current.contact,
        communityQrCode: current.communityQrCode
      }

      await db.runTransaction(async transaction => {
        await transaction.collection('schools').doc(schoolId).update({ data: updateData })
        await appendLog(transaction, logData(actor, { role: 'hq_admin' }, 'updateSchoolConfig', requestId,
          { schoolId }, beforeSnapshot, updateData, schoolId, { success: true }))
      })

      return ok({ schoolId, success: true }, requestId)
    }

    if (action === 'setSchoolStatus') {
      const schoolId = text(event.schoolId || event.id, 64).trim()
      if (!schoolId) return fail('INVALID_ARGUMENT', '缺少学校 ID', requestId)
      const newStatus = text(event.status, 32).trim()
      if (!['preparing', 'active', 'paused'].includes(newStatus)) {
        return fail('INVALID_ARGUMENT', '状态仅限 preparing / active / paused', requestId)
      }
      const reason = text(event.reason, 500).trim()
      if (!reason) return fail('INVALID_ARGUMENT', '请填写状态变更理由', requestId)

      const existing = await db.collection('schools').doc(schoolId).get().catch(() => ({ data: null }))
      const current = existing && existing.data
      if (!current) return fail('SCHOOL_NOT_FOUND', '学校不存在', requestId)

      if (current.status === newStatus) {
        return ok({ schoolId, status: newStatus, unchanged: true }, requestId)
      }

      const now = Date.now()
      await db.runTransaction(async transaction => {
        await transaction.collection('schools').doc(schoolId).update({ data: { status: newStatus, updatedAt: now, updatedBy: actor.userId } })
        await appendLog(transaction, logData(actor, { role: 'hq_admin' }, 'setSchoolStatus', requestId,
          { schoolId, status: newStatus, reason }, { status: current.status }, { status: newStatus, reason }, schoolId, { success: true }))
      })

      let petitionNotifySummary = null
      if (newStatus === 'active' && current.status !== 'active') {
        petitionNotifySummary = await notifySchoolPetitionSupporters(
          schoolId,
          current.name || current.shortName || schoolId,
          now
        )
      }

      return ok({ schoolId, previousStatus: current.status, status: newStatus, petitionNotifySummary, success: true }, requestId)
    }
  }

  return fail('UNKNOWN_ACTION', '不支持的管理操作', requestId)
}

const SCHOOL_OPEN_SUBSCRIBE_TEMPLATE_ID = 'ebUHCFuOGkhmbttvJh65_tnczgOBli5UvSyns00tX_I'

function formatPetitionNotifyTime(timestamp) {
  const date = new Date((Number(timestamp) || Date.now()) + 8 * 60 * 60 * 1000)
  const pad = n => String(n).padStart(2, '0')
  return `${date.getUTCFullYear()}年${pad(date.getUTCMonth() + 1)}月${pad(date.getUTCDate())}日 ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
}

function truncateWechatThing(str, maxLen = 20) {
  const clean = String(str || '').replace(/[\r\n]+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  return clean.slice(0, Math.max(1, maxLen - 1)) + '…'
}

async function notifySchoolPetitionSupporters(schoolId, schoolName, now) {
  const summary = { total: 0, sent: 0, failed: 0, skipped: 0 }
  try {
    const timeStr = formatPetitionNotifyTime(now)
    const activityName = truncateWechatThing(`${schoolName}众筹开校`, 20)
    const targetPage = `pages/index/index?schoolId=${encodeURIComponent(schoolId)}`
    const batchSize = 50
    let rounds = 0

    while (rounds < 20) {
      rounds++
      const res = await db.collection('school_petitions')
        .where({ schoolId, notified: false })
        .limit(batchSize)
        .get()
        .catch(() => ({ data: [] }))
      const rows = (res && res.data) || []
      if (!rows.length) break

      for (const row of rows) {
        summary.total++
        let sendStatus = 'skipped'
        if (row.subscribed && row.openid && cloud.openapi && cloud.openapi.subscribeMessage) {
          try {
            await cloud.openapi.subscribeMessage.send({
              touser: row.openid,
              templateId: SCHOOL_OPEN_SUBSCRIBE_TEMPLATE_ID,
              page: targetPage,
              miniprogramState: 'formal',
              data: {
                thing1: { value: activityName },
                thing2: { value: '已正式开通，欢迎入驻' },
                thing3: { value: '你助力的校友圈已开校，点击进入' },
                time5: { value: timeStr }
              }
            })
            sendStatus = 'sent'
            summary.sent++
          } catch (err) {
            sendStatus = 'failed'
            summary.failed++
            console.warn('[setSchoolStatus] subscribeMessage.send failed for petition:', row._id, err && (err.errCode || err.message))
          }
        } else {
          summary.skipped++
        }

        // 同步写入站内系统通知，确保未订阅用户也能在消息页看到开校提醒
        if (row.userId) {
          try {
            await db.collection('notifications').add({
              data: {
                recipientUserId: row.userId,
                schoolId,
                type: 'system',
                subType: 'school_opened',
                title: `${schoolName}已正式开校`,
                content: `感谢你的助力！${schoolName}校友圈现已正式开通，欢迎入驻发帖交流。`,
                read: false,
                createdAt: now
              }
            })
          } catch (_) {}
        }

        try {
          await db.collection('school_petitions').doc(row._id).update({
            data: {
              notified: true,
              notifiedAt: now,
              subscribeSendStatus: sendStatus
            }
          })
        } catch (_) {}
      }

      if (rows.length < batchSize) break
    }
  } catch (err) {
    console.warn('[setSchoolStatus] notifySchoolPetitionSupporters error:', err && err.message)
  }
  return summary
}

// 统一入口：把未捕获异常转成 INTERNAL_ERROR，行为与原 index.js 一致
async function entry(event = {}, context) {
  try {
    return await main(validObject(event) ? event : {})
  } catch (error) {
    console.error('adminAction failed', error)
    const requestId = requestIdOf(event || {}, cloud.getWXContext().OPENID || 'anonymous', event && event.action)
    return fail('INTERNAL_ERROR', (error && error.message) || '管理操作失败', requestId)
  }
}

module.exports = { main, entry }
