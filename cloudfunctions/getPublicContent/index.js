const cloud = require('wx-server-sdk')
const auth = require('./lib/auth')
const { LIKE_COLLECTION, BOOKMARK_COLLECTION, hasRelation, relationsOf } = require('./lib/post-social')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

const SCOPES = new Set(['home', 'homePin', 'pinned', 'board', 'boardSearch', 'tag', 'discover', 'globalSearch', 'hot'])
const SORTS = new Set(['time', 'likes', 'comments', 'rating', 'comprehensive'])
const SCOPE_SORTS = {
  home: ['time'], homePin: ['time'], pinned: ['likes'], board: ['time', 'likes'], boardSearch: ['time'],
  tag: ['time', 'likes'], discover: ['time'], globalSearch: ['time', 'likes', 'comments'], hot: ['likes', 'comments'],
}

function fail(code) { return { success: false, errCode: code, list: [] } }
function validSchoolId(value) { return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value) }
function finiteInteger(value, min, max) { return Number.isInteger(value) && value >= min && value <= max }
function escapeRegex(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }
function safeText(value, max) { return typeof value === 'string' ? value.trim().slice(0, max) : '' }

const SCHOOL_AVAILABLE_CACHE_TTL_MS = 15 * 60 * 1000
const schoolAvailableCache = new Map()
const ACTOR_IDENTITY_CACHE_TTL_MS = 10 * 60 * 1000
const actorIdentityCache = new Map()
const HOME_PIN_SEAT_CACHE_TTL_MS = 60 * 1000
const homePinSeatCache = new Map()
const NEW_POST_COUNT_CACHE_TTL_MS = 30 * 1000
const newPostCountCache = new Map()
const PINNED_LIST_CACHE_TTL_MS = 10 * 60 * 1000
const pinnedListCache = new Map()
const HOME_FEED_CACHE_TTL_MS = 45 * 1000
const BOARD_FEED_CACHE_TTL_MS = 60 * 1000
const homeFeedCache = new Map()

function isCloudRuntime() {
  return typeof process !== 'undefined' && Boolean(process && process.env && process.env.TENCENTCLOUD_RUNENV)
}

async function schoolAvailable(schoolId) {
  const cached = schoolAvailableCache.get(schoolId)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.ok
  }
  let ok = false
  try {
    const result = await db.collection('schools').doc(schoolId).get()
    const school = result.data || {}
    if ((school.id || school.schoolId || school._id) === schoolId && ['active', 'preparing', 'paused'].includes(school.status)) ok = true
  } catch (_) {}
  if (!ok) {
    try {
      const result = await db.collection('schools').where({ id: schoolId, status: _.in(['active', 'preparing', 'paused']) }).limit(1).get()
      if (result.data && result.data.length) ok = true
    } catch (_) {}
  }
  if (!ok) {
    try {
      const result = await db.collection('schools').where({ schoolId, status: _.in(['active', 'preparing', 'paused']) }).limit(1).get()
      ok = !!(result.data && result.data.length)
    } catch (_) { ok = false }
  }
  if (ok) {
    schoolAvailableCache.set(schoolId, { ok: true, expiresAt: Date.now() + SCHOOL_AVAILABLE_CACHE_TTL_MS })
  }
  return ok
}

async function actorIdentity(openid) {
  if (!openid) return null
  const useCache = isCloudRuntime()
  if (useCache) {
    const cached = actorIdentityCache.get(openid)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.identity
    }
  }
  const result = await db.collection('users').where({ _openid: openid }).field({ _id: true, userId: true }).limit(1).get()
  const identity = result.data && result.data[0] || null
  if (useCache && identity && identity.userId) {
    if (actorIdentityCache.size >= 1000) actorIdentityCache.clear()
    actorIdentityCache.set(openid, { identity, expiresAt: Date.now() + ACTOR_IDENTITY_CACHE_TTL_MS })
  }
  return identity
}

// 统一鉴权口径：见 scripts/cloud-shared/auth.js（active / revokedAt / startsAt / expiresAt 全量校验）
async function isUserAdmin(userId, schoolId) {
  return auth.isAdminForSchool(db, userId, schoolId)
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
    if (event.subTopic && event.subTopic !== '全部') {
      where['ss_xx.subTopic'] = event.subTopic
    }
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

function resolvePlaceholderText(item) {
  const content = typeof (item && (item.content || item.wbnr)) === 'string' ? (item.content || item.wbnr) : ''
  if (content.includes('已被楼主删除')) return '* 该回复已被楼主删除 *'
  if (content.includes('已被本人删除')) return '* 该回复已被本人删除 *'
  if (content.includes('已被围观群众嘘爆') || content.includes('因违规已被') || content.includes('因被举报')) {
    return '* 该回复已被围观群众嘘爆 *'
  }
  const delType = (item && (item.deleteType || item.deletedBy)) || ''
  if (delType === 'louzhu') return '* 该回复已被楼主删除 *'
  if (delType === 'report' || delType === 'admin' || (item && (item.status === 'banned_by_admin' || item.status === 'hidden'))) {
    return '* 该回复已被围观群众嘘爆 *'
  }
  return '* 该回复已被本人删除 *'
}

function commentPreview(value) {
  return (Array.isArray(value) ? value : [])
    .slice().sort((a, b) => Number(b && b.pldianzannb || 0) - Number(a && a.pldianzannb || 0))
    .slice(0, 3).map(item => {
      item = item || {}
      const isDeleted = item.status === 'deleted_by_user' || item.status === 'banned_by_admin' || item.status === 'hidden' || item.isPlaceholder === true
      const isMask = item.isMask === true
      const commentIdentity = item.identityId || item.maskId || 'mask'
      const publicPlrid = isMask ? commentIdentity : (item.plrid || item.userId || item.openid || item._openid || '')
      const picked = pick(item, ['name', 'wbnr', 'tp', 'pldianzannb', 'photo', 'time', 'firsttime', 'riqi', 'createdAt', 'authorSchoolId', 'pinglunID', 'gender', 'louzhu'])
      if (!picked.photo) picked.photo = '/images/message/touxiang1.png'
      if (isDeleted) {
        picked.wbnr = resolvePlaceholderText(item)
        picked.tp = []
        picked.isPlaceholder = true
        picked.status = item.status || 'deleted_by_user'
      } else {
        picked.isPlaceholder = false
        picked.status = item.status || 'normal'
      }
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
      const isDeleted = item.status === 'deleted_by_user' || item.status === 'banned_by_admin' || item.status === 'hidden' || item.isPlaceholder === true
      const isMask = item.isMask === true
      const commentIdentity = item.identityId || item.maskId || 'mask'
      const publicPlrid = isMask ? commentIdentity : (item.identityId || item.authorUserId || item.plrid || '')
      const authorSnapshot = item.authorSnapshot || {}
      const nickname = authorSnapshot.nickname || (isMask ? '匿名学友' : '校园用户')
      const photo = authorSnapshot.avatar || '/images/message/touxiang1.png'
      const gender = authorSnapshot.gender || ''
      const content = isDeleted ? resolvePlaceholderText(item) : (item.content || item.wbnr || '')
      const images = isDeleted ? [] : (Array.isArray(item.images) ? item.images : (Array.isArray(item.tp) ? item.tp : []))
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
        riqi: timeVal,
        status: item.status || (isDeleted ? 'deleted_by_user' : 'normal'),
        isPlaceholder: isDeleted
      }
    })
}

function pickPublicAuthorConsciousnessCodes(detail, isMask) {
  const safeDetail = detail && typeof detail === 'object' ? detail : {}
  const isOrder = Boolean(safeDetail.orderdetail && safeDetail.orderdetail.openlocationtitle)
  if (isMask || safeDetail.niming1 || isOrder || !Array.isArray(safeDetail.authorConsciousnessCodes)) {
    return null
  }
  const clean = safeDetail.authorConsciousnessCodes
    .filter(id => typeof id === 'string' && id.trim())
    .slice(0, 30)
  return clean.length > 0 ? clean : null
}

function publicPost(row, actorId, scope, postCommentsMap, voteResultMap, relations) {
  const detail = row.ss_xx || {}
  const isMask = row.isMask === true || detail.isMask === true
  const maskId = row.maskId || detail.maskId || (isMask ? (row.identityId || detail.identityId || '') : '')
  const owner = !!actorId && actorId === (detail.lzid || row.authorId || row.userId)
  const result = pick(row, ['_id', 'schoolId', 'postType', 'time', 'authorSchoolId', 'votepeopleNumber', 'isEnd'])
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
      'username', 'gender', 'zhuanye', 'niming1', 'choosetitle', 'subTopic', 'isover', 'look',
      'dianzannb', 'huifunb', 'sharenb', 'lzid', 'location', 'locationName'
    ])
    if (result.ss_xx.location && result.ss_xx.location.name) {
      result.location = result.ss_xx.location
    } else if (row.location && row.location.name) {
      result.location = row.location
      result.ss_xx.location = row.location
      if (!result.ss_xx.locationName) result.ss_xx.locationName = row.location.name
    }
    result.ss_xx.lzid = publicUserId
    result.ss_xx.isMask = isMask
    result.ss_xx.identityId = isMask ? maskId : ''
    const publicAuthorCodes = pickPublicAuthorConsciousnessCodes(detail, isMask)
    if (publicAuthorCodes) {
      result.ss_xx.authorConsciousnessCodes = publicAuthorCodes
    }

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
    const lotteryData = row.lottery || detail.lottery || null
    if (lotteryData && typeof lotteryData === 'object' && (lotteryData.enabled || lotteryData.prizeName)) {
      const safeLottery = sanitizeLottery(lotteryData, actorId, false, false)
      result.lottery = safeLottery
      result.ss_xx.lottery = safeLottery
    }
  }
  const likedSet = relations && relations.likes
  const bookmarkedSet = relations && relations.bookmarks
  result.love = !!actorId && Boolean(likedSet && likedSet[row._id])
  result.bookmarked = !!actorId && Boolean(bookmarkedSet && bookmarkedSet[row._id])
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

function detailPost(row, actorId, edit, relations) {
  const detail = row.ss_xx || {}
  const owner = !!actorId && actorId === (detail.lzid || row.authorId || row.userId)
  if (edit && !owner) return null
  const isMask = row.isMask === true || detail.isMask === true
  const maskId = row.maskId || detail.maskId || (isMask ? (row.identityId || detail.identityId || '') : '')
  const publicAuthorId = (isMask && !owner) ? maskId : (detail.lzid || row.authorId || row.userId || '')

  const order = detail.orderdetail || {}
  const currentTaker = !!actorId && order.takeorder === true && actorId === order.takeorderid
  const result = pick(row, ['_id', 'schoolId', 'postType', 'time', 'authorSchoolId', 'votepeopleNumber', 'isEnd', 'title', 'status', 'moderationStatus', 'moderatedAt', 'restoredAt'])
  if (row.authorType === 'ai') result.isAiPost = true
  result.isMask = isMask
  result.maskId = maskId
  result.userId = publicAuthorId
  result.ss_xx = pick(detail, [
    'schoolId', 'authorSchoolId', 'firsttime', 'nr', 'tp', 'tuswiper', 'userphoto',
    'username', 'gender', 'zhuanye', 'niming1', 'choosetitle', 'subTopic', 'isover', 'look',
    'dianzannb', 'huifunb', 'sharenb', 'lzid', 'sstype', 'urltitle', 'zoubianlook',
    'location', 'locationName'
  ])
  if (result.ss_xx.location && result.ss_xx.location.name) {
    result.location = result.ss_xx.location
  } else if (row.location && row.location.name) {
    result.location = row.location
    result.ss_xx.location = row.location
    if (!result.ss_xx.locationName) result.ss_xx.locationName = row.location.name
  }
  result.ss_xx.lzid = publicAuthorId
  const detailAuthorCodes = pickPublicAuthorConsciousnessCodes(detail, isMask)
  if (detailAuthorCodes) {
    result.ss_xx.authorConsciousnessCodes = detailAuthorCodes
  }
  // 黑市 2.0 评论统一由 getComments (post_comments) 独立加载，详情接口不再返回旧版内嵌评论
  result.ss_xx.huifunr = []
  result.ss_xx.jubao = [[], Number(Array.isArray(detail.jubao) && detail.jubao[1]) || 0]
  result.reported = !!actorId && Array.isArray(detail.jubao && detail.jubao[0]) && detail.jubao[0].includes(actorId)
  result.love = !!actorId && Boolean(relations && relations.liked)
  result.bookmarked = !!actorId && Boolean(relations && relations.bookmarked)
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
  const detailLottery = row.lottery || detail.lottery || null
  if (detailLottery && typeof detailLottery === 'object' && (detailLottery.enabled || detailLottery.prizeName)) {
    const safeLottery = sanitizeLottery(detailLottery, actorId, owner, true)
    result.lottery = safeLottery
    result.ss_xx.lottery = safeLottery
  }
  return result
}

async function detail(event, openid) {
  if (!validSchoolId(event.schoolId) || typeof event.contentId !== 'string' || !event.contentId || event.contentId.length > 128 ||
    event.collection !== 'ss') return fail('INVALID_ARGUMENT')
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

  if (row.schoolId !== event.schoolId) {
    return fail('CONTENT_NOT_FOUND')
  }

  let socialRelations = null
  if (actorId) {
    const [likedRelation, bookmarkedRelation] = await Promise.all([
      hasRelation(db, LIKE_COLLECTION, actorId, row._id),
      hasRelation(db, BOOKMARK_COLLECTION, actorId, row._id)
    ])
    socialRelations = { liked: likedRelation, bookmarked: bookmarkedRelation }
  }
  const projected = detailPost(row, actorId, event.action === 'edit', socialRelations)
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

  const shouldCountView = event.action === 'detail' && event.countView === true && !postUnavailable
  const viewIncrement = shouldCountView ? Math.floor(Math.random() * 10) : 0
  const viewUpdateTask = viewIncrement > 0
    ? db.collection(collection).doc(row._id).update({ data: { 'ss_xx.look': _.inc(viewIncrement) } })
      .then(() => {
        if (projected && projected.ss_xx) {
          projected.ss_xx.look = (Number(projected.ss_xx.look) || 0) + viewIncrement
        }
      })
      .catch(() => {})
    : Promise.resolve()

  if (actorId && event.action !== 'edit') {
    const favId = `fav:${actorId}:${row._id}`
    const favTask = db.collection('user_favorites').doc(favId).get()
      .then(favDoc => { projected.isFavorite = !!(favDoc && favDoc.data) })
      .catch(() => { projected.isFavorite = false })
    const voteTask = projected.vote
      ? db.collection('VoteRecord').where({ voteItemId: row._id, voterId: actorId }).get()
        .then(voteRecRes => {
          const rec = voteRecRes && Array.isArray(voteRecRes.data) && voteRecRes.data[0]
          if (rec) {
            projected.voteResult = Array.isArray(rec.voteValue)
              ? rec.voteValue
              : (Number.isInteger(rec.colorIndex) ? [rec.colorIndex] : [])
          }
        })
        .catch(() => {})
      : Promise.resolve()
    await Promise.all([viewUpdateTask, favTask, voteTask])
  } else {
    projected.isFavorite = false
    await viewUpdateTask
  }

  return { success: true, post: projected }
}

async function newPostCount(event) {
  if (!validSchoolId(event.schoolId)) return fail('INVALID_SCHOOL')
  if (!await schoolAvailable(event.schoolId)) return fail('INVALID_SCHOOL')
  const since = Number(event.since)
  if (!Number.isFinite(since) || since <= 0 || since > Date.now() + 86400000) {
    return { success: true, count: 0 }
  }
  const where = {
    schoolId: event.schoolId,
    status: _.nin(['hidden', 'deleted']),
    moderationStatus: _.nin(['hidden', 'deleted']),
    'ss_xx.sstype': _.neq(true),
    'ss_xx.orderdetail.openlocationtitle': _.neq('111'),
    time: _.gt(since)
  }
  let queryWhere = where
  if (typeof _.or === 'function' && typeof _.and === 'function') {
    queryWhere = _.and([
      where,
      _.or([{ 'ss_xx.jubao.1': _.lte(9) }, { restoredAt: _.gt(0) }])
    ])
  } else {
    where['ss_xx.jubao.1'] = _.lte(9)
  }
  const useCache = isCloudRuntime()
  const countCacheKey = `${event.schoolId}:${Math.floor(since / 60000)}`
  if (useCache) {
    const cached = newPostCountCache.get(countCacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.payload
    }
  }
  const res = await db.collection('ss').where(queryWhere).count()
  const payload = { success: true, count: Math.min(Number(res && res.total) || 0, 999) }
  if (useCache) {
    if (newPostCountCache.size >= 500) newPostCountCache.clear()
    newPostCountCache.set(countCacheKey, { payload, expiresAt: Date.now() + NEW_POST_COUNT_CACHE_TTL_MS })
  }
  return payload
}


async function list(event, openid) {
  if (!SCOPES.has(event.scope) || !validSchoolId(event.schoolId)) return fail('INVALID_ARGUMENT')
  if (event.scope === 'homePin') {
    const requestedLimit = event.limit === undefined ? 3 : event.limit
    if (event.sort !== 'time' || !finiteInteger(requestedLimit, 1, 3) ||
        (event.skip !== undefined && event.skip !== 0)) return fail('INVALID_ARGUMENT')
    if (!await schoolAvailable(event.schoolId)) return fail('INVALID_SCHOOL')
    const usePinCache = isCloudRuntime()
    let pin = null
    if (usePinCache) {
      const cachedSeat = homePinSeatCache.get(event.schoolId)
      if (cachedSeat && cachedSeat.expiresAt > Date.now()) {
        pin = cachedSeat.pin
      } else {
        const seatResult = await db.collection('admin_roles').doc(`home_pin_school_${event.schoolId}`)
          .get().catch(() => ({ data: null }))
        pin = (seatResult && seatResult.data) || null
        if (homePinSeatCache.size >= 200) homePinSeatCache.clear()
        homePinSeatCache.set(event.schoolId, { pin, expiresAt: Date.now() + HOME_PIN_SEAT_CACHE_TTL_MS })
      }
    } else {
      const seatResult = await db.collection('admin_roles').doc(`home_pin_school_${event.schoolId}`)
        .get().catch(() => ({ data: null }))
      pin = (seatResult && seatResult.data) || null
    }
    if (pin && (pin.recordType !== 'home_pin_school_seat' || pin.schoolId !== event.schoolId))
      return fail('PIN_SEAT_CONFLICT')
    const now = Date.now()
    const rawEntries = !pin ? [] : (
      Array.isArray(pin.pins)
        ? pin.pins
        : (pin.postId && Number.isFinite(pin.expiresAt) && pin.expiresAt > now
          ? [{ postId: pin.postId, startedAt: Number(pin.startedAt) || 0, expiresAt: pin.expiresAt }]
          : [])
    )
    const seenIds = new Set()
    const activeEntries = []
    for (const item of rawEntries) {
      if (!item || typeof item.postId !== 'string' || !item.postId) continue
      if (!Number.isFinite(item.expiresAt) || item.expiresAt <= now) continue
      if (seenIds.has(item.postId)) continue
      seenIds.add(item.postId)
      activeEntries.push(item)
    }
    activeEntries.sort((a, b) => (Number(b.startedAt) || 0) - (Number(a.startedAt) || 0))
    const targetEntries = activeEntries.slice(0, requestedLimit)
    if (!targetEntries.length) return { success: true, list: [], hasMore: false }

    const identity = await actorIdentity(openid)
    const pinActorId = identity && identity.userId || ''
    const postResults = await Promise.all(
      targetEntries.map(entry => db.collection('ss').doc(entry.postId).get().catch(() => ({ data: null })))
    )
    const cards = []
    for (let i = 0; i < targetEntries.length; i++) {
      const entry = targetEntries[i]
      const post = postResults[i] && postResults[i].data
      const detail = post && post.ss_xx || {}
      if (!post || (post.schoolId || detail.schoolId) !== event.schoolId ||
          post.postType === 'order' || detail.sstype === true ||
          detail.orderdetail && detail.orderdetail.openlocationtitle || isPostUnavailable(post)) {
        continue
      }
      const card = publicPost(post, pinActorId, 'home', null, null, null)
      card.homePinnedUntil = entry.expiresAt
      card.homePinStartedAt = Number(entry.startedAt) || 0
      cards.push(card)
    }
    return { success: true, list: cards, hasMore: false }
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
  if (input.scope === 'hot' && event.minComments !== undefined && !finiteInteger(event.minComments, 0, 100000)) return fail('INVALID_ARGUMENT')
  if (input.scope === 'discover' && !['all', 'order'].includes(input.contentType)) return fail('INVALID_ARGUMENT')
  if (input.scope === 'home' && !['all', 'order'].includes(input.contentType)) return fail('INVALID_ARGUMENT')

  const usePinnedCache = input.scope === 'pinned' && isCloudRuntime()
  const pinnedCacheKey = usePinnedCache
    ? `${input.schoolId}:${input.sort}:${input.limit}:${input.skip}:${Math.floor(input.since / 3600000)}`
    : ''
  const useHomeFeedCache = (input.scope === 'home' || input.scope === 'board') && skip === 0 && isCloudRuntime()
  const feedCacheTtlMs = input.scope === 'board' ? BOARD_FEED_CACHE_TTL_MS : HOME_FEED_CACHE_TTL_MS
  const bypassHomeCache = Boolean(event && event.bypassCache === true)
  const homeFeedCacheKey = useHomeFeedCache
    ? `${input.scope}:${input.schoolId}:${input.board || ''}:${input.subTopic || ''}:${input.contentType || 'all'}:${input.sort}:${limit}:${Math.floor(input.since / 60000)}`
    : ''

  const identity = await actorIdentity(openid)
  const actorId = identity && identity.userId || ''
  let query
  if (input.scope === 'globalSearch') {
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
      votepeopleNumber: true, isEnd: true,
      'ss_xx.nr': true, 'ss_xx.look': true
    })
  }
  let rows
  let validRows
  let cachedHomeCommentsMap = null
  let hitHomeFeedCache = false
  if (usePinnedCache) {
    const cachedPinned = pinnedListCache.get(pinnedCacheKey)
    if (cachedPinned && cachedPinned.expiresAt > Date.now()) {
      rows = cachedPinned.rows
      validRows = cachedPinned.validRows
    }
  } else if (useHomeFeedCache && !bypassHomeCache) {
    const cachedHome = homeFeedCache.get(homeFeedCacheKey)
    if (cachedHome && cachedHome.expiresAt > Date.now()) {
      rows = cachedHome.rows
      validRows = cachedHome.validRows
      cachedHomeCommentsMap = cachedHome.postCommentsMap || null
      hitHomeFeedCache = true
    }
  }
  if (!rows) {
    const result = await orderFields(query, input).skip(skip).limit(limit).get()
    rows = result.data || []
    validRows = rows.filter(row => !isPostUnavailable(row, 'ss'))
    if (usePinnedCache) {
      if (pinnedListCache.size >= 200) pinnedListCache.clear()
      pinnedListCache.set(pinnedCacheKey, {
        rows,
        validRows,
        expiresAt: Date.now() + PINNED_LIST_CACHE_TTL_MS
      })
    }
  }

  let postCommentsMap = hitHomeFeedCache ? cachedHomeCommentsMap : null
  let voteResultMap = null
  if (input.scope !== 'pinned' && validRows.length > 0) {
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
    const commentCandidateIds = hitHomeFeedCache
      ? []
      : validRows
        .filter(r => {
          if (!r || !r._id) return false
          const c1 = Number(r.commentCount)
          const c2 = Number(r.ss_xx && r.ss_xx.huifunum)
          const hasLegacy = Array.isArray(r.ss_xx && r.ss_xx.huifunr) && r.ss_xx.huifunr.length > 0
          if (hasLegacy) return true
          if (Number.isFinite(c1) && c1 > 0) return true
          if (Number.isFinite(c2) && c2 > 0) return true
          return !Number.isFinite(c1) && !Number.isFinite(c2)
        })
        .map(r => r._id)
    if (commentCandidateIds.length > 0) {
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
                  postId: _.in(commentCandidateIds),
                  level: 1,
                  status: _.in(['normal', 'deleted_by_user'])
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
            postId: _.in(commentCandidateIds),
            level: 1,
            status: _.in(['normal', 'deleted_by_user'])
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
            if (pid && c.level === 1 && (c.status === 'normal' || c.status === 'deleted_by_user')) {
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

  if (useHomeFeedCache && !hitHomeFeedCache) {
    if (homeFeedCache.size >= 200) homeFeedCache.clear()
    homeFeedCache.set(homeFeedCacheKey, {
      rows,
      validRows,
      postCommentsMap,
      expiresAt: Date.now() + feedCacheTtlMs
    })
  }

  let listRelations = null
  if (actorId) {
    const postIds = validRows.map(row => row && row._id).filter(Boolean)
    const [likes, bookmarks] = await Promise.all([
      relationsOf(db, LIKE_COLLECTION, actorId, postIds),
      relationsOf(db, BOOKMARK_COLLECTION, actorId, postIds)
    ])
    listRelations = { likes, bookmarks }
  }
  const list = validRows.map(row => publicPost(row, actorId, input.scope, postCommentsMap, voteResultMap, listRelations))
  return { success: true, list, hasMore: rows.length === limit }
}

const PUBLIC_AGG_CACHE_TTL_MS = 15 * 60 * 1000
const publicAggCache = new Map()

function getCachedAgg(key) {
  const entry = publicAggCache.get(key)
  return (entry && entry.expiresAt > Date.now()) ? entry.payload : null
}

function setCachedAgg(key, payload) {
  publicAggCache.set(key, { payload, expiresAt: Date.now() + PUBLIC_AGG_CACHE_TTL_MS })
  return payload
}

async function hotBoards(event, openid) {
  if (!validSchoolId(event.schoolId)) return fail('INVALID_SCHOOL')
  if (!await schoolAvailable(event.schoolId)) return fail('INVALID_SCHOOL')
  const schoolId = event.schoolId
  const limit = Math.min(Math.max(Number(event.limit) || 10, 1), 20)
  const cacheKey = `hotBoards:${schoolId}:${limit}`
  const cached = getCachedAgg(cacheKey)
  if (cached) return cached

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

  return setCachedAgg(cacheKey, { success: true, list })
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
  const cacheKey = `hotKeywords:${schoolId}:${limit}`
  const cached = getCachedAgg(cacheKey)
  if (cached) return cached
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
      if (list.length > 0) return setCachedAgg(cacheKey, { success: true, list })
    }
  } catch (err) {
    console.warn('聚合热门搜索词失败:', err)
  }

  return setCachedAgg(cacheKey, { success: true, list: [] })
}

async function getBoardPostCounts(event, openid) {
  if (!validSchoolId(event.schoolId)) return fail('INVALID_SCHOOL')
  const schoolId = event.schoolId
  const cacheKey = `boardCounts:${schoolId}`
  const cached = getCachedAgg(cacheKey)
  if (cached) return cached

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
      return setCachedAgg(cacheKey, { success: true, counts: map })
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

const HOME_EXTRAS_CACHE_TTL_MS = 15 * 60 * 1000
const homeExtrasCache = new Map()

async function homeExtras(event) {
  const schoolId = safeText(event.schoolId, 64)
  if (!validSchoolId(schoolId)) return fail('INVALID_ARGUMENT')
  if (!await schoolAvailable(schoolId)) return fail('INVALID_SCHOOL')
  const cached = homeExtrasCache.get(schoolId)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.payload
  }
  const hotSince = Number(event.hotSince) > 0 ? Number(event.hotSince) : (Date.now() - 90 * 24 * 60 * 60 * 1000)
  const schoolName = safeText(event.schoolName, 60)

  const hotSearchTask = (async () => {
    try {
      const $ = db.command.aggregate
      if ($ && typeof $.sum === 'function') {
        const result = await db.collection('searchLogs').aggregate()
          .match({ schoolId, timestamp: _.gte(hotSince) })
          .group({ _id: '$searchText', count: $.sum(1) })
          .sort({ count: -1 }).limit(15).end()
        return (result && result.list) || []
      }
    } catch (error) {
      console.warn('homeExtras 热搜聚合失败:', error && error.message || error)
    }
    return []
  })()

  const bannerTask = (async () => {
    if (!schoolId && !schoolName) return null
    try {
      // 统一运营位 announcements 集合：读取本校或全局激活的 banner 记录
      const annQuery = schoolId
        ? _.and([{ type: 'banner', status: 'active' }, _.or([{ schoolId }, { schoolId: 'global' }])])
        : { type: 'banner', status: 'active' }
      const annRes = await db.collection('announcements').where(annQuery).orderBy('order', 'asc').limit(1).get()
      if (annRes && Array.isArray(annRes.data) && annRes.data.length > 0) {
        const item = annRes.data[0]
        return {
          _id: item._id || item.id,
          id: item._id || item.id,
          schoolId: item.schoolId || schoolId,
          type: 'banner',
          title: item.title || '',
          img: item.imageUrl || item.img || '',
          imageUrl: item.imageUrl || item.img || '',
          url: item.targetUrl || item.url || '',
          targetUrl: item.targetUrl || item.url || '',
          zilei: item.zilei || []
        }
      }
    } catch (error) {
      console.warn('homeExtras 统一公告/横幅表读取降级:', error && error.message || error)
    }
    return null
  })()

  const [hotSearches, banner] = await Promise.all([hotSearchTask, bannerTask])
  const payload = { success: true, hotSearches, onlineCount: 0, banner }
  homeExtrasCache.set(schoolId, { payload, expiresAt: Date.now() + HOME_EXTRAS_CACHE_TTL_MS })
  return payload
}

async function getOperationSlots(event) {
  const schoolId = String(event.schoolId || '').trim()
  const slot = String(event.slot || 'post_detail_footer').trim()
  const cacheKey = `opSlots:${schoolId}:${slot}`
  const cached = getCachedAgg(cacheKey)
  if (cached) return cached
  const now = Date.now()

  try {
    const _ = db.command
    // 支持按 slot + active 过滤，同时支持本校专属与 global 通用
    const schoolCondition = schoolId
      ? _.or([{ schoolId }, { schoolId: 'global' }, { schoolId: _.exists(false) }])
      : _.or([{ schoolId: 'global' }, { schoolId: _.exists(false) }])

    const query = {
      type: 'banner',
      status: 'active',
      slot,
      schoolId: schoolCondition
    }

    const res = await db.collection('announcements')
      .where(query)
      .orderBy('order', 'asc')
      .orderBy('createdAt', 'desc')
      .limit(10)
      .get()

    let rawList = (res && Array.isArray(res.data)) ? res.data : []
    // 若特定插槽未配置专属广告，自动回退拉取激活的通用 banner
    if (rawList.length === 0) {
      try {
        const fallbackRes = await db.collection('announcements')
          .where({
            type: 'banner',
            status: 'active',
            schoolId: schoolCondition
          })
          .orderBy('order', 'asc')
          .orderBy('createdAt', 'desc')
          .limit(10)
          .get()
        rawList = (fallbackRes && Array.isArray(fallbackRes.data)) ? fallbackRes.data : []
      } catch (_) {}
    }

    // 过滤排期有效时间与学校排除名单 (excludedSchools)
    const validList = rawList.filter(item => {
      if (item.startAt && Number(item.startAt) > now) return false
      if (item.endAt && Number(item.endAt) <= now) return false
      if (schoolId && Array.isArray(item.excludedSchools) && item.excludedSchools.includes(schoolId)) {
        return false
      }
      return true
    })

    // 格式化输出，100% 兼容旧版 bannerList2 的前端字段绑定 (cover, Appid, type, title, url)
    const slots = validList.map(item => {
      const isMini = item.targetType === 'miniprogram' || item.type === 0 || item.type === '0'
      const targetUrl = item.targetUrl || item.url || item.title || ''
      return {
        _id: item._id || item.id,
        id: item._id || item.id,
        schoolId: item.schoolId || 'global',
        slot: item.slot || slot,
        title: targetUrl,
        content: item.content || item.title || '',
        cover: item.cover || item.imageUrl || item.img || '',
        imageUrl: item.imageUrl || item.cover || item.img || '',
        Appid: item.Appid || item.appId || '',
        appId: item.appId || item.Appid || '',
        type: isMini ? 0 : 1,
        targetType: isMini ? 'miniprogram' : 'h5',
        url: targetUrl,
        targetUrl: targetUrl,
        excludedSchools: Array.isArray(item.excludedSchools) ? item.excludedSchools : [],
        order: item.order || 0
      }
    })

    return setCachedAgg(cacheKey, { success: true, schoolId, slot, slots })
  } catch (err) {
    console.warn('getOperationSlots 读取失败:', err)
    return { success: true, schoolId, slot, slots: [] }
  }
}

async function getUserByOpenid(openid) {
  if (!openid) return null
  try {
    const res = await db.collection('users').where({ _openid: openid }).limit(1).get()
    return (res && res.data && res.data[0]) || null
  } catch (_) {
    return null
  }
}

async function joinLottery(event, openid) {
  const postId = safeText(event.postId, 128)
  if (!postId || !openid) return fail('INVALID_ARGUMENT')

  const user = await getUserByOpenid(openid)
  if (!user || !user.userId) return fail('UNAUTHENTICATED')

  const postRes = await db.collection('ss').doc(postId).get().catch(() => null)
  if (!postRes || !postRes.data) return fail('POST_NOT_FOUND')

  const post = postRes.data
  const lottery = post.lottery || (post.ss_xx && post.ss_xx.lottery)
  if (!lottery || !lottery.enabled) return fail('LOTTERY_NOT_FOUND')
  if (lottery.isEnd) return fail('LOTTERY_ENDED')

  // 楼主不可参与自己的抽奖
  if (post.authorId === user.userId || post._openid === openid) {
    return fail('AUTHOR_CANNOT_JOIN')
  }

  // 校验是否在评论区留言
  const comments = (post.ss_xx && Array.isArray(post.ss_xx.huifu)) ? post.ss_xx.huifu : []
  let hasCommented = comments.some(c => c && (c.authorId === user.userId || c.userId === user.userId || c._openid === openid || c.openid === openid))

  if (!hasCommented) {
    try {
      const orList = []
      if (user && user.userId) {
        orList.push({ authorUserId: user.userId })
        orList.push({ authorId: user.userId })
      }
      if (openid) {
        orList.push({ _openid: openid })
      }
      const canUseOr = _ && typeof _.or === 'function'
      const canUseAnd = _ && typeof _.and === 'function'
      const statusCond = (_ && typeof _.nin === 'function') ? _.nin(['deleted', 'hidden']) : 'normal'

      let whereCond = { postId }
      if (canUseOr && orList.length > 0) {
        if (canUseAnd) {
          whereCond = _.and([
            { postId },
            _.or(orList),
            { status: statusCond }
          ])
        } else {
          whereCond = {
            postId,
            $or: orList,
            status: statusCond
          }
        }
      }
      const commentCountRes = await db.collection('post_comments').where(whereCond).count().catch(() => ({ total: 0 }))
      if (commentCountRes && commentCountRes.total > 0) {
        hasCommented = true
      }
    } catch (_) {}
  }

  if (!hasCommented) {
    return { success: false, errCode: 'NOT_COMMENTED', message: '请根据要求评论参与抽奖' }
  }

  const joinList = Array.isArray(lottery.joinUserIds) ? lottery.joinUserIds : []
  const op = event.op === 'cancel' ? 'cancel' : 'join'

  if (op === 'cancel') {
    await db.collection('ss').doc(postId).update({
      data: {
        'lottery.joinUserIds': _.pull(user.userId),
        'ss_xx.lottery.joinUserIds': _.pull(user.userId)
      }
    })
    return { success: true, hasJoin: false }
  } else {
    if (!joinList.includes(user.userId)) {
      await db.collection('ss').doc(postId).update({
        data: {
          'lottery.joinUserIds': _.addToSet(user.userId),
          'ss_xx.lottery.joinUserIds': _.addToSet(user.userId)
        }
      })
    }
    return { success: true, hasJoin: true }
  }
}

function sanitizeLottery(lottery, actorId, isOwner, allowContact) {
  const safe = Object.assign({}, lottery)
  const winners = Array.isArray(safe.winners) ? safe.winners : []
  const isWinner = Boolean(safe.isEnd && actorId && winners.some(w => w && w.userId === actorId))
  const canViewContact = Boolean(allowContact && (isWinner || isOwner))
  if (canViewContact) {
    safe.contact = String(safe.contact || '').trim()
  } else {
    delete safe.contact
  }
  safe.isWinner = isWinner
  safe.canViewContact = canViewContact
  return safe
}

async function pushLotterySystemMessage(recipientUserId, notification) {
  if (!recipientUserId || !notification || !notification.id) return
  try {
    const res = await db.collection('users').where({ userId: recipientUserId }).limit(1).get()
    const owner = res && res.data && res.data[0]
    if (!owner || !owner._id) return
    const messages = Array.isArray(owner.message) ? owner.message.slice() : []
    const existingIdx = messages.findIndex(m => m && m.id === notification.id)
    if (existingIdx !== -1) {
      messages[existingIdx] = notification
    } else {
      messages.push(notification)
    }
    await db.collection('users').doc(owner._id).update({
      data: { message: messages.slice(-99) }
    })
    try {
      await db.collection('user_notification_signals').doc(recipientUserId).update({
        data: { version: _.inc(1), updatedAt: Date.now() }
      })
    } catch (_) {
      try {
        await db.collection('user_notification_signals').doc(recipientUserId).set({
          data: { version: 1, updatedAt: Date.now() }
        })
      } catch (__) {}
    }
  } catch (err) {
    console.warn('[drawLottery] pushLotterySystemMessage failed:', recipientUserId, err && err.message)
  }
}

async function drawLottery(event, openid) {
  const postId = safeText(event.postId, 128)
  if (!postId) return fail('INVALID_ARGUMENT')

  const postRes = await db.collection('ss').doc(postId).get().catch(() => null)
  if (!postRes || !postRes.data) return fail('POST_NOT_FOUND')

  const post = postRes.data
  const lottery = post.lottery || (post.ss_xx && post.ss_xx.lottery)
  if (!lottery || !lottery.enabled) return fail('LOTTERY_NOT_FOUND')

  const callerUser = openid ? await getUserByOpenid(openid).catch(() => null) : null
  const callerUserId = (callerUser && callerUser.userId) || ''
  const authorUserId = post.authorId || (post.ss_xx && post.ss_xx.lzid) || post.userId || ''
  const isAuthor = Boolean((openid && post._openid === openid) || (callerUserId && authorUserId && callerUserId === authorUserId))

  // 若已开奖，直接返回已有中奖名单（按调用者鉴权返回领奖联系方式）
  if (lottery.isEnd && Array.isArray(lottery.winners)) {
    const safe = sanitizeLottery(lottery, callerUserId, isAuthor, true)
    return {
      success: true,
      isEnd: true,
      winners: lottery.winners,
      isWinner: safe.isWinner,
      canViewContact: safe.canViewContact,
      contact: safe.canViewContact ? (safe.contact || '') : ''
    }
  }

  const now = Date.now()

  // 必须到了开奖时间，或者是发帖人提前开奖（定时触发器允许 60s 整点容差）
  const isTimerTrigger = Boolean(event && event._systemTimer === true)
  const effectiveNow = isTimerTrigger ? (now + 60 * 1000) : now
  if (effectiveNow < lottery.drawTime && !isAuthor) {
    return { success: false, errCode: 'NOT_TIME_YET', message: '未到开奖时间' }
  }

  // 收集有效候选人池：已参与用户 + 旧版评论 + Comments V2 有效评论用户（去重，排除发帖人自己）
  const candidateSet = new Set(Array.isArray(lottery.joinUserIds) ? lottery.joinUserIds : [])
  const comments = (post.ss_xx && Array.isArray(post.ss_xx.huifu)) ? post.ss_xx.huifu : []
  for (const c of comments) {
    const uid = c && (c.authorId || c.userId)
    if (uid && uid !== authorUserId) {
      candidateSet.add(uid)
    }
  }
  try {
    const statusCond = (_ && typeof _.nin === 'function') ? _.nin(['deleted', 'hidden']) : 'normal'
    const v2Res = await db.collection('post_comments').where({ postId, status: statusCond }).limit(100).get().catch(() => ({ data: [] }))
    for (const c of (v2Res && v2Res.data) || []) {
      const uid = c && (c.authorUserId || c.authorId)
      if (uid && uid !== authorUserId) {
        candidateSet.add(uid)
      }
    }
  } catch (_) {}

  if (authorUserId) {
    candidateSet.delete(authorUserId)
  }

  const candidateList = Array.from(candidateSet)
  const prizeCount = Math.min(Math.max(Number(lottery.prizeCount) || 1, 1), 10)

  // Fisher-Yates 洗牌算法
  const shuffled = candidateList.slice()
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }

  const winningUserIds = shuffled.slice(0, prizeCount)
  let winners = []

  if (winningUserIds.length > 0) {
    const userDocs = await db.collection('users').where({
      userId: _.in(winningUserIds)
    }).limit(10).get().catch(() => ({ data: [] }))
    
    const userMap = new Map((userDocs.data || []).map(u => [u.userId, u]))
    winners = winningUserIds.map(uid => {
      const u = userMap.get(uid)
      const info = (u && u.userinfo) || {}
      return {
        userId: uid,
        username: info.username || '校园同学',
        userphoto: info.userphoto || '/images/message/touxiang1.png'
      }
    })
  }

  await db.collection('ss').doc(postId).update({
    data: {
      'lottery.isEnd': true,
      'lottery.endedAt': now,
      'lottery.winners': winners,
      'ss_xx.lottery.isEnd': true,
      'ss_xx.lottery.endedAt': now,
      'ss_xx.lottery.winners': winners
    }
  })

  // 向中奖用户与发起人下发站内「系统通知」
  const schoolId = post.schoolId || ''
  const postSnippet = safeText((post.ss_xx && post.ss_xx.nr) || post.content || '', 60)
  const prizeName = safeText(lottery.prizeName || '精美礼品', 50)
  const rawContact = safeText(lottery.contact || '', 50)

  const notifyTasks = []
  for (const w of winners) {
    if (!w || !w.userId) continue
    const winDesc = rawContact
      ? `恭喜中奖！你在该帖抽奖中获得了「${prizeName}」，发帖人领奖联系方式：${rawContact}（点击进入帖子查看详情）`
      : `恭喜中奖！你在该帖抽奖中获得了「${prizeName}」，请点击前往帖子评论区联系发帖人领奖`
    notifyTasks.push(pushLotterySystemMessage(w.userId, {
      id: `lottery:win:${postId}:${w.userId}`,
      type: 'lottery_win',
      postId,
      ssid: postId,
      postType: 'ss',
      schoolId,
      time: now,
      read: false,
      name: '🎉 恭喜中奖',
      prizeName,
      contact: rawContact,
      plnr: winDesc,
      ywnr: postSnippet,
      nr: postSnippet
    }))
  }

  if (authorUserId) {
    const winnerNames = winners.map(w => w.username || '校园同学').join('、')
    const drawDesc = winners.length > 0
      ? `你发起的「${prizeName}」抽奖已开奖，中奖同学：${winnerNames}（共 ${winners.length} 位），请留意联系发奖`
      : `你发起的「${prizeName}」抽奖已到期结束，本次暂无符合条件的参与同学`
    notifyTasks.push(pushLotterySystemMessage(authorUserId, {
      id: `lottery:draw:${postId}`,
      type: 'lottery_draw',
      postId,
      ssid: postId,
      postType: 'ss',
      schoolId,
      time: now,
      read: false,
      name: '🎁 抽奖已开奖',
      prizeName,
      plnr: drawDesc,
      ywnr: postSnippet,
      nr: postSnippet
    }))
  }

  if (notifyTasks.length > 0) {
    await Promise.all(notifyTasks)
  }

  const endedLottery = Object.assign({}, lottery, { isEnd: true, endedAt: now, winners })
  const safe = sanitizeLottery(endedLottery, callerUserId, isAuthor, true)
  return {
    success: true,
    isEnd: true,
    winners,
    isWinner: safe.isWinner,
    canViewContact: safe.canViewContact,
    contact: safe.canViewContact ? (safe.contact || '') : ''
  }
}

async function drawDueLotteries() {
  const now = Date.now()
  const cutoff = now + 60 * 1000
  const dueRes = await db.collection('ss').where({
    'lottery.enabled': true,
    'lottery.isEnd': false,
    'lottery.drawTime': _.lte(cutoff)
  }).limit(100).get().catch(() => ({ data: [] }))

  const rows = (dueRes && dueRes.data) || []
  const summary = { total: rows.length, drawn: 0, failed: 0, postIds: [] }
  for (const row of rows) {
    if (!row || !row._id) continue
    try {
      const res = await drawLottery({ postId: row._id, _systemTimer: true }, '')
      if (res && res.success && res.isEnd) {
        summary.drawn++
        summary.postIds.push(row._id)
      } else {
        summary.failed++
      }
    } catch (err) {
      summary.failed++
      console.warn('[drawDueLotteries] draw failed for post:', row._id, err && err.message)
    }
  }
  console.log('[drawDueLotteries] daily 21:00 run finished:', summary)
  return { success: true, ...summary }
}

exports.main = async (event = {}) => {
  // 支持 CloudBase 每日 21:00 定时触发器批量自动开奖
  if (event && (event.Type === 'Timer' || event.TriggerName === 'daily_lottery_draw')) {
    try {
      return await drawDueLotteries()
    } catch (error) {
      console.error('定时批量开奖失败', error)
      return fail('TIMER_DRAW_FAILED')
    }
  }
  if (!['list', 'detail', 'edit', 'newPostCount', 'hotBoards', 'recordSearch', 'getHotKeywords', 'getBoardPostCounts', 'getSearchSuggestions', 'homeExtras', 'getOperationSlots', 'joinLottery', 'drawLottery', 'drawDueLotteries'].includes(event.action)) return fail('INVALID_ACTION')
  try {
    if (event.action === 'drawDueLotteries') {
      return await drawDueLotteries()
    }
    if (event.action === 'newPostCount') {
      return await newPostCount(event)
    }
    if (event.action === 'joinLottery') {
      return await joinLottery(event, cloud.getWXContext().OPENID)
    }
    if (event.action === 'drawLottery') {
      return await drawLottery(event, cloud.getWXContext().OPENID)
    }
    if (event.action === 'getOperationSlots') {
      return await getOperationSlots(event)
    }
    if (event.action === 'homeExtras') {
      return await homeExtras(event)
    }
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
  } catch (error) {
    console.error('内容读取失败', event.action, error)
    return fail('READ_FAILED')
  }
}

exports._private = { list, detail, newPostCount, hotBoards, recordSearch, getHotKeywords, getBoardPostCounts, getSearchSuggestions, publicPost, detailPost, publicComment, escapeRegex, isPostUnavailable, isPostExplicitlyRestored, formatV2CommentPreview, joinLottery, drawLottery, clearSchoolCache: () => schoolAvailableCache.clear() }


