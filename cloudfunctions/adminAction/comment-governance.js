const commentCount = require('./lib/comment-count')

function createCommentGovernance(deps) {
  const {
    db, _, text, fail, ok, postSchoolId, actionSchool,
    readAllowedSchools, v2Context, roleForSchool, scopeError,
    appendLog, logData, notifyCommentAuthorModerated
  } = deps

  async function handleHideCommentV2(event, actor, role, roleRecords, requestId) {
    const collectionName = 'ss'
    const reason = text(event.reason, 500)
    if (!reason) return fail('INVALID_ARGUMENT', '请填写删除理由', requestId)

    const requestedPostId = text(event.postId, 128)
    let prePost = null
    let commentNoticePayload = null
    if (requestedPostId) {
      const postResult = await db.collection(collectionName).doc(requestedPostId).get().catch(() => ({ data: null }))
      prePost = postResult && postResult.data
    }

    const isReplyAction = Boolean(event.id1 && event.time1)
    let commentDoc = null
    let commentId = text(event.commentId || event.pinglunID || event.id, 128)

    if (isReplyAction) {
      const targetSub = await db.collection('post_comments').where(Object.assign(
        { authorUserId: event.id1 },
        requestedPostId ? { postId: requestedPostId } : {}
      )).limit(10).get().catch(() => ({ data: [] }))
      const subFound = (targetSub.data || []).find(c => Number(c.createdAt) === Number(event.time1) || String(c._id).includes(String(event.time1)))

      if (subFound) {
        commentDoc = subFound
        commentId = subFound._id
      }
      if (!commentDoc) {
        return fail('REPLY_NOT_FOUND', '回复不存在', requestId)
      }
    } else {
      if (!commentId && event.id0 && event.time) {
        const matched = await db.collection('post_comments').where(Object.assign(
          { authorUserId: event.id0 },
          requestedPostId ? { postId: requestedPostId } : {}
        )).limit(10).get().catch(() => ({ data: [] }))
        const foundComment = (matched.data || []).find(c => Number(c.createdAt) === Number(event.time) || String(c._id).includes(String(event.time)))
        if (foundComment) {
          commentId = foundComment._id
        } else {
          commentId = `${requestedPostId || 'post'}_${event.id0}_${event.time}`
        }
      }

      if (!commentId) return fail('INVALID_ARGUMENT', '缺少评论 ID', requestId)

      let commentRes = await db.collection('post_comments').doc(commentId).get().catch(error => {
        if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
        throw error
      })
      commentDoc = commentRes && commentRes.data
      if (!commentDoc) return fail('COMMENT_NOT_FOUND', '评论不存在', requestId)
    }

    const actualPostId = text(commentDoc.postId, 128)
    if (requestedPostId && requestedPostId !== actualPostId) {
      return fail('POST_MISMATCH', '评论与帖子不匹配', requestId)
    }

    const post = (prePost && prePost._id === actualPostId) ? prePost : (await db.collection(collectionName).doc(actualPostId).get().catch(() => ({ data: null }))).data
    if (!post) return fail('POST_NOT_FOUND', '帖子不存在', requestId)

    const realSchoolId = postSchoolId(post) || commentDoc.schoolId || ''
    if (!realSchoolId) return fail('INVALID_SCHOOL', '帖子所属学校无效', requestId)

    const requestedSchoolId = actionSchool(event)
    if (requestedSchoolId && requestedSchoolId !== realSchoolId) {
      return fail('SCHOOL_SCOPE_DENIED', '帖子学校不匹配', requestId)
    }

    const allowedSchools = await readAllowedSchools().catch(() => new Set())
    const v2 = v2Context((roleRecords || []).filter(item => item && item.schemaVersion === 2 &&
      (item.role === 'hq_admin' || allowedSchools.has(item.schoolId))), actor.userId, realSchoolId)

    const isHq = v2.isHqAdmin === true
    const isBigHostHere = Boolean(realSchoolId && v2.schools && v2.schools.some(s => s.schoolId === realSchoolId && s.role === 'big_host'))
    const hasLegacyPerm = Boolean(role && realSchoolId && scopeError(role, 'deleteComment', realSchoolId) === '')

    if (!isHq && !isBigHostHere && !hasLegacyPerm) {
      const isSmallHostHere = Boolean(realSchoolId && v2.schools && v2.schools.some(s => s.schoolId === realSchoolId && s.role === 'small_host'))
      if (isSmallHostHere) {
        return fail('PERMISSION_DENIED', '小主持人无权直接删除评论', requestId)
      }
      const hasHostOtherSchool = v2.schools && v2.schools.length > 0
      if (hasHostOtherSchool) {
        return fail('SCHOOL_SCOPE_DENIED', '无权跨校治理评论', requestId)
      }
      return fail('PERMISSION_DENIED', '无权执行评论治理操作', requestId)
    }

    const actorRole = isHq ? { role: 'hq_admin' } : (roleForSchool(role, realSchoolId) || { role: 'big_host' })
    const now = Date.now()

    try {
      let outcome = null
      await db.runTransaction(async transaction => {
        const currentPostRes = await transaction.collection(collectionName).doc(actualPostId).get()
        const currentPost = currentPostRes.data
        if (!currentPost) throw new Error('POST_NOT_FOUND')
        if (postSchoolId(currentPost) !== realSchoolId) throw new Error('POST_STATE_CHANGED')

        const currentCommentRes = await transaction.collection('post_comments').doc(commentId).get().catch(err => {
          if (err && (err.code === 'DOCUMENT_NOT_FOUND' || err.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
          throw err
        })
        let targetComment = (currentCommentRes && currentCommentRes.data) || commentDoc
        if (!targetComment) throw new Error('COMMENT_NOT_FOUND')

        const curHuifunb = Number(currentPost.ss_xx && currentPost.ss_xx.huifunb || 0)

        if (targetComment.status === 'banned_by_admin') {
          outcome = {
            deleted: targetComment.level === 1 ? 'comment' : 'reply',
            postId: actualPostId,
            commentId,
            schoolId: realSchoolId,
            level: targetComment.level,
            status: 'banned_by_admin',
            removedCount: 0,
            nextTotal: curHuifunb,
            idempotent: true
          }
          return
        }

        const isMask = Boolean(targetComment.isMask)
        const beforeSnapshot = {
          commentId: targetComment._id,
          postId: targetComment.postId,
          level: targetComment.level,
          status: targetComment.status,
          content: targetComment.content,
          isMask,
          identityId: targetComment.identityId || ''
        }
        if (!isMask) {
          beforeSnapshot.authorUserId = targetComment.authorUserId || ''
          beforeSnapshot.userId = targetComment.authorUserId || ''
        }

        let removedCount = 0
        if (targetComment.level === 1) {
          const activeReplyCount = Math.max(0, Number(targetComment.replyCount || 0))
          if (targetComment.status === 'normal') {
            removedCount = 1 + activeReplyCount
          } else if (targetComment.status === 'deleted_by_user') {
            removedCount = activeReplyCount
          }

          if (curHuifunb < removedCount) throw new Error('COUNTER_INCONSISTENT')
          const nextHuifunb = Math.max(0, curHuifunb - removedCount)

          const wasUserDeleted = targetComment.status === 'deleted_by_user' || targetComment.userDeleted === true

          await transaction.collection('post_comments').doc(commentId).update({
            data: {
              status: 'banned_by_admin',
              userDeleted: wasUserDeleted,
              bannedAt: now,
              bannedBy: actor.userId,
              bannedReason: reason,
              updatedAt: now
            }
          }).catch(async (upErr) => {
            if (upErr && (upErr.code === 'DOCUMENT_NOT_FOUND' || upErr.code === 'DATABASE_DOCUMENT_NOT_EXIST')) {
              await transaction.collection('post_comments').doc(commentId).set({
                data: Object.assign({}, targetComment, {
                  status: 'banned_by_admin',
                  userDeleted: wasUserDeleted,
                  bannedAt: now,
                  bannedBy: actor.userId,
                  bannedReason: reason,
                  updatedAt: now
                })
              })
            } else {
              throw upErr
            }
          })

          const postUpdates = Object.assign(
            { updatedAt: now },
            commentCount.postCommentCountPatch(_, curHuifunb, nextHuifunb)
          )
          if (currentPost.pinnedCommentId === commentId) {
            postUpdates.pinnedCommentId = null
          }

          await transaction.collection(collectionName).doc(actualPostId).update({
            data: postUpdates
          })

          outcome = {
            deleted: 'comment',
            postId: actualPostId,
            commentId,
            schoolId: realSchoolId,
            level: 1,
            status: 'banned_by_admin',
            removedCount,
            nextTotal: nextHuifunb
          }
        } else {
          const rootCommentId = targetComment.rootCommentId
          if (!rootCommentId) throw new Error('CORRUPTED_COMMENT_DATA')

          const currentRootRes = await transaction.collection('post_comments').doc(rootCommentId).get().catch(err => {
            if (err && (err.code === 'DOCUMENT_NOT_FOUND' || err.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
            throw err
          })
          const currentRoot = currentRootRes && currentRootRes.data

          const wasReplyNormal = targetComment.status === 'normal'
          let nextReplyCount = 0
          if (currentRoot) {
            const curReplyCount = Math.max(0, Number(currentRoot.replyCount || 0))
            if (wasReplyNormal) {
              if (curReplyCount < 1) throw new Error('COUNTER_INCONSISTENT')
              nextReplyCount = curReplyCount - 1
            } else {
              nextReplyCount = curReplyCount
            }
          }

          let nextHuifunb = curHuifunb
          if (wasReplyNormal && (!currentRoot || currentRoot.status === 'normal' || currentRoot.status === 'deleted_by_user')) {
            removedCount = 1
            if (curHuifunb < 1) throw new Error('COUNTER_INCONSISTENT')
            nextHuifunb = curHuifunb - 1
          } else {
            removedCount = 0
          }

          await transaction.collection('post_comments').doc(commentId).update({
            data: {
              status: 'banned_by_admin',
              bannedAt: now,
              bannedBy: actor.userId,
              bannedReason: reason,
              updatedAt: now
            }
          }).catch(async (upErr) => {
            if (upErr && (upErr.code === 'DOCUMENT_NOT_FOUND' || upErr.code === 'DATABASE_DOCUMENT_NOT_EXIST')) {
              await transaction.collection('post_comments').doc(commentId).set({
                data: Object.assign({}, targetComment, {
                  status: 'banned_by_admin',
                  bannedAt: now,
                  bannedBy: actor.userId,
                  bannedReason: reason,
                  updatedAt: now
                })
              })
            } else {
              throw upErr
            }
          })

          if (currentRoot && nextReplyCount !== currentRoot.replyCount) {
            await transaction.collection('post_comments').doc(rootCommentId).update({
              data: {
                replyCount: nextReplyCount,
                updatedAt: now
              }
            })
          }

          const postUpdates = Object.assign(
            { updatedAt: now },
            commentCount.postCommentCountPatch(_, curHuifunb, nextHuifunb)
          )

          await transaction.collection(collectionName).doc(actualPostId).update({
            data: postUpdates
          })

          outcome = {
            deleted: 'reply',
            postId: actualPostId,
            commentId,
            schoolId: realSchoolId,
            level: 2,
            rootCommentId,
            status: 'banned_by_admin',
            removedCount,
            nextTotal: nextHuifunb
          }
        }

        const logTarget = {
          postId: actualPostId,
          commentId,
          level: targetComment.level,
          commentType: targetComment.level === 1 ? 'comment' : 'reply',
          targetIdentityId: beforeSnapshot.identityId || beforeSnapshot.authorUserId,
          isMask: beforeSnapshot.isMask,
          reason
        }

        await appendLog(transaction, logData(
          actor,
          actorRole,
          event.action || 'hideComment',
          requestId,
          logTarget,
          beforeSnapshot,
          { status: 'banned_by_admin', removedCount, nextTotal: outcome.nextTotal },
          realSchoolId,
          { success: true, removedCount, nextTotal: outcome.nextTotal }
        ))

        // 违规删除评论：给作者发一条站内通知（含删除原因与评论内容）
        commentNoticePayload = {
          authorUserId: targetComment.authorUserId || beforeSnapshot.authorUserId || '',
          commentId,
          postId: actualPostId,
          postTitle: (prePost && prePost.ss_xx && (prePost.ss_xx.nr || prePost.ss_xx.zbtitle)) || '',
          commentContent: targetComment.content || '',
          reason,
          isReply: targetComment.level === 2,
          targetName: '',
          imgs: Array.isArray(targetComment.images) ? targetComment.images : [],
          schoolId: realSchoolId,
          now
        }
      })

      if (commentNoticePayload && commentNoticePayload.authorUserId && typeof notifyCommentAuthorModerated === 'function') {
        notifyCommentAuthorModerated(db, _, commentNoticePayload).catch(() => {})
      }

      return ok(outcome, requestId)
    } catch (txError) {
      if (txError && txError.message === 'COMMENT_NOT_FOUND') {
        return fail('COMMENT_NOT_FOUND', '评论不存在或已被删除', requestId)
      }
      if (txError && txError.message === 'ROOT_COMMENT_NOT_FOUND') {
        return fail('ROOT_COMMENT_NOT_FOUND', '所属一级评论不存在', requestId)
      }
      if (txError && txError.message === 'POST_NOT_FOUND') {
        return fail('POST_NOT_FOUND', '帖子不存在', requestId)
      }
      if (txError && txError.message === 'POST_STATE_CHANGED') {
        return fail('POST_STATE_CHANGED', '帖子状态已变化，请刷新重试', requestId)
      }
      if (txError && txError.message === 'COUNTER_INCONSISTENT') {
        return fail('COUNTER_INCONSISTENT', '计数状态不一致，操作已终止', requestId)
      }
      throw txError
    }
  }

  async function handleRestoreCommentV2(event, actor, role, roleRecords, requestId) {
    const commentId = text(event.commentId || event.pinglunID || event.id, 128)
    if (!commentId) return fail('INVALID_ARGUMENT', '缺少评论 ID', requestId)
    const reason = text(event.reason, 500)
    if (!reason) return fail('INVALID_ARGUMENT', '请填写恢复理由', requestId)

    const commentRes = await db.collection('post_comments').doc(commentId).get().catch(error => {
      if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
      throw error
    })
    const commentDoc = commentRes && commentRes.data
    if (!commentDoc) return fail('COMMENT_NOT_FOUND', '评论不存在', requestId)

    if (commentDoc.status === 'deleted_by_user') {
      return fail('CANNOT_RESTORE_USER_DELETED', '无法恢复用户已自删的评论', requestId)
    }

    const actualPostId = text(commentDoc.postId, 128)
    const requestedPostId = text(event.postId, 128)
    if (requestedPostId && requestedPostId !== actualPostId) {
      return fail('POST_MISMATCH', '评论与帖子不匹配', requestId)
    }

    const collectionName = 'ss'
    const postResult = await db.collection(collectionName).doc(actualPostId).get().catch(error => {
      if (error && (error.code === 'DOCUMENT_NOT_FOUND' || error.code === 'DATABASE_DOCUMENT_NOT_EXIST')) return { data: null }
      throw error
    })
    const post = postResult && postResult.data
    if (!post) return fail('POST_NOT_FOUND', '帖子不存在', requestId)

    const realSchoolId = postSchoolId(post)
    if (!realSchoolId) return fail('INVALID_SCHOOL', '帖子所属学校无效', requestId)

    const requestedSchoolId = actionSchool(event)
    if (requestedSchoolId && requestedSchoolId !== realSchoolId) {
      return fail('SCHOOL_SCOPE_DENIED', '帖子学校不匹配', requestId)
    }

    const allowedSchools = await readAllowedSchools().catch(() => new Set())
    const v2 = v2Context((roleRecords || []).filter(item => item && item.schemaVersion === 2 &&
      (item.role === 'hq_admin' || allowedSchools.has(item.schoolId))), actor.userId, realSchoolId)

    const isHq = v2.isHqAdmin === true
    const isBigHostHere = v2.schools && v2.schools.some(s => s.schoolId === realSchoolId && s.role === 'big_host')
    const hasLegacyPerm = role && scopeError(role, 'deleteComment', realSchoolId) === ''

    if (!isHq && !isBigHostHere && !hasLegacyPerm) {
      const isSmallHostHere = v2.schools && v2.schools.some(s => s.schoolId === realSchoolId && s.role === 'small_host')
      if (isSmallHostHere) {
        return fail('PERMISSION_DENIED', '小主持人无权直接管理评论', requestId)
      }
      const hasHostOtherSchool = v2.schools && v2.schools.length > 0
      if (hasHostOtherSchool) {
        return fail('SCHOOL_SCOPE_DENIED', '无权跨校治理评论', requestId)
      }
      return fail('PERMISSION_DENIED', '无权执行评论治理操作', requestId)
    }

    const actorRole = isHq ? { role: 'hq_admin' } : (roleForSchool(role, realSchoolId) || { role: 'big_host' })
    const now = Date.now()

    try {
      let outcome = null
      await db.runTransaction(async transaction => {
        const currentPostRes = await transaction.collection(collectionName).doc(actualPostId).get()
        const currentPost = currentPostRes.data
        if (!currentPost) throw new Error('POST_NOT_FOUND')
        if (postSchoolId(currentPost) !== realSchoolId) throw new Error('POST_STATE_CHANGED')

        const currentCommentRes = await transaction.collection('post_comments').doc(commentId).get()
        const targetComment = currentCommentRes.data
        if (!targetComment) throw new Error('COMMENT_NOT_FOUND')

        if (targetComment.status === 'deleted_by_user') {
          throw new Error('CANNOT_RESTORE_USER_DELETED')
        }

        const curHuifunb = Number(currentPost.ss_xx && currentPost.ss_xx.huifunb || 0)

        if (targetComment.status === 'normal') {
          outcome = {
            postId: actualPostId,
            commentId,
            schoolId: realSchoolId,
            level: targetComment.level,
            status: 'normal',
            restoredCount: 0,
            nextTotal: curHuifunb,
            idempotent: true
          }
          return
        }

        const beforeSnapshot = {
          commentId: targetComment._id,
          postId: targetComment.postId,
          level: targetComment.level,
          status: targetComment.status,
          content: targetComment.content,
          isMask: !!targetComment.isMask,
          authorUserId: targetComment.authorUserId || '',
          identityId: targetComment.identityId || ''
        }

        let restoredCount = 0
        if (targetComment.level === 1) {
          const isUserDeleted = targetComment.userDeleted === true || targetComment.status === 'deleted_by_user'
          const activeReplyCount = Math.max(0, Number(targetComment.replyCount || 0))

          if (isUserDeleted) {
            restoredCount = activeReplyCount
            const nextHuifunb = curHuifunb + restoredCount

            await transaction.collection('post_comments').doc(commentId).update({
              data: {
                status: 'deleted_by_user',
                userDeleted: true,
                restoredAt: now,
                restoredBy: actor.userId,
                restoreReason: reason,
                bannedAt: null,
                bannedBy: null,
                bannedReason: null,
                updatedAt: now
              }
            })

            await transaction.collection(collectionName).doc(actualPostId).update({
              data: Object.assign({ updatedAt: now }, commentCount.postCommentCountPatch(_, curHuifunb, nextHuifunb))
            })

            outcome = {
              postId: actualPostId,
              commentId,
              schoolId: realSchoolId,
              level: 1,
              status: 'deleted_by_user',
              userDeleted: true,
              restoredCount,
              nextTotal: nextHuifunb
            }
          } else {
            restoredCount = 1 + activeReplyCount
            const nextHuifunb = curHuifunb + restoredCount

            await transaction.collection('post_comments').doc(commentId).update({
              data: {
                status: 'normal',
                restoredAt: now,
                restoredBy: actor.userId,
                restoreReason: reason,
                bannedAt: null,
                bannedBy: null,
                bannedReason: null,
                updatedAt: now
              }
            })

            await transaction.collection(collectionName).doc(actualPostId).update({
              data: Object.assign({ updatedAt: now }, commentCount.postCommentCountPatch(_, curHuifunb, nextHuifunb))
            })

            outcome = {
              postId: actualPostId,
              commentId,
              schoolId: realSchoolId,
              level: 1,
              status: 'normal',
              restoredCount,
              nextTotal: nextHuifunb
            }
          }
        } else {
          const rootCommentId = targetComment.rootCommentId
          if (!rootCommentId) throw new Error('CORRUPTED_COMMENT_DATA')

          const currentRootRes = await transaction.collection('post_comments').doc(rootCommentId).get()
          const currentRoot = currentRootRes.data
          if (!currentRoot) throw new Error('ROOT_COMMENT_NOT_FOUND')

          const curReplyCount = Math.max(0, Number(currentRoot.replyCount || 0))
          const nextReplyCount = curReplyCount + 1

          let nextHuifunb = curHuifunb
          if (currentRoot.status === 'normal' || currentRoot.status === 'deleted_by_user') {
            restoredCount = 1
            nextHuifunb = curHuifunb + 1
          } else {
            restoredCount = 0
          }

          await transaction.collection('post_comments').doc(commentId).update({
            data: {
              status: 'normal',
              restoredAt: now,
              restoredBy: actor.userId,
              restoreReason: reason,
              updatedAt: now
            }
          })

          await transaction.collection('post_comments').doc(rootCommentId).update({
            data: {
              replyCount: nextReplyCount,
              updatedAt: now
            }
          })

          if (nextHuifunb !== curHuifunb) {
            await transaction.collection(collectionName).doc(actualPostId).update({
              data: Object.assign({ updatedAt: now }, commentCount.postCommentCountPatch(_, curHuifunb, nextHuifunb))
            })
          }

          outcome = {
            postId: actualPostId,
            commentId,
            schoolId: realSchoolId,
            level: 2,
            rootCommentId,
            status: 'normal',
            restoredCount,
            nextTotal: nextHuifunb
          }
        }

        const logTarget = {
          postId: actualPostId,
          commentId,
          level: targetComment.level,
          commentType: targetComment.level === 1 ? 'comment' : 'reply',
          targetIdentityId: beforeSnapshot.identityId || beforeSnapshot.authorUserId,
          isMask: beforeSnapshot.isMask,
          reason
        }

        await appendLog(transaction, logData(
          actor,
          actorRole,
          'restoreComment',
          requestId,
          logTarget,
          beforeSnapshot,
          { status: 'normal', restoredCount, nextTotal: outcome.nextTotal },
          realSchoolId,
          { success: true, restoredCount, nextTotal: outcome.nextTotal }
        ))
      })

      return ok(outcome, requestId)
    } catch (txError) {
      if (txError && txError.message === 'CANNOT_RESTORE_USER_DELETED') {
        return fail('CANNOT_RESTORE_USER_DELETED', '无法恢复用户已自删的评论', requestId)
      }
      if (txError && txError.message === 'COMMENT_NOT_FOUND') {
        return fail('COMMENT_NOT_FOUND', '评论不存在或已被删除', requestId)
      }
      if (txError && txError.message === 'ROOT_COMMENT_NOT_FOUND') {
        return fail('ROOT_COMMENT_NOT_FOUND', '所属一级评论不存在', requestId)
      }
      if (txError && txError.message === 'POST_NOT_FOUND') {
        return fail('POST_NOT_FOUND', '帖子不存在', requestId)
      }
      if (txError && txError.message === 'POST_STATE_CHANGED') {
        return fail('POST_STATE_CHANGED', '帖子状态已变化，请刷新重试', requestId)
      }
      if (txError && txError.message === 'COUNTER_INCONSISTENT') {
        return fail('COUNTER_INCONSISTENT', '计数状态不一致，操作已终止', requestId)
      }
      throw txError
    }
  }

  async function handleDeleteComment(event, actor, role, roleRecords, requestId) {
    return handleHideCommentV2(event, actor, role, roleRecords, requestId)
  }

  return {
    handleHideCommentV2,
    handleRestoreCommentV2,
    handleDeleteComment
  }
}

module.exports = { createCommentGovernance }
