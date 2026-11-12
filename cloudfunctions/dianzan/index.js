const cloud = require('wx-server-sdk')
const { bumpForDocumentId, bumpForOpenId } = require('./lib/notification-signal')
const { pushNotification, pushNotificationByOpenId } = require('./lib/notification-write')
const { relationId, LIKE_COLLECTION, BOOKMARK_COLLECTION, legacyIncludes, ensureRelationCollection } = require('./lib/post-social')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

function getPostSchoolId(post) {
  const topLevel = post && typeof post.schoolId === 'string' ? post.schoolId.trim() : ''
  const nested = post && post.ss_xx && typeof post.ss_xx.schoolId === 'string' ? post.ss_xx.schoolId.trim() : ''
  return (topLevel || nested).slice(0, 64)
}

function matchesSchoolContext(event, schoolId) {
  const requested = typeof event.schoolId === 'string' ? event.schoolId.trim() : ''
  if (!schoolId) return false
  return !requested || requested === schoolId
}

function isDocNotFoundError(err) {
  if (!err) return false
  const code = err && (err.errCode !== undefined ? err.errCode : err.code)
  if (code === -502001 || code === '-502001') {
    return true
  }

  const rawMsg = (err && (err.errMsg || err.message)) || String(err)
  const lowerMsg = String(rawMsg).toLowerCase()

  if (lowerMsg.includes('-502001')) {
    return true
  }

  // 严禁将集合不存在（如 collection not exists / collection not found / -502005）误判为文档不存在
  if (lowerMsg.includes('collection') || lowerMsg.includes('-502005')) {
    return false
  }

  // 严禁将权限类错误（如 permission denied / not authorized）误判为文档不存在
  if (lowerMsg.includes('permission') || lowerMsg.includes('authorized') || lowerMsg.includes('forbidden') || lowerMsg.includes('-502003')) {
    return false
  }

  // 兼容真实 SDK 错误格式：
  // 1. wx-server-sdk 抛出的格式: "document with _id ... does not exist"
  if (lowerMsg.includes('does not exist') && (lowerMsg.includes('document') || lowerMsg.includes('_id'))) {
    return true
  }
  // 2. 传统/其他环境: "document not exists"
  if (lowerMsg.includes('document not exists')) {
    return true
  }
  // 3. 严格限定为 "document not found" (避免泛化匹配任意 "not found")
  if (lowerMsg.includes('document not found')) {
    return true
  }

  return false
}


function messageId() {
  return Date.now().toString() + Math.random().toString(36).slice(2, 11)
}

async function getActor(openid) {
  const result = await db.collection('users').where({ _openid: openid }).limit(1).get()
  return result.data[0]
}

async function userForBusinessId(userId, collectionName) {
  if (collectionName === 'ss') {
    const result = await db.collection('users').where({ userId }).limit(1).get()
    return result.data && result.data[0]
  }
  const result = await db.collection('users').doc(userId).get()
  return result.data
}

async function activeGlobalRestriction(userId) {
  let result
  try {
    result = await db.collection('user_restrictions').where({ userId, active: true }).limit(100).get()
  } catch (error) {
    return null
  }
  const now = Date.now()
  return (result.data || []).find(item => {
    const expiresAt = Number(item.expiresAt)
    return (item.scopeSchoolId === '*' || !item.scopeSchoolId) &&
      ['global_ban', 'emergency_freeze'].includes(item.type) && (!expiresAt || expiresAt > now)
  }) || null
}

function isPostExplicitlyRestored(post) {
  const restoredAt = post && Number(post.restoredAt)
  if (!restoredAt) return false
  if (post.status !== 'active' || post.moderationStatus !== 'active') return false
  const moderatedAt = Number(post.moderatedAt)
  return !moderatedAt || restoredAt >= moderatedAt
}

function isPostUnavailable(post, collectionName = 'ss') {
  if (!post) return true
  if (['hidden', 'deleted'].includes(post.status)) return true
  if (['hidden', 'deleted'].includes(post.moderationStatus)) return true
  const detail = post.ss_xx || {}
  if (collectionName === 'ss' && Array.isArray(detail.jubao) && Number(detail.jubao[1]) >= 10) {
    if (!isPostExplicitlyRestored(post)) {
      return true
    }
  }
  return false
}

async function togglePostLike(event, actorId, collectionName, postType) {
  await ensureRelationCollection(db, LIKE_COLLECTION)
  const likeId = relationId(actorId, event.id)
  const toggleResult = await db.runTransaction(async (transaction) => {
    const postResult = await transaction.collection(collectionName).doc(event.id).get()
    if (!postResult.data) return { found: false }
    const post = postResult.data || {}
    const schoolId = getPostSchoolId(post)
    if (!matchesSchoolContext(event, schoolId)) return { found: false, errCode: 'SCHOOL_MISMATCH' }
    const detail = post.ss_xx || {}
    const relationRes = await transaction.collection(LIKE_COLLECTION).doc(likeId).get().catch(() => ({ data: null }))
    const likedBefore = Boolean(relationRes && relationRes.data && relationRes.data.userId) || legacyIncludes(detail.dianzanid, actorId)
    const liked = !likedBefore
    if (liked && isPostUnavailable(post, collectionName)) {
      return { found: false, errCode: 'POST_UNAVAILABLE' }
    }

    const postUpdate = { 'ss_xx.dianzannb': _.inc(liked ? 1 : -1) }
    // 过渡期：旧数组只减不增，避免继续膨胀
    if (legacyIncludes(detail.dianzanid, actorId)) postUpdate['ss_xx.dianzanid'] = _.pull(actorId)
    await transaction.collection(collectionName).doc(event.id).update({ data: postUpdate })

    try {
      if (liked) {
        await transaction.collection(LIKE_COLLECTION).doc(likeId).set({
          data: { userId: actorId, postId: event.id, schoolId, postType, createdAt: Date.now() }
        })
      } else if (relationRes && relationRes.data) {
        await transaction.collection(LIKE_COLLECTION).doc(likeId).remove()
      }
    } catch (relationError) {
      // 集合尚未创建时回退旧数组，保证点赞可用（部署过渡期）
      console.warn('post_likes 写入失败，回退旧数组:', relationError && relationError.message || relationError)
      if (liked) {
        await transaction.collection(collectionName).doc(event.id).update({
          data: { 'ss_xx.dianzanid': _.push(actorId) }
        })
      }
    }
    return {
      found: true,
      liked,
      schoolId,
      ownerId: detail.lzid || post.authorId || '',
      ownerOpenid: post._openid || (post.ss_xx && post.ss_xx._openid) || ''
    }
  })
  if (!toggleResult.found) {
    const errCode = toggleResult.errCode || 'POST_NOT_FOUND'
    const errMsg = errCode === 'POST_UNAVAILABLE'
      ? '内容已被下架或删除'
      : (errCode === 'SCHOOL_MISMATCH' ? 'School mismatch' : 'Post not found')
    return { success: false, code: errCode, errCode, errMsg }
  }

  if (toggleResult.liked && toggleResult.ownerId && toggleResult.ownerId !== actorId) {
    const owner = await userForBusinessId(toggleResult.ownerId, collectionName)
    if (!owner) return { success: true, liked: toggleResult.liked, type: event.type }
    const notification = {
      name: event.name,
      photo: event.photo,
      time: event.time,
      type: 'dianzan',
      ywnr: event.ywnr,
      zbtitle: event.zbtitle,
      zilei: event.zilei,
      id: messageId(),
      ssid: event.id,
      postId: event.id,
      postType,
      source: 'message',
      schoolId: toggleResult.schoolId,
      isorder: false
    }
    await pushNotification(db.collection.bind(db), owner._id, 'dzmessage', notification, _)
    await bumpForDocumentId(db, owner._id)
  } else if (toggleResult.liked && toggleResult.ownerOpenid && toggleResult.ownerOpenid !== cloud.getWXContext().OPENID) {
    // 兼容极旧帖子：仅有 _openid 时按 openid 寻找用户。
    const notification = {
      name: event.name,
      photo: event.photo,
      time: event.time,
      type: 'dianzan',
      ywnr: event.ywnr,
      zbtitle: event.zbtitle,
      zilei: event.zilei,
      id: messageId(),
      ssid: event.id,
      postId: event.id,
      postType,
      source: 'message',
      schoolId: toggleResult.schoolId,
      isorder: false
    }
    await pushNotificationByOpenId(db, toggleResult.ownerOpenid, 'dzmessage', notification, _)
    await bumpForOpenId(db, toggleResult.ownerOpenid)
  }

  return { success: true, liked: toggleResult.liked, type: event.type }
}


async function toggleCommentLikeV2(event, actor, collectionName) {
  const commentId = typeof event.commentId === 'string' && event.commentId.trim()
    ? event.commentId.trim()
    : (typeof event.plid === 'string' ? event.plid.trim() : '')
  if (!commentId) {
    return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: 'commentId 不能为空' }
  }

  const postId = typeof event.id === 'string' && event.id.trim()
    ? event.id.trim()
    : (typeof event.postId === 'string' ? event.postId.trim() : '')
  if (!postId) {
    return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: 'postId 不能为空' }
  }

  // 关键安全原则：唯一关系以真实 userId + commentId 为准，杜绝马甲重复点赞
  const userId = actor.userId
  const likeId = `${userId}_${commentId}`

  let txStage = 'init'
  const runTx = typeof db.runTransaction === 'function' ? db.runTransaction.bind(db) : async (fn) => fn(db)
  let toggleResult
  try {
    toggleResult = await runTx(async (transaction) => {
      // 1. 验证帖子存在、学校匹配与可用性
      txStage = 'fetch_post'
      let postResult = null
      try {
        postResult = await transaction.collection(collectionName).doc(postId).get()
      } catch (postErr) {
        if (isDocNotFoundError(postErr)) {
          postResult = { data: null }
        } else {
          throw postErr
        }
      }
      if (!postResult || !postResult.data) return { found: false, errCode: 'POST_NOT_FOUND' }
      const post = postResult.data
      const schoolId = getPostSchoolId(post)
      if (!matchesSchoolContext(event, schoolId)) return { found: false, errCode: 'SCHOOL_MISMATCH' }

      // 2. 验证评论存在且正常存活（已删除、违规屏蔽的评论一律不可点赞）
      txStage = 'fetch_comment'
      let commentResult = null
      try {
        commentResult = await transaction.collection('post_comments').doc(commentId).get()
      } catch (getErr) {
        if (isDocNotFoundError(getErr)) {
          commentResult = { data: null }
        } else {
          throw getErr
        }
      }
      const comment = commentResult && commentResult.data
      if (!comment) {
        return { found: false, errCode: 'COMMENT_NOT_FOUND' }
      }

      if (comment.postId !== postId) {
        return { found: false, errCode: 'COMMENT_NOT_FOUND' }
      }
      if (comment.status === 'deleted_by_user' || comment.status === 'banned_by_admin' || comment.status === 'hidden') {
        return { found: false, errCode: 'COMMENT_UNAVAILABLE', errMsg: '该评论已被删除或屏蔽，无法点赞' }
      }

      // 3. 检查当前点赞状态
      txStage = 'fetch_like_doc'
      let likeDoc = null
      try {
        likeDoc = await transaction.collection('comment_likes').doc(likeId).get()
      } catch (likeErr) {
        if (isDocNotFoundError(likeErr)) {
          likeDoc = { data: null }
        } else {
          throw likeErr
        }
      }
      const currentlyLiked = Boolean(likeDoc && likeDoc.data)

      // 支持显式 action 幂等请求（如 action: 'like' / 'unlike'），默认 toggle
      let nextLiked = !currentlyLiked
      if (event.action === 'like') {
        if (currentlyLiked) return { found: true, liked: true, idempotent: true, schoolId, commentOwnerId: comment.authorUserId }
        nextLiked = true
      } else if (event.action === 'unlike') {
        if (!currentlyLiked) return { found: true, liked: false, idempotent: true, schoolId, commentOwnerId: comment.authorUserId }
        nextLiked = false
      }

      // 仅在新增点赞时拦截不可用帖子；取消点赞允许撤销
      if (nextLiked && isPostUnavailable(post, collectionName)) {
        return { found: false, errCode: 'POST_UNAVAILABLE' }
      }

      // 4. 原子执行点赞或取消点赞
      // 注意：严格遵从微信云开发规范，doc(likeId).set({ data }) 中绝不能包含 _id 字段，否则报 [-501007 不能更新_id的值]
      if (nextLiked) {
        txStage = 'commit_like_set'
        await transaction.collection('comment_likes').doc(likeId).set({
          data: {
            userId,
            commentId,
            postId,
            schoolId,
            createdAt: Date.now()
          }
        })
        txStage = 'commit_comment_likecount_inc'
        await transaction.collection('post_comments').doc(commentId).update({
          data: { likeCount: _.inc(1) }
        })
      } else {
        txStage = 'commit_like_remove'
        await transaction.collection('comment_likes').doc(likeId).remove()
        txStage = 'commit_comment_likecount_dec'
        await transaction.collection('post_comments').doc(commentId).update({
          data: { likeCount: _.inc(-1) }
        })
      }

      const commentText = (typeof comment.content === 'string' && comment.content.trim())
        || (typeof comment.wbnr === 'string' && comment.wbnr.trim())
        || (Array.isArray(comment.images) && comment.images.length > 0 ? '[图片评论]' : '')

      return {
        found: true,
        liked: nextLiked,
        schoolId,
        commentOwnerId: comment.authorUserId || '',
        commentLevel: comment.level,
        rootCommentId: comment.rootCommentId || '',
        commentContent: commentText
      }
    })
  } catch (txErr) {
    const rawMsg = (txErr && (txErr.errMsg || txErr.message)) || String(txErr)
    const errCode = (txErr && (txErr.errCode || txErr.code)) || ''
    const stack = (txErr && txErr.stack) || ''
    console.error('评论点赞事务异常 [服务端诊断日志]:', {
      stage: txStage,
      errCode: errCode,
      errMsg: rawMsg,
      stack: stack
    })
    const lowerMsg = rawMsg.toLowerCase()
    if (lowerMsg.includes('collection not exists') || lowerMsg.includes('collection not found') || rawMsg.includes('-502005') || errCode === -502005) {
      return { success: false, errCode: 'COLLECTION_NOT_FOUND', errMsg: '数据库集合尚未就绪，请在云控制台创建 comment_likes 集合' }
    }
    if (isDocNotFoundError(txErr)) {
      return { success: false, errCode: 'COMMENT_NOT_FOUND', errMsg: '评论或帖子不存在' }
    }
    return { success: false, errCode: 'LIKE_FAILED', errMsg: '点赞失败，请稍后重试' }
  }

  if (!toggleResult.found) {
    const errCode = toggleResult.errCode || 'COMMENT_NOT_FOUND'
    const errMsg = errCode === 'POST_UNAVAILABLE'
      ? '内容已被下架或删除'
      : (errCode === 'COMMENT_UNAVAILABLE'
        ? (toggleResult.errMsg || '该评论已被删除或屏蔽')
        : (errCode === 'SCHOOL_MISMATCH' ? 'School mismatch' : 'Comment not found'))
    return { success: false, code: errCode, errCode, errMsg }
  }

  // 5. 新点赞通知发送（非本人点赞）
  if (toggleResult.liked && !toggleResult.idempotent && toggleResult.commentOwnerId && toggleResult.commentOwnerId !== userId) {
    try {
      const owner = await userForBusinessId(toggleResult.commentOwnerId, collectionName)
      if (owner && owner._id) {
        const isLevel2 = Number(toggleResult.commentLevel) === 2
        const commentSummary = toggleResult.commentContent || event.bhfpl || ''
        const dzNotification = {
          name: actor.userinfo && actor.userinfo.username || '校园用户',
          photo: actor.userinfo && actor.userinfo.userphoto || '/images/message/touxiang1.png',
          time: Date.now(),
          type: 'pldianzan',
          id: messageId(),
          ssid: postId,
          postId: postId,
          postType: 'ss',
          commentId: commentId,
          bhfpl: commentSummary,
          plnr: commentSummary,
          source: 'message',
          schoolId: toggleResult.schoolId,
          isorder: false
        }
        if (isLevel2) {
          dzNotification.replyId = commentId
        }
        await pushNotification(db.collection.bind(db), owner._id, 'dzmessage', dzNotification, _)
        await bumpForDocumentId(db, owner._id).catch(() => {})
      }
    } catch (err) {
      console.warn('点赞通知发送异常容错:', err)
    }
  }

  // 严格白名单脱敏返回，不泄露用户列表
  return { success: true, liked: toggleResult.liked, type: 'sspinglun', commentId }
}

async function toggleBookmark(event, actorId) {
  await ensureRelationCollection(db, BOOKMARK_COLLECTION)
  const bookmarkId = relationId(actorId, event.id)
  return db.runTransaction(async (transaction) => {
    const postResult = await transaction.collection('ss').doc(event.id).get()
    if (!postResult.data) return { success: false, errCode: 'POST_NOT_FOUND', errMsg: 'Post not found' }
    const schoolId = getPostSchoolId(postResult.data)
    if (!matchesSchoolContext(event, schoolId)) return { success: false, errCode: 'SCHOOL_MISMATCH', errMsg: 'School mismatch' }
    const detail = postResult.data.ss_xx || {}
    if (detail.lzid === actorId) {
      return { success: false, errCode: 'SELF_POST', errMsg: 'Cannot bookmark own post' }
    }
    const relationRes = await transaction.collection(BOOKMARK_COLLECTION).doc(bookmarkId).get().catch(() => ({ data: null }))
    const bookmarkedBefore = Boolean(relationRes && relationRes.data && relationRes.data.userId) || legacyIncludes(detail.Mazhu, actorId)
    const bookmarked = !bookmarkedBefore
    if (bookmarked && isPostUnavailable(postResult.data, 'ss')) {
      return { success: false, code: 'POST_UNAVAILABLE', errCode: 'POST_UNAVAILABLE', errMsg: '内容已被下架或删除，无法收藏' }
    }
    const postUpdate = {}
    // 过渡期：旧数组只减不增
    if (legacyIncludes(detail.Mazhu, actorId)) postUpdate['ss_xx.Mazhu'] = _.pull(actorId)
    if (Object.keys(postUpdate).length > 0) {
      await transaction.collection('ss').doc(event.id).update({ data: postUpdate })
    }
    try {
      if (bookmarked) {
        await transaction.collection(BOOKMARK_COLLECTION).doc(bookmarkId).set({
          data: { userId: actorId, postId: event.id, schoolId, createdAt: Date.now() }
        })
      } else if (relationRes && relationRes.data) {
        await transaction.collection(BOOKMARK_COLLECTION).doc(bookmarkId).remove()
      }
    } catch (relationError) {
      console.warn('post_bookmarks 写入失败，回退旧数组:', relationError && relationError.message || relationError)
      if (bookmarked) {
        await transaction.collection('ss').doc(event.id).update({
          data: { 'ss_xx.Mazhu': _.push(actorId) }
        })
      }
    }
    return { success: true, bookmarked, schoolId }
  })
}

function isValidEntityId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id)
}

async function toggleFavorite(event, actorId) {
  if (!isValidEntityId(actorId) || !isValidEntityId(event.id)) {
    return { success: false, errCode: 'INVALID_ID', errMsg: 'Invalid id format' }
  }
  const collectionName = 'ss'
  const favId = `fav:${actorId}:${event.id}`

  // 1. 验证目标帖子存在性与学校作用域
  const postResult = await db.collection(collectionName).doc(event.id).get().catch(() => ({ data: null }))
  if (!postResult || !postResult.data) {
    return { success: false, errCode: 'POST_NOT_FOUND', errMsg: 'Post not found' }
  }
  const post = postResult.data
  const schoolId = getPostSchoolId(post)
  if (!matchesSchoolContext(event, schoolId)) {
    return { success: false, errCode: 'SCHOOL_MISMATCH', errMsg: 'School mismatch' }
  }

  // 2. 检查当前是否已收藏
  const favDoc = await db.collection('user_favorites').doc(favId).get().catch(() => ({ data: null }))
  const isCurrentlyFavorited = !!(favDoc && favDoc.data)

  if (isCurrentlyFavorited) {
    // 已收藏 -> 取消收藏
    try {
      await db.collection('user_favorites').doc(favId).remove()
    } catch (_) {
      await db.collection('user_favorites').where({ _id: favId }).remove().catch(() => {})
    }
    return {
      success: true,
      isFavorite: false,
      bookmarked: false,
      type: 'favorite',
      postId: event.id
    }
  } else {
    // 未收藏 -> 检查原帖是否下架
    if (isPostUnavailable(post, collectionName)) {
      return { success: false, code: 'POST_UNAVAILABLE', errCode: 'POST_UNAVAILABLE', errMsg: '内容已被下架或删除，无法收藏' }
    }

    // 仅存储关联关系主键、用户ID、帖子ID、所属学校与时间，不存易变及敏感内容快照
    await db.collection('user_favorites').doc(favId).set({
      data: {
        userId: actorId,
        postId: event.id,
        postType: 'ss',
        schoolId: schoolId || '',
        createdAt: Date.now()
      }
    })

    // 3. 收藏通知作者（非本人收藏）
    const detail = post.ss_xx || {}
    const ownerId = detail.lzid || post.authorId || post.userId || ''
    const ownerOpenid = post._openid || detail._openid || ''
    if (ownerId && ownerId !== actorId) {
      try {
        const owner = await userForBusinessId(ownerId, collectionName)
        if (owner && owner._id) {
          const isOrder = Boolean(detail.orderdetail && detail.orderdetail.openlocationtitle)
          const postSummary = (detail.orderdetail && detail.orderdetail.ordertitle) || detail.nr || detail.zbtitle || event.ywnr || event.zbtitle || ''
          const notification = {
            name: event.name || '校园用户',
            photo: event.photo || '/images/message/touxiang1.png',
            time: event.time || Date.now(),
            type: 'shoucang',
            ywnr: postSummary,
            zbtitle: event.zbtitle || detail.zbtitle || '',
            zilei: event.zilei !== undefined ? event.zilei : detail.zilei,
            id: messageId(),
            ssid: event.id,
            postId: event.id,
            postType: 'ss',
            source: 'message',
            schoolId: schoolId || '',
            isorder: isOrder
          }
          await pushNotification(db.collection.bind(db), owner._id, 'dzmessage', notification, _)
          await bumpForDocumentId(db, owner._id).catch(() => {})
        }
      } catch (err) {
        console.warn('收藏通知发送异常容错:', err)
      }
    } else if (!ownerId && ownerOpenid && ownerOpenid !== cloud.getWXContext().OPENID) {
      try {
        const isOrder = Boolean(detail.orderdetail && detail.orderdetail.openlocationtitle)
        const postSummary = (detail.orderdetail && detail.orderdetail.ordertitle) || detail.nr || detail.zbtitle || event.ywnr || event.zbtitle || ''
        const notification = {
          name: event.name || '校园用户',
          photo: event.photo || '/images/message/touxiang1.png',
          time: event.time || Date.now(),
          type: 'shoucang',
          ywnr: postSummary,
          zbtitle: event.zbtitle || detail.zbtitle || '',
          zilei: event.zilei !== undefined ? event.zilei : detail.zilei,
          id: messageId(),
          ssid: event.id,
          postId: event.id,
          postType: 'ss',
          source: 'message',
          schoolId: schoolId || '',
          isorder: isOrder
        }
        await pushNotificationByOpenId(db, ownerOpenid, 'dzmessage', notification, _)
        await bumpForOpenId(db, ownerOpenid).catch(() => {})
      } catch (err) {
        console.warn('收藏通知发送异常容错:', err)
      }
    }

    return {
      success: true,
      isFavorite: true,
      bookmarked: true,
      type: 'favorite',
      postId: event.id
    }
  }
}

exports.main = async (event = {}) => {
  const openid = cloud.getWXContext().OPENID
  if (!openid) return { success: false, errCode: 'UNAUTHENTICATED', errMsg: 'Missing OPENID' }
  const targetPostId = (typeof event.id === 'string' && event.id.trim()) || (typeof event.postId === 'string' && event.postId.trim()) || ''
  if (!targetPostId) {
    return { success: false, errCode: 'INVALID_ID', errMsg: 'Missing post id' }
  }
  if (!event.id && targetPostId) {
    event.id = targetPostId
  }

  const actor = await getActor(openid)
  if (!actor) return { success: false, errCode: 'USER_NOT_FOUND', errMsg: 'User not found' }
  const collectionName = 'ss'
  if (!actor.userId) return { success: false, errCode: 'USER_ID_MISSING' }
  const actorId = actor.userId
  if (await activeGlobalRestriction(actorId)) return { success: false, code: 'ACCOUNT_RESTRICTED', errCode: 'ACCOUNT_RESTRICTED', errMsg: '当前账号暂时受到限制' }
  const trustedEvent = Object.assign({}, event, {
    name: actor.userinfo && actor.userinfo.username || '校园用户',
    photo: actor.userinfo && actor.userinfo.userphoto || '/images/message/touxiang1.png'
  })

  if (event.type === 'favorite') return toggleFavorite(trustedEvent, actorId)
  if (event.type === 'mazhu') return toggleBookmark(trustedEvent, actorId)
  if (event.type === 'ss') return togglePostLike(trustedEvent, actorId, 'ss', 'ss')
  if (event.type === 'sspinglun') {
    const commentCollection = event.collection || 'ss'
    if (commentCollection !== 'ss') {
      return { success: false, errCode: 'INVALID_COLLECTION', errMsg: 'Unsupported collection' }
    }
    // 黑市 2.0 全面统一 V2 独立评论点赞
    return toggleCommentLikeV2(trustedEvent, actor, commentCollection)
  }
  return { success: false, errCode: 'INVALID_TYPE', errMsg: 'Unsupported like type' }
}

exports._private = { toggleCommentLikeV2, isDocNotFoundError, _setTrustedConfig: () => {}, isCommentsV2Enabled: () => true }

