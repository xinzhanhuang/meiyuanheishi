const base = require('./base')
const shared = require('./shared')
const managers = require('./managers')
const { POST_COLLECTIONS, _, db } = base
const { actionSchool, alreadyDone, appendLog, fail, getUser, logData, notifyUserAppealResult, notifyUserCommentAppealResult, ok, ordinaryHostPost, postSchoolId, publicRestriction, readAllowedSchools, requiredReason, safe, safeUser, schoolWhere, scopeError, syncAuthorModerationState, targetAuthorId, text, v2Context, validV2Grant } = shared

async function readAppealPost(postId, collectionHint) {
  if (collectionHint && !POST_COLLECTIONS.includes(collectionHint)) return { ambiguous: true }
  const read = async collection => {
    try {
      const result = await db.collection(collection).doc(postId).get()
      return result.data || null
    } catch (error) {
      // 找不到文档或读取失败安全返回 null，不向外抛出异常
      return null
    }
  }
  if (collectionHint) return { collection: collectionHint, post: await read(collectionHint) }
  const ordinary = await read('ss')
  return { collection: 'ss', post: ordinary }
}

function appealPostDecision(post) {
  const detail = post && post.ss_xx || {}
  return {
    schoolId: postSchoolId(post),
    authorId: targetAuthorId(post),
    status: post && post.status || null,
    moderationStatus: post && post.moderationStatus || null,
    moderationSource: post && post.moderationSource || null,
    moderatorUserId: post && (post.hostHiddenByUserId || detail.hostHiddenByUserId) || null,
    moderatedAt: post && post.moderatedAt || null,
    reportStatus: detail.reportStatus || null,
    reportCount: Number(Array.isArray(detail.jubao) && detail.jubao[1]) || 0
  }
}

function appealDecisionUnchanged(before, current) {
  return before && Object.keys(before).every(key => before[key] === current[key])
}

function appealFailure(code) {
  return Object.assign(new Error(code), { code })
}

async function readAppealedRestriction(collection, restrictionId) {
  try {
    const result = await collection.doc(restrictionId).get()
    return result.data || null
  } catch (error) {
    if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return null
    return null
  }
}

async function createAppeal(event, actor, role, requestId) {
  const targetId = event.targetUserId ? text(event.targetUserId, 128) : actor.userId
  if (targetId !== actor.userId && (!role || role.role !== 'hq_admin')) return fail('PERMISSION_DENIED', '只能为本人申诉', requestId)
  const reason = requiredReason(event.reason, '请填写申诉理由')
  if (!text(event.reason, 1000)) return fail('INVALID_ARGUMENT', reason, requestId)
  const duplicate = await alreadyDone(requestId, actor.userId)
  if (duplicate) return ok(Object.assign({}, duplicate, { duplicate: true }), requestId)

  const commentId = text(event.commentId, 128)
  const postId = text(event.postId, 128)
  let appealSchoolId = text(event.schoolId, 64)
  let originalModeratorUserId = null
  let postCollection = null
  let postDecision = null

  if (commentId) {
    const cRes = await db.collection('post_comments').doc(commentId).get().catch(() => ({ data: null }))
    const commentData = cRes.data
    if (!commentData) return fail('COMMENT_NOT_FOUND', '评论不存在', requestId)

    const isCommentAuthor = (
      (commentData.authorUserId && (targetId === commentData.authorUserId || actor.userId === commentData.authorUserId)) ||
      (commentData.identityId && (targetId === commentData.identityId || actor.userId === commentData.identityId)) ||
      (actor._openid && (actor._openid === commentData._openid || actor._openid === commentData.openid))
    )
    if (!isCommentAuthor && (!role || role.role !== 'hq_admin')) {
      return fail('PERMISSION_DENIED', '只能为自己的评论申诉', requestId)
    }

    if (commentData.status !== 'banned_by_admin' && commentData.status !== 'hidden') {
      return fail('INVALID_STATE', '该评论未被封禁或隐藏，无需申诉', requestId)
    }

    const actualPostId = commentData.postId || postId
    let postDoc = null
    if (actualPostId) {
      const pRes = await db.collection('ss').doc(actualPostId).get().catch(() => ({ data: null }))
      postDoc = pRes.data
    }
    appealSchoolId = commentData.schoolId || (postDoc && postSchoolId(postDoc)) || appealSchoolId
    if (!appealSchoolId) return fail('SCHOOL_SCOPE_DENIED', '缺少可信学校归属', requestId)

    const existingAppeal = await db.collection('appeals').where({
      targetUserId: actor.userId,
      commentId: commentId,
      status: 'pending'
    }).limit(1).get()
    if (existingAppeal.data && existingAppeal.data.length > 0) {
      return fail('APPEAL_ALREADY_PENDING', '该评论已有申诉正在处理中', requestId)
    }

    const appeal = {
      targetUserId: targetId,
      targetType: 'comment',
      commentId,
      postId: actualPostId || null,
      schoolId: appealSchoolId || null,
      commentContent: commentData.content || commentData.text || '',
      reason,
      evidence: safe(event.evidence || null),
      status: 'pending',
      createdBy: actor.userId,
      createdAt: Date.now(),
      requestId
    }

    let addedId = ''
    const actorRole = role || { role: 'user', schoolIds: [] }
    try {
      await db.runTransaction(async transaction => {
        const added = await transaction.collection('appeals').add({ data: appeal })
        addedId = added._id
        await appendLog(transaction, logData(actor, actorRole, 'createAppeal', requestId, { appealId: added._id, commentId }, null, { status: 'pending' }, '', { appealId: added._id, status: 'pending' }))
      })
    } catch (txErr) {
      const directRes = await db.collection('appeals').add({ data: appeal })
      addedId = directRes._id
      await db.collection('admin_logs').add({ data: logData(actor, actorRole, 'createAppeal', requestId, { appealId: addedId, commentId }, null, { status: 'pending' }, '', { appealId: addedId, status: 'pending' }) }).catch(() => {})
    }
    return ok({ appealId: addedId, status: 'pending', commentId }, requestId)
  }

  if (postId) {
    const target = await readAppealPost(postId, text(event.postCollection, 32))
    if (target.ambiguous) return fail('POST_TARGET_AMBIGUOUS', '帖子归属不明确', requestId)
    const postData = target.post
    if (!postData) return fail('POST_NOT_FOUND', '帖子不存在', requestId)
    const authorId = targetAuthorId(postData)

    const isPostOwner = (
      (authorId && (targetId === authorId || actor.userId === authorId)) ||
      (postData.userId && (targetId === postData.userId || actor.userId === postData.userId)) ||
      (postData.authorId && (targetId === postData.authorId || actor.userId === postData.authorId)) ||
      (postData.ss_xx && (targetId === postData.ss_xx.lzid || actor.userId === postData.ss_xx.lzid)) ||
      (actor._openid && (actor._openid === postData._openid || (postData.ss_xx && actor._openid === postData.ss_xx._openid)))
    )

    if (!isPostOwner && (!role || role.role !== 'hq_admin')) {
      return fail('PERMISSION_DENIED', '只能为自己的帖子申诉', requestId)
    }
    const isHidden = ['hidden', 'deleted'].includes(postData.status) ||
                     ['hidden', 'deleted'].includes(postData.moderationStatus) ||
                     Number(Array.isArray(postData.ss_xx && postData.ss_xx.jubao) && postData.ss_xx.jubao[1]) >= 10 ||
                     (postData.ss_xx && [false, 2].includes(postData.ss_xx.checked))
    if (!isHidden) return fail('INVALID_STATE', '该帖子未被隐藏或封禁，无需申诉', requestId)
    appealSchoolId = postSchoolId(postData)
    if (!appealSchoolId) return fail('SCHOOL_SCOPE_DENIED', '帖子缺少可信学校归属', requestId)

    originalModeratorUserId = (postData && (postData.hostHiddenByUserId || (postData.ss_xx && postData.ss_xx.hostHiddenByUserId))) || null
    postCollection = target.collection
    postDecision = appealPostDecision(postData)

    const existingAppeal = await db.collection('appeals').where({
      targetUserId: actor.userId,
      postId: postId,
      status: 'pending'
    }).limit(1).get()
    if (existingAppeal.data && existingAppeal.data.length > 0) {
      return fail('APPEAL_ALREADY_PENDING', '该帖子已有申诉正在处理中', requestId)
    }
  } else {
    const restrictionId = text(event.restrictionId, 128)
    if (!restrictionId) return fail('MANUAL_REVIEW_REQUIRED', '处罚关联不明确，须由总部人工核实', requestId)
    const restriction = await readAppealedRestriction(db.collection('user_restrictions'), restrictionId)
    if (!restriction || !text(restriction.userId, 128) || restriction.userId !== targetId)
      return fail('RESTRICTION_TARGET_MISMATCH', '处罚记录与申诉用户不一致', requestId)
    appealSchoolId = text(restriction.scopeSchoolId, 64)
  }

  const appeal = {
    targetUserId: targetId,
    targetType: postId ? 'post' : 'restriction',
    restrictionId: text(event.restrictionId, 128),
    postId: postId || null,
    postCollection,
    postDecision,
    schoolId: appealSchoolId || null,
    originalModeratorUserId: postId ? (originalModeratorUserId || null) : null,
    reason,
    evidence: safe(event.evidence || null),
    status: 'pending',
    createdBy: actor.userId,
    createdAt: Date.now(),
    requestId
  }
  let addedId = ''
  const actorRole = role || { role: 'user', schoolIds: [] }
  try {
    await db.runTransaction(async transaction => {
      const added = await transaction.collection('appeals').add({ data: appeal })
      addedId = added._id
      await appendLog(transaction, logData(actor, actorRole, 'createAppeal', requestId, { appealId: added._id }, null, { status: 'pending' }, '', { appealId: added._id, status: 'pending' }))
    })
  } catch (txErr) {
    console.warn('事务写入申诉失败，尝试直接写入 appeals 集合:', txErr)
    const directRes = await db.collection('appeals').add({ data: appeal })
    addedId = directRes._id
    await db.collection('admin_logs').add({ data: logData(actor, actorRole, 'createAppeal', requestId, { appealId: addedId }, null, { status: 'pending' }, '', { appealId: addedId, status: 'pending' }) }).catch(() => {})
  }
  return ok({ appealId: addedId, status: 'pending', postId: postId || null }, requestId)
}

async function getMyRestrictions(actor, requestId) {
  const result = await db.collection('user_restrictions').where({ userId: actor.userId }).orderBy('createdAt', 'desc').limit(100).get()
  return ok({ restrictions: (result.data || []).map(publicRestriction) }, requestId)
}

async function listMyAppeals(actor, requestId) {
  const result = await db.collection('appeals').where({ targetUserId: actor.userId }).orderBy('createdAt', 'desc').limit(100).get()
  return ok({ appeals: (result.data || []).map(item => safe({
    _id: item._id, restrictionId: item.restrictionId, targetType: item.targetType || (item.postId ? 'post' : 'restriction'),
    postId: item.postId || null, schoolId: item.schoolId || null, reason: item.reason, evidence: item.evidence,
    status: item.status, createdAt: item.createdAt, processedAt: item.processedAt, processReason: item.processReason
  })) }, requestId)
}

async function handleAppealsAction(event, actor, role, roleRecords, requestId, action) {
  const allowedSchools = await readAllowedSchools().catch(() => new Set())
  const validV2 = (roleRecords || []).filter(item => item && item.schemaVersion === 2 &&
    (item.role === 'hq_admin' || allowedSchools.has(item.schoolId)) && validV2Grant(item, actor.userId, Date.now()))
  const context = v2Context(validV2, actor.userId, '')
  const isHqAdmin = context.isHqAdmin
  const hostGrants = context.schools.filter(item => item.role === 'big_host')

  // 申诉统一由总部裁决：大主持/小主持均无申诉查看与处理权限
  if (!isHqAdmin) {
    return fail('PERMISSION_DENIED', '申诉统一由总部裁决', requestId)
  }

  if (action === 'listAppeals') {
    const requestedSchoolId = actionSchool(event)
    const where = {}
    if (event.status != null) {
      if (event.status !== 'pending') return fail('INVALID_ARGUMENT', '申诉状态无效', requestId)
      where.status = 'pending'
    }
    if (!isHqAdmin) {
      if (!requestedSchoolId || !hostGrants.some(g => g.schoolId === requestedSchoolId)) {
        return fail('SCHOOL_SCOPE_DENIED', '无该校申诉查看权限', requestId)
      }
      where.schoolId = requestedSchoolId
      where.targetType = _.in(['post', 'comment'])
    } else {
      if (requestedSchoolId && requestedSchoolId !== '*') {
        where.schoolId = requestedSchoolId
      }
    }
    const hasPagination = event.limit != null || event.skip != null
    const limit = hasPagination ? Math.min(Math.max(Number(event.limit) || 20, 1), 100) : 100
    const skip = Math.max(Number(event.skip) || 0, 0)
    let query = db.collection('appeals').where(where).orderBy('createdAt', 'desc')
    if (skip > 0) query = query.skip(skip)
    const result = await query.limit(limit).get()
    const appeals = (result.data || []).map(safe)
    const postIds = appeals.map(a => a.postId).filter(Boolean)
    if (postIds.length) {
      const postsMap = {}
      for (const col of POST_COLLECTIONS) {
        try {
          const pRes = await db.collection(col).where({ _id: _.in(postIds) }).limit(100).get()
          ;(pRes.data || []).forEach(p => {
            const detail = (p && p.ss_xx) || {}
            postsMap[p._id] = {
              postText: detail.nr || p.title || '',
              targetContent: detail.nr || p.title || '',
              postImages: Array.isArray(detail.tp) ? detail.tp.slice(0, 3) : [],
              authorName: detail.username || detail.name || '校园同学',
              collectionName: col,
              postSummary: {
                nr: detail.nr || p.title || '',
                tp: Array.isArray(detail.tp) ? detail.tp.slice(0, 3) : [],
                username: detail.username || detail.name || '校园同学'
              }
            }
          })
        } catch (_) {}
      }
      appeals.forEach(a => {
        if (a.postId && postsMap[a.postId]) {
          Object.assign(a, postsMap[a.postId])
        }
      })
    }

    // 丰富目标用户资料（用于展示与点击查看用户主页）
    const userIds = Array.from(new Set(appeals.map(a => a.targetUserId || a.createdBy).filter(Boolean)))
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
        appeals.forEach(a => {
          const uid = a.targetUserId || a.createdBy
          if (uid && usersMap[uid]) {
            a.targetUserInfo = usersMap[uid]
          }
        })
      } catch (_) {}
    }

    // 丰富处罚背景信息
    const restrictionIds = Array.from(new Set(appeals.map(a => a.restrictionId).filter(Boolean)))
    if (restrictionIds.length) {
      try {
        const rRes = await db.collection('user_restrictions').where({ _id: _.in(restrictionIds) }).limit(100).get()
        const rMap = {}
        ;(rRes.data || []).forEach(r => {
          rMap[r._id] = {
            _id: r._id,
            type: r.type,
            reason: r.reason || '',
            active: r.active === true,
            createdAt: r.createdAt
          }
        })
        appeals.forEach(a => {
          if (a.restrictionId && rMap[a.restrictionId]) {
            a.restrictionDetail = rMap[a.restrictionId]
          }
        })
      } catch (_) {}
    }

    const keyword = text(event.keyword, 50).trim().toLowerCase()
    if (keyword) {
      const matched = appeals.filter(item => {
        const textContent = [
          item.reason,
          item.postText,
          item.targetContent,
          item.schoolId,
          item.targetType,
          item.targetUserInfo && item.targetUserInfo.nickName,
          item.restrictionDetail && item.restrictionDetail.reason
        ].filter(Boolean).join(' ').toLowerCase()
        return textContent.indexOf(keyword) !== -1
      })
      return ok({ appeals: matched }, requestId)
    }

    return ok({ appeals }, requestId)
  }

  const appealId = text(event.appealId, 128)
  const decision = ['approved', 'rejected'].includes(event.status) ? event.status : ''
  if (!appealId || !decision) return fail('INVALID_ARGUMENT', '申诉参数无效', requestId)

  const appealResult = await db.collection('appeals').doc(appealId).get().catch(() => ({ data: null }))
  const appealData = appealResult.data
  if (!appealData) return fail('APPEAL_NOT_FOUND', '申诉不存在', requestId)

  // 治理硬约束：处罚人不能复核自己做出的处罚，必须转交总部
  if (!isHqAdmin) {
    let decisionMaker = text(appealData.originalModeratorUserId, 128)
    try {
      if (!decisionMaker && appealData.restrictionId) {
        const rRes = await db.collection('user_restrictions').doc(String(appealData.restrictionId)).get()
        decisionMaker = (rRes && rRes.data && rRes.data.createdBy) || ''
      } else if (!decisionMaker && appealData.commentId) {
        const cRes = await db.collection('post_comments').doc(String(appealData.commentId)).get()
        decisionMaker = (cRes && cRes.data && cRes.data.bannedBy) || ''
      } else if (!decisionMaker && appealData.postId) {
        const pRes = await db.collection('ss').doc(String(appealData.postId)).get().catch(() => ({ data: null }))
        const post = (pRes && pRes.data) || {}
        decisionMaker = post.hostHiddenByUserId || post.bannedBy || post.moderatedBy || ''
      }
    } catch (_) {}
    if (decisionMaker && decisionMaker === actor.userId) {
      return fail('SELF_REVIEW_FORBIDDEN', '不能复核自己做出的处罚，请转交总部处理', requestId)
    }
  }

  const isCommentAppeal = appealData.targetType === 'comment' || (!appealData.postId && !!appealData.commentId) || (appealData.targetType === 'comment' && !!appealData.commentId)

  if (isCommentAppeal) {
    const appealSchoolId = appealData.schoolId || ''
    if (!isHqAdmin) {
      if (!appealSchoolId || !hostGrants.some(g => g.schoolId === appealSchoolId)) {
        return fail('SCHOOL_SCOPE_DENIED', '无权处理该校评论申诉', requestId)
      }
    }

    if (appealData.status !== 'pending') {
      if (appealData.status === decision) return ok({ appealId, status: decision, duplicate: true }, requestId)
      return fail('ALREADY_RESOLVED', '该申诉已被处理', requestId)
    }

    const reason = text(event.reason, 500)
    const now = Date.now()
    const commentId = appealData.commentId

    if (decision === 'approved') {
      await db.runTransaction(async transaction => {
        const cRes = await transaction.collection('post_comments').doc(commentId).get().catch(() => ({ data: null }))
        const curComment = cRes && cRes.data
        if (!curComment) throw new Error('COMMENT_NOT_FOUND')

        if (curComment.status === 'banned_by_admin' || curComment.status === 'hidden') {
          await transaction.collection('post_comments').doc(commentId).update({
            data: {
              status: 'normal',
              userDeleted: false,
              restoredAt: now,
              restoredBy: actor.userId,
              updatedAt: now
            }
          })

          if (curComment.postId) {
            await transaction.collection('ss').doc(curComment.postId).update({
              data: { 'ss_xx.huifunb': _.inc(1), updatedAt: now }
            }).catch(() => {})
          }
          if (curComment.level === 2 && curComment.rootCommentId) {
            await transaction.collection('post_comments').doc(curComment.rootCommentId).update({
              data: { replyCount: _.inc(1), updatedAt: now }
            }).catch(() => {})
          }
        }

        await transaction.collection('appeals').doc(appealId).update({
          data: {
            status: 'approved',
            processReason: reason || '申诉通过，已恢复展示',
            resolvedAt: now,
            resolvedBy: actor.userId
          }
        })

        await appendLog(transaction, logData(actor, { role: isHqAdmin ? 'hq_admin' : 'big_host' }, 'processAppeal', requestId, { appealId, commentId, targetType: 'comment' }, { status: 'pending' }, { status: 'approved' }, appealSchoolId, { success: true }))
      })

      notifyUserCommentAppealResult(db, _, {
        targetUserId: appealData.targetUserId || appealData.createdBy,
        commentId,
        postId: appealData.postId,
        appealId,
        decision: 'approved',
        reason: reason || '经复核符合规范，已恢复展示',
        schoolId: appealSchoolId,
        now
      }).catch(() => {})

      return ok({ appealId, status: 'approved', commentId }, requestId)
    } else {
      await db.collection('appeals').doc(appealId).update({
        data: {
          status: 'rejected',
          processReason: reason || '未符合解除条件，维持原有下架决定',
          resolvedAt: now,
          resolvedBy: actor.userId
        }
      })
      await db.collection('admin_logs').add({
        data: logData(actor, { role: isHqAdmin ? 'hq_admin' : 'big_host' }, 'processAppeal', requestId, { appealId, commentId, targetType: 'comment' }, { status: 'pending' }, { status: 'rejected' }, appealSchoolId, { success: true })
      }).catch(() => {})

      notifyUserCommentAppealResult(db, _, {
        targetUserId: appealData.targetUserId || appealData.createdBy,
        commentId,
        postId: appealData.postId,
        appealId,
        decision: 'rejected',
        reason: reason || '未符合解除条件，维持原有下架决定',
        schoolId: appealSchoolId,
        now
      }).catch(() => {})

      return ok({ appealId, status: 'rejected', commentId }, requestId)
    }
  }

  const isPostAppeal = appealData.targetType === 'post' || !!appealData.postId
  if (isPostAppeal && !appealData.postId) return fail('POST_NOT_FOUND', '申诉缺少目标帖子', requestId)
  let target = null
  let currentDecision = null
  if (isPostAppeal) {
    target = await readAppealPost(appealData.postId, appealData.postCollection)
    if (target.ambiguous || !target.post || !postSchoolId(target.post))
      return fail('MANUAL_REVIEW_REQUIRED', '目标帖子不明确，须由总部人工核实', requestId)
    currentDecision = appealPostDecision(target.post)
    if (target.collection !== 'ss' || !ordinaryHostPost(target.post))
      return fail('MANUAL_REVIEW_REQUIRED', '该内容暂不支持自动裁决', requestId)
  }
  const appealSchoolId = isPostAppeal ? currentDecision.schoolId : (appealData.schoolId || '')

  if (!isHqAdmin) {
    if (!isPostAppeal) return fail('PERMISSION_DENIED', '账号处罚申诉须由总部处理', requestId)
    if (!appealSchoolId || !hostGrants.some(g => g.schoolId === appealSchoolId)) {
      return fail('SCHOOL_SCOPE_DENIED', '无权处理该校申诉', requestId)
    }
  }

  if (isPostAppeal) {
    let originalModeratorUserId = appealData.originalModeratorUserId
    if (originalModeratorUserId && currentDecision.moderatorUserId &&
        originalModeratorUserId !== currentDecision.moderatorUserId)
      return fail('POST_STATE_CHANGED', '原处理人记录与当前帖子不一致', requestId)
    originalModeratorUserId = originalModeratorUserId || currentDecision.moderatorUserId
    const automaticReport = !originalModeratorUserId && currentDecision.reportCount >= 10 &&
      currentDecision.moderationSource === 'report_threshold'
    if (!originalModeratorUserId && !automaticReport && !isHqAdmin && !hostGrants.some(g => g.schoolId === appealSchoolId))
      return fail('MANUAL_REVIEW_REQUIRED', '历史处理人无法确认，须由总部人工核实', requestId)
  }

  if (appealData.status !== 'pending') {
    if (appealData.status === decision) return ok({ appealId, status: decision, duplicate: true }, requestId)
    return fail('ALREADY_RESOLVED', '该申诉已被处理', requestId)
  }

  let appealedRestriction = null
  if (!isPostAppeal) {
    if ((appealData.targetType && appealData.targetType !== 'restriction') ||
        !text(appealData.restrictionId, 128) || !text(appealData.targetUserId, 128))
      return fail('MANUAL_REVIEW_REQUIRED', '历史处罚关联不明确，须由总部人工核实', requestId)
    appealedRestriction = await readAppealedRestriction(db.collection('user_restrictions'), appealData.restrictionId)
    if (!appealedRestriction || !text(appealedRestriction.userId, 128) ||
        appealedRestriction.userId !== appealData.targetUserId)
      return fail('MANUAL_REVIEW_REQUIRED', '处罚记录与申诉无法可靠关联，须由总部人工核实', requestId)
    if (decision === 'approved' && appealedRestriction.active !== true)
      return fail('RESTRICTION_STATE_CHANGED', '该处罚已解除，请人工核实', requestId)
  }

  if (isPostAppeal && (appealData.schoolId !== currentDecision.schoolId ||
      appealData.targetUserId !== currentDecision.authorId ||
      (appealData.postDecision && !appealDecisionUnchanged(appealData.postDecision, currentDecision)) ||
      (!appealData.postDecision && (!currentDecision.moderatedAt || !appealData.createdAt ||
        currentDecision.moderatedAt > appealData.createdAt))))
    return fail('POST_STATE_CHANGED', '帖子处理决定已变化，请人工核实', requestId)
  if (isPostAppeal && (currentDecision.status !== 'hidden' || currentDecision.moderationStatus !== 'hidden'))
    return fail('MANUAL_REVIEW_REQUIRED', '帖子当前并非明确隐藏状态，须由总部人工核实', requestId)

  const processReason = text(event.reason, 1000)
  if (!processReason) return fail('INVALID_ARGUMENT', '请填写申诉处理理由', requestId)

  const now = Date.now()
  const actorRole = isHqAdmin ? { role: 'hq_admin' } : { role: 'big_host' }

  const postToRestore = target && target.post
  if (decision === 'approved' && isPostAppeal) {
    if (currentDecision.status !== 'hidden' || currentDecision.moderationStatus !== 'hidden')
      return fail('INVALID_STATE', '仅可恢复当前隐藏的普通帖子', requestId)
    const source = currentDecision.moderationSource
    const hostSource = (source === 'host_action' || source === 'small_host_suggestion') &&
      ['big_host', 'hq_admin'].includes(postToRestore.hostHiddenByRole)
    const reportSource = currentDecision.reportCount >= 10 && source === 'report_threshold'
    // 兼容修复前的举报下架记录：旧版 resolveReport 没有写 moderationSource，
    // 但会写 ss_xx.reportStatus='resolved'。总部可凭该处置痕迹人工恢复。
    const legacyReportSource = isHqAdmin && !source && currentDecision.reportStatus === 'resolved'
    if (!hostSource && !reportSource && !legacyReportSource)
      return fail('MANUAL_REVIEW_REQUIRED', '隐藏来源不明确，须由总部人工核实', requestId)
    if (!isHqAdmin && postToRestore.hostHiddenByRole === 'hq_admin') {
      return fail('PERMISSION_DENIED', '总部管理员隐藏的帖子须由总部恢复', requestId)
    }
  }

  const result = { appealId, status: decision, postId: appealData.postId || null }
  let notifiedOwner = ''

  try {
    await db.runTransaction(async transaction => {
      const latestAppeal = await transaction.collection('appeals').doc(appealId).get()
      if (!latestAppeal.data || latestAppeal.data.status !== 'pending') throw appealFailure('ALREADY_RESOLVED')
      if (!isPostAppeal && (latestAppeal.data.restrictionId !== appealData.restrictionId ||
          latestAppeal.data.targetUserId !== appealData.targetUserId ||
          latestAppeal.data.targetType !== appealData.targetType || !!latestAppeal.data.postId))
        throw appealFailure('RESTRICTION_STATE_CHANGED')
      if (!isPostAppeal) {
        const latestRestriction = await readAppealedRestriction(transaction.collection('user_restrictions'), appealData.restrictionId)
        if (!latestRestriction || latestRestriction.userId !== appealData.targetUserId ||
            latestRestriction.userId !== appealedRestriction.userId)
          throw appealFailure('RESTRICTION_STATE_CHANGED')
        if (decision === 'approved' && latestRestriction.active !== true)
          throw appealFailure('RESTRICTION_STATE_CHANGED')
      }
      if (isPostAppeal) {
        const latestPost = await transaction.collection('ss').doc(appealData.postId).get()
        if (!latestPost.data || !appealDecisionUnchanged(currentDecision, appealPostDecision(latestPost.data)) ||
            !ordinaryHostPost(latestPost.data) ||
            latestPost.data.status !== 'hidden' || latestPost.data.moderationStatus !== 'hidden')
          throw appealFailure('POST_STATE_CHANGED')
      }
      await transaction.collection('appeals').doc(appealId).update({
        data: {
          status: decision,
          processedBy: actor.userId,
          processedByRole: actorRole.role,
          processedAt: now,
          processReason
        }
      })

      if (decision === 'approved' && !isPostAppeal) {
        await transaction.collection('user_restrictions').doc(appealData.restrictionId).update({
          data: { active: false, endedAt: now, endedBy: actor.userId, updatedAt: now }
        })
      }

      if (isPostAppeal) {
        if (decision === 'approved') {
          await transaction.collection('ss').doc(appealData.postId).update({
            data: {
              status: 'active', moderationStatus: 'active',
              hostHiddenByRole: null, hostHiddenByUserId: null,
              moderationSource: null, moderationReasonPublic: null,
              restoredAt: now, updatedAt: now,
              'ss_xx.isModeratedHidden': false, 'ss_xx.moderationNotice': ''
            }
          })
        }
      }

      await appendLog(transaction, logData(actor, actorRole, action, requestId,
        isPostAppeal ? { appealId, postId: appealData.postId || null } : { appealId, restrictionId: appealData.restrictionId },
        isPostAppeal ? { status: appealData.status } : { status: appealData.status, restrictionActive: appealedRestriction.active },
        isPostAppeal ? { status: decision } : { status: decision, restrictionActive: decision === 'approved' ? false : appealedRestriction.active },
        appealSchoolId, result))
    })
  } catch (error) {
    if (error && ['ALREADY_RESOLVED', 'POST_STATE_CHANGED', 'RESTRICTION_STATE_CHANGED'].includes(error.code))
      return fail(error.code, '申诉或帖子状态已变化，请刷新后重试', requestId)
    throw error
  }

  if (isPostAppeal && appealData.postId) {
    await syncAuthorModerationState(db, _, {
      postId: appealData.postId,
      authorId: appealData.targetUserId || (postToRestore && targetAuthorId(postToRestore)),
      action: 'processAppeal',
      decision,
      appealId,
      reason: processReason,
      schoolId: appealSchoolId,
      now
    })
  } else if (!isPostAppeal) {
    await notifyUserAppealResult(db, _, {
      targetUserId: appealData.targetUserId || appealData.createdBy,
      appealId,
      decision,
      reason: processReason,
      restrictionId: appealData.restrictionId,
      schoolId: appealSchoolId,
      now
    })
  }

  return ok(result, requestId)
}

async function checkRestriction(event, actor, role, requestId) {
  const targetId = text(event.userId || event.targetUserId, 128) || actor.userId
  const requestedSchoolId = text(event.schoolId, 64)
  if (targetId !== actor.userId && (!role || (role.role !== 'hq_admin' && scopeError(role, 'getUser', requestedSchoolId)))) return fail('PERMISSION_DENIED', '只能查询本人限制', requestId)
  const target = await getUser(targetId)
  if (!target) return fail('USER_NOT_FOUND', '用户不存在', requestId)
  if (!target.userId) return fail('USER_ID_MISSING', '目标用户缺少永久 ID', requestId)
  const now = Date.now()
  const result = await db.collection('user_restrictions').where({ userId: target.userId, active: true }).limit(100).get()
  const type = text(event.type, 32)
  const restrictions = (result.data || []).filter(item => {
    const expiresAt = Number(item.expiresAt)
    const inTime = !expiresAt || expiresAt > now
    const inSchool = item.scopeSchoolId === '*' || !requestedSchoolId || item.scopeSchoolId === requestedSchoolId
    const inType = !type || item.type === type || item.type === 'both' || item.type === 'global_ban' || item.type === 'emergency_freeze'
    return inTime && inSchool && inType
  }).map(publicRestriction)
  return ok({ restricted: restrictions.length > 0, restrictions }, requestId)
}

async function listUsers(event, role, requestId) {
  const schoolId = actionSchool(event)
  const denied = scopeError(role, 'listUsers', schoolId)
  if (denied) return fail(denied, '无权访问该学校', requestId)
  const limit = Math.min(Math.max(Number(event.limit) || 20, 1), 100)
  const skip = Math.max(Number(event.skip) || 0, 0)
  const keyword = text(event.keyword, 64)
  let where = {}
  if (keyword) {
    const regexp = '.*' + keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '.*'
    where = _.or([
      { 'userinfo.username': db.RegExp({ regexp, options: 'i' }) },
      { schoolId: db.RegExp({ regexp, options: 'i' }) }
    ])
  }
  const result = await db.collection('users').where(schoolWhere(schoolId, where))
    .orderBy('logintime', 'desc').skip(skip).limit(limit)
    .field({ userId: true, schoolId: true, 'userinfo.username': true, 'userinfo.userphoto': true, 'userinfo.gender': true, logintime: true, createdAt: true }).get()
  const users = (result.data || []).map(safeUser)
  // 发帖数改为实时聚合，替代 users.wenzhang 内嵌索引
  try {
    const $ = db.command.aggregate
    const ids = users.map(item => item.userId).filter(Boolean)
    if ($ && typeof $.sum === 'function' && ids.length) {
      const agg = await db.collection('ss').aggregate()
        .match({ authorId: _.in(ids) })
        .group({ _id: '$authorId', count: $.sum(1) })
        .end()
      const countMap = {}
      ;((agg && agg.list) || []).forEach(row => { countMap[row._id] = Number(row.count) || 0 })
      users.forEach(item => { item.postCount = countMap[item.userId] || 0 })
    }
  } catch (_) {}
  return ok({ users, schoolId }, requestId)
}

module.exports = { readAppealPost, appealPostDecision, appealDecisionUnchanged, appealFailure, readAppealedRestriction, createAppeal, getMyRestrictions, listMyAppeals, handleAppealsAction, checkRestriction, listUsers }
