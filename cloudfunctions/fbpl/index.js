const cloud = require('wx-server-sdk')
const { bumpForDocumentId, bumpForUser } = require('./notification-signal')

// 初始化 cloud
cloud.init({
  // API 调用都保持和云函数当前所在环境一致
  env: cloud.DYNAMIC_CURRENT_ENV
})

/*
消息类型：
1.pinglun
2.huifu
*/
async function activeRestriction(db, userId, schoolId, type) {
  let result
  try {
    result = await db.collection('user_restrictions').where({ userId, active: true }).limit(100).get()
  } catch (error) {
    // 首次部署前集合可能尚不存在；不影响原有评论链路。
    return null
  }
  const now = Date.now()
  return (result.data || []).find(item => {
    const expiresAt = Number(item.expiresAt)
    if (expiresAt && expiresAt <= now) return false
    const inSchool = item.scopeSchoolId === '*' || !item.scopeSchoolId || item.scopeSchoolId === schoolId
    const inType = item.type === type || item.type === 'both' || item.type === 'global_ban' || item.type === 'emergency_freeze'
    return inSchool && inType
  }) || null
}

// 60秒短时内存缓存（仅在当前单个云函数容器实例内存生效，用于高频发评削峰；不能跨实例广播清除，多实例最长有60s生效延迟）
const SCHOOL_STATUS_CACHE_TTL = 60 * 1000
const schoolCache = new Map()

async function resolveSchoolStatus(db, postSchoolId) {
  const now = Date.now()
  const cached = schoolCache.get(postSchoolId)
  if (cached && (now - cached.cachedAt < SCHOOL_STATUS_CACHE_TTL)) {
    return cached.status
  }
  let schoolDoc = null
  try {
    const sRes = await db.collection('schools').doc(postSchoolId).get()
    if (sRes && sRes.data) schoolDoc = sRes.data
  } catch (_) {
    try {
      const byId = await db.collection('schools').where({ schoolId: postSchoolId }).limit(1).get()
      if (byId.data && byId.data[0]) schoolDoc = byId.data[0]
    } catch (_) {}
  }
  let status = 'active'
  if (schoolDoc) {
    const rawStatus = schoolDoc.status !== undefined ? schoolDoc.status : schoolDoc.state
    if (rawStatus === true || rawStatus === 1) status = 'active'
    else if (rawStatus === false || rawStatus === 0) status = 'paused'
    else if (rawStatus !== undefined && rawStatus !== null && rawStatus !== '') {
      const normalized = String(rawStatus).trim().toLowerCase()
      if (['active', 'open', 'opened', 'enabled', 'normal', 'online'].includes(normalized)) status = 'active'
      else status = normalized
    }
  }
  schoolCache.set(postSchoolId, { status, cachedAt: now })
  return status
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
  if (collectionName === 'tianmeizhoubian' && detail.checked !== undefined && [false, 2].includes(detail.checked)) {
    return true
  }
  return false
}

function mazhuRecipients(detail, actorId, ownerId) {
  const saved = detail && Array.isArray(detail.Mazhu) ? detail.Mazhu : []
  return [...new Set(saved.filter(recipientId =>
    typeof recipientId === 'string' && recipientId && recipientId !== actorId && recipientId !== ownerId))]
}

function sanitizeSubscribeValue(text, maxLength = 20) {
  if (!text) return '校园动态'
  const cleaned = String(text)
    .replace(/[^\u4e00-\u9fa5a-zA-Z0-9，。！？,.!? ]/g, '')
    .trim()
  const fallback = cleaned || '校园用户'
  return fallback.length > maxLength ? fallback.slice(0, maxLength - 3) + '...' : fallback
}

async function sendNotificationSafely(db, recipientDocId, messageData, bumpSignal = true, recipientUser = null) {
  if (!recipientDocId) return
  try {
    await db.collection('users').doc(recipientDocId).update({
      data: { message: db.command.push(messageData) }
    })
    if (bumpSignal) {
      if (recipientUser && recipientUser.userId && recipientUser._openid) {
        await bumpForUser(db, recipientUser).catch(() => {})
      } else {
        await bumpForDocumentId(db, recipientDocId).catch(() => {})
      }
    }
  } catch (err) {
    console.warn('站内消息写入降级容错:', recipientDocId, err && err.message || err)
  }
}



async function handleCommentV2(event, context, wxContext, t_start, cachedPost = null, cachedActor = null) {
  const db = cloud.database()
  const _ = db.command

  const t_prep_start = Date.now()

  // 1. 用户鉴权与受限检查（优先复用并行预检结果，消除重复查询）
  let actor = cachedActor
  if (!actor) {
    const actorResult = await db.collection('users').where({
      _openid: wxContext.OPENID
    }).limit(1).get()
    actor = actorResult.data && actorResult.data[0]
  }
  if (!actor) return { success: false, errCode: 'USER_NOT_FOUND', errMsg: '用户不存在' }
  if (!actor.userId) return { success: false, errCode: 'USER_ID_MISSING', errMsg: '缺少业务用户ID' }
  if (actor.ban === true) return { success: false, code: 'ACCOUNT_BANNED', errCode: 'ACCOUNT_BANNED', message: '当前账号已被封禁' }

  // 2. 提取并校验 postId 与集合名
  const postId = typeof event.postId === 'string' && event.postId.trim()
    ? event.postId.trim()
    : (event.pinglunnr && typeof event.pinglunnr.ssid === 'string' ? event.pinglunnr.ssid.trim() : '')
  if (!postId) {
    return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: 'postId 不能为空' }
  }

  const postCol = (event.pinglunnr && event.pinglunnr.liuyan)
    ? 'tj'
    : (event.collection === 'tianmeizhoubian' ? 'tianmeizhoubian' : 'ss')

  // 3. 读取主帖并校验有效性、学校与存储版本
  let post = cachedPost
  if (!post) {
    try {
      const postRes = await db.collection(postCol).doc(postId).get()
      post = postRes.data
    } catch (_) {
      return { success: false, errCode: 'POST_NOT_FOUND', errMsg: '帖子不存在' }
    }
  }
  if (!post) {
    return { success: false, errCode: 'POST_NOT_FOUND', errMsg: '帖子不存在' }
  }

  if (isPostUnavailable(post, postCol)) {
    return { success: false, code: 'POST_UNAVAILABLE', errCode: 'POST_UNAVAILABLE', errMsg: '内容已被下架或删除，无法发表评论' }
  }

  const postSchoolId = (typeof post.schoolId === 'string' && post.schoolId.trim())
    || (post.ss_xx && typeof post.ss_xx.schoolId === 'string' && post.ss_xx.schoolId.trim())
    || ''
  if (!postSchoolId) {
    return { success: false, errCode: 'SCHOOL_MISSING', errMsg: '帖子未关联学校' }
  }

  const requestedSchoolId = typeof event.schoolId === 'string' ? event.schoolId.trim() : ''
  if (requestedSchoolId && requestedSchoolId !== postSchoolId) {
    return { success: false, errCode: 'SCHOOL_MISMATCH', errMsg: '学校上下文不匹配' }
  }
  const t_prep_end = Date.now()

  // 4. 校验学校运营状态（带60s内存缓存）与发评人禁言
  const t_school_start = Date.now()
  const [schoolStatus, restricted] = await Promise.all([
    resolveSchoolStatus(db, postSchoolId),
    activeRestriction(db, actor.userId, postSchoolId, 'comment')
  ])

  if (schoolStatus !== 'active') {
    return { success: false, errCode: 'SCHOOL_NOT_ACTIVE', errMsg: '该校区尚未开放或已暂停运营，无法发表评论' }
  }

  if (restricted) {
    return { success: false, code: 'ACCOUNT_RESTRICTED', errCode: 'ACCOUNT_RESTRICTED', message: '当前账号暂时禁止评论' }
  }
  const t_school_end = Date.now()

  // 5. 校验发评内容安全与格式
  const content = (typeof event.content === 'string' && event.content.trim())
    ? event.content.trim()
    : (event.pinglunnr && typeof event.pinglunnr.nr === 'string' && event.pinglunnr.nr.trim()
      ? event.pinglunnr.nr.trim()
      : (event.pinglunnr && typeof event.pinglunnr.wbnr === 'string' ? event.pinglunnr.wbnr.trim() : ''))
  if (!content) {
    return { success: false, errCode: 'INVALID_COMMENT', errMsg: '评论内容不能为空' }
  }
  if (content.length > 1000) {
    return { success: false, errCode: 'CONTENT_TOO_LONG', errMsg: '评论内容不能超过1000字' }
  }

  const rawImages = Array.isArray(event.images)
    ? event.images
    : (event.pinglunnr && Array.isArray(event.pinglunnr.tp) ? event.pinglunnr.tp : [])
  const images = rawImages.filter(img => typeof img === 'string' && img.trim())

  // 6. 确定发评身份（主号 vs 马甲）
  const authorSchoolId = actor.homeSchoolId || actor.schoolId || (actor.userinfo && actor.userinfo.schoolId) || ''
  const requestedIdentityId = typeof event.identityId === 'string' && event.identityId.trim()
    ? event.identityId.trim()
    : (event.pinglunnr && typeof event.pinglunnr.identityId === 'string' ? event.pinglunnr.identityId.trim() : '')

  let isMask = false
  let identityId = actor.userId
  let authorSnapshot = {
    nickname: (actor.userinfo && actor.userinfo.username) || '校园用户',
    avatar: (actor.userinfo && actor.userinfo.userphoto) || '/images/message/touxiang1.png',
    gender: (actor.userinfo && actor.userinfo.gender) || ''
  }

  if (requestedIdentityId && requestedIdentityId !== actor.userId) {
    const masks = Array.isArray(actor.masks) ? actor.masks : []
    const matchedMask = masks.find(m => m && (m.identityId === requestedIdentityId || m.maskId === requestedIdentityId))
    if (!matchedMask) {
      return { success: false, errCode: 'IDENTITY_NOT_FOUND', errMsg: '指定的马甲身份不存在' }
    }
    isMask = true
    identityId = matchedMask.identityId || matchedMask.maskId
    authorSnapshot = {
      nickname: matchedMask.nickname,
      avatar: matchedMask.avatar,
      gender: matchedMask.gender || ''
    }
  }

  // 7. 判断楼主标识（依据公开身份比对）
  const postDetail = post.ss_xx || {}
  const isPostMask = post.isMask === true || postDetail.isMask === true
  const postPublicAuthorId = isPostMask
    ? (post.maskId || postDetail.maskId || post.identityId || postDetail.identityId || '')
    : (postDetail.lzid || post.authorId || post.userId || '')
  const isLouzhu = Boolean(
    postPublicAuthorId &&
    identityId === postPublicAuthorId &&
    isMask === isPostMask
  )

  // 8. 区分一级评论 vs 二级回复
  const explicitRootId = typeof event.rootCommentId === 'string' && event.rootCommentId.trim()
    ? event.rootCommentId.trim()
    : ''
  const legacyReplyUserId = (!explicitRootId && event.pinglunnr && typeof event.pinglunnr.bhfid === 'string' && event.pinglunnr.bhfid.trim())
    || (!explicitRootId && Array.isArray(event.pd) && event.pd[1] && typeof event.pd[1] === 'string' && event.pd[1] !== 'false' && event.pd[1] !== 'true' ? event.pd[1].trim() : '')

  const rootCommentId = explicitRootId
  const level = rootCommentId ? 2 : 1

  const t_target_start = Date.now()
  let replyToCommentId = ''
  let replyToTarget = null
  let rootCommentDoc = null
  let replyTargetUserId = legacyReplyUserId || ''
  let needsTargetDoc = false

  if (level === 2) {
    replyToCommentId = typeof event.replyToCommentId === 'string' && event.replyToCommentId.trim()
      ? event.replyToCommentId.trim()
      : (Array.isArray(event.pd) && event.pd[2] ? String(event.pd[2]).trim() : rootCommentId)

    needsTargetDoc = Boolean(replyToCommentId && replyToCommentId !== rootCommentId)

    // 并行读取根评论与目标评论，消除二次串行网络等待
    const [rRes, tRes] = await Promise.all([
      db.collection('post_comments').doc(rootCommentId).get().catch(() => ({ data: null })),
      needsTargetDoc
        ? db.collection('post_comments').doc(replyToCommentId).get().catch(() => ({ data: null }))
        : Promise.resolve(null)
    ])

    rootCommentDoc = rRes && rRes.data
    if (!rootCommentDoc || rootCommentDoc.postId !== postId) {
      return { success: false, errCode: 'PARENT_COMMENT_NOT_FOUND', errMsg: '一级评论不存在' }
    }
    if (rootCommentDoc.status === 'banned_by_admin' || rootCommentDoc.status === 'hidden') {
      return { success: false, errCode: 'PARENT_COMMENT_UNAVAILABLE', errMsg: '目标评论已被屏蔽' }
    }
    if (rootCommentDoc.status === 'deleted_by_user') {
      return { success: false, errCode: 'COMMENT_DELETED_CANNOT_REPLY', errMsg: '该评论已被删除，无法继续回复' }
    }

    if (needsTargetDoc) {
      const targetDoc = tRes && tRes.data
      if (!targetDoc) {
        return { success: false, errCode: 'TARGET_REPLY_NOT_FOUND', errMsg: '被回复的评论不存在' }
      }
      if (targetDoc.postId !== postId) {
        return { success: false, errCode: 'TARGET_REPLY_POST_MISMATCH', errMsg: '被回复的评论不属于当前帖子' }
      }
      const targetBelongsToRoot = targetDoc.level === 2
        ? (targetDoc.rootCommentId === rootCommentId)
        : (targetDoc._id === rootCommentId)
      if (!targetBelongsToRoot) {
        return { success: false, errCode: 'TARGET_REPLY_ROOT_MISMATCH', errMsg: '被回复的评论不属于当前一级评论' }
      }
      if (targetDoc.status === 'banned_by_admin' || targetDoc.status === 'hidden' || targetDoc.status === 'deleted_by_user') {
        return { success: false, errCode: 'TARGET_REPLY_UNAVAILABLE', errMsg: '被回复的评论已被删除或屏蔽' }
      }
      replyTargetUserId = targetDoc.authorUserId || ''
      replyToTarget = {
        nickname: (targetDoc.authorSnapshot && targetDoc.authorSnapshot.nickname) || '校园用户',
        publicAuthorId: targetDoc.identityId || targetDoc.authorUserId || ''
      }
    } else {
      replyTargetUserId = rootCommentDoc.authorUserId || ''
      replyToTarget = {
        nickname: (rootCommentDoc.authorSnapshot && rootCommentDoc.authorSnapshot.nickname) || '校园用户',
        publicAuthorId: rootCommentDoc.identityId || rootCommentDoc.authorUserId || ''
      }
    }
  }
  const t_target_end = Date.now()

  // 9. 幂等性校验（基于复合主键与事务保证天然排重）
  const clientToken = typeof event.clientToken === 'string' && event.clientToken.trim()
    ? event.clientToken.trim()
    : (typeof event.idempotencyKey === 'string' && event.idempotencyKey.trim()
      ? event.idempotencyKey.trim()
      : (event.pinglunnr && typeof event.pinglunnr.clientToken === 'string' ? event.pinglunnr.clientToken.trim() : ''))

  if (clientToken) {
    if (!/^[a-zA-Z0-9_\-]{1,64}$/.test(clientToken)) {
      return { success: false, errCode: 'INVALID_CLIENT_TOKEN', errMsg: 'clientToken 格式不合法，仅支持1-64位字母、数字、下划线与中划线' }
    }
  }

  // 构造请求特征指纹，防止不同内容复用同一 clientToken 产生假成功
  const currentPayloadFingerprint = JSON.stringify({
    postId,
    level,
    rootCommentId: rootCommentId || '',
    replyToCommentId: replyToCommentId || '',
    content: content.trim()
  })

  // 10. 生成确定且稳定的唯一 commentId
  // 规则：同一用户同一帖子同一 clientToken 绝对唯一；不同用户互不冲突
  const now = Date.now()
  const randomSuffix = Math.random().toString(36).slice(2, 8)
  const commentId = clientToken
    ? (level === 1 ? `c_${postId}_${actor.userId}_${clientToken}` : `r_${postId}_${actor.userId}_${clientToken}`)
    : (level === 1 ? `c_${postId}_${now}_${randomSuffix}` : `r_${rootCommentId}_${now}_${randomSuffix}`)

  const commentDoc = {
    _id: commentId,
    postId,
    schoolId: postSchoolId,
    authorUserId: actor.userId,
    authorSchoolId,
    identityId,
    isMask,
    isLouzhu,
    authorSnapshot,
    level,
    content,
    images,
    likeCount: 0,
    status: 'normal',
    createdAt: now,
    updatedAt: now
  }
  if (clientToken) {
    commentDoc.clientToken = clientToken
    commentDoc.payloadFingerprint = currentPayloadFingerprint
  }

  if (level === 1) {
    commentDoc.replyCount = 0
  } else {
    commentDoc.rootCommentId = rootCommentId
    commentDoc.replyToCommentId = replyToCommentId
    if (replyToTarget) commentDoc.replyToTarget = replyToTarget
  }

  // 11. 数据库事务原子写入
  let isIdempotentHit = false

  // 11.1 事务外前置幂等检查（避免在微信云开发事务内部读取不存在记录导致事务 Abort）
  if (clientToken) {
    try {
      const existingDocRes = await db.collection('post_comments').doc(commentId).get()
      if (existingDocRes && existingDocRes.data) {
        const existingDoc = existingDocRes.data
        if (existingDoc.payloadFingerprint && existingDoc.payloadFingerprint !== currentPayloadFingerprint) {
          return { success: false, errCode: 'CLIENT_TOKEN_CONFLICT', errMsg: 'clientToken 已被其他评论内容使用，请勿重复复用' }
        } else if (existingDoc.content !== content || (existingDoc.rootCommentId || '') !== (rootCommentId || '')) {
          return { success: false, errCode: 'CLIENT_TOKEN_CONFLICT', errMsg: 'clientToken 已被其他评论内容使用，请勿重复复用' }
        }
        const existingIsMask = Boolean(existingDoc.isMask)
        const existingPublicAuthorId = existingIsMask
          ? (existingDoc.identityId || existingDoc.maskId || 'mask')
          : (existingDoc.identityId || existingDoc.authorUserId || '')
        const existingPublicComment = {
          commentId: existingDoc._id,
          _id: existingDoc._id,
          postId: existingDoc.postId,
          level: Number(existingDoc.level || 1),
          content: String(existingDoc.content || ''),
          images: Array.isArray(existingDoc.images) ? existingDoc.images : [],
          authorSnapshot: {
            nickname: (existingDoc.authorSnapshot && existingDoc.authorSnapshot.nickname) || (existingIsMask ? '匿名学友' : '校园用户'),
            avatar: (existingDoc.authorSnapshot && existingDoc.authorSnapshot.avatar) || '/images/message/touxiang1.png',
            gender: (existingDoc.authorSnapshot && existingDoc.authorSnapshot.gender) || ''
          },
          authorSchoolId: (existingDoc.authorSchoolId || '').trim(),
          isLouzhu: Boolean(existingDoc.isLouzhu),
          isMask: existingIsMask,
          publicAuthorId: existingPublicAuthorId,
          likeCount: Math.max(0, Number(existingDoc.likeCount || 0)),
          isHot: false,
          isPinned: false,
          isFeatured: false,
          pllove: false,
          canReply: true,
          status: 'normal',
          createdAt: Number(existingDoc.createdAt || now)
        }
        if (existingPublicComment.level === 1) {
          existingPublicComment.replyCount = Math.max(0, Number(existingDoc.replyCount || 0))
          existingPublicComment.previewReplies = []
        } else if (existingPublicComment.level === 2) {
          existingPublicComment.rootCommentId = existingDoc.rootCommentId || ''
          existingPublicComment.replyToCommentId = existingDoc.replyToCommentId || ''
          if (existingDoc.replyToTarget) {
            existingPublicComment.replyToTarget = {
              nickname: String(existingDoc.replyToTarget.nickname || ''),
              publicAuthorId: String(existingDoc.replyToTarget.publicAuthorId || '')
            }
          }
        }
        const t_total_end = Date.now()
        const timingMetrics = {
          t_parallel_prep_ms: Math.max(0, t_prep_end - t_prep_start),
          t_school_check_ms: 0,
          t_target_lookup_ms: 0,
          t_tx_ms: 0,
          t_notices_ms: 0,
          t_total_ms: Math.max(0, t_total_end - t_start)
        }
        return {
          success: true,
          commentId,
          level,
          postId,
          createdAt: existingDoc.createdAt || now,
          comment: existingPublicComment,
          timing: timingMetrics,
          idempotent: true
        }
      }
    } catch (checkErr) {
      // 记录不存在或集合未初始化是正常分支，继续执行后续逻辑
    }
  }

  // 11.2 事务原子写入（事务内原子守卫主帖与根评论状态，结合原子自增 _.inc(1) 彻底杜绝软删除穿透与 Lost Update）
  const t_tx_start = Date.now()
  let t_tx_end = t_tx_start
  const runTx = typeof db.runTransaction === 'function' ? db.runTransaction.bind(db) : async (fn) => fn(db)
  try {
    await runTx(async (transaction) => {
      // 1. 读：原子守卫最新主帖状态与可用性（防并发软删除、屏蔽与下架）
      // 铁律：事务必须支持 doc.get()；若不支持必须明确报错中止，绝不允许使用事务外缓存继续写入！
      const postDocRef = transaction.collection(postCol).doc(postId)
      if (!postDocRef || typeof postDocRef.get !== 'function') {
        throw new Error('DATABASE_TRANSACTION_READ_UNSUPPORTED')
      }
      let latestPost = null
      try {
        const pRes = await postDocRef.get()
        if (pRes && pRes.data) latestPost = pRes.data
      } catch (getPostErr) {
        const errMsg = getPostErr && (getPostErr.errMsg || getPostErr.message) || String(getPostErr)
        const code = getPostErr && (getPostErr.errCode || getPostErr.code)
        // 仅当底层明确返回文档不存在时，才确认主帖已被物理删除
        if (errMsg.includes('document not exists') || errMsg.includes('-502001') || code === -502001 || errMsg === 'DOC_NOT_FOUND') {
          latestPost = null
        } else {
          // 数据库系统/网络错误：不得静默转换为不存在，直接向上抛出触发事务中止与详细错误审计
          throw getPostErr
        }
      }
      if (!latestPost || isPostUnavailable(latestPost, postCol)) {
        throw new Error('POST_UNAVAILABLE')
      }

      // 2. 读：若为二级回复，原子守卫父级一级评论状态（防止回复已删除或被屏蔽评论）
      if (level === 2) {
        const rootDocRef = transaction.collection('post_comments').doc(rootCommentId)
        if (!rootDocRef || typeof rootDocRef.get !== 'function') {
          throw new Error('DATABASE_TRANSACTION_READ_UNSUPPORTED')
        }
        let latestRoot = null
        try {
          const latestRootRes = await rootDocRef.get()
          if (latestRootRes && latestRootRes.data) latestRoot = latestRootRes.data
        } catch (getRootErr) {
          const errMsg = getRootErr && (getRootErr.errMsg || getRootErr.message) || String(getRootErr)
          const code = getRootErr && (getRootErr.errCode || getRootErr.code)
          if (errMsg.includes('document not exists') || errMsg.includes('-502001') || code === -502001 || errMsg === 'DOC_NOT_FOUND') {
            latestRoot = null
          } else {
            // 数据库读取异常同样直接抛出，遵循失败即中止原则
            throw getRootErr
          }
        }
        if (!latestRoot) throw new Error('PARENT_COMMENT_NOT_FOUND')
        if (latestRoot.status === 'deleted_by_user') throw new Error('COMMENT_DELETED_CANNOT_REPLY')
        if (latestRoot.status === 'banned_by_admin' || latestRoot.status === 'hidden') {
          throw new Error('PARENT_COMMENT_UNAVAILABLE')
        }

        if (needsTargetDoc) {
          const targetDocRef = transaction.collection('post_comments').doc(replyToCommentId)
          if (targetDocRef && typeof targetDocRef.get === 'function') {
            let latestTarget = null
            try {
              const latestTargetRes = await targetDocRef.get()
              if (latestTargetRes && latestTargetRes.data) latestTarget = latestTargetRes.data
            } catch (getTargetErr) {
              const errMsg = getTargetErr && (getTargetErr.errMsg || getTargetErr.message) || String(getTargetErr)
              const code = getTargetErr && (getTargetErr.errCode || getTargetErr.code)
              if (errMsg.includes('document not exists') || errMsg.includes('-502001') || code === -502001 || errMsg === 'DOC_NOT_FOUND') {
                latestTarget = null
              } else {
                throw getTargetErr
              }
            }
            if (!latestTarget) throw new Error('TARGET_REPLY_NOT_FOUND')
            if (latestTarget.postId !== postId) throw new Error('TARGET_REPLY_POST_MISMATCH')
            const latestTargetBelongsToRoot = latestTarget.level === 2
              ? (latestTarget.rootCommentId === rootCommentId)
              : (latestTarget._id === rootCommentId)
            if (!latestTargetBelongsToRoot) throw new Error('TARGET_REPLY_ROOT_MISMATCH')
            if (latestTarget.status === 'deleted_by_user' || latestTarget.status === 'banned_by_admin' || latestTarget.status === 'hidden') {
              throw new Error('TARGET_REPLY_UNAVAILABLE')
            }
          }
        }
      }

      // 3. 写：写入新评论实体
      // 腾讯云 CloudBase 事务规范与真实错误防护：
      // 1) 优先使用 transaction.collection.add() 执行严格单条插入（database.insertDocument），
      //    允许在 data 中传入自定义 _id 作为主键；相同 clientToken 并发时利用唯一主键冲突触发回滚，杜绝覆盖与重复计数。
      // 2) 若在轻量测试/降级环境中仅支持 doc(commentId).set()，必须在写入体中剥离 _id 字段！
      //    因为 CloudBase SDK (document.ts L150) 检测到 data 包含 _id 时会抛出 [-501007 不能更新_id的值]。
      // 3) 若既无 add 又无 set，必须显式抛错中断事务，绝不允许静默跳过导致只有帖子计数被更新。
      const postCommentsCol = transaction.collection('post_comments')
      if (typeof postCommentsCol.add === 'function') {
        const addRes = await postCommentsCol.add({ data: commentDoc })
        if (addRes && addRes.code) throw addRes
      } else {
        const commentDocRef = postCommentsCol.doc(commentId)
        if (typeof commentDocRef.set === 'function') {
          const dataWithoutId = Object.assign({}, commentDoc)
          delete dataWithoutId._id
          const setRes = await commentDocRef.set({ data: dataWithoutId })
          if (setRes && setRes.code) throw setRes
        } else {
          throw new Error('DATABASE_TRANSACTION_WRITE_UNSUPPORTED')
        }
      }

      // 4. 写：使用原子自增 _.inc(1) 更新主帖与父级回复计数（保留原子递增，不恢复旧版覆盖写入，彻底杜绝 Lost Update）
      if (level === 1) {
        await transaction.collection(postCol).doc(postId).update({
          data: { 'ss_xx.huifunb': _.inc(1) }
        })
      } else {
        await transaction.collection('post_comments').doc(rootCommentId).update({
          data: { replyCount: _.inc(1) }
        })
        await transaction.collection(postCol).doc(postId).update({
          data: { 'ss_xx.huifunb': _.inc(1) }
        })
      }
    })
    t_tx_end = Date.now()
  } catch (txError) {
    const rawMsg = txError && (txError.errMsg || txError.message) || String(txError)
    const errCode = txError && (txError.errCode || txError.code) || ''

    if (rawMsg.includes('CLIENT_TOKEN_CONFLICT')) {
      return { success: false, errCode: 'CLIENT_TOKEN_CONFLICT', errMsg: 'clientToken 已被其他评论内容使用，请勿重复复用' }
    }
    if (rawMsg.includes('DATABASE_TRANSACTION_READ_UNSUPPORTED') || rawMsg.includes('DATABASE_TRANSACTION_WRITE_UNSUPPORTED')) {
      console.error('【严重环境异常】事务能力不受底层 SDK 支持，事务强制中止:', rawMsg)
      return { success: false, errCode: 'TRANSACTION_UNSUPPORTED', errMsg: '系统服务暂时不可用，请稍后重试' }
    }
    if (rawMsg.includes('POST_UNAVAILABLE')) {
      return { success: false, errCode: 'POST_UNAVAILABLE', errMsg: '内容已被下架或删除' }
    }
    if (rawMsg.includes('COMMENT_DELETED_CANNOT_REPLY')) {
      return { success: false, errCode: 'COMMENT_DELETED_CANNOT_REPLY', errMsg: '该评论已被删除，无法继续回复' }
    }
    if (rawMsg.includes('PARENT_COMMENT_UNAVAILABLE')) {
      return { success: false, errCode: 'PARENT_COMMENT_UNAVAILABLE', errMsg: '目标评论已被屏蔽' }
    }
    if (rawMsg.includes('PARENT_COMMENT_NOT_FOUND')) {
      return { success: false, errCode: 'PARENT_COMMENT_NOT_FOUND', errMsg: '一级评论不存在' }
    }
    if (rawMsg.includes('TARGET_REPLY_NOT_FOUND')) {
      return { success: false, errCode: 'TARGET_REPLY_NOT_FOUND', errMsg: '被回复的评论不存在' }
    }
    if (rawMsg.includes('TARGET_REPLY_POST_MISMATCH')) {
      return { success: false, errCode: 'TARGET_REPLY_POST_MISMATCH', errMsg: '被回复的评论不属于当前帖子' }
    }
    if (rawMsg.includes('TARGET_REPLY_ROOT_MISMATCH')) {
      return { success: false, errCode: 'TARGET_REPLY_ROOT_MISMATCH', errMsg: '被回复的评论不属于当前一级评论' }
    }
    if (rawMsg.includes('TARGET_REPLY_UNAVAILABLE')) {
      return { success: false, errCode: 'TARGET_REPLY_UNAVAILABLE', errMsg: '被回复的评论已被删除或屏蔽' }
    }

    // 检查是否主键冲突（并发相同 clientToken 写入，利用唯一键保证幂等闭环）
    if (rawMsg.includes('duplicate key') || rawMsg.includes('E11000') || String(errCode).includes('11000')) {
      try {
        const recheckRes = await db.collection('post_comments').doc(commentId).get()
        if (recheckRes && recheckRes.data) {
          const reDoc = recheckRes.data
          if (reDoc.payloadFingerprint === currentPayloadFingerprint || reDoc.content === content) {
            const t_total_end = Date.now()
            const timingMetrics = {
              t_parallel_prep_ms: Math.max(0, t_prep_end - t_prep_start),
              t_school_check_ms: Math.max(0, t_school_end - t_school_start),
              t_target_lookup_ms: Math.max(0, t_target_end - t_target_start),
              t_tx_ms: Math.max(0, t_tx_end - t_tx_start),
              t_notices_ms: 0,
              t_total_ms: Math.max(0, t_total_end - t_start)
            }
            return {
              success: true,
              commentId,
              level,
              postId,
              timing: timingMetrics,
              idempotent: true
            }
          }
          return { success: false, errCode: 'CLIENT_TOKEN_CONFLICT', errMsg: 'clientToken 已被其他评论内容使用，请勿重复复用' }
        }
      } catch (_) {}
    }

    // 检查是否集合不存在
    if (rawMsg.includes('collection not exists') || rawMsg.includes('-502005') || errCode === -502005) {
      console.error('【严重环境异常】数据库集合 post_comments 不存在，请在微信云开发控制台手动创建集合 post_comments:', rawMsg)
      return {
        success: false,
        errCode: 'COLLECTION_NOT_FOUND',
        errMsg: '系统服务暂时不可用，请稍后重试'
      }
    }

    // 检查是否文档不存在
    if (rawMsg.includes('document not exists') || rawMsg.includes('-502001') || errCode === -502001) {
      console.error('事务内引用文档不存在:', rawMsg)
      return {
        success: false,
        errCode: 'DOCUMENT_NOT_FOUND',
        errMsg: '关联帖子或评论数据不存在'
      }
    }

    // 记录详细安全脱敏错误日志，保留在服务端，客户端只返回脱敏错误码及安全提示
    console.error('评论写入事务失败 [服务端诊断日志]:', {
      code: errCode || 'TX_ERROR',
      message: (rawMsg.split('\n')[0] || 'Unknown transaction error').slice(0, 200),
      postId,
      commentId
    })
    return {
      success: false,
      errCode: 'TRANSACTION_FAILED',
      errMsg: '评论发表失败，请稍后重试'
    }
  }

  // 命中幂等无需重复发送通知
  if (isIdempotentHit) {
    return {
      success: true,
      commentId,
      level,
      postId,
      idempotent: true
    }
  }

  // 12. 可靠通知闭环（云函数生命周期内 Promise.allSettled 完整落盘）
  const t_notices_start = Date.now()
  const recipientUserCache = new Map()
  async function resolveRecipient(idStr) {
    if (!idStr) return null
    if (idStr === actor.userId) return actor
    if (recipientUserCache.has(idStr)) return recipientUserCache.get(idStr)
    const found = await db.collection('users').where({ userId: idStr }).limit(1).get().catch(() => ({ data: [] }))
    let u = (found.data && found.data[0]) || null
    if (!u) {
      try {
        const docRes = await db.collection('users').doc(idStr).get()
        if (docRes && docRes.data) u = docRes.data
      } catch (_) {}
    }
    if (!u) {
      try {
        const openidRes = await db.collection('users').where({ _openid: idStr }).limit(1).get()
        if (openidRes && openidRes.data && openidRes.data[0]) u = openidRes.data[0]
      } catch (_) {}
    }
    recipientUserCache.set(idStr, u)
    return u
  }

  const notificationPromises = []

  // 记录发评人“评论过的”快照
  notificationPromises.push(
    db.collection('users').doc(actor._id).update({
      data: {
        pinglunguode: _.push({
          each: [{ id: postId, time: now, nr: (postDetail && postDetail.nr) || '', plnr: content }],
          slice: -10
        })
      }
    }).catch(err => console.warn('更新用户评论历史异常:', err && err.message || err))
  )

  const noticePath = `pages/plate2/plate2?id=${postId}&schoolId=${encodeURIComponent(postSchoolId)}`

  const lzid = postDetail.lzid || post.authorId || post.userId || ''

  // 1. 回复通知（二级回复或旧版带 bhfid 的回复）
  if (replyTargetUserId && replyTargetUserId !== actor.userId) {
    notificationPromises.push((async () => {
      try {
        const replyUser = await resolveRecipient(replyTargetUserId)
        if (replyUser && replyUser._id) {
          const replyMsg = {
            id: postId + now,
            ssid: postId,
            postId: postId,
            postType: 'ss',
            commentId: rootCommentId || commentId,
            replyId: commentId,
            source: 'message',
            schoolId: postSchoolId,
            type: 'huifu',
            time: now,
            bhfpl: (event.pinglunnr && event.pinglunnr.bhfpl) || event.bhfpl || (replyToTarget && replyToTarget.content) || (rootCommentDoc && rootCommentDoc.content) || (replyToTarget && replyToTarget.nickname) || '',
            plnr: content,
            name: authorSnapshot.nickname,
            photo: authorSnapshot.avatar,
            isorder: false
          }

          // 站内信落盘与微信订阅消息推送并行派发（消除串行等待）
          const innerTasks = [
            sendNotificationSafely(db, replyUser._id, replyMsg, true, replyUser)
          ]

          const replyOpenId = replyUser._openid
          const replyCount = replyUser && replyUser.msgnb ? replyUser.msgnb[1] : 0
          if (replyOpenId && replyCount > 0 && !replyUser.online && cloud.openapi && cloud.openapi.subscribeMessage) {
            const subWbnr = sanitizeSubscribeValue(content)
            const subPlnr = sanitizeSubscribeValue(replyMsg.bhfpl || '')
            innerTasks.push(
              cloud.openapi.subscribeMessage.send({
                touser: replyOpenId,
                page: noticePath,
                lang: 'zh_CN',
                data: {
                  phrase1: { value: '梅院黑市' },
                  thing2: { value: subPlnr },
                  thing8: { value: subWbnr }
                },
                templateId: 'hs60e8rl8z2e_dMIRqBgT5izdt7qw_e9O3Y8xWFh9pY',
                miniprogramState: 'formal'
              }).then(() => {
                return db.collection('users').where({
                  _id: replyUser._id,
                  'msgnb.1': db.command.gt(0)
                }).update({
                  data: { 'msgnb.1': db.command.inc(-1) }
                }).catch(() => {})
              }).catch((err) => {
                console.warn('回复订阅消息推送失败:', err && err.message || err)
              })
            )
          }

          await Promise.all(innerTasks)
        }
      } catch (err) {
        console.warn('发送被回复者通知异常:', err)
      }
    })())
  }

  // 2. 主评通知（仅一级评论且无被回复人且非自评时通知楼主）
  const isSelfPost = Boolean(lzid && (lzid === actor.userId || lzid === actor._id || lzid === actor._openid))
  if (level === 1 && !replyTargetUserId && lzid && !isSelfPost) {
    notificationPromises.push((async () => {
      try {
        const ownerUser = await resolveRecipient(lzid)
        if (ownerUser && ownerUser._id && ownerUser._id !== actor._id && ownerUser.userId !== actor.userId) {
          const ownerMsg = {
            id: postId + now,
            ssid: postId,
            postId: postId,
            postType: 'ss',
            commentId: commentId,
            source: 'message',
            schoolId: postSchoolId,
            type: 'pinglun',
            time: now,
            ywnr: (postDetail && postDetail.nr) || '',
            plnr: content,
            name: authorSnapshot.nickname,
            photo: authorSnapshot.avatar,
            isorder: false
          }

          // 站内信落盘与微信订阅消息推送并行派发（消除串行等待）
          const innerTasks = [
            sendNotificationSafely(db, ownerUser._id, ownerMsg, true, ownerUser)
          ]

          const targetOpenId = ownerUser._openid || post._openid
          const count = ownerUser && ownerUser.msgnb ? ownerUser.msgnb[1] : 0
          if (targetOpenId && count > 0 && !ownerUser.online && cloud.openapi && cloud.openapi.subscribeMessage) {
            const subWbnr = sanitizeSubscribeValue((postDetail && postDetail.nr) || '')
            const subPlnr = sanitizeSubscribeValue(content)
            innerTasks.push(
              cloud.openapi.subscribeMessage.send({
                touser: targetOpenId,
                page: noticePath,
                lang: 'zh_CN',
                data: {
                  phrase1: { value: '梅院黑市' },
                  thing2: { value: subPlnr },
                  thing8: { value: subWbnr }
                },
                templateId: 'hs60e8rl8z2e_dMIRqBgT5izdt7qw_e9O3Y8xWFh9pY',
                miniprogramState: 'formal'
              }).then(() => {
                return db.collection('users').where({
                  _id: ownerUser._id,
                  'msgnb.1': db.command.gt(0)
                }).update({
                  data: { 'msgnb.1': db.command.inc(-1) }
                }).catch(() => {})
              }).catch((err) => {
                console.warn('评论订阅消息推送失败:', err && err.message || err)
              })
            )
          }

          await Promise.all(innerTasks)
        }
      } catch (err) {
        console.warn('发送楼主通知异常:', err)
      }
    })())
  }

  // 3. 码住通知（仅在一级评论且无指定回复目标时触发，避免回复刷屏扰民）
  if (level === 1 && !replyTargetUserId) {
    const recipients = mazhuRecipients(postDetail, actor.userId, lzid)
    for (const mUid of recipients) {
      notificationPromises.push((async () => {
        try {
          const mUser = await resolveRecipient(mUid)
          if (mUser && mUser._id) {
            const mMsg = {
              id: postId + now,
              ssid: postId,
              postId: postId,
              postType: 'ss',
              commentId: commentId,
              source: 'message',
              schoolId: postSchoolId,
              type: 'Mazhupinglun',
              time: now,
              ywnr: (postDetail && postDetail.nr) || '',
              plnr: content,
              name: authorSnapshot.nickname,
              photo: authorSnapshot.avatar,
              isorder: false
            }
            await sendNotificationSafely(db, mUser._id, mMsg, true, mUser)
          }
        } catch (err) {
          console.warn('发送马住通知异常:', err)
        }
      })())
    }
  }

  const settled = await Promise.allSettled(notificationPromises)
  const failedNotices = settled.filter(s => s.status === 'rejected')
  const succeededNotices = settled.filter(s => s.status === 'fulfilled')
  const allDelivered = failedNotices.length === 0
  const t_notices_end = Date.now()

  const t_total_end = Date.now()
  const timingMetrics = {
    t_parallel_prep_ms: Math.max(0, t_prep_end - t_prep_start),
    t_school_check_ms: Math.max(0, t_school_end - t_school_start),
    t_target_lookup_ms: Math.max(0, t_target_end - t_target_start),
    t_tx_ms: Math.max(0, t_tx_end - t_tx_start),
    t_notices_ms: Math.max(0, t_notices_end - t_notices_start),
    t_total_ms: Math.max(0, t_total_end - t_start)
  }

  console.log('【fbpl 评论发布链路耗时打点】', JSON.stringify({
    postId,
    commentId,
    level,
    timing: timingMetrics
  }))

  const publicAuthorId = isMask
    ? (identityId || 'mask')
    : (identityId || actor.userId || '')

  const publicComment = {
    commentId,
    _id: commentId,
    postId,
    level,
    content: String(content || ''),
    images: Array.isArray(images) ? images : [],
    authorSnapshot: {
      nickname: authorSnapshot.nickname,
      avatar: authorSnapshot.avatar,
      gender: authorSnapshot.gender || ''
    },
    authorSchoolId,
    isLouzhu,
    isMask,
    publicAuthorId,
    likeCount: 0,
    isHot: false,
    isPinned: false,
    isFeatured: false,
    pllove: false,
    canReply: true,
    status: 'normal',
    createdAt: now
  }
  if (level === 1) {
    publicComment.replyCount = 0
    publicComment.previewReplies = []
  } else if (level === 2) {
    publicComment.rootCommentId = rootCommentId || ''
    publicComment.replyToCommentId = replyToCommentId || ''
    if (replyToTarget) {
      publicComment.replyToTarget = {
        nickname: String(replyToTarget.nickname || ''),
        publicAuthorId: String(replyToTarget.publicAuthorId || '')
      }
    }
  }

  return {
    success: true,
    commentId,
    level,
    postId,
    createdAt: now,
    comment: publicComment,
    timing: timingMetrics,
    noticeStatus: {
      delivered: allDelivered,
      total: settled.length,
      succeeded: succeededNotices.length,
      failed: failedNotices.length,
      failures: failedNotices.map(f => String(f.reason && f.reason.message || f.reason))
    }
  }
}

exports.main = async (event = {}, context) => {
  const t_start = Date.now()
  const wxContext = cloud.getWXContext()
  if (!wxContext.OPENID) return { success: false, errCode: 'UNAUTHENTICATED' }

  // 1. 提取目标 postId 与集合名
  const targetPostId = typeof event.postId === 'string' && event.postId.trim()
    ? event.postId.trim()
    : (event.pinglunnr && typeof event.pinglunnr.ssid === 'string' ? event.pinglunnr.ssid.trim() : '')
  if (!targetPostId) {
    return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: '缺少 postId' }
  }

  const postCol = (event.pinglunnr && event.pinglunnr.liuyan)
    ? 'tj'
    : (event.collection === 'tianmeizhoubian' ? 'tianmeizhoubian' : 'ss')

  // 2. 并行读取主帖权威记录与当前发评人（消除串行网络往返，立省50-100ms）
  const db = cloud.database()
  const [postRes, actorResult] = await Promise.all([
    db.collection(postCol).doc(targetPostId).get().catch(() => ({ data: null })),
    db.collection('users').where({ _openid: wxContext.OPENID }).limit(1).get().catch(() => ({ data: [] }))
  ])

  const post = postRes && postRes.data
  if (!post) {
    return { success: false, errCode: 'POST_NOT_FOUND', errMsg: '帖子不存在' }
  }

  const actor = actorResult && actorResult.data && actorResult.data[0]
  if (!actor) {
    return { success: false, errCode: 'USER_NOT_FOUND', errMsg: '用户不存在' }
  }

  // 黑市 2.0 全面统一 V2 评论体系
  return handleCommentV2(event, context, wxContext, t_start, post, actor)
}

exports._private = {
  mazhuRecipients,
  handleCommentV2,
  _setTrustedConfig: () => {},
  isCommentsV2Enabled: () => true,
  // 仅供单测重置本地测试进程缓存，不能用于线上分布式跨实例清除
  _clearSchoolCache: () => schoolCache.clear()
}
