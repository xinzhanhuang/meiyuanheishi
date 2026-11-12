const cloud = require('wx-server-sdk')
const { bumpForDocumentId } = require('./lib/notification-signal')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const DEFAULT_SCHOOL_ID = 'tjarts'

function getPostSchoolId(post) {
  const topLevel = post && typeof post.schoolId === 'string' ? post.schoolId.trim() : ''
  const nested = post && post.ss_xx && typeof post.ss_xx.schoolId === 'string' ? post.ss_xx.schoolId.trim() : ''
  return (topLevel || nested).slice(0, 64)
}

function matchesSchoolContext(event, schoolId) {
  const requested = typeof event.schoolId === 'string' ? event.schoolId.trim() : ''
  return !!schoolId && (!requested || requested === schoolId)
}

function fail(code) {
  return { success: false, code, message: '', errCode: code, errMsg: '' }
}

async function activeGlobalRestriction(db, userId) {
  let result
  try {
    result = await db.collection('user_restrictions').where({ userId, active: true }).limit(100).get()
  } catch (error) {
    return null
  }
  const now = Date.now()
  return (result.data || []).find(item => (item.scopeSchoolId === '*' || !item.scopeSchoolId) && ['global_ban', 'emergency_freeze'].includes(item.type) && (!Number(item.expiresAt) || Number(item.expiresAt) > now)) || null
}


async function handleReportCommentV2(event, actor, commentId) {
  const db = cloud.database()
  const postId = typeof event.postId === 'string' && event.postId.trim()
    ? event.postId.trim()
    : (event.targetType === 'comment' && typeof event.postId === 'string' ? event.postId.trim() : '')
  if (!postId) {
    return fail('INVALID_ARGUMENT')
  }

  // 1. 读取目标评论文档
  let comment = null
  try {
    const cRes = await db.collection('post_comments').doc(commentId).get()
    comment = cRes.data
  } catch (_) {
    return fail('COMMENT_NOT_FOUND')
  }
  if (!comment) return fail('COMMENT_NOT_FOUND')

  // 2. 校验关联关系，杜绝跨帖非法举报
  if (comment.postId !== postId) {
    return fail('POST_MISMATCH')
  }

  // 3. 校验评论状态：若已被用户删除或已被屏蔽，无需重复举报
  if (comment.status === 'deleted_by_user' || comment.status === 'banned_by_admin' || comment.status === 'hidden') {
    return fail('COMMENT_ALREADY_INACTIVE')
  }

  // 4. 读取帖子以获取权威 schoolId（归属以帖子 schoolId 为准）
  const postCol = event.collection === 'tianmeizhoubian' ? 'tianmeizhoubian' : 'ss'
  let post = null
  try {
    const pRes = await db.collection(postCol).doc(postId).get()
    post = pRes.data
  } catch (_) {
    return fail('POST_NOT_FOUND')
  }
  if (!post) return fail('POST_NOT_FOUND')


  const postSchoolId = getPostSchoolId(post)
  if (!matchesSchoolContext(event, postSchoolId)) {
    return fail('SCHOOL_MISMATCH')
  }

  // 5. 防刷去重：以真实 reporterUserId + commentId 构造唯一主键
  const reportId = `cr_${actor.userId}_${commentId}`
  const reason = typeof event.reason === 'string' && event.reason.trim()
    ? event.reason.trim().slice(0, 500)
    : (typeof event.ywnr === 'string' && event.ywnr.trim() ? event.ywnr.trim().slice(0, 500) : '违规内容')

  const runReportTx = () => db.runTransaction(async (transaction) => {
    let existing = null
    try {
      existing = await transaction.collection('comment_reports').doc(reportId).get()
    } catch (getErr) {
      const getMsg = String((getErr && (getErr.errMsg || getErr.message)) || getErr || '').toLowerCase()
      const getCode = getErr && (getErr.errCode !== undefined ? getErr.errCode : getErr.code)
      if (getCode === -502005 || getCode === '-502005' || getMsg.includes('-502005') || getMsg.includes('collection')) {
        throw getErr
      }
      existing = { data: null }
    }
    if (existing && existing.data) {
      return fail('ALREADY_REPORTED')
    }

    // 注意：严格遵从微信云开发规范，doc(reportId).set({ data }) 中绝不能包含 _id 字段，否则报 [-501007 不能更新_id的值]
    const reportDoc = {
      commentId,
      postId,
      schoolId: postSchoolId,
      authorUserId: comment.authorUserId || '',
      reporterUserId: actor.userId,
      reason,
      commentContent: comment.content || comment.text || '',
      status: 'pending',
      createdAt: Date.now()
    }

    await transaction.collection('comment_reports').doc(reportId).set({
      data: reportDoc
    })

    return { success: true, code: 'OK', message: '举报成功', data: { reportId } }
  })

  try {
    return await runReportTx()
  } catch (txError) {
    const rawMsg = String((txError && (txError.errMsg || txError.message)) || txError || '').toLowerCase()
    const errCode = txError && (txError.errCode !== undefined ? txError.errCode : txError.code)
    if (
      typeof db.createCollection === 'function' &&
      (errCode === -502005 || errCode === '-502005' || rawMsg.includes('-502005') || rawMsg.includes('collection'))
    ) {
      try {
        await db.createCollection('comment_reports').catch(() => {})
        return await runReportTx()
      } catch (retryErr) {
        console.error('评论举报自动建表重试异常:', retryErr)
      }
    }
    console.error('评论举报事务写入异常:', txError)
    return fail('TRANSACTION_FAILED')
  }
}

exports.main = async (event = {}) => {
  const db = cloud.database()
  const openid = cloud.getWXContext().OPENID
  if (!openid) return fail('UNAUTHENTICATED')

  const actorResult = await db.collection('users').where({ _openid: openid }).limit(1).get()
  const actor = actorResult.data[0]
  if (!actor) return fail('USER_NOT_FOUND')
  if (!actor.userId) return fail('USER_ID_MISSING')
  if (await activeGlobalRestriction(db, actor.userId)) return fail('ACCOUNT_RESTRICTED')

  // 黑市 2.0 全面统一 V2 独立评论举报
  const commentId = typeof event.commentId === 'string' && event.commentId.trim()
    ? event.commentId.trim()
    : (event.targetType === 'comment' && typeof event.id === 'string' ? event.id.trim() : '')
  if (commentId) {
    return handleReportCommentV2(event, actor, commentId)
  }

  if (typeof event.id !== 'string' || !event.id) return fail('INVALID_ARGUMENT')
  const collectionName = event.type === 'tianmeizhoubian' ? 'tianmeizhoubian' : 'ss'
  const actorId = collectionName === 'ss' ? actor.userId : actor._id

  let notifiedOwnerId = ''
  const outcome = await db.runTransaction(async transaction => {
    const postResult = await transaction.collection(collectionName).doc(event.id).get()
    const post = postResult.data
    if (!post || !post.ss_xx) return fail('POST_NOT_FOUND')
    const ordinaryPost = collectionName === 'ss' && post.postType !== 'order' &&
      !(post.ss_xx.orderdetail && post.ss_xx.orderdetail.openlocationtitle)
    const threshold = 10
    const schoolId = getPostSchoolId(post)
    if (!matchesSchoolContext(event, schoolId)) return fail('SCHOOL_MISMATCH')

    const reportState = Array.isArray(post.ss_xx.jubao) ? post.ss_xx.jubao : [[], 0]
    const reporters = Array.isArray(reportState[0]) ? reportState[0].slice() : []
    const total = Number(reportState[1] || 0)
    if (reporters.includes(actorId)) return fail('ALREADY_REPORTED')
    if (total >= threshold ||
        (ordinaryPost && (post.status === 'hidden' || post.moderationStatus === 'hidden')))
      return fail('REPORT_LIMIT_REACHED')

    const nextTotal = total + 1
    const reachedThreshold = nextTotal >= threshold
    let owner = null
    if (reachedThreshold && post.ss_xx.lzid) {
      if (collectionName === 'ss') {
        const byUserId = await transaction.collection('users').where({ userId: post.ss_xx.lzid }).limit(1).get()
        owner = byUserId.data && byUserId.data[0]
      }
      if (!owner && !ordinaryPost) {
        const byDocumentId = await transaction.collection('users').doc(post.ss_xx.lzid).get()
        owner = byDocumentId.data
      }
    }
    reporters.push(actorId)
    const reportReason = typeof event.reason === 'string' && event.reason.trim()
      ? event.reason.trim().slice(0, 500)
      : (typeof event.ywnr === 'string' && event.ywnr.trim() && (!post.ss_xx || event.ywnr.trim() !== post.ss_xx.nr) ? event.ywnr.trim().slice(0, 500) : '')
    const postUpdate = {
      'ss_xx.jubao': [reporters, nextTotal],
      ...(reportReason ? { 'ss_xx.lastReportReason': reportReason, 'ss_xx.reportReason': reportReason } : {}),
      'ss_xx.lastReportTime': event.time || Date.now()
    }
    if (ordinaryPost && reachedThreshold) Object.assign(postUpdate, {
      status: 'hidden', moderationStatus: 'hidden', moderationSource: 'report_threshold',
      moderationReasonPublic: '累计举报达到10次，帖子已隐藏', moderatedAt: Date.now()
    })
    await transaction.collection(collectionName).doc(event.id).update({ data: postUpdate })

    if (reachedThreshold && post.ss_xx.lzid) {
      if (owner) {
        const articles = Array.isArray(owner.wenzhang) ? owner.wenzhang.slice() : []
        const article = articles.find(item => item && item.id === event.id)
        if (article) {
          article.weigui = true
          if (ordinaryPost) {
            article.moderationStatus = 'hidden'
            article.moderationReason = postUpdate.moderationReasonPublic
          }
        }
        const now = event.time || Date.now()
        const messages = Array.isArray(owner.message) ? owner.message.slice() : []
        const eventId = `jubao:${event.id}:hidden`
        const existingIdx = messages.findIndex(m => m && (m.id === eventId || (m.postId === event.id && (m.type === 'jubao' || m.type === 'post_moderation'))))
        const notification = {
          type: 'jubao', time: now, ssid: event.id, postId: event.id,
          postType: collectionName === 'ss' ? 'ss' : 'zhoubian', source: 'message',
          plnr: ordinaryPost ? postUpdate.moderationReasonPublic : event.ywnr || '',
          schoolId,
          name: '帖子被封：', id: eventId, liuyan: false,
          ...(ordinaryPost ? { moderationReason: postUpdate.moderationReasonPublic } : {})
        }
        if (existingIdx !== -1) {
          messages[existingIdx] = notification
        } else {
          messages.push(notification)
        }
        const violationCount = Number(owner.weiguinb || 0) + 1
        await transaction.collection('users').doc(owner._id).update({
          data: {
            message: messages, wenzhang: articles, weiguinb: violationCount
          }
        })
        notifiedOwnerId = owner._id
      }
    }

    return { success: true, code: 'OK', message: '', data: { total: nextTotal }, total: nextTotal }
  })
  if (outcome.success && notifiedOwnerId) await bumpForDocumentId(db, notifiedOwnerId)
  return outcome
}

exports._private = { handleReportCommentV2, _setTrustedConfig: () => {}, isCommentsV2Enabled: () => true }

