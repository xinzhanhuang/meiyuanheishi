const cloud = require('wx-server-sdk')
const auth = require('./lib/auth')
const identity = require('./lib/identity')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 50
const HOT_COMMENT_MIN_LIKES = 10
const PREVIEW_REPLY_LIMIT = 3

function getPostSchoolId(post) {
  const topLevel = post && typeof post.schoolId === 'string' ? post.schoolId.trim() : ''
  const nested = post && post.ss_xx && typeof post.ss_xx.schoolId === 'string' ? post.ss_xx.schoolId.trim() : ''
  return (topLevel || nested).slice(0, 64)
}

function matchesSchoolContext(requestedSchoolId, postSchoolId) {
  if (!requestedSchoolId) return true
  return requestedSchoolId.trim() === postSchoolId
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
    if (!isPostExplicitlyRestored(post)) return true
  }
  return false
}

function resolveSchoolStatus(schoolDoc) {
  if (!schoolDoc) return 'invalid'
  return typeof schoolDoc.status === 'string' ? schoolDoc.status : 'invalid'
}

// 统一鉴权口径：见 scripts/cloud-shared/auth.js（active / revokedAt / startsAt / expiresAt 全量校验）
async function isUserAdmin(db, userId, schoolId) {
  return auth.isAdminForSchool(db, userId, schoolId)
}

async function getActor(db, openid) {
  if (!openid) return null
  try {
    const result = await db.collection('users').where({ _openid: openid }).limit(1).get()
    return result.data && result.data[0] || null
  } catch (err) {
    console.warn('获取当前用户信息异常:', err && err.message || err)
    return null
  }
}

const SCHOOL_NAME_CACHE_TTL_MS = 5 * 60 * 1000
const _schoolNameCache = new Map()

async function getSchoolNameMap(db, schoolIds) {
  const map = {}
  if (!Array.isArray(schoolIds) || schoolIds.length === 0) return map
  const uniqueIds = [...new Set(schoolIds.filter(Boolean))]
  if (uniqueIds.length === 0) return map

  const now = Date.now()
  const missingIds = []
  for (const sid of uniqueIds) {
    const cached = _schoolNameCache.get(sid)
    if (cached && cached.expiresAt > now) {
      map[sid] = cached.name
    } else {
      missingIds.push(sid)
    }
  }
  if (missingIds.length === 0) return map

  try {
    const res = await db.collection('schools').where({
      _id: db.command.in(missingIds)
    }).limit(100).get().catch(() => ({ data: [] }))
    for (const doc of (res.data || [])) {
      const sid = doc._id || doc.schoolId || doc.id
      const sname = doc.shortName || doc.name || doc.schoolName || sid
      if (sid) {
        map[sid] = sname
        _schoolNameCache.set(sid, { name: sname, expiresAt: now + SCHOOL_NAME_CACHE_TTL_MS })
      }
    }
  } catch (_) {}
  return map
}

async function batchCheckLikes(db, userId, commentIds) {
  const likedSet = new Set()
  if (!userId || !Array.isArray(commentIds) || commentIds.length === 0) return likedSet
  const uniqueIds = [...new Set(commentIds.filter(Boolean))]
  if (uniqueIds.length === 0) return likedSet

  const _ = db.command
  try {
    const res = await db.collection('comment_likes').where({
      userId: userId,
      commentId: _.in(uniqueIds)
    }).limit(100).get()
    for (const item of (res.data || [])) {
      if (item && item.commentId) likedSet.add(item.commentId)
    }
  } catch (err) {
    console.warn('批量查询点赞状态异常:', err && err.message || err)
  }
  return likedSet
}

function formatComment(comment, postInfo, likedSet, schoolNameMap) {
  if (!comment) return null
  const postSchoolId = postInfo.schoolId || ''
  const isDeleted = comment.status === 'deleted_by_user'
  const isBanned = comment.status === 'banned_by_admin' || comment.status === 'hidden'

  // 违规下架评论对公域读取端严格隔离抹除，不予返回
  if (isBanned) return null

  const isMask = comment.isMask === true
  const publicAuthorId = isMask
    ? (comment.identityId || comment.maskId || 'mask')
    : (comment.identityId || comment.authorUserId || '')

  // 严格根据公开身份比对，不使用真实主号反查；马甲贴下相同马甲发评公开展示为楼主，主身份发帖主身份发评展示为楼主
  const isLouzhu = Boolean(
    postInfo.postPublicAuthorId &&
    publicAuthorId &&
    publicAuthorId === postInfo.postPublicAuthorId &&
    isMask === Boolean(postInfo.isPostMask)
  )

  const authorSchoolId = (comment.authorSchoolId || '').trim()
  const authorSchoolLabel = schoolNameMap[authorSchoolId] || authorSchoolId || ''
  // 规则：一级评论与二级回复均在外校发评时显示学校标签，本校不显示
  const authorSchoolVisible = Boolean(
    authorSchoolId && authorSchoolId !== postSchoolId
  )

  const authorSnapshot = comment.authorSnapshot || {}

  // 1:1 完全对齐朵朵软删除占位：头像、昵称、个人主页信息保留，内容按删除原因精确占位
  if (isDeleted) {
    const effectiveReplyCount = Number(comment.replyCount || 0)
    const delType = comment.deleteType || comment.deletedBy || ''
    let placeholderContent = '* 该回复已被本人删除 *'
    if (comment.status === 'banned_by_admin' || comment.status === 'hidden' || comment.status === 'deleted_by_governance' || delType === 'report' || delType === 'admin') {
      placeholderContent = '* 该回复已被围观群众嘘爆 *'
    } else if (delType === 'louzhu') {
      placeholderContent = '* 该回复已被楼主删除 *'
    } else {
      placeholderContent = '* 该回复已被本人删除 *'
    }

    const delRes = {
      commentId: comment._id,
      postId: comment.postId,
      level: Number(comment.level || 1),
      content: placeholderContent,
      deleteType: delType || 'self',
      images: [],
      authorSnapshot: {
        nickname: authorSnapshot.nickname || (isMask ? '匿名学友' : '校园用户'),
        avatar: authorSnapshot.avatar || '/images/message/touxiang1.png',
        gender: authorSnapshot.gender || ''
      },
      authorSchoolId,
      authorSchoolLabel,
      authorSchoolVisible,
      isLouzhu,
      isMask,
      publicAuthorId,
      likeCount: 0,
      pllove: false,
      canReply: false,
      status: 'deleted_by_user',
      createdAt: Number(comment.createdAt || 0)
    }

    if (delRes.level === 1) {
      delRes.replyCount = effectiveReplyCount
      delRes.previewReplies = []
    } else if (delRes.level === 2) {
      delRes.rootCommentId = comment.rootCommentId || ''
      delRes.replyToCommentId = comment.replyToCommentId || ''
      if (comment.replyToTarget) {
        delRes.replyToTarget = {
          nickname: String(comment.replyToTarget.nickname || ''),
          publicAuthorId: String(comment.replyToTarget.publicAuthorId || '')
        }
      }
    }

    return delRes
  }

  const result = {
    commentId: comment._id,
    postId: comment.postId,
    level: Number(comment.level || 1),
    content: String(comment.content || ''),
    images: Array.isArray(comment.images) ? comment.images : [],
    authorSnapshot: {
      nickname: (comment.authorSnapshot && comment.authorSnapshot.nickname) || (isMask ? '匿名学友' : '校园用户'),
      avatar: (comment.authorSnapshot && comment.authorSnapshot.avatar) || '/images/message/touxiang1.png',
      gender: (comment.authorSnapshot && comment.authorSnapshot.gender) || ''
    },
    authorSchoolId,
    authorSchoolLabel,
    authorSchoolVisible,
    isLouzhu,
    isMask,
    isAiComment: comment.authorType === 'ai',
    publicAuthorId,
    likeCount: Math.max(0, Number(comment.likeCount || 0)),
    isHot: Math.max(0, Number(comment.likeCount || 0)) >= HOT_COMMENT_MIN_LIKES,
    isPinned: Boolean(postInfo.pinnedCommentId && postInfo.pinnedCommentId === comment._id),
    isFeatured: false,
    pllove: likedSet.has(comment._id),
    canReply: !postInfo.isPostHidden,
    status: 'normal',
    createdAt: Number(comment.createdAt || 0)
  }

  if (comment.level === 1) {
    result.replyCount = Math.max(0, Number(comment.replyCount || 0))
    result.previewReplies = []
  } else if (comment.level === 2) {
    result.rootCommentId = comment.rootCommentId || ''
    result.replyToCommentId = comment.replyToCommentId || ''
    if (comment.replyToTarget) {
      result.replyToTarget = {
        nickname: String(comment.replyToTarget.nickname || ''),
        publicAuthorId: String(comment.replyToTarget.publicAuthorId || '')
      }
    }
  }

  return result
}

exports.main = async (event = {}, context) => {
  const wxContext = cloud.getWXContext()
  const db = cloud.database()
  const _ = db.command

  const action = typeof event.action === 'string' && event.action.trim() ? event.action.trim() : 'getComments'
  const postId = typeof event.postId === 'string' ? event.postId.trim() : ''

  if (!postId) {
    return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: 'postId 不能为空' }
  }

  // 1. 并行拉取主帖、当前请求者与目标学校状态（3 轮串行压为 1 轮并行）
  const postCol = 'ss'
  const hintSchoolId = typeof event.schoolId === 'string' ? event.schoolId.trim() : ''
  const [postResult, actor, hintedSchoolDoc] = await Promise.all([
    db.collection(postCol).doc(postId).get().then(r => ({ ok: true, data: r && r.data || null })).catch(() => ({ ok: false, data: null })),
    getActor(db, wxContext.OPENID),
    hintSchoolId
      ? db.collection('schools').doc(hintSchoolId).get().then(r => (r && r.data) || null).catch(() => null)
      : Promise.resolve(null)
  ])

  const post = postResult.ok ? postResult.data : null
  if (!post) {
    return { success: false, errCode: 'POST_NOT_FOUND', errMsg: '帖子不存在' }
  }

  const postSchoolId = getPostSchoolId(post)
  if (!matchesSchoolContext(event.schoolId, postSchoolId)) {
    return { success: false, errCode: 'SCHOOL_MISMATCH', errMsg: '学校上下文不匹配' }
  }

  const actorUserId = (actor && actor.userId) || ''

  // 判定当前用户是否为原帖作者；仅在帖子已下架且非作者本人时才查管理员权限，避免正常帖子白查 admin_roles
  const rowOwnerId = (post.ss_xx && post.ss_xx.lzid) || post.authorId || post.userId || ''
  const rowOpenId = post._openid || (post.ss_xx && post.ss_xx._openid) || ''
  const isOwner = identity.isActor(actor, rowOwnerId) ||
    identity.isActor(actor, post.userId) ||
    identity.isActor(actor, post.ss_xx && post.ss_xx.lzid) ||
    identity.isActor(actor, rowOpenId)

  const isUnavailable = isPostUnavailable(post, postCol)
  if (isUnavailable && !isOwner) {
    const isAdmin = await isUserAdmin(db, actorUserId, postSchoolId)
    if (!isAdmin) {
      return { success: false, code: 'POST_UNAVAILABLE', errCode: 'POST_UNAVAILABLE', errMsg: '内容已被下架或删除' }
    }
  }

  // 验证学校运营状态（命中预查结果直接复用，避免二次查询）
  let schoolDoc = (hintSchoolId && hintSchoolId === postSchoolId) ? hintedSchoolDoc : null
  if (!schoolDoc && postSchoolId) {
    try {
      const sRes = await db.collection('schools').doc(postSchoolId).get().catch(() => null)
      if (sRes && sRes.data) schoolDoc = sRes.data
    } catch (_) {}
  }

  const schoolStatus = resolveSchoolStatus(schoolDoc)
  if (schoolStatus !== 'active') {
    return { success: false, errCode: 'SCHOOL_NOT_ACTIVE', errMsg: '该校区尚未开放或已暂停运营' }
  }
  if (schoolDoc && postSchoolId) {
    const sname = schoolDoc.shortName || schoolDoc.name || schoolDoc.schoolName || postSchoolId
    _schoolNameCache.set(postSchoolId, { name: sname, expiresAt: Date.now() + SCHOOL_NAME_CACHE_TTL_MS })
  }

  // 提取帖子公开身份与马甲属性
  const postDetail = post.ss_xx || {}
  const isPostMask = post.isMask === true || postDetail.isMask === true
  const postPublicAuthorId = isPostMask
    ? (post.maskId || postDetail.maskId || post.identityId || postDetail.identityId || '')
    : (postDetail.lzid || post.authorId || post.userId || '')
  const postInfo = {
    postId,
    schoolId: postSchoolId,
    postPublicAuthorId,
    isPostMask,
    isPostHidden: isUnavailable
  }

  // ==========================================
  // ACTION: getReplies (二级回复游标分页)
  // ==========================================
  if (action === 'getReplies') {
    const rootCommentId = typeof event.rootCommentId === 'string' ? event.rootCommentId.trim() : ''
    if (!rootCommentId) {
      return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: 'rootCommentId 不能为空' }
    }

    // 校验一级评论是否存在且未被管理员下架
    let rootComment = null
    try {
      const rRes = await db.collection('post_comments').doc(rootCommentId).get()
      rootComment = rRes.data || null
    } catch (_) {
      return { success: false, errCode: 'COMMENT_NOT_FOUND', errMsg: '一级评论不存在' }
    }

    if (!rootComment || rootComment.postId !== postId) {
      return { success: false, errCode: 'COMMENT_NOT_FOUND', errMsg: '一级评论不存在' }
    }

    if (rootComment.status === 'banned_by_admin' || rootComment.status === 'hidden') {
      return { success: false, errCode: 'COMMENT_UNAVAILABLE', errMsg: '该评论已被管理员屏蔽' }
    }

    let pageSize = Number(event.pageSize)
    if (!Number.isFinite(pageSize) || pageSize <= 0) pageSize = DEFAULT_PAGE_SIZE
    if (pageSize > MAX_PAGE_SIZE) pageSize = MAX_PAGE_SIZE

    const lastCreatedAt = event.lastCreatedAt !== undefined && event.lastCreatedAt !== null ? Number(event.lastCreatedAt) : null
    const lastCommentId = typeof event.lastCommentId === 'string' ? event.lastCommentId.trim() : ''

    if (lastCreatedAt !== null && (!Number.isFinite(lastCreatedAt) || !lastCommentId)) {
      return { success: false, errCode: 'INVALID_CURSOR', errMsg: '无效的游标参数' }
    }

    let queryCond = {
      rootCommentId,
      level: 2,
      status: (typeof _.in === 'function')
        ? _.in(['normal', 'deleted_by_user'])
        : _.or([{ status: 'normal' }, { status: 'deleted_by_user' }])
    }

    if (lastCreatedAt !== null && lastCommentId) {
      queryCond = _.and([
        queryCond,
        _.or([
          { createdAt: _.gt(lastCreatedAt) },
          { createdAt: lastCreatedAt, _id: _.gt(lastCommentId) }
        ])
      ])
    }

    const replyRes = await db.collection('post_comments')
      .where(queryCond)
      .orderBy('createdAt', 'asc')
      .orderBy('_id', 'asc')
      .limit(pageSize)
      .get()

    const rawReplies = replyRes.data || []
    const hasMore = rawReplies.length === pageSize
    const nextCursor = (rawReplies.length > 0 && hasMore)
      ? {
          lastCreatedAt: rawReplies[rawReplies.length - 1].createdAt,
          lastCommentId: rawReplies[rawReplies.length - 1]._id
        }
      : null

    // 收集所有发评人学校与点赞批量匹配
    const schoolIdsToFetch = [postSchoolId, ...rawReplies.map(r => r.authorSchoolId)]
    const schoolNameMap = await getSchoolNameMap(db, schoolIdsToFetch)
    const replyIds = rawReplies.map(r => r._id)
    const likedSet = await batchCheckLikes(db, actor && actor.userId, replyIds)

    const list = rawReplies
      .map(r => formatComment(r, postInfo, likedSet, schoolNameMap))
      .filter(Boolean)

    return {
      success: true,
      list,
      hasMore,
      nextCursor
    }
  }

  // ==========================================
  // ACTION: pinComment / unpinComment / togglePinComment (楼主专属置顶/取消置顶)
  // ==========================================
  if (action === 'pinComment' || action === 'unpinComment' || action === 'togglePinComment') {
    if (!actor || !actor.userId) {
      return { success: false, errCode: 'UNAUTHORIZED', errMsg: '请先登录' }
    }

    // 严格鉴权：只有楼主可以置顶评论（马甲发帖服务端校验归属，严禁根据前端参数判断）
    let isPostOwner = Boolean(actor.userId && (
      actor.userId === post.authorId ||
      actor.userId === post.userId ||
      (post.ss_xx && actor.userId === post.ss_xx.lzid)
    ))
    if (!isPostOwner) {
      // 马甲发帖场景反查：提取帖子上的马甲标识并在当前用户的 masks 数组中校验归属
      const postMaskId = post.identityId || (post.ss_xx && post.ss_xx.identityId) ||
                         post.maskId || (post.ss_xx && post.ss_xx.maskId) ||
                         (post.isMask ? (post.authorId || (post.ss_xx && post.ss_xx.lzid)) : '')
      if (postMaskId && Array.isArray(actor.masks)) {
        isPostOwner = actor.masks.some(m => m && (m.identityId === postMaskId || m.maskId === postMaskId))
      }
    }

    if (!isPostOwner) {
      return { success: false, errCode: 'PERMISSION_DENIED', errMsg: '只有帖子作者可以置顶评论' }
    }

    const isPinAction = action === 'pinComment' ? true : (action === 'unpinComment' ? false : Boolean(event.pinned))
    const commentId = typeof event.commentId === 'string' ? event.commentId.trim() : ''

    if (isPinAction) {
      if (!commentId) {
        return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: 'commentId 不能为空' }
      }

      // 校验目标评论
      let targetComment = null
      try {
        const cRes = await db.collection('post_comments').doc(commentId).get()
        targetComment = cRes.data || null
      } catch (_) {
        return { success: false, errCode: 'COMMENT_NOT_FOUND', errMsg: '评论不存在' }
      }

      if (!targetComment || targetComment.postId !== postId) {
        return { success: false, errCode: 'COMMENT_NOT_FOUND', errMsg: '评论不存在或不属于本帖' }
      }

      if (Number(targetComment.level) !== 1) {
        return { success: false, errCode: 'INVALID_COMMENT_LEVEL', errMsg: '只能置顶一级评论' }
      }

      if (targetComment.status !== 'normal') {
        return { success: false, errCode: 'COMMENT_NOT_ACTIVE', errMsg: '不能置顶已删除或异常的评论' }
      }

      // 原子更新帖子主表中的根字段 pinnedCommentId (唯一权威来源，无多余双写)
      await db.collection(postCol).doc(postId).update({
        data: {
          pinnedCommentId: commentId
        }
      })

      return {
        success: true,
        action: 'pin',
        postId,
        pinnedCommentId: commentId
      }
    } else {
      // 取消置顶：唯一权威来源 pinnedCommentId 置空
      const currentPinnedId = typeof post.pinnedCommentId === 'string' ? post.pinnedCommentId.trim() : null
      if (!commentId || currentPinnedId === commentId) {
        await db.collection(postCol).doc(postId).update({
          data: {
            pinnedCommentId: null
          }
        })
      }

      return {
        success: true,
        action: 'unpin',
        postId,
        pinnedCommentId: null
      }
    }
  }

  // ==========================================
  // ACTION: getFeaturedComments (已废弃系统自动精选置顶，保持安全兼容返回空列表)
  // ==========================================
  if (action === 'getFeaturedComments') {
    return {
      success: true,
      featuredComments: []
    }
  }

  // ==========================================
  // ACTION: locateComment (精准定位目标评论及上下文)
  // ==========================================
  if (action === 'locateComment') {
    const rawTargetId = (typeof event.replyId === 'string' && event.replyId.trim())
      ? event.replyId.trim()
      : ((typeof event.commentId === 'string' && event.commentId.trim()) ? event.commentId.trim() : '')

    if (!rawTargetId) {
      return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: '缺少定位目标 ID' }
    }

    // 1. 精确获取目标评论文档
    let targetDoc = null
    try {
      const tRes = await db.collection('post_comments').doc(rawTargetId).get()
      targetDoc = tRes.data || null
    } catch (_) {
      return { success: false, errCode: 'COMMENT_NOT_FOUND', errMsg: '评论不存在' }
    }

    if (!targetDoc || targetDoc.postId !== postId) {
      return { success: false, errCode: 'COMMENT_NOT_FOUND', errMsg: '评论不存在或不属于本帖' }
    }

    // 2. 状态检查与数据脱敏防泄露
    if (['banned_by_admin', 'deleted_by_governance', 'hidden'].includes(targetDoc.status)) {
      return { success: false, errCode: 'COMMENT_GOVERNANCE_REMOVED', errMsg: '该评论因违规已被处理' }
    }

    const isTargetLevel1 = Number(targetDoc.level || 1) === 1
    const rawPinnedId = typeof post.pinnedCommentId === 'string' && post.pinnedCommentId.trim() ? post.pinnedCommentId.trim() : null

    // 如果是一级已删除评论，在全量软删除模型下允许作为占位定位展示；二级已删除评论不可定位
    if (targetDoc.status === 'deleted_by_user') {
      if (!isTargetLevel1) {
        return { success: false, errCode: 'COMMENT_DELETED', errMsg: '该评论已被删除' }
      }
    }

    // 3. 确定根评论文档与所属分类
    let rootDoc = null
    let targetIsPinned = false

    if (isTargetLevel1) {
      rootDoc = targetDoc
      targetIsPinned = Boolean(rawPinnedId && rawPinnedId === rootDoc._id)
    } else {
      // 二级回复：通过 rootCommentId 读取权威根评论
      const rootId = targetDoc.rootCommentId
      if (!rootId) {
        return { success: false, errCode: 'ROOT_COMMENT_NOT_FOUND', errMsg: '所属根评论缺失' }
      }
      try {
        const rRes = await db.collection('post_comments').doc(rootId).get()
        rootDoc = rRes.data || null
      } catch (_) {
        return { success: false, errCode: 'ROOT_COMMENT_NOT_FOUND', errMsg: '所属根评论不存在' }
      }

      if (!rootDoc || rootDoc.postId !== postId) {
        return { success: false, errCode: 'ROOT_COMMENT_NOT_FOUND', errMsg: '所属根评论不存在或不属于本帖' }
      }

      if (['banned_by_admin', 'deleted_by_governance', 'hidden'].includes(rootDoc.status)) {
        return { success: false, errCode: 'COMMENT_GOVERNANCE_REMOVED', errMsg: '该评论所在会话已被处理' }
      }

      targetIsPinned = Boolean(rawPinnedId && rawPinnedId === rootDoc._id)
    }

    // 4. 如果目标是二级回复，需要拉取覆盖目标回复的回复列表
    let repliesList = []
    if (!isTargetLevel1) {
      try {
        const repRes = await db.collection('post_comments').where({
          rootCommentId: rootDoc._id,
          level: 2,
          status: 'normal'
        }).orderBy('createdAt', 'asc').orderBy('_id', 'asc').limit(50).get()
        repliesList = repRes.data || []
      } catch (err) {
        console.warn('拉取定位二级回复列表失败:', err)
      }
    } else {
      try {
        const repRes = await db.collection('post_comments').where({
          rootCommentId: rootDoc._id,
          level: 2,
          status: 'normal'
        }).orderBy('createdAt', 'asc').orderBy('_id', 'asc').limit(PREVIEW_REPLY_LIMIT).get()
        repliesList = repRes.data || []
      } catch (err) {
        console.warn('拉取定位预览回复失败:', err)
      }
    }

    // 5. 学校字典与点赞状态装载
    const allCommentsForSchool = [rootDoc, ...repliesList]
    const schoolIdsToFetch = [postSchoolId, ...allCommentsForSchool.map(c => c.authorSchoolId)]
    const schoolNameMap = await getSchoolNameMap(db, schoolIdsToFetch)
    const allCommentIds = allCommentsForSchool.map(c => c._id)
    const likedSet = await batchCheckLikes(db, actor && actor.userId, allCommentIds)

    // 6. 格式化根评论与二级回复
    const formattedRoot = formatComment(rootDoc, postInfo, likedSet, schoolNameMap)
    const formattedReplies = repliesList.map(r => formatComment(r, postInfo, likedSet, schoolNameMap)).filter(Boolean)
    if (formattedRoot) {
      formattedRoot.previewReplies = formattedReplies
      formattedRoot.huifu = formattedReplies
      formattedRoot.isPinned = targetIsPinned
    }

    return {
      success: true,
      targetId: rawTargetId,
      rootCommentId: rootDoc._id,
      isPinned: targetIsPinned,
      isLevel1: isTargetLevel1,
      targetComment: formatComment(targetDoc, postInfo, likedSet, schoolNameMap),
      rootComment: formattedRoot,
      replies: formattedReplies
    }
  }

  // ==========================================
  // ACTION: getComments (主列表分页，含楼主置顶与双向排序)
  // ==========================================
  const sortBy = (event.sortBy === 'like') ? 'like' : 'time'
  let pageSize = Number(event.pageSize)
  if (!Number.isFinite(pageSize) || pageSize <= 0) pageSize = DEFAULT_PAGE_SIZE
  if (pageSize > MAX_PAGE_SIZE) pageSize = MAX_PAGE_SIZE

  // 1. 读取并验证楼主置顶评论 (唯一权威来源: post.pinnedCommentId，严禁回退 ss_xx)
  const rawPinnedId = typeof post.pinnedCommentId === 'string' && post.pinnedCommentId.trim() ? post.pinnedCommentId.trim() : null
  let pinnedDoc = null
  let validPinnedCommentId = null

  if (rawPinnedId) {
    try {
      const pRes = await db.collection('post_comments').doc(rawPinnedId).get()
      if (pRes.data && pRes.data.postId === postId && Number(pRes.data.level) === 1 && pRes.data.status === 'normal') {
        pinnedDoc = pRes.data
        validPinnedCommentId = rawPinnedId
      } else {
        // 置顶评论已被删除、屏蔽或状态异常：置顶失效，自动解绑 (仅清空根字段)
        db.collection(postCol).doc(postId).update({
          data: { pinnedCommentId: null }
        }).catch(() => {})
      }
    } catch (_) {
      db.collection(postCol).doc(postId).update({
        data: { pinnedCommentId: null }
      }).catch(() => {})
    }
  }

  // 2. 构造普通列表分页查询（1:1 对齐朵朵自删软删除占位留痕）
  const statusCondition = _.or([
    { status: 'normal' },
    { status: 'deleted_by_user' }
  ])

  const baseFilter = {
    postId,
    level: 1
  }

  // 排除置顶评论，保证普通列表中严格不出现重复记录
  if (validPinnedCommentId) {
    baseFilter._id = _.neq(validPinnedCommentId)
  }

  const queryConditions = [baseFilter, statusCondition]

  let dbQuery = db.collection('post_comments')

  if (sortBy === 'like') {
    // === 点赞排序 (likeCount DESC, createdAt DESC, _id DESC) ===
    const lastLikeCount = event.lastLikeCount !== undefined && event.lastLikeCount !== null ? Number(event.lastLikeCount) : null
    const lastCreatedAt = event.lastCreatedAt !== undefined && event.lastCreatedAt !== null ? Number(event.lastCreatedAt) : null
    const lastCommentId = typeof event.lastCommentId === 'string' ? event.lastCommentId.trim() : ''

    if (lastLikeCount !== null || lastCreatedAt !== null || lastCommentId) {
      if (lastLikeCount === null || lastCreatedAt === null || !lastCommentId || !Number.isFinite(lastLikeCount) || !Number.isFinite(lastCreatedAt)) {
        return { success: false, errCode: 'INVALID_CURSOR', errMsg: '无效的点赞排序游标参数' }
      }
      const cursorCond = _.or([
        { likeCount: _.lt(lastLikeCount) },
        { likeCount: lastLikeCount, createdAt: _.lt(lastCreatedAt) },
        { likeCount: lastLikeCount, createdAt: lastCreatedAt, _id: _.lt(lastCommentId) }
      ])
      queryConditions.push(cursorCond)
    }

    dbQuery = dbQuery
      .where(_.and(queryConditions))
      .orderBy('likeCount', 'desc')
      .orderBy('createdAt', 'desc')
      .orderBy('_id', 'desc')
      .limit(pageSize)

  } else {
    // === 时间排序 (createdAt DESC, _id DESC) ===
    const lastCreatedAt = event.lastCreatedAt !== undefined && event.lastCreatedAt !== null ? Number(event.lastCreatedAt) : null
    const lastCommentId = typeof event.lastCommentId === 'string' ? event.lastCommentId.trim() : ''

    if (lastCreatedAt !== null || lastCommentId) {
      if (lastCreatedAt === null || !lastCommentId || !Number.isFinite(lastCreatedAt)) {
        return { success: false, errCode: 'INVALID_CURSOR', errMsg: '无效的时间排序游标参数' }
      }
      const cursorCond = _.or([
        { createdAt: _.lt(lastCreatedAt) },
        { createdAt: lastCreatedAt, _id: _.lt(lastCommentId) }
      ])
      queryConditions.push(cursorCond)
    }

    dbQuery = dbQuery
      .where(_.and(queryConditions))
      .orderBy('createdAt', 'desc')
      .orderBy('_id', 'desc')
      .limit(pageSize)
  }

  const listRes = await dbQuery.get()
  const rawComments = listRes.data || []
  const rawCount = rawComments.length
  const hasMore = rawCount === pageSize

  let nextCursor = null
  if (rawCount > 0 && hasMore) {
    const lastItem = rawComments[rawCount - 1]
    if (sortBy === 'like') {
      nextCursor = {
        lastLikeCount: Math.max(0, Number(lastItem.likeCount || 0)),
        lastCreatedAt: Number(lastItem.createdAt || 0),
        lastCommentId: lastItem._id
      }
    } else {
      nextCursor = {
        lastCreatedAt: Number(lastItem.createdAt || 0),
        lastCommentId: lastItem._id
      }
    }
  }

  // 3. 收集需要拉取 previewReplies 的根评论（置顶评论 + 当前页普通根评论）
  const allRootComments = []
  if (pinnedDoc) allRootComments.push(pinnedDoc)
  allRootComments.push(...rawComments)

  // 0 条评论直接短路返回，跳过二级回复、学校字典和点赞状态 3 次查库
  if (allRootComments.length === 0) {
    return {
      success: true,
      pinnedComment: null,
      list: [],
      comments: [],
      featuredComments: [],
      hasMore: false,
      nextCursor: null,
      sortBy
    }
  }

  // 对齐朵朵：所有一级根评论统一拉取 previewReplies，不论其 replyCount 计数是否为 0，确保已删除占位回复刷新不消失
  const rootIds = [...new Set(allRootComments.map(c => c && c._id).filter(Boolean))]

  const previewRepliesMap = new Map()
  if (rootIds.length > 0) {
    // 一次批量取回所有根评论的前 N 条回复，避免「每条一级评论一次查询」的 N+1。
    // 按 createdAt/_id 全局升序后分组，组内顺序与原逐条查询完全一致。
    if (typeof _.in === 'function') {
      const batchLimit = Math.min(100, Math.max(20, rootIds.length * PREVIEW_REPLY_LIMIT))
      try {
        const res = await db.collection('post_comments').where({
          rootCommentId: _.in(rootIds),
          level: 2,
          status: _.in(['normal', 'deleted_by_user'])
        }).orderBy('createdAt', 'asc').orderBy('_id', 'asc').limit(batchLimit).get()
        const grouped = new Map()
        for (const row of (res.data || [])) {
          const key = row.rootCommentId
          if (!grouped.has(key)) grouped.set(key, [])
          const list = grouped.get(key)
          if (list.length < PREVIEW_REPLY_LIMIT) list.push(row)
        }
        const rootById = new Map(allRootComments.map(c => [c._id, c]))
        const starved = []
        for (const rid of rootIds) {
          const list = grouped.get(rid) || []
          previewRepliesMap.set(rid, list)
          const root = rootById.get(rid)
          // 批量结果被"回复特别多的根评论"挤占时，单独补查这些根评论，保证与逐条查询结果一致
          if (list.length < PREVIEW_REPLY_LIMIT && Number(root && root.replyCount || 0) > list.length) {
            starved.push(rid)
          }
        }
        if (starved.length) {
          const refill = await Promise.all(starved.map(async (rid) => {
            try {
              const res2 = await db.collection('post_comments').where({
                rootCommentId: rid,
                level: 2,
                status: _.in(['normal', 'deleted_by_user'])
              }).orderBy('createdAt', 'asc').orderBy('_id', 'asc').limit(PREVIEW_REPLY_LIMIT).get()
              return { rid, list: res2.data || [] }
            } catch (err) {
              console.warn('补查一级评论预览回复异常:', rid, err)
              return { rid, list: [] }
            }
          }))
          for (const item of refill) previewRepliesMap.set(item.rid, item.list)
        }
      } catch (err) {
        console.warn('批量拉取一级评论预览回复异常:', err)
        for (const rid of rootIds) previewRepliesMap.set(rid, [])
      }
    } else {
      // 旧 SDK 无 _.in 时退回逐条查询
      const previewQueries = rootIds.map(async (rid) => {
        try {
          const res = await db.collection('post_comments').where({
            rootCommentId: rid,
            level: 2,
            status: (typeof _.in === 'function')
              ? _.in(['normal', 'deleted_by_user'])
              : _.or([{ status: 'normal' }, { status: 'deleted_by_user' }])
          }).orderBy('createdAt', 'asc').orderBy('_id', 'asc').limit(PREVIEW_REPLY_LIMIT).get()
          return { rid, list: res.data || [] }
        } catch (err) {
          console.warn('拉取单条一级评论预览回复异常:', rid, err)
          return { rid, list: [] }
        }
      })

      const previewResults = await Promise.all(previewQueries)
      for (const item of previewResults) {
        previewRepliesMap.set(item.rid, item.list)
      }
    }
  }

  // 4 & 5. 并行批量查询学校字典与当前用户的点赞状态
  const allCommentsForSchool = [...allRootComments]
  for (const replies of previewRepliesMap.values()) {
    allCommentsForSchool.push(...replies)
  }
  const schoolIdsToFetch = [postSchoolId, ...allCommentsForSchool.map(c => c.authorSchoolId)]
  const allCommentIds = allCommentsForSchool.map(c => c._id)
  const [schoolNameMap, likedSet] = await Promise.all([
    getSchoolNameMap(db, schoolIdsToFetch),
    batchCheckLikes(db, actor && actor.userId, allCommentIds)
  ])

  // 6. 格式化装载 previewReplies
  postInfo.pinnedCommentId = validPinnedCommentId

  function formatCommentItem(c) {
    const rawReplies = previewRepliesMap.get(c._id) || []
    const formatted = formatComment(c, postInfo, likedSet, schoolNameMap)
    if (!formatted) return null
    if (formatted.level === 1) {
      formatted.previewReplies = rawReplies
        .map(r => formatComment(r, postInfo, likedSet, schoolNameMap))
        .filter(Boolean)
      if (c.status === 'deleted_by_user') {
        formatted.replyCount = formatted.previewReplies.length < PREVIEW_REPLY_LIMIT
          ? formatted.previewReplies.length
          : Math.max(formatted.previewReplies.length, Number(c.replyCount || 0))
      } else if (formatted.previewReplies.length > 0) {
        formatted.replyCount = Math.max(Number(formatted.replyCount || 0), formatted.previewReplies.length)
      }
    }
    return formatted
  }

  const pinnedComment = pinnedDoc ? formatCommentItem(pinnedDoc) : null
  const comments = rawComments.map(c => formatCommentItem(c)).filter(Boolean)

  return {
    success: true,
    pinnedComment,
    list: comments,
    comments,
    featuredComments: [],
    hasMore,
    nextCursor,
    sortBy
  }
}
