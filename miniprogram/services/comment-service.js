const { callCloudFunction } = require('../utils/cloud-call')

function missingSchool() {
  const error = new Error('内容学校无法确定')
  error.code = 'SCHOOL_MISSING'
  error.errMsg = error.message
  return Promise.reject(error)
}

function schoolIdOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function publishComment(pinglunnr, pd, contentSchoolId, identityId) {
  const currentSchoolId = schoolIdOf(contentSchoolId) || schoolIdOf(pinglunnr && pinglunnr.schoolId)
  if (!currentSchoolId) return missingSchool()
  const activeIdentityId = identityId || (pinglunnr && pinglunnr.identityId) || ''
  return callCloudFunction('fbpl', {
    schoolId: currentSchoolId,
    identityId: activeIdentityId,
    pinglunnr: Object.assign({}, pinglunnr, { schoolId: currentSchoolId, identityId: activeIdentityId }), pd
  })
}

function publishNearbyComment(pinglunnr, pd, contentSchoolId) {
  const currentSchoolId = schoolIdOf(contentSchoolId) || schoolIdOf(pinglunnr && pinglunnr.schoolId)
  if (!currentSchoolId) return missingSchool()
  return callCloudFunction('fbzbpj', {
    schoolId: currentSchoolId,
    pinglunnr: Object.assign({}, pinglunnr, { schoolId: currentSchoolId }), pd
  })
}

function rateNearbyPost(postId, rating, contentSchoolId) {
  const schoolId = schoolIdOf(contentSchoolId)
  if (!schoolId) return missingSchool()
  return callCloudFunction('fbzbpj', { action: 'ratePost', id: postId, rating, schoolId })
}

function deleteComment(data) {
  const schoolId = schoolIdOf(data && data.schoolId)
  if (!schoolId) return missingSchool()
  return callCloudFunction('delete', { _data: Object.assign({}, data, { schoolId }), type: 'ss' })
}

const _commentStateMap = new Map()

function notifyCommentState(commentId, patch) {
  if (!commentId || !patch) return
  const current = _commentStateMap.get(commentId) || {}
  _commentStateMap.set(commentId, Object.assign({}, current, patch, { _updatedAt: Date.now() }))
}

function getCommentState(commentId) {
  if (!commentId) return null
  return _commentStateMap.get(commentId) || null
}

function clearCommentState(commentId) {
  if (commentId) {
    _commentStateMap.delete(commentId)
  } else {
    _commentStateMap.clear()
  }
}

function applyCommentState(comments) {
  if (!Array.isArray(comments) || comments.length === 0) return { changed: false, list: comments }
  let changed = false
  const updatedList = comments.map(item => {
    if (!item) return item
    const id = item.pinglunID
    if (!id) return item
    const state = getCommentState(id)
    if (!state) return item

    let itemChanged = false
    const cloned = Object.assign({}, item)
    if (state.pllove !== undefined && cloned.pllove !== state.pllove) {
      cloned.pllove = state.pllove
      itemChanged = true
    }
    if (state.pldianzannb !== undefined && cloned.pldianzannb !== state.pldianzannb) {
      cloned.pldianzannb = state.pldianzannb
      itemChanged = true
    }
    if (itemChanged) {
      changed = true
      return cloned
    }
    return item
  })
  return { changed, list: updatedList }
}

function toggleLike(data) {
  const schoolId = schoolIdOf(data && data.schoolId)
  if (!schoolId) return missingSchool()
  return callCloudFunction('dianzan', Object.assign({ type: 'sspinglun' }, data, { schoolId })).then(res => {
    if (res && res.success && res.liked !== undefined && data.plid) {
      notifyCommentState(data.plid, { pllove: res.liked })
    }
    return res
  })
}

function checkText(text) {
  return callCloudFunction('checkStr', { text }).then(result => result.errCode === 0)
}

function checkImage(media) {
  return wx.cloud.callFunction({ name: 'checkImg', data: { media } })
    .then(response => response.result && response.result.errCode)
}

function getComments(params) {
  const schoolId = schoolIdOf(params && params.schoolId)
  const postId = params && params.postId
  if (!postId) {
    const error = new Error('帖子ID无法确定')
    error.code = 'POST_ID_MISSING'
    return Promise.reject(error)
  }
  const payload = {
    action: 'getComments',
    postId,
    schoolId: schoolId || undefined,
    sortBy: params.sortBy || 'time',
    lastLikeCount: params.lastLikeCount,
    lastCreatedAt: params.lastCreatedAt,
    lastCommentId: params.lastCommentId,
    pageSize: params.pageSize || 20
  }
  return callCloudFunction('getComments', payload).then(res => {
    if (!res || !res.success) {
      const err = new Error((res && (res.message || res.errMsg)) || '获取评论失败')
      err.code = (res && (res.code || res.errCode)) || 'GET_COMMENTS_FAILED'
      throw err
    }
    return res
  })
}

function pinComment(params) {
  const schoolId = schoolIdOf(params && params.schoolId)
  const postId = params && params.postId
  const commentId = params && params.commentId
  if (!postId || !commentId) {
    const error = new Error('缺少 postId 或 commentId')
    error.code = 'INVALID_ARGUMENT'
    return Promise.reject(error)
  }
  return callCloudFunction('getComments', {
    action: 'pinComment',
    postId,
    commentId,
    schoolId: schoolId || undefined
  }).then(res => {
    if (!res || !res.success) {
      const err = new Error((res && (res.message || res.errMsg)) || '置顶评论失败')
      err.code = (res && (res.code || res.errCode)) || 'PIN_FAILED'
      throw err
    }
    return res
  })
}

function unpinComment(params) {
  const schoolId = schoolIdOf(params && params.schoolId)
  const postId = params && params.postId
  const commentId = params && params.commentId
  if (!postId) {
    const error = new Error('缺少 postId')
    error.code = 'INVALID_ARGUMENT'
    return Promise.reject(error)
  }
  return callCloudFunction('getComments', {
    action: 'unpinComment',
    postId,
    commentId,
    schoolId: schoolId || undefined
  }).then(res => {
    if (!res || !res.success) {
      const err = new Error((res && (res.message || res.errMsg)) || '取消置顶失败')
      err.code = (res && (res.code || res.errCode)) || 'UNPIN_FAILED'
      throw err
    }
    return res
  })
}

function getReplies(params) {
  const schoolId = schoolIdOf(params && params.schoolId)
  const postId = params && params.postId
  const rootCommentId = params && params.rootCommentId
  if (!postId || !rootCommentId) {
    const error = new Error('参数缺失')
    error.code = 'PARAM_MISSING'
    return Promise.reject(error)
  }
  const payload = {
    action: 'getReplies',
    postId,
    rootCommentId,
    schoolId: schoolId || undefined,
    lastCreatedAt: params.lastCreatedAt,
    lastCommentId: params.lastCommentId,
    pageSize: params.pageSize || 20
  }
  return callCloudFunction('getComments', payload).then(res => {
    if (!res || !res.success) {
      const err = new Error((res && (res.message || res.errMsg)) || '获取回复失败')
      err.code = (res && (res.code || res.errCode)) || 'GET_REPLIES_FAILED'
      throw err
    }
    return res
  })
}

function locateComment(params) {
  const schoolId = schoolIdOf(params && params.schoolId)
  const postId = params && params.postId
  const commentId = params && params.commentId
  const replyId = params && params.replyId
  if (!postId || (!commentId && !replyId)) {
    const error = new Error('参数缺失')
    error.code = 'PARAM_MISSING'
    return Promise.reject(error)
  }
  const payload = {
    action: 'locateComment',
    postId,
    commentId: commentId || undefined,
    replyId: replyId || undefined,
    schoolId: schoolId || undefined,
    sortBy: params.sortBy || 'time'
  }
  return callCloudFunction('getComments', payload).then(res => {
    if (!res || !res.success) {
      const err = new Error((res && (res.message || res.errMsg)) || '定位评论失败')
      err.code = (res && (res.code || res.errCode)) || 'LOCATE_FAILED'
      throw err
    }
    return res
  })
}

function adaptReplyToViewModel(r, rootComment, postContext) {
  if (!r) return null
  const commentId = r.commentId || r._id || ''
  const isDeleted = r.status === 'deleted_by_user' || r.isPlaceholder === true
  
  const authorSnapshot = r.authorSnapshot || {}
  const publicAuthorId = r.publicAuthorId || (r.isMask ? (r.identityId || 'mask') : (r.identityId || ''))
  const rawNickname = authorSnapshot.nickname || (r.isMask ? '匿名学友' : '校园用户')
  
  let displayName = rawNickname
  const replyToTarget = r.replyToTarget || {}
  const replyToNickname = replyToTarget.nickname || ''
  const isDirectToRoot = !r.replyToCommentId || (rootComment && r.replyToCommentId === (rootComment.commentId || rootComment._id))
  
  if (!isDirectToRoot && replyToNickname) {
    displayName = `${rawNickname} 回复 ${replyToNickname}`
  }

  return {
    commentId,
    _id: commentId,
    pinglunID: commentId,
    level: 2,
    rootCommentId: r.rootCommentId || (rootComment && (rootComment.commentId || rootComment._id)) || '',
    replyToCommentId: r.replyToCommentId || '',
    name: isDeleted ? '已删除' : displayName,
    rawNickname: isDeleted ? '已删除' : rawNickname,
    targetNickname: isDeleted ? '' : replyToNickname,
    photo: isDeleted ? '/images/message/touxiang1.png' : (authorSnapshot.avatar || '/images/message/touxiang1.png'),
    gender: isDeleted ? '' : (authorSnapshot.gender || ''),
    wbnr: isDeleted ? '该回复已删除' : (r.content || r.wbnr || ''),
    content: isDeleted ? '该回复已删除' : (r.content || r.wbnr || ''),
    tp: isDeleted ? [] : (Array.isArray(r.images) ? r.images : (r.tp || [])),
    images: isDeleted ? [] : (Array.isArray(r.images) ? r.images : []),
    time: Number(r.createdAt || r.time || 0),
    riqi: Number(r.createdAt || r.time || 0),
    createdAt: Number(r.createdAt || r.time || 0),
    plrid: publicAuthorId,
    identityId: publicAuthorId,
    publicAuthorId: publicAuthorId,
    isAiComment: !isDeleted && r.isAiComment === true,
    isMask: r.isMask === true,
    authorSchoolVisible: false,
    authorSchoolLabel: '',
    authorSchoolId: '',
    isLouzhu: isDeleted ? false : !!r.isLouzhu,
    louzhu: isDeleted ? false : !!r.isLouzhu,
    bhfid: isDeleted ? '' : (replyToTarget.publicAuthorId || ''),
    bhfpl: '',
    lv: isDirectToRoot ? 1 : 2,
    pldianzannb: isDeleted ? 0 : Math.max(0, Number(r.likeCount || r.pldianzannb || 0)),
    likeCount: isDeleted ? 0 : Math.max(0, Number(r.likeCount || r.pldianzannb || 0)),
    pllove: isDeleted ? false : Boolean(r.pllove),
    status: r.status || (isDeleted ? 'deleted_by_user' : 'normal'),
    isPlaceholder: isDeleted
  }
}

function adaptCommentToViewModel(c, postContext) {
  if (!c) return null
  const commentId = c.commentId || c._id || ''
  const isDeleted = c.status === 'deleted_by_user' || c.isPlaceholder === true
  
  const authorSnapshot = c.authorSnapshot || {}
  const publicAuthorId = c.publicAuthorId || (c.isMask ? (c.identityId || 'mask') : (c.identityId || ''))
  
  const previewReplies = Array.isArray(c.previewReplies) ? c.previewReplies : []
  const replyCount = Math.max(0, Number(c.replyCount || c.huifunb || 0))
  
  const adaptedReplies = previewReplies.map(r => adaptReplyToViewModel(r, { commentId, _id: commentId }, postContext)).filter(Boolean)
  
  const postSchoolId = (postContext && postContext.schoolId) || ''
  const authorSchoolId = (c.authorSchoolId || '').trim()
  const authorSchoolVisible = isDeleted ? false : (
    c.authorSchoolVisible !== undefined
      ? Boolean(c.authorSchoolVisible)
      : Boolean(authorSchoolId && postSchoolId && authorSchoolId !== postSchoolId)
  )
  const authorSchoolLabel = isDeleted ? '' : (c.authorSchoolLabel || authorSchoolId || '')

  return {
    commentId,
    _id: commentId,
    pinglunID: commentId,
    level: 1,
    name: isDeleted ? '已删除' : (authorSnapshot.nickname || (c.isMask ? '匿名学友' : '校园用户')),
    photo: isDeleted ? '/images/message/touxiang1.png' : (authorSnapshot.avatar || '/images/message/touxiang1.png'),
    gender: isDeleted ? '' : (authorSnapshot.gender || ''),
    wbnr: isDeleted ? '该评论已删除' : (c.content || c.wbnr || ''),
    content: isDeleted ? '该评论已删除' : (c.content || c.wbnr || ''),
    tp: isDeleted ? [] : (Array.isArray(c.images) ? c.images : (c.tp || [])),
    images: isDeleted ? [] : (Array.isArray(c.images) ? c.images : []),
    time: Number(c.createdAt || c.time || 0),
    createdAt: Number(c.createdAt || c.time || 0),
    plrid: publicAuthorId,
    identityId: publicAuthorId,
    publicAuthorId: publicAuthorId,
    isAiComment: !isDeleted && c.isAiComment === true,
    isMask: c.isMask === true,
    isLouzhu: isDeleted ? false : !!c.isLouzhu,
    louzhu: isDeleted ? false : !!c.isLouzhu,
    authorSchoolVisible,
    authorSchoolLabel,
    authorSchoolId: isDeleted ? '' : authorSchoolId,
    pldianzannb: isDeleted ? 0 : Math.max(0, Number(c.likeCount || c.pldianzannb || 0)),
    likeCount: isDeleted ? 0 : Math.max(0, Number(c.likeCount || c.pldianzannb || 0)),
    pllove: isDeleted ? false : Boolean(c.pllove),
    huifunb: replyCount,
    replyCount: replyCount,
    huifu: adaptedReplies,
    zhankai: false,
    hasMoreReplies: replyCount > adaptedReplies.length,
    replyNextCursor: c.replyNextCursor || null,
    status: c.status || (isDeleted ? 'deleted_by_user' : 'normal'),
    isPlaceholder: isDeleted,
    canReply: !isDeleted && c.canReply !== false,
    canLike: !isDeleted && c.canLike !== false,
    isFeatured: c.isFeatured === true,
    isHot: isDeleted ? false : Boolean(c.isHot || (Number(c.likeCount || c.pldianzannb || 0) >= 10)),
    isPinned: isDeleted ? false : Boolean(c.isPinned)
  }
}

function deduplicateComments(featuredList, regularList) {
  const featured = Array.isArray(featuredList) ? featuredList : []
  const regular = Array.isArray(regularList) ? regularList : []
  
  const featuredIdSet = new Set()
  const markedFeatured = featured.slice(0, 3).map(c => {
    const id = c.commentId || c._id
    if (id) featuredIdSet.add(id)
    return Object.assign({}, c, { isFeatured: true })
  })

  const deduplicatedRegular = regular.filter(c => {
    const id = c.commentId || c._id
    return !id || !featuredIdSet.has(id)
  })

  return {
    featured: markedFeatured,
    regular: deduplicatedRegular,
    merged: [...markedFeatured, ...deduplicatedRegular]
  }
}

function publishCommentV2(params) {
  const schoolId = schoolIdOf(params && params.schoolId)
  if (!schoolId) return missingSchool()
  const postId = params && params.postId
  if (!postId) {
    const error = new Error('postId 不能为空')
    error.code = 'INVALID_ARGUMENT'
    return Promise.reject(error)
  }
  const clientToken = (params && params.clientToken) || `ct_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  return callCloudFunction('fbpl', {
    action: 'commentV2',
    postId,
    schoolId,
    content: params.content,
    images: params.images || [],
    rootCommentId: params.rootCommentId,
    replyToCommentId: params.replyToCommentId,
    replyToTarget: params.replyToTarget,
    identityId: params.identityId || '',
    clientToken
  }).then(res => {
    if (!res || !res.success) {
      const err = new Error((res && (res.message || res.errMsg)) || '发表评论失败')
      err.code = (res && (res.code || res.errCode)) || 'PUBLISH_FAILED'
      throw err
    }
    return res
  })
}

function toggleLikeV2(params) {
  const schoolId = schoolIdOf(params && params.schoolId)
  if (!schoolId) return missingSchool()
  const commentId = params && (params.commentId || params.plid)
  const postId = params && (params.postId || params.id)
  if (!commentId || !postId) {
    const error = new Error('缺少 commentId 或 postId')
    error.code = 'INVALID_ARGUMENT'
    return Promise.reject(error)
  }
  const action = params.action || (params.targetLiked ? 'like' : 'unlike')
  return callCloudFunction('dianzan', {
    type: 'sspinglun',
    id: postId,
    postId,
    commentId,
    plid: commentId,
    schoolId,
    action
  }).then(res => {
    if (!res || !res.success) {
      const err = new Error((res && (res.message || res.errMsg)) || '点赞失败')
      err.code = (res && (res.code || res.errCode)) || 'LIKE_FAILED'
      throw err
    }
    if (res && res.liked !== undefined) {
      notifyCommentState(commentId, { pllove: res.liked })
    }
    return res
  })
}

function deleteCommentV2(params) {
  const schoolId = schoolIdOf(params && params.schoolId)
  if (!schoolId) return missingSchool()
  const commentId = params && params.commentId
  const postId = params && params.postId
  if (!commentId || !postId) {
    const error = new Error('缺少 commentId 或 postId')
    error.code = 'INVALID_ARGUMENT'
    return Promise.reject(error)
  }
  return callCloudFunction('delete', {
    action: 'deleteCommentV2',
    postId,
    commentId,
    schoolId
  }).then(res => {
    if (!res || !res.success) {
      const err = new Error((res && (res.message || res.errMsg)) || '删除评论失败')
      err.code = (res && (res.code || res.errCode)) || 'DELETE_FAILED'
      throw err
    }
    return res
  })
}

function reportCommentV2(params) {
  const schoolId = schoolIdOf(params && params.schoolId)
  if (!schoolId) return missingSchool()
  const commentId = params && params.commentId
  const postId = params && params.postId
  if (!commentId || !postId) {
    const error = new Error('缺少 commentId 或 postId')
    error.code = 'INVALID_ARGUMENT'
    return Promise.reject(error)
  }
  return callCloudFunction('jubao', {
    targetType: 'comment',
    commentId,
    postId,
    schoolId,
    reason: params.reason || '违规内容'
  }).then(res => {
    if (!res || !res.success) {
      const err = new Error((res && (res.message || res.errMsg)) || '举报失败')
      err.code = (res && (res.code || res.errCode)) || 'REPORT_FAILED'
      throw err
    }
    return res
  })
}

module.exports = {
  publishComment,
  publishNearbyComment,
  rateNearbyPost,
  deleteComment,
  toggleLike,
  checkText,
  checkImage,
  notifyCommentState,
  getCommentState,
  clearCommentState,
  applyCommentState,
  getComments,
  getReplies,
  adaptCommentToViewModel,
  adaptReplyToViewModel,
  deduplicateComments,
  publishCommentV2,
  toggleLikeV2,
  deleteCommentV2,
  reportCommentV2,
  pinComment,
  unpinComment,
  locateComment
}
