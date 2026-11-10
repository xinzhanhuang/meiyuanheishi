const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command
const POST_COLLECTIONS = new Set(['ss', 'tianmeizhoubian'])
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

async function getActor(openid) {
  const result = await db.collection('users').where({ _openid: openid }).limit(1).get()
  return result.data[0]
}

async function isHqAdmin(userId) {
  if (!userId) return false
  const now = Date.now()
  try {
    const grantsRes = await db.collection('admin_roles').where({
      userId,
      role: 'hq_admin',
      active: true
    }).limit(10).get()
    const grants = grantsRes.data || []
    return grants.some(r => r && r.role === 'hq_admin' && r.active === true && !r.revokedAt && (!r.startsAt || r.startsAt <= now) && (!r.expiresAt || r.expiresAt > now))
  } catch (e) {
    return false
  }
}

async function writeAdminLog(actor, action, postId, schoolId, extra = {}) {
  try {
    await db.collection('admin_logs').add({
      data: {
        actorId: actor.userId,
        actorRole: 'hq_admin',
        action: `managePost_${action}`,
        requestId: `manage_post_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        target: { postId, ...(extra.target || {}) },
        schoolId: schoolId || '',
        before: extra.before || null,
        after: extra.after || null,
        createdAt: Date.now()
      }
    })
  } catch (err) {
    console.error('写入管理员审计日志失败', err)
  }
}

async function activeGlobalRestriction(userId) {
  let result
  try {
    result = await db.collection('user_restrictions').where({ userId, active: true }).limit(100).get()
  } catch (error) {
    return null
  }
  const now = Date.now()
  return (result.data || []).find(item => (item.scopeSchoolId === '*' || !item.scopeSchoolId) && ['global_ban', 'emergency_freeze'].includes(item.type) && (!Number(item.expiresAt) || Number(item.expiresAt) > now)) || null
}

async function managePost(event, actor) {
  if (typeof event.postId !== 'string' || !event.postId) {
    return { success: false, errCode: 'INVALID_ARGUMENT' }
  }
  const collectionName = event.collection || 'ss'
  if (!POST_COLLECTIONS.has(collectionName)) {
    return { success: false, errCode: 'INVALID_COLLECTION' }
  }
  const postResult = await db.collection(collectionName).doc(event.postId).get()
  const post = postResult.data || {}
  if (!postResult.data) return { success: false, errCode: 'POST_NOT_FOUND' }
  const schoolId = getPostSchoolId(post)
  const detail = post.ss_xx || {}
  const actorId = collectionName === 'ss' ? actor.userId : actor._id
  const isAuthor = Boolean(actorId && (actorId === detail.lzid || actorId === post.userId))
  const isHq = await isHqAdmin(actor.userId)

  // 仅帖子作者或具备全局管辖权的总部管理员允许操作
  if (!isAuthor && !isHq) {
    return { success: false, errCode: 'PERMISSION_DENIED', errMsg: '无权操作他人帖子' }
  }

  // 跨校上下文校验：发帖本人需匹配当前学校；总部管理员具备全校管理权限，放行治理
  if (!isHq && !matchesSchoolContext(event, schoolId)) {
    return { success: false, errCode: 'SCHOOL_MISMATCH' }
  }

  if (event.action === 'editPost') {
    const updates = { 'ss_xx.nr': String(event.nr || '') }
    if (detail.orderdetail && detail.orderdetail.openlocationtitle) {
      updates['ss_xx.orderdetail.ordertitle'] = String(event.ordertitle || '')
      const contactField = collectionName === 'tianmeizhoubian' ? 'phone' : 'lianxi'
      updates[`ss_xx.orderdetail.${contactField}`] = String(event.phone || event.lianxi || '')
      updates['ss_xx.orderdetail.jg'] = event.jg
      updates['ss_xx.orderdetail.weixin'] = String(event.weixin || '')
    }
    if (collectionName === 'tianmeizhoubian') {
      const allowed = ['zbtitle', 'link', 'lianxi', 'weizhi', 'latitude', 'longitude']
      for (const field of allowed) {
        if (event[field] !== undefined) updates[`ss_xx.${field}`] = event[field]
      }
    }
    await db.collection(collectionName).doc(event.postId).update({ data: updates })
    if (isHq && !isAuthor) {
      await writeAdminLog(actor, 'editPost', event.postId, schoolId, { before: detail, after: updates })
    }
    return { success: true, action: event.action }
  }

  if (event.action === 'toggleActivity') {
    const isover = typeof event.isover === 'boolean' ? event.isover : !Boolean(detail.isover)
    await db.collection(collectionName).doc(event.postId).update({ data: { 'ss_xx.isover': isover } })
    if (isHq && !isAuthor) {
      await writeAdminLog(actor, 'toggleActivity', event.postId, schoolId, { before: { isover: detail.isover }, after: { isover } })
    }
    return { success: true, action: event.action, isover }
  }

  if (event.action === 'toggleOrder') {
    const orderdetail = detail.orderdetail || {}
    const takeorder = typeof event.takeorder === 'boolean' ? event.takeorder : !Boolean(orderdetail.takeorder)
    const updates = { 'ss_xx.orderdetail.takeorder': takeorder }
    if (!takeorder) {
      updates['ss_xx.orderdetail.takeorderid'] = ''
      updates['ss_xx.orderdetail.takeorderphone'] = ''
      updates['ss_xx.orderdetail.takeordername'] = ''
    }
    await db.collection(collectionName).doc(event.postId).update({ data: updates })
    if (isHq && !isAuthor) {
      await writeAdminLog(actor, 'toggleOrder', event.postId, schoolId, { before: { takeorder: orderdetail.takeorder }, after: updates })
    }
    return { success: true, action: event.action, takeorder }
  }

  if (event.action === 'deletePost') {
    const authorResult = collectionName === 'ss'
      ? await db.collection('users').where({ userId: detail.lzid }).limit(1).get()
      : await db.collection('users').doc(detail.lzid).get()
    const author = collectionName === 'ss' ? authorResult.data && authorResult.data[0] : authorResult.data
    if (!author && !isHq) return { success: false, errCode: 'AUTHOR_NOT_FOUND' }
    const txResult = await db.runTransaction(async (transaction) => {
      const latestPostRes = await transaction.collection(collectionName).doc(event.postId).get()
      const latestPost = latestPostRes.data
      if (!latestPost) return { success: false, errCode: 'POST_NOT_FOUND' }
      const latestDetail = latestPost.ss_xx || {}
      const isOrderTaken = latestDetail.orderdetail && latestDetail.orderdetail.takeorder === true
      // 派单接单中：发帖本人不可直接删除，避免毁约；总部管理员拥有处置特权，可强制删除违规单据
      if (isOrderTaken && !isHq) {
        return {
          success: false,
          errCode: 'ORDER_IN_PROGRESS',
          errMsg: '该派单已有人接单，请先联系对方并重新开放派单，再进行删除。'
        }
      }
      await transaction.collection(collectionName).doc(event.postId).remove()
      if (author && author._id) {
        const idMatcher = typeof _.eq === 'function' ? _.eq(event.postId) : event.postId
        await transaction.collection('users').doc(author._id).update({
          data: { wenzhang: _.pull({ id: idMatcher }) }
        })
      }
      return { success: true }
    })
    if (!txResult.success) return txResult
    const files = Array.isArray(detail.tp) ? detail.tp.filter(Boolean) : []
    if (files.length) {
      try { await cloud.deleteFile({ fileList: files }) } catch (error) { console.error('清理帖子图片失败', error) }
    }
    if (isHq && !isAuthor) {
      await writeAdminLog(actor, 'deletePost', event.postId, schoolId, { target: { postId: event.postId, collection: collectionName } })
    }
    return { success: true, action: event.action, deleted: 'post', collection: collectionName }
  }

  return { success: false, errCode: 'INVALID_ACTION' }
}


async function handleDeleteCommentV2(event, actor) {
  const commentId = typeof event.commentId === 'string' ? event.commentId.trim() : ''
  const postId = typeof event.postId === 'string' ? event.postId.trim() : ''
  if (!commentId || !postId) {
    return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: 'commentId 和 postId 不能为空' }
  }

  const postCol = event.collection === 'tianmeizhoubian' ? 'tianmeizhoubian' : 'ss'

  try {
    const runTx = typeof db.runTransaction === 'function' ? db.runTransaction.bind(db) : async (fn) => fn(db)
    const result = await runTx(async (transaction) => {
      // 1. 读取帖子文档（校验帖子存在；下架或学校停运不阻断作者自删历史言论）
      const postRes = await transaction.collection(postCol).doc(postId).get()
      const post = postRes.data
      if (!post) throw new Error('POST_NOT_FOUND')

      // 2. 读取目标评论
      const commentRes = await transaction.collection('post_comments').doc(commentId).get().catch(() => ({ data: null }))
      let comment = commentRes && commentRes.data
      if (!comment && post && post.ss_xx && Array.isArray(post.ss_xx.huifunr)) {
        const legacyPl = post.ss_xx.huifunr.find(p => p.pinglunID === commentId || (p.plrid === (event._data && event._data.id0) && (!event._data.time || Number(p.time) === Number(event._data.time))))
        if (legacyPl) {
          comment = {
            _id: commentId,
            postId,
            authorUserId: legacyPl.plrid || 'user',
            level: 1,
            content: legacyPl.wbnr || '',
            status: 'normal',
            replyCount: (legacyPl.huifu && legacyPl.huifu.length) || 0,
            createdAt: legacyPl.time || Date.now()
          }
        }
      }
      if (!comment) throw new Error('COMMENT_NOT_FOUND')

      // 3. 校验关联关系，杜绝跨帖非法删除
      if (comment.postId !== postId) throw new Error('POST_MISMATCH')

      // 4. 校验权限（评论作者自删，或本帖楼主管理删除）
      const isCommentAuthor = comment.authorUserId === actor.userId
      const postLzid = post && post.ss_xx && post.ss_xx.lzid
      const isPostAuthor = Boolean(postLzid && (postLzid === actor.userId || postLzid === actor._id || postLzid === actor._openid))
      if (!isCommentAuthor && !isPostAuthor) throw new Error('PERMISSION_DENIED')

      // 5. 重复删除幂等退出，绝不重复扣减计数
      if (comment.status === 'deleted_by_user') {
        return {
          success: true,
          commentId,
          level: comment.level,
          deleted: 'comment',
          idempotent: true,
          status: 'deleted_by_user'
        }
      }

      const currentHuifunb = Number((post.ss_xx && post.ss_xx.huifunb) || 0)
      const now = Date.now()

      if (comment.level === 1) {
        // === 删除一级评论 ===
        if (comment.status === 'normal' && currentHuifunb <= 0) {
          throw new Error('COUNTER_INCONSISTENT')
        }
        const nextHuifunb = comment.status === 'normal' ? currentHuifunb - 1 : currentHuifunb

        await transaction.collection('post_comments').doc(commentId).update({
          data: {
            status: 'deleted_by_user',
            userDeleted: true,
            updatedAt: now
          }
        }).catch(async (upErr) => {
          if (upErr && (upErr.code === 'DOCUMENT_NOT_FOUND' || upErr.code === 'DATABASE_DOCUMENT_NOT_EXIST')) {
            await transaction.collection('post_comments').doc(commentId).set({
              data: Object.assign({}, comment, {
                status: 'deleted_by_user',
                userDeleted: true,
                updatedAt: now
              })
            })
          } else {
            throw upErr
          }
        })

        const isPinnedOnPost = post.pinnedCommentId === commentId

        if (comment.status === 'normal' || isPinnedOnPost) {
          const postUpdates = {}
          if (comment.status === 'normal') {
            postUpdates['ss_xx.huifunb'] = nextHuifunb
            if (post.ss_xx && Array.isArray(post.ss_xx.huifunr)) {
              const hIdx = post.ss_xx.huifunr.findIndex(p => p.pinglunID === commentId || (p.plrid === (event._data && event._data.id0) && (!event._data.time || Number(p.time) === Number(event._data.time))))
              if (hIdx >= 0) {
                post.ss_xx.huifunr.splice(hIdx, 1)
                postUpdates['ss_xx.huifunr'] = post.ss_xx.huifunr
              }
            }
          }
          if (isPinnedOnPost) {
            postUpdates.pinnedCommentId = null
          }
          await transaction.collection(postCol).doc(postId).update({
            data: postUpdates
          })
        }

        return {
          success: true,
          commentId,
          level: 1,
          deleted: 'comment',
          idempotent: false,
          status: 'deleted_by_user',
          remainingReplies: Number(comment.replyCount || 0)
        }
      } else {
        // === 删除二级回复 ===
        const rootCommentId = comment.rootCommentId
        if (!rootCommentId) throw new Error('ROOT_COMMENT_MISSING')

        const rootRes = await transaction.collection('post_comments').doc(rootCommentId).get()
        const rootComment = rootRes.data
        if (!rootComment || rootComment.postId !== postId) throw new Error('ROOT_COMMENT_NOT_FOUND')

        const currentReplyCount = Number(rootComment.replyCount || 0)
        if (comment.status === 'normal' && currentReplyCount <= 0) {
          throw new Error('REPLY_COUNT_INCONSISTENT')
        }
        const nextReplyCount = comment.status === 'normal' ? currentReplyCount - 1 : currentReplyCount

        // 判断对帖子对外可见数 huifunb 的影响：
        // 只有父评论分支处于对外可见状态（normal 或 deleted_by_user 占位）且子回复原为 normal 时，该子回复此前计入 huifunb
        const isRootVisible = (rootComment.status === 'normal' || rootComment.status === 'deleted_by_user') &&
          rootComment.status !== 'banned_by_admin' && rootComment.status !== 'hidden'

        let nextHuifunb = currentHuifunb
        if (comment.status === 'normal' && isRootVisible) {
          if (currentHuifunb <= 0) throw new Error('COUNTER_INCONSISTENT')
          nextHuifunb = currentHuifunb - 1
        }

        await transaction.collection('post_comments').doc(commentId).update({
          data: {
            status: 'deleted_by_user',
            userDeleted: true,
            updatedAt: now
          }
        })

        if (comment.status === 'normal') {
          await transaction.collection('post_comments').doc(rootCommentId).update({
            data: { replyCount: nextReplyCount }
          })
          if (nextHuifunb !== currentHuifunb) {
            await transaction.collection(postCol).doc(postId).update({
              data: { 'ss_xx.huifunb': nextHuifunb }
            })
          }
        }

        return {
          success: true,
          commentId,
          rootCommentId,
          level: 2,
          deleted: 'comment',
          idempotent: false,
          status: 'deleted_by_user',
          remainingReplies: nextReplyCount
        }
      }
    })

    return result
  } catch (err) {
    const msg = err && err.message || String(err)
    if (msg.includes('COMMENT_NOT_FOUND')) return { success: false, errCode: 'COMMENT_NOT_FOUND', errMsg: '评论不存在' }
    if (msg.includes('POST_MISMATCH')) return { success: false, errCode: 'POST_MISMATCH', errMsg: '评论与帖子不匹配' }
    if (msg.includes('PERMISSION_DENIED')) return { success: false, errCode: 'PERMISSION_DENIED', errMsg: '无权删除他人评论' }
    if (msg.includes('POST_NOT_FOUND')) return { success: false, errCode: 'POST_NOT_FOUND', errMsg: '帖子不存在' }
    if (msg.includes('COUNTER_INCONSISTENT')) return { success: false, errCode: 'COUNTER_INCONSISTENT', errMsg: '数据状态与回复计数不一致' }
    if (msg.includes('REPLY_COUNT_INCONSISTENT')) return { success: false, errCode: 'REPLY_COUNT_INCONSISTENT', errMsg: '一级评论回复计数不一致' }
    if (msg.includes('ROOT_COMMENT_NOT_FOUND')) return { success: false, errCode: 'ROOT_COMMENT_NOT_FOUND', errMsg: '一级评论不存在' }
    console.error('评论删除事务失败:', err)
    return { success: false, errCode: 'TRANSACTION_FAILED', errMsg: '删除失败，请稍后重试' }
  }
}

exports.main = async (event = {}) => {
  const openid = cloud.getWXContext().OPENID
  if (!openid) return { success: false, errCode: 'UNAUTHENTICATED' }
  const actor = await getActor(openid)
  if (!actor) return { success: false, errCode: 'USER_NOT_FOUND' }
  if (!actor.userId) return { success: false, errCode: 'USER_ID_MISSING' }
  if (await activeGlobalRestriction(actor.userId)) return { success: false, code: 'ACCOUNT_RESTRICTED', errCode: 'ACCOUNT_RESTRICTED', errMsg: 'Account restricted' }

  if (['editPost', 'toggleActivity', 'toggleOrder', 'deletePost'].includes(event.action)) {
    return managePost(event, actor)
  }

  // 黑市 2.0 全面统一 V2 独立评论删除
  const targetPostId = typeof event.postId === 'string' && event.postId.trim()
    ? event.postId.trim()
    : (event._data && typeof event._data.id === 'string' ? event._data.id.trim() : '')
  let targetCommentId = typeof event.commentId === 'string' && event.commentId.trim()
    ? event.commentId.trim()
    : (event._data && typeof event._data.commentId === 'string' ? event._data.commentId.trim() : '')

  if (!targetCommentId && event._data && typeof event._data.pinglunID === 'string' && event._data.pinglunID.trim()) {
    targetCommentId = event._data.pinglunID.trim()
  }

  if (!targetCommentId && event._data && event._data.id0) {
    try {
      const pDoc = await db.collection(event.collection === 'tianmeizhoubian' ? 'tianmeizhoubian' : 'ss').doc(targetPostId).get()
      if (pDoc && pDoc.data && pDoc.data.ss_xx && Array.isArray(pDoc.data.ss_xx.huifunr)) {
        const found = pDoc.data.ss_xx.huifunr.find(p => p.plrid === event._data.id0 && (!event._data.time || Number(p.time) === Number(event._data.time)))
        if (found && found.pinglunID) targetCommentId = found.pinglunID
      }
    } catch (_) {}
    if (!targetCommentId) {
      targetCommentId = `${targetPostId}_${event._data.id0}_${event._data.time || ''}`
    }
  }

  if (!targetPostId || !targetCommentId) {
    return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: '缺少 postId 或 commentId' }
  }

  const normalizedEvent = Object.assign({}, event, {
    postId: targetPostId,
    commentId: targetCommentId,
    schoolId: event.schoolId || (event._data && event._data.schoolId)
  })
  return handleDeleteCommentV2(normalizedEvent, actor)
}

exports._private = {
  handleDeleteCommentV2,
  managePost,
  isHqAdmin,
  writeAdminLog,
  _setTrustedConfig: () => {},
  isCommentsV2Enabled: () => true
}
