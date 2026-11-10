const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

const SCOPES = new Set(['home', 'homePin', 'pinned', 'board', 'boardSearch', 'tag', 'discover', 'globalSearch', 'hot', 'around'])
const SORTS = new Set(['time', 'likes', 'comments', 'rating', 'comprehensive'])
const SCOPE_SORTS = {
  home: ['time'], homePin: ['time'], pinned: ['likes'], board: ['time', 'likes'], boardSearch: ['time'],
  tag: ['time', 'likes'], discover: ['time'], globalSearch: ['time', 'likes', 'comments'], hot: ['likes', 'comments'],
  around: ['comprehensive', 'rating', 'comments', 'time']
}

function fail(code) { return { success: false, errCode: code, list: [] } }
function validSchoolId(value) { return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value) }
function finiteInteger(value, min, max) { return Number.isInteger(value) && value >= min && value <= max }
function escapeRegex(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }
function safeText(value, max) { return typeof value === 'string' ? value.trim().slice(0, max) : '' }

async function schoolAvailable(schoolId) {
  try {
    const result = await db.collection('schools').doc(schoolId).get()
    const school = result.data || {}
    if ((school.id || school.schoolId || school._id) === schoolId && ['active', 'preparing', 'paused'].includes(school.status)) return true
  } catch (_) {}
  try {
    const result = await db.collection('schools').where({ id: schoolId, status: _.in(['active', 'preparing', 'paused']) }).limit(1).get()
    if (result.data && result.data.length) return true
  } catch (_) {}
  try {
    const result = await db.collection('schools').where({ schoolId, status: _.in(['active', 'preparing', 'paused']) }).limit(1).get()
    return !!(result.data && result.data.length)
  } catch (_) { return false }
}

async function actorIdentity(openid) {
  if (!openid) return null
  const result = await db.collection('users').where({ _openid: openid }).field({ _id: true, userId: true }).limit(1).get()
  return result.data && result.data[0] || null
}

async function isUserAdmin(userId, schoolId) {
  if (!userId) return false
  try {
    const rolesRes = await db.collection('admin_roles').where({
      userId,
      active: true
    }).limit(10).get()
    const roles = (rolesRes && rolesRes.data) || []
    return roles.some(r => r.role === 'hq_admin' || r.schoolId === schoolId || r.scopeSchoolId === '*' || r.scopeSchoolId === schoolId)
  } catch (_) {
    return false
  }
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

function visibilityWhere(schoolId, scope) {
  const where = {
    schoolId,
    status: _.nin(['hidden', 'deleted']),
    moderationStatus: _.nin(['hidden', 'deleted'])
  }
  if (typeof _.or !== 'function') {
    where['ss_xx.jubao.1'] = _.lte(9)
  }
  return where
}

function ssWhere(event) {
  const scope = event.scope
  const where = visibilityWhere(event.schoolId, scope)
  if (scope === 'home') {
    where['ss_xx.sstype'] = _.neq(true)
    const minTime = (typeof event.since === 'number' && event.since > 0) ? event.since : (event.contentType === 'all' ? 0 : (event.since || 0))
    where.time = _.gt(minTime)
    where['ss_xx.orderdetail.openlocationtitle'] = event.contentType === 'all' ? _.neq('111') : _.neq('')
  } else if (scope === 'pinned') {
    where.time = _.gt(event.since)
    where['ss_xx.orderdetail.openlocationtitle'] = _.eq('')
  } else if (scope === 'board' || scope === 'boardSearch') {
    where['ss_xx.choosetitle'] = event.board
    where.time = _.gt(event.since)
    if (scope === 'boardSearch') where['ss_xx.nr'] = db.RegExp({ regexp: escapeRegex(event.keyword), options: 'i' })
  } else if (scope === 'tag') {
    where['ss_xx.tags'] = event.tag
    where.time = _.gt(event.since)
    where['ss_xx.orderdetail.openlocationtitle'] = _.eq('')
  } else if (scope === 'discover') {
    where.time = _.gt(event.since)
    where['ss_xx.orderdetail.openlocationtitle'] = event.contentType === 'order' ? _.neq('') : _.neq('111')
  } else if (scope === 'hot') {
    where['ss_xx.orderdetail.openlocationtitle'] = _.eq('')
    if (event.minComments) where['ss_xx.huifunb'] = _.gt(event.minComments)
    else where.time = _.gt(event.since)
  }
  return where
}

function orderFields(query, event) {
  if (event.scope === 'around') {
    if (event.sort === 'comprehensive') return query.orderBy('ss_xx.dianzannb', 'desc').orderBy('ss_xx.huifunb', 'desc').orderBy('_createTime', 'desc').orderBy('_id', 'desc')
    const field = { rating: 'ss_xx.remark_num', comments: 'ss_xx.huifunb', likes: 'ss_xx.dianzannb', time: 'time' }[event.sort]
    return query.orderBy(field, 'desc').orderBy('_createTime', 'desc').orderBy('_id', 'desc')
  }
  const field = event.scope === 'pinned' ? 'ss_xx.look'
    : event.sort === 'likes' ? 'ss_xx.dianzannb'
      : event.sort === 'comments' ? 'ss_xx.huifunb' : 'time'
  return query.orderBy(field, 'desc').orderBy('_id', 'desc')
}

function pick(source, keys) {
  const out = {}
  for (const key of keys) if (source && Object.prototype.hasOwnProperty.call(source, key)) out[key] = source[key]
  return out
}

function commentPreview(value) {
  return (Array.isArray(value) ? value : [])
    .slice().sort((a, b) => Number(b && b.pldianzannb || 0) - Number(a && a.pldianzannb || 0))
    .slice(0, 3).map(item => {
      item = item || {}
      const isMask = item.isMask === true
      const commentIdentity = item.identityId || item.maskId || 'mask'
      const publicPlrid = isMask ? commentIdentity : (item.plrid || item.userId || item.openid || item._openid || '')
      const picked = pick(item, ['name', 'wbnr', 'tp', 'pldianzannb', 'photo', 'time', 'firsttime', 'riqi', 'createdAt', 'authorSchoolId', 'pinglunID', 'gender', 'louzhu'])
      if (!picked.photo) picked.photo = '/images/message/touxiang1.png'
      picked.plrid = publicPlrid
      picked.isMask = isMask
      picked.identityId = isMask ? commentIdentity : ''
      return picked
    })
}

function formatV2CommentPreview(commentList) {
  return (Array.isArray(commentList) ? commentList : [])
    .slice(0, 3).map(item => {
      item = item || {}
      const isMask = item.isMask === true
      const commentIdentity = item.identityId || item.maskId || 'mask'
      const publicPlrid = isMask ? commentIdentity : (item.identityId || item.authorUserId || item.plrid || '')
      const authorSnapshot = item.authorSnapshot || {}
      const nickname = authorSnapshot.nickname || (isMask ? '匿名学友' : '校园用户')
      const photo = authorSnapshot.avatar || '/images/message/touxiang1.png'
      const gender = authorSnapshot.gender || ''
      const content = item.content || item.wbnr || ''
      const images = Array.isArray(item.images) ? item.images : (Array.isArray(item.tp) ? item.tp : [])
      const likeCount = Math.max(0, Number(item.likeCount || item.pldianzannb || 0))
      const timeVal = Number(item.createdAt || item.time || 0)

      return {
        pinglunID: item._id,
        commentId: item._id,
        name: nickname,
        wbnr: content,
        content,
        tp: images,
        photo,
        gender,
        pldianzannb: likeCount,
        likeCount,
        isLouzhu: item.isLouzhu === true,
        louzhu: item.isLouzhu === true,
        isAiComment: item.authorType === 'ai',
        isMask,
        identityId: isMask ? commentIdentity : '',
        plrid: publicPlrid,
        authorSchoolId: item.authorSchoolId || '',
        createdAt: timeVal,
        time: timeVal,
        firsttime: timeVal,
        riqi: timeVal
      }
    })
}

function publicPost(row, actorId, scope, postCommentsMap, voteResultMap) {
  const detail = row.ss_xx || {}
  const isMask = row.isMask === true || detail.isMask === true
  const maskId = row.maskId || detail.maskId || (isMask ? (row.identityId || detail.identityId || '') : '')
  const owner = !!actorId && actorId === (detail.lzid || row.authorId || row.userId)
  const result = pick(row, ['_id', 'schoolId', 'postType', 'time', 'authorSchoolId', 'voteOption', 'votepeopleNumber', 'isEnd'])
  if (row.authorType === 'ai') result.isAiPost = true
  if (scope === 'pinned') {
    result.ss_xx = pick(detail, ['nr', 'look'])
    result.ss_xx.orderdetail = { openlocationtitle: '' }
  } else {
    result.isMask = isMask
    result.maskId = maskId
    const publicUserId = (isMask && !owner) ? maskId : (row.userId || row.authorId || detail.lzid || '')
    result.userId = publicUserId
    result.ss_xx = pick(detail, [
      'schoolId', 'authorSchoolId', 'firsttime', 'nr', 'tp', 'tuswiper', 'userphoto',
      'username', 'gender', 'zhuanye', 'niming1', 'choosetitle', 'isover', 'look',
      'dianzannb', 'huifunb', 'sharenb', 'lzid'
    ])
    result.ss_xx.lzid = publicUserId
    result.ss_xx.isMask = isMask
    result.ss_xx.identityId = isMask ? maskId : ''

    // 首页评论预览唯一数据源为 Comments V2 (post_comments)，仅展示 status=normal、level=1 的一级评论，每帖最多 3 条
    // 彻底取消对旧版 detail.huifunr 的 fallback 逻辑，旧版评论不再重新出现
    const v2Comments = postCommentsMap && postCommentsMap.get(row._id)
    result.ss_xx.huifunr = Array.isArray(v2Comments) && v2Comments.length > 0
      ? formatV2CommentPreview(v2Comments)
      : []

    result.ss_xx.orderdetail = pick(detail.orderdetail, ['openlocationtitle', 'ordertitle', 'jg', 'takeorder'])
    if (row.vote && Array.isArray(row.vote.options) && row.vote.options.length > 0) {
      result.vote = row.vote
      const endAt = Number(row.vote.endAt || 0) || ((Number(row.time) || 0) + Number(row.vote.duration || 0) * 1000)
      result.voteExpired = Boolean(endAt > 0 && Date.now() > endAt)
      result.voteResult = Array.isArray(voteResultMap && voteResultMap.get(row._id))
        ? voteResultMap.get(row._id)
        : []
    }
  }
  result.love = !!actorId && Array.isArray(detail.dianzanid) && detail.dianzanid.includes(actorId)
  result.bookmarked = !!actorId && Array.isArray(detail.Mazhu) && detail.Mazhu.includes(actorId)
  return result
}

function publicAround(row, actorId) {
  const detail = row.ss_xx || {}
  const result = pick(row, ['_id', 'schoolId', 'postType', 'time'])
  result.ss_xx = pick(detail, ['zilei', 'type', 'checked', 'zbtitle', 'jg', 'tp', 'remark_num', 'int', 'percent', 'dianzannb'])
  if (Number(detail.zilei) === 0) result.ss_xx.weizhi = detail.weizhi || '' // 店铺现有卡片公开展示的地址；不返回坐标。
  if (Number(detail.zilei) === 1) result.ss_xx.link = detail.link || '' // 资料卡片现有公开链接。
  result.ss_xx.fujian = Array.isArray(detail.fujian) ? detail.fujian.map(file => pick(file, ['name'])) : []
  result.love = !!actorId && Array.isArray(detail.dianzanid) && detail.dianzanid.includes(actorId)
  return result
}

function publicComment(comment, actorId) {
  comment = comment || {}
  const isMask = comment.isMask === true
  const isCommentOwner = !!actorId && actorId === comment.plrid
  const commentIdentity = comment.identityId || comment.maskId || 'mask'
  const publicPlrid = (isMask && !isCommentOwner) ? commentIdentity : comment.plrid

  const replies = Array.isArray(comment.huifu) ? comment.huifu : []
  const allEntries = []
  if (comment.plrid) {
    allEntries.push({
      entry: comment,
      plrid: String(comment.plrid),
      isMask: comment.isMask === true,
      identityId: commentIdentity
    })
  }
  for (const r of replies) {
    if (r && r.plrid) {
      allEntries.push({
        entry: r,
        plrid: String(r.plrid),
        isMask: r.isMask === true,
        identityId: r.identityId || r.maskId || 'mask'
      })
    }
  }

  function resolvePublicBhfid(record) {
    if (!record || !record.bhfid) return ''
    const rawBhfid = String(record.bhfid)

    const authorEntries = allEntries.filter(e => e.plrid === rawBhfid && e.entry !== record)
    if (authorEntries.length === 0) {
      return ''
    }

    const maskEntries = authorEntries.filter(e => e.isMask)
    const primaryEntries = authorEntries.filter(e => !e.isMask)

    // 1. 若该主号在当前讨论串中从未以马甲出现，明确证明被回复者使用主身份
    if (maskEntries.length === 0 && primaryEntries.length > 0) {
      return rawBhfid
    }

    // 2. 若该主号在当前讨论串中只使用过同一个马甲，从未以主身份或其他马甲出现
    const distinctMaskIds = new Set(maskEntries.map(e => e.identityId))
    if (primaryEntries.length === 0 && distinctMaskIds.size === 1) {
      return maskEntries[0].identityId
    }

    // 3. 任何混合身份、多马甲或不可靠场景，绝不通过文本或不可靠字段推测，安全兜底返回空字符串
    return ''
  }

  const result = pick(comment, ['pinglunID', 'name', 'photo', 'gender', 'zhuanye', 'wbnr', 'tp', 'time', 'riqi', 'huifunb', 'pldianzannb', 'bhfpl', 'yuanname', 'niming', 'niming1', 'authorSchoolId'])
  result.photo = comment.photo || '/images/message/touxiang1.png'
  result.plrid = publicPlrid
  result.bhfid = resolvePublicBhfid(comment)
  result.isMask = isMask
  result.identityId = isMask ? commentIdentity : ''
  result.pllove = !!actorId && Array.isArray(comment.dianzhanID) && comment.dianzhanID.includes(actorId)
  result.huifu = replies.map(reply => {
    reply = reply || {}
    const isReplyMask = reply.isMask === true
    const isReplyOwner = !!actorId && actorId === reply.plrid
    const replyIdentity = reply.identityId || reply.maskId || 'mask'
    const publicReplyPlrid = (isReplyMask && !isReplyOwner) ? replyIdentity : reply.plrid
    const replyResult = pick(reply, ['pinglunID', 'name', 'photo', 'gender', 'zhuanye', 'wbnr', 'tp', 'time', 'riqi', 'bhfpl', 'yuanname', 'niming', 'niming1', 'authorSchoolId'])
    replyResult.photo = reply.photo || '/images/message/touxiang1.png'
    replyResult.plrid = publicReplyPlrid
    replyResult.bhfid = resolvePublicBhfid(reply)
    replyResult.isMask = isReplyMask
    replyResult.identityId = isReplyMask ? replyIdentity : ''
    return replyResult
  })
  return result
}

function detailPost(row, actorId, edit) {
  const detail = row.ss_xx || {}
  const owner = !!actorId && actorId === (detail.lzid || row.authorId || row.userId)
  if (edit && !owner) return null
  const isMask = row.isMask === true || detail.isMask === true
  const maskId = row.maskId || detail.maskId || (isMask ? (row.identityId || detail.identityId || '') : '')
  const publicAuthorId = (isMask && !owner) ? maskId : (detail.lzid || row.authorId || row.userId || '')

  const order = detail.orderdetail || {}
  const currentTaker = !!actorId && order.takeorder === true && actorId === order.takeorderid
  const result = pick(row, ['_id', 'schoolId', 'postType', 'time', 'authorSchoolId', 'voteOption', 'votepeopleNumber', 'isEnd', 'title', 'status', 'moderationStatus', 'moderatedAt', 'restoredAt'])
  if (row.authorType === 'ai') result.isAiPost = true
  result.isMask = isMask
  result.maskId = maskId
  result.userId = publicAuthorId
  result.ss_xx = pick(detail, [
    'schoolId', 'authorSchoolId', 'firsttime', 'nr', 'tp', 'tuswiper', 'userphoto',
    'username', 'gender', 'zhuanye', 'niming1', 'choosetitle', 'isover', 'look',
    'dianzannb', 'huifunb', 'sharenb', 'lzid', 'sstype', 'urltitle', 'zoubianlook'
  ])
  result.ss_xx.lzid = publicAuthorId
  // 黑市 2.0 评论统一由 getComments (post_comments) 独立加载，详情接口不再返回旧版内嵌评论
  result.ss_xx.huifunr = []
  result.ss_xx.jubao = [[], Number(Array.isArray(detail.jubao) && detail.jubao[1]) || 0]
  result.reported = !!actorId && Array.isArray(detail.jubao && detail.jubao[0]) && detail.jubao[0].includes(actorId)
  result.love = !!actorId && Array.isArray(detail.dianzanid) && detail.dianzanid.includes(actorId)
  result.bookmarked = !!actorId && Array.isArray(detail.Mazhu) && detail.Mazhu.includes(actorId)
  result.isOwner = owner
  result.isCurrentTaker = currentTaker
  result.ss_xx.orderdetail = pick(order, ['openlocationtitle', 'ordertitle', 'jg', 'takeorder'])
  if (owner || currentTaker) {
    Object.assign(result.ss_xx.orderdetail, pick(order, ['starPOINT', 'endPOINT', 'lianxi', 'weixin', 'phone']))
  }
  if (owner) Object.assign(result.ss_xx.orderdetail, pick(order, ['takeorderphone', 'takeordername']))
  if (row.vote && Array.isArray(row.vote.options) && row.vote.options.length > 0) {
    result.vote = row.vote
    const endAt = Number(row.vote.endAt || 0) || ((Number(row.time) || 0) + Number(row.vote.duration || 0) * 1000)
    result.voteExpired = Boolean(endAt > 0 && Date.now() > endAt)
    result.voteResult = []
  }
  return result
}

function detailAround(row, actorId, edit) {
  const detail = row.ss_xx || {}
  const owner = !!actorId && actorId === (detail.lzid || row.authorId)
  if (edit && !owner) return null
  const result = pick(row, ['_id', 'schoolId', 'postType', 'time', 'authorSchoolId', 'title'])
  result.ss_xx = pick(detail, [
    'schoolId', 'authorSchoolId', 'zilei', 'type', 'checked', 'zbtitle', 'jg', 'nr',
    'tp', 'tuswiper', 'userphoto', 'username', 'gender', 'zhuanye', 'niming1',
    'isover', 'look', 'dianzannb', 'huifunb', 'remark_num', 'int', 'percent',
    'downloads', 'lzid', 'firsttime', 'urltitle', 'zoubianlook'
  ])
  // 黑市 2.0 评论统一由 post_comments 独立加载，周边详情接口不返回旧版内嵌评论
  result.ss_xx.huifunr = []
  result.ss_xx.jubao = [[], Number(Array.isArray(detail.jubao) && detail.jubao[1]) || 0]
  result.reported = !!actorId && Array.isArray(detail.jubao && detail.jubao[0]) && detail.jubao[0].includes(actorId)
  result.love = !!actorId && Array.isArray(detail.dianzanid) && detail.dianzanid.includes(actorId)
  result.isOwner = owner
  const order = detail.orderdetail || {}
  const currentTaker = !!actorId && order.takeorder === true && actorId === order.takeorderid
  result.isCurrentTaker = currentTaker
  result.ss_xx.orderdetail = pick(order, ['openlocationtitle', 'ordertitle', 'jg', 'takeorder'])
  if (owner || currentTaker) Object.assign(result.ss_xx.orderdetail, pick(order, ['starPOINT', 'endPOINT', 'lianxi', 'weixin', 'phone']))
  if (owner) Object.assign(result.ss_xx.orderdetail, pick(order, ['takeorderphone', 'takeordername']))
  // 周边发布表单把以下字段作为公开展示信息；派单履约字段不在此处放行。
  if (!order.openlocationtitle && [0, 1, 2].includes(Number(detail.zilei))) {
    result.ss_xx.lianxi = detail.lianxi || ''
    if (Number(detail.zilei) === 1) {
      result.ss_xx.link = detail.link || ''
    } else {
      Object.assign(result.ss_xx, pick(detail, ['weizhi', 'latitude', 'longitude']))
    }
    result.ss_xx.fujian = (Array.isArray(detail.fujian) ? detail.fujian : []).map(file => pick(file, ['name', 'fileID', 'fileId']))
  }
  if (edit) Object.assign(result.ss_xx, pick(detail, ['link', 'weizhi', 'latitude', 'longitude', 'fujian']))
  return result
}

async function detail(event, openid) {
  if (!validSchoolId(event.schoolId) || typeof event.contentId !== 'string' || !event.contentId || event.contentId.length > 128 ||
    !['ss', 'tianmeizhoubian', 'tj'].includes(event.collection)) return fail('INVALID_ARGUMENT')
  if (!await schoolAvailable(event.schoolId)) return fail('INVALID_SCHOOL')
  const identity = await actorIdentity(openid)
  const actorId = identity && (event.collection === 'ss' ? identity.userId : identity._id) || ''
  if (event.action === 'edit' && !actorId) return fail('PERMISSION_DENIED')
  const collection = event.collection
  let rowResult
  try { rowResult = await db.collection(collection).doc(event.contentId).get() }
  catch (_) { return fail('CONTENT_NOT_FOUND') }
  const row = rowResult.data
  if (!row) return fail('CONTENT_NOT_FOUND')

  const rowOwnerId = (row.ss_xx && row.ss_xx.lzid) || row.authorId || row.userId || ''
  const rowOpenId = row._openid || (row.ss_xx && row.ss_xx._openid) || ''
  const isOwner = !!(
    (actorId && (actorId === rowOwnerId || actorId === row.userId || (row.ss_xx && actorId === row.ss_xx.lzid))) ||
    (openid && rowOpenId && openid === rowOpenId)
  )
  const isAdmin = await isUserAdmin(identity && identity.userId, row.schoolId)

  // 封禁/隐藏保护：仅当内容不可用且访客既非作者本人又非管理员时，才拦截不可见
  const postUnavailable = isPostUnavailable(row, collection)
  if (postUnavailable && !isOwner && !isAdmin) {
    return fail('CONTENT_NOT_FOUND')
  }

  if (row.schoolId !== event.schoolId ||
    (collection === 'tianmeizhoubian' && [false, 2].includes(row.ss_xx && row.ss_xx.checked) && !isOwner && !isAdmin)) {
    return fail('CONTENT_NOT_FOUND')
  }

  const projected = collection === 'tianmeizhoubian'
    ? detailAround(row, actorId, event.action === 'edit')
    : detailPost(row, actorId, event.action === 'edit')
  if (!projected) return fail('PERMISSION_DENIED')

  if (postUnavailable) {
    projected.isModeratedHidden = true
    projected.moderationReason = row.moderationReason || ''
    projected.moderationNotice = row.moderationReason || (row.ss_xx && row.ss_xx.jubao && row.ss_xx.jubao[1] >= 10 ? '因累计举报达到上限被系统自动隐藏' : '该内容已被管理员处理，当前仅自己与管理人员可见')
    projected.moderationAction = row.moderationStatus || row.status || 'hidden'
  } else {
    projected.isModeratedHidden = false
    projected.moderationNotice = ''
    projected.moderationAction = row.moderationStatus || row.status || 'active'
  }

  if (actorId && event.action !== 'edit') {
    try {
      const favId = `fav:${actorId}:${row._id}`
      const favDoc = await db.collection('user_favorites').doc(favId).get().catch(() => ({ data: null }))
      projected.isFavorite = !!(favDoc && favDoc.data)
    } catch (_) {
      projected.isFavorite = false
    }
    if (projected.vote) {
      try {
        const voteRecRes = await db.collection('VoteRecord').where({ voteItemId: row._id, voterId: actorId }).get().catch(() => ({ data: [] }))
        const rec = voteRecRes && Array.isArray(voteRecRes.data) && voteRecRes.data[0]
        if (rec) {
          projected.voteResult = Array.isArray(rec.voteValue)
            ? rec.voteValue
            : (Number.isInteger(rec.colorIndex) ? [rec.colorIndex] : [])
        }
      } catch (_) {}
    }
  } else {
    projected.isFavorite = false
  }


  return { success: true, post: projected }
}


async function list(event, openid) {
  if (!SCOPES.has(event.scope) || !validSchoolId(event.schoolId)) return fail('INVALID_ARGUMENT')
  if (event.scope === 'homePin') {
    if (event.sort !== 'time' || (event.limit !== undefined && event.limit !== 1) ||
        (event.skip !== undefined && event.skip !== 0)) return fail('INVALID_ARGUMENT')
    let school = (await db.collection('schools').doc(event.schoolId).get().catch(() => ({ data: null }))).data
    if (!school || (school.id || school.schoolId || school._id) !== event.schoolId) {
      for (const field of ['id', 'schoolId']) {
        const page = await db.collection('schools').where({ [field]: event.schoolId }).limit(2).get().catch(() => ({ data: [] }))
        if (page.data && page.data.length === 1) { school = page.data[0]; break }
      }
    }
    if (!school || (school.id || school.schoolId || school._id) !== event.schoolId ||
        !['active', 'preparing', 'paused'].includes(school.status)) return fail('INVALID_SCHOOL')
    const seatResult = await db.collection('admin_roles').doc(`home_pin_school_${event.schoolId}`)
      .get().catch(() => ({ data: null }))
    const pin = seatResult && seatResult.data
    if (pin && (pin.recordType !== 'home_pin_school_seat' || pin.schoolId !== event.schoolId))
      return fail('PIN_SEAT_CONFLICT')
    if (!pin || !pin.postId || !Number.isFinite(pin.expiresAt) || pin.expiresAt <= Date.now())
      return { success: true, list: [], hasMore: false }
    const postResult = await db.collection('ss').doc(pin.postId).get().catch(() => ({ data: null }))
    const post = postResult && postResult.data
    const detail = post && post.ss_xx || {}
    if (!post || (post.schoolId || detail.schoolId) !== event.schoolId ||
        post.postType === 'order' || detail.sstype === true ||
        detail.orderdetail && detail.orderdetail.openlocationtitle || isPostUnavailable(post))
      return { success: true, list: [], hasMore: false }
    const identity = await actorIdentity(openid)
    const pinActorId = identity && identity.userId || ''
    let commentsMap = null
    try {
      let query = db.collection('post_comments').where({ postId: post._id, level: 1, status: 'normal' })
      if (typeof query.orderBy === 'function') {
        query = query.orderBy('likeCount', 'desc').orderBy('createdAt', 'desc')
      }
      const commentsResult = await query.limit(3).get()
      commentsMap = new Map([[post._id, commentsResult && commentsResult.data || []]])
    } catch (error) {
      // 评论预览失败时继续展示帖子，和普通信息流保持相同的降级方式。
      console.warn('置顶帖评论预览加载失败:', error && error.message || error)
    }
    let pinVoteResultMap = null
    if (pinActorId && post.vote && Array.isArray(post.vote.options) && post.vote.options.length > 0) {
      try {
        const vrRes = await db.collection('VoteRecord').where({ voteItemId: post._id, voterId: pinActorId }).get().catch(() => ({ data: [] }))
        const vr = vrRes && Array.isArray(vrRes.data) && vrRes.data[0]
        if (vr) {
          pinVoteResultMap = new Map([[post._id, Array.isArray(vr.voteValue) ? vr.voteValue : (Number.isInteger(vr.colorIndex) ? [vr.colorIndex] : [])]])
        }
      } catch (_) {}
    }
    const card = publicPost(post, pinActorId, 'home', commentsMap, pinVoteResultMap)
    card.homePinnedUntil = pin.expiresAt
    return { success: true, list: [card], hasMore: false }
  }
  if (!await schoolAvailable(event.schoolId)) return fail('INVALID_SCHOOL')
  const limit = event.limit === undefined ? 20 : event.limit
  const skip = event.skip === undefined ? 0 : event.skip
  if (!finiteInteger(limit, 1, 20) || !finiteInteger(skip, 0, 10000)) return fail('INVALID_PAGINATION')
  let normalizedSort = event.sort
  if (normalizedSort === 'hot') normalizedSort = 'likes'
  if (['globalSearch', 'boardSearch'].includes(event.scope)) {
    if (!normalizedSort || !SCOPE_SORTS[event.scope].includes(normalizedSort)) {
      normalizedSort = 'time'
    }
  }
  if (!SORTS.has(normalizedSort) || !SCOPE_SORTS[event.scope].includes(normalizedSort)) return fail('INVALID_SORT')
  const since = event.since === undefined ? 0 : event.since
  if (!finiteInteger(since, 0, Date.now() + 86400000)) return fail('INVALID_ARGUMENT')
  const input = Object.assign({}, event, { sort: normalizedSort, since, limit, skip })
  if (['board', 'boardSearch'].includes(input.scope)) {
    input.board = safeText(event.board, 60)
    if (!input.board) return fail('INVALID_ARGUMENT')
  }
  if (input.scope === 'tag') {
    input.tag = safeText(event.tag, 40)
    if (!input.tag) return fail('INVALID_ARGUMENT')
  }
  if (['boardSearch', 'globalSearch'].includes(input.scope)) {
    input.keyword = safeText(event.keyword, 60)
    if (!input.keyword) return fail('INVALID_ARGUMENT')
  }
  if (input.scope === 'around' && (!finiteInteger(event.moduleIndex, 0, 2) || !finiteInteger(event.tabIndex, 0, 20))) return fail('INVALID_ARGUMENT')
  if (input.scope === 'hot' && event.minComments !== undefined && !finiteInteger(event.minComments, 0, 100000)) return fail('INVALID_ARGUMENT')
  if (input.scope === 'discover' && !['all', 'order'].includes(input.contentType)) return fail('INVALID_ARGUMENT')
  if (input.scope === 'home' && !['all', 'order'].includes(input.contentType)) return fail('INVALID_ARGUMENT')

  const identity = await actorIdentity(openid)
  const actorId = identity && (input.scope === 'around' ? identity._id : identity.userId) || ''
  let query
  if (input.scope === 'around') {
    query = db.collection('tianmeizhoubian').where({
      schoolId: input.schoolId,
      status: _.nin(['hidden', 'deleted']),
      moderationStatus: _.nin(['hidden', 'deleted']),
      'ss_xx.checked': _.nin([false, 2]),
      'ss_xx.zilei': input.moduleIndex,
      'ss_xx.type': input.tabIndex
    })
  } else if (input.scope === 'globalSearch') {
    // 兼容处理多词匹配（空格拆分），并安全剥离前端或历史遗留的 .* 通配符
    const rawTokens = String(input.keyword || '').split(/\s+/).filter(Boolean)
    const cleanedTokens = rawTokens.map(kw => kw.replace(/^\.\*+|\.\*+$/g, '').trim()).filter(Boolean)
    const escapedTokens = cleanedTokens.map(escapeRegex).filter(Boolean)
    const pattern = escapedTokens.length > 0 ? escapedTokens.join('|') : escapeRegex(input.keyword)
    const regex = db.RegExp({ regexp: pattern, options: 'i' })
    const searchTargets = [
      { 'ss_xx.nr': regex },
      { content: regex },
      { 'ss_xx.choosetitle': regex },
      { 'ss_xx.tags': regex },
      { 'ss_xx.orderdetail.desc': regex },
      { 'ss_xx.huifunr': _.elemMatch({ wbnr: regex }) }
    ]
    const andConditions = [
      visibilityWhere(input.schoolId, input.scope),
      _.or(searchTargets)
    ]
    if (input.contentType === 'order') {
      andConditions.push({ 'ss_xx.orderdetail.openlocationtitle': _.neq('') })
    } else if (input.contentType === 'post') {
      andConditions.push({ 'ss_xx.orderdetail.openlocationtitle': _.eq('') })
    }
    if (typeof _.or === 'function') {
      andConditions.splice(1, 0, _.or([{ 'ss_xx.jubao.1': _.lte(9) }, { restoredAt: _.gt(0) }]))
    }
    query = db.collection('ss').where(_.and(andConditions))
  } else {
    const baseWhere = ssWhere(input)
    if (typeof _.or === 'function' && typeof _.and === 'function') {
      const compositeWhere = _.and([
        baseWhere,
        _.or([{ 'ss_xx.jubao.1': _.lte(9) }, { restoredAt: _.gt(0) }])
      ])
      compositeWhere.schoolId = input.schoolId
      query = db.collection('ss').where(compositeWhere)
    } else {
      query = db.collection('ss').where(baseWhere)
    }
  }
  if (input.scope === 'pinned') {
    // 过滤条件由数据库在投影前处理；仅取 publicPost(pinned) 返回和计算状态所需字段。
    query = query.field({
      _id: true, schoolId: true, postType: true, time: true, authorSchoolId: true, authorType: true,
      voteOption: true, votepeopleNumber: true, isEnd: true,
      'ss_xx.nr': true, 'ss_xx.look': true,
      'ss_xx.dianzanid': true, 'ss_xx.Mazhu': true
    })
  }
  const result = await orderFields(query, input).skip(skip).limit(limit).get()
  const rows = result.data || []
  const validRows = rows.filter(row => !isPostUnavailable(row, input.scope === 'around' ? 'tianmeizhoubian' : 'ss'))

  let postCommentsMap = null
  let voteResultMap = null
  if (input.scope !== 'around' && input.scope !== 'pinned' && validRows.length > 0) {
    const validPostIds = validRows.map(r => r._id).filter(Boolean)
    const votePostIds = validRows
      .filter(r => r && r._id && r.vote && Array.isArray(r.vote.options) && r.vote.options.length > 0)
      .map(r => r._id)
    if (actorId && votePostIds.length > 0) {
      voteResultMap = new Map()
      try {
        const vrRes = await db.collection('VoteRecord').where({
          voteItemId: _.in(votePostIds),
          voterId: actorId
        }).get().catch(() => ({ data: [] }))
        const vrList = (vrRes && vrRes.data) || []
        for (const vr of vrList) {
          if (vr && vr.voteItemId) {
            const val = Array.isArray(vr.voteValue)
              ? vr.voteValue
              : (Number.isInteger(vr.colorIndex) ? [vr.colorIndex] : [])
            voteResultMap.set(vr.voteItemId, val)
          }
        }
      } catch (_) {}
    }
    if (validPostIds.length > 0) {
      postCommentsMap = new Map()
      try {
        let hasAggregate = false
        // 优先使用聚合管道：先过滤 level=1, status=normal，再高赞排序并按帖子分组每帖取 Top 3，在数据库端彻底杜绝截断与倾轧
        if (typeof db.collection('post_comments').aggregate === 'function') {
          try {
            const $ = db.command && db.command.aggregate
            if ($) {
              const aggRes = await db.collection('post_comments').aggregate()
                .match({
                  postId: _.in(validPostIds),
                  level: 1,
                  status: 'normal'
                })
                .sort({
                  likeCount: -1,
                  createdAt: -1
                })
                .group({
                  _id: '$postId',
                  topComments: $.push('$$ROOT')
                })
                .project({
                  _id: 1,
                  topComments: $.slice(['$topComments', 3])
                })
                .end()

              const groupList = (aggRes && aggRes.list) || []
              for (const g of groupList) {
                const pid = g._id
                if (pid && Array.isArray(g.topComments) && g.topComments.length > 0) {
                  postCommentsMap.set(pid, g.topComments)
                }
              }
              hasAggregate = true
            }
          } catch (aggErr) {
            console.warn('聚合查询评论失败，准备安全降级为常规查询:', aggErr && aggErr.message || aggErr)
          }
        }

        if (!hasAggregate) {
          // 常规查询降级处理：仅作为聚合不可用时的容灾保底
          // 注意：此处单次查询受全局 limit 约束，若某帖包含极大数量高赞评论仍存在跨帖截断风险，不能视为完全解决截断
          let commentsQuery = db.collection('post_comments').where({
            postId: _.in(validPostIds),
            level: 1,
            status: 'normal'
          })
          if (typeof commentsQuery.orderBy === 'function') {
            commentsQuery = commentsQuery.orderBy('likeCount', 'desc').orderBy('createdAt', 'desc')
          }
          const commentsRes = await commentsQuery.limit(300).get()
          const rawComments = (commentsRes && commentsRes.data) || []
          // 内存中稳定排序保障
          rawComments.sort((a, b) => {
            const likeDiff = Number(b.likeCount || b.pldianzannb || 0) - Number(a.likeCount || a.pldianzannb || 0)
            if (likeDiff !== 0) return likeDiff
            return Number(b.createdAt || b.time || 0) - Number(a.createdAt || a.time || 0)
          })
          for (const c of rawComments) {
            const pid = c.postId
            if (pid && c.level === 1 && c.status === 'normal') {
              if (!postCommentsMap.has(pid)) {
                postCommentsMap.set(pid, [])
              }
              const listForPost = postCommentsMap.get(pid)
              if (listForPost.length < 3) {
                listForPost.push(c)
              }
            }
          }
        }
      } catch (err) {
        // 安全降级：集合不存在或只读环境异常时不阻断主帖展示
        console.warn('获取帖子评论预览异常（安全回退）:', err && err.message || err)
      }
    }
  }

  const list = validRows.map(row => input.scope === 'around' ? publicAround(row, actorId) : publicPost(row, actorId, input.scope, postCommentsMap, voteResultMap))
  return { success: true, list, hasMore: rows.length === limit }
}

async function hotBoards(event, openid) {
  if (!validSchoolId(event.schoolId)) return fail('INVALID_SCHOOL')
  if (!await schoolAvailable(event.schoolId)) return fail('INVALID_SCHOOL')
  const schoolId = event.schoolId
  const limit = Math.min(Math.max(Number(event.limit) || 10, 1), 20)

  let list = []
  try {
    const $ = db.command.aggregate
    if ($) {
      const aggRes = await db.collection('ss').aggregate()
        .match({
          schoolId: schoolId,
          status: _.nin(['deleted', 'hidden']),
          moderationStatus: _.nin(['deleted', 'hidden']),
          'ss_xx.jubao.1': _.lte(9),
          'ss_xx.orderdetail.openlocationtitle': _.eq(''),
          'ss_xx.choosetitle': _.nin(['', null, '请选择话题'])
        })
        .sort({
          time: -1
        })
        .group({
          _id: '$ss_xx.choosetitle',
          postCount: $.sum(1),
          totalLikes: $.sum($.ifNull(['$ss_xx.dianzannb', 0])),
          totalComments: $.sum($.ifNull(['$ss_xx.huifunb', 0])),
          totalLook: $.sum($.ifNull(['$ss_xx.look', 0])),
          lastContent: $.first('$ss_xx.nr'),
          lastTime: $.first('$time')
        })
        .project({
          _id: 1,
          name: '$_id',
          postCount: 1,
          totalLikes: 1,
          totalComments: 1,
          totalLook: 1,
          lastContent: 1,
          lastTime: 1,
          hotScore: $.add([
            $.multiply(['$postCount', 20]),
            $.multiply(['$totalComments', 5]),
            $.multiply(['$totalLikes', 2]),
            $.floor($.multiply([$.ifNull(['$totalLook', 0]), 0.1]))
          ])
        })
        .sort({
          hotScore: -1
        })
        .limit(limit)
        .end()

      list = (aggRes && aggRes.list) || []
    }
  } catch (err) {
    console.warn('聚合查询热门板块失败，尝试降级常规查询:', err && err.message || err)
  }

  // 若聚合失败或无数据，降级通过常规查询聚合最近帖子
  if (!list || list.length === 0) {
    try {
      const postsRes = await db.collection('ss').where({
        schoolId: schoolId,
        status: _.nin(['deleted', 'hidden']),
        moderationStatus: _.nin(['deleted', 'hidden']),
        'ss_xx.jubao.1': _.lte(9),
        'ss_xx.orderdetail.openlocationtitle': _.eq('')
      }).orderBy('time', 'desc').limit(200).get()

      const posts = (postsRes && postsRes.data) || []
      const boardMap = new Map()

      for (const p of posts) {
        const detail = p.ss_xx || {}
        const name = detail.choosetitle
        if (!name || name === '请选择话题') continue

        if (!boardMap.has(name)) {
          boardMap.set(name, {
            name,
            postCount: 0,
            totalLikes: 0,
            totalComments: 0,
            totalLook: 0,
            lastContent: detail.nr || '',
            lastTime: p.time || 0
          })
        }
        const b = boardMap.get(name)
        b.postCount += 1
        b.totalLikes += Number(detail.dianzannb || 0)
        b.totalComments += Number(detail.huifunb || 0)
        b.totalLook += Number(detail.look || 0)
      }

      list = Array.from(boardMap.values()).map(item => ({
        ...item,
        hotScore: (item.postCount * 20) + (item.totalComments * 5) + (item.totalLikes * 2) + Math.floor(item.totalLook * 0.1)
      })).sort((a, b) => b.hotScore - a.hotScore).slice(0, limit)
    } catch (fallbackErr) {
      console.warn('降级查询热门板块失败:', fallbackErr && fallbackErr.message || fallbackErr)
    }
  }

  return { success: true, list }
}

async function recordSearch(event, openid) {
  const keyword = safeText(event.keyword, 64)
  const schoolId = event.schoolId
  if (!keyword || !validSchoolId(schoolId)) return { success: false, errCode: 'INVALID_ARGUMENT' }
  try {
    await db.collection('searchLogs').add({
      data: {
        searchText: keyword,
        schoolId: schoolId,
        openid: openid || '',
        timestamp: Date.now(),
        createTime: db.serverDate ? db.serverDate() : new Date()
      }
    })
    return { success: true }
  } catch (err) {
    console.warn('记录搜索日志失败(静默忽略):', err)
    return { success: true }
  }
}

async function getHotKeywords(event, openid) {
  if (!validSchoolId(event.schoolId)) return fail('INVALID_SCHOOL')
  const schoolId = event.schoolId
  const limit = Math.min(Math.max(Number(event.limit) || 10, 1), 20)
  const since = Date.now() - 90 * 24 * 60 * 60 * 1000

  try {
    const $ = db.command.aggregate
    if ($) {
      const aggRes = await db.collection('searchLogs').aggregate()
        .match({
          schoolId: schoolId,
          timestamp: _.gte(since)
        })
        .group({
          _id: '$searchText',
          count: $.sum(1)
        })
        .sort({
          count: -1
        })
        .limit(limit)
        .end()

      const list = ((aggRes && aggRes.list) || []).map(item => item._id).filter(Boolean)
      if (list.length > 0) return { success: true, list }
    }
  } catch (err) {
    console.warn('聚合热门搜索词失败:', err)
  }

  return { success: true, list: [] }
}

async function getBoardPostCounts(event, openid) {
  if (!validSchoolId(event.schoolId)) return fail('INVALID_SCHOOL')
  const schoolId = event.schoolId

  try {
    const $ = db.command.aggregate
    if ($) {
      const aggRes = await db.collection('ss').aggregate()
        .match({
          schoolId: schoolId,
          status: _.nin(['deleted', 'hidden']),
          moderationStatus: _.nin(['deleted', 'hidden']),
          'ss_xx.jubao.1': _.lte(9),
          'ss_xx.orderdetail.openlocationtitle': _.eq(''),
          'ss_xx.choosetitle': _.nin(['', null, '请选择话题'])
        })
        .group({
          _id: '$ss_xx.choosetitle',
          postCount: $.sum(1)
        })
        .limit(200)
        .end()

      const map = {}
      for (const item of (aggRes && aggRes.list) || []) {
        if (item._id) map[item._id] = item.postCount || 0
      }
      return { success: true, counts: map }
    }
  } catch (err) {
    console.warn('聚合板块发帖数量失败，尝试常规降级:', err)
  }

  return { success: true, counts: {} }
}

async function getSearchSuggestions(event) {
  const keyword = typeof event.keyword === 'string' ? event.keyword.trim().slice(0, 64) : ''
  const schoolId = validSchoolId(event.schoolId) ? event.schoolId.trim() : ''
  if (!schoolId || !keyword) return { success: true, list: [] }

  try {
    const $ = db.command.aggregate
    const result = await db.collection('searchLogs')
      .aggregate()
      .match(_.and([{
        searchText: db.RegExp({
          regexp: '^' + keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
          options: 'i'
        })
      }, { schoolId }]))
      .group({
        _id: '$searchText',
        count: $.sum(1),
        latestTime: $.max('$timestamp')
      })
      .sort({
        count: -1,
        latestTime: -1
      })
      .limit(5)
      .end()

    const list = ((result && result.list) || []).map(item => ({
      keyword: item._id,
      count: item.count
    }))

    return { success: true, list, msg: 'success' }
  } catch (err) {
    console.warn('获取搜索联想失败:', err)
    return { success: true, list: [] }
  }
}

async function getTagPostCount(event) {
  const tags = Array.isArray(event.tags)
    ? event.tags.filter(tag => typeof tag === 'string' && tag.trim()).slice(0, 50)
    : []
  const schoolId = validSchoolId(event.schoolId) ? event.schoolId.trim() : ''
  if (!schoolId) return { success: false, errCode: 'INVALID_SCHOOL' }

  try {
    const result = {}
    for (const tag of tags) {
      const totalCount = await db.collection('ss').where(_.and([
        { schoolId },
        { 'ss_xx.choosetitle': tag }
      ])).count()

      const normalCount = await db.collection('ss').where(_.and([
        { schoolId },
        { 'ss_xx.choosetitle': tag },
        { 'ss_xx.jubao.1': _.lte(9) }
      ])).count()

      const reportedCount = await db.collection('ss').where(_.and([
        { schoolId },
        { 'ss_xx.choosetitle': tag },
        { 'ss_xx.jubao.1': _.gt(9) }
      ])).count()

      result[tag] = {
        total: totalCount.total || 0,
        normal: normalCount.total || 0,
        reported: reportedCount.total || 0
      }
    }
    return { success: true, ...result }
  } catch (error) {
    console.error('获取标签帖子数量失败:', error)
    return { success: false }
  }
}

exports.main = async (event = {}) => {
  if (!['list', 'detail', 'edit', 'hotBoards', 'recordSearch', 'getHotKeywords', 'getBoardPostCounts', 'getSearchSuggestions', 'getTagPostCount'].includes(event.action)) return fail('INVALID_ACTION')
  try {
    if (event.action === 'list') {
      return await list(event, cloud.getWXContext().OPENID)
    }
    if (event.action === 'detail' || event.action === 'edit') {
      return await detail(event, cloud.getWXContext().OPENID)
    }
    if (event.action === 'hotBoards') {
      return await hotBoards(event, cloud.getWXContext().OPENID)
    }
    if (event.action === 'recordSearch') {
      return await recordSearch(event, cloud.getWXContext().OPENID)
    }
    if (event.action === 'getHotKeywords') {
      return await getHotKeywords(event, cloud.getWXContext().OPENID)
    }
    if (event.action === 'getBoardPostCounts') {
      return await getBoardPostCounts(event, cloud.getWXContext().OPENID)
    }
    if (event.action === 'getSearchSuggestions') {
      return await getSearchSuggestions(event, cloud.getWXContext().OPENID)
    }
    if (event.action === 'getTagPostCount') {
      return await getTagPostCount(event, cloud.getWXContext().OPENID)
    }
  } catch (error) {
    console.error('内容读取失败', event.action, error)
    return fail('READ_FAILED')
  }
}

exports._private = { list, detail, hotBoards, recordSearch, getHotKeywords, getBoardPostCounts, getSearchSuggestions, getTagPostCount, publicPost, publicAround, detailPost, detailAround, publicComment, escapeRegex, isPostUnavailable, isPostExplicitlyRestored, formatV2CommentPreview }


