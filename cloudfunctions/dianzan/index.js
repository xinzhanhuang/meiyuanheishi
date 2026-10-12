const cloud = require('wx-server-sdk')
const { bumpForDocumentId, bumpForOpenId } = require('./notification-signal')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command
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

async function togglePostLike(event, actorId, collectionName, postType) {
  const toggleResult = await db.runTransaction(async (transaction) => {
    const postResult = await transaction.collection(collectionName).doc(event.id).get()
    if (!postResult.data) return { found: false }
    const post = postResult.data || {}
    const schoolId = getPostSchoolId(post)
    if (!matchesSchoolContext(event, schoolId)) return { found: false, errCode: 'SCHOOL_MISMATCH' }
    const detail = post.ss_xx || {}
    const likedUserIds = Array.isArray(detail.dianzanid) ? detail.dianzanid : []
    const liked = !likedUserIds.includes(actorId)

    await transaction.collection(collectionName).doc(event.id).update({
      data: {
        'ss_xx.dianzanid': liked ? _.push(actorId) : _.pull(actorId),
        'ss_xx.dianzannb': _.inc(liked ? 1 : -1)
      }
    })
    return {
      found: true,
      liked,
      schoolId,
      ownerId: detail.lzid || post.authorId || '',
      ownerOpenid: post._openid || (post.ss_xx && post.ss_xx._openid) || ''
    }
  })
  if (!toggleResult.found) return { success: false, errCode: toggleResult.errCode || 'POST_NOT_FOUND', errMsg: toggleResult.errCode === 'SCHOOL_MISMATCH' ? 'School mismatch' : 'Post not found' }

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
    if (collectionName === 'tianmeizhoubian') notification.subtype = 'tianmeizhoubian'
    await db.collection('users').doc(owner._id).update({
      data: { dzmessage: _.push(notification) }
    })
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
    if (collectionName === 'tianmeizhoubian') notification.subtype = 'tianmeizhoubian'
    await db.collection('users').where({ _openid: toggleResult.ownerOpenid }).update({
      data: { dzmessage: _.push(notification) }
    })
    await bumpForOpenId(db, toggleResult.ownerOpenid)
  }

  return { success: true, liked: toggleResult.liked, type: event.type }
}

async function toggleCommentLike(event, actorId, collectionName) {
  const toggleResult = await db.runTransaction(async (transaction) => {
    const postResult = await transaction.collection(collectionName).doc(event.id).get()
    if (!postResult.data) return { found: false }
    const post = postResult.data
    const schoolId = getPostSchoolId(post)
    if (!matchesSchoolContext(event, schoolId)) return { found: false, errCode: 'SCHOOL_MISMATCH' }
    const comments = ((post.ss_xx || {}).huifunr) || []
    const index = comments.findIndex((comment, commentIndex) => {
      return (comment.pinglunID || `${event.id}_${commentIndex}`) === event.plid
    })
    if (index < 0) return { found: false, liked: false }

    const likedUserIds = Array.isArray(comments[index].dianzhanID) ? comments[index].dianzhanID : []
    const liked = !likedUserIds.includes(actorId)
    await transaction.collection(collectionName).doc(event.id).update({
      data: {
        [`ss_xx.huifunr.${index}.dianzhanID`]: liked ? _.push(actorId) : _.pull(actorId),
        [`ss_xx.huifunr.${index}.pldianzannb`]: _.inc(liked ? 1 : -1)
      }
    })
    return {
      found: true,
      liked,
      schoolId,
      commentOwnerId: comments[index].plrid || ''
    }
  })

  if (!toggleResult.found) {
    return { success: false, errCode: toggleResult.errCode || 'COMMENT_NOT_FOUND', errMsg: toggleResult.errCode === 'SCHOOL_MISMATCH' ? 'School mismatch' : 'Comment not found' }
  }

  if (toggleResult.liked && toggleResult.commentOwnerId && toggleResult.commentOwnerId !== actorId) {
    const owner = await userForBusinessId(toggleResult.commentOwnerId, collectionName)
    if (!owner) return { success: true, liked: toggleResult.liked, type: event.type }
    await db.collection('users').doc(owner._id).update({
      data: {
        dzmessage: _.push({
          name: event.name,
          photo: event.photo,
          time: event.time,
          type: 'pldianzan',
          zilei: event.zilei,
          plnr: event.plnr,
          bhfpl: event.plnr,
          id: messageId(),
          ssid: event.id,
          postId: event.id,
          postType: collectionName === 'tianmeizhoubian' ? 'zhoubian' : 'ss',
          commentId: event.plid,
          source: 'message',
          schoolId: toggleResult.schoolId,
          isorder: false,
          subtype: collectionName === 'tianmeizhoubian' ? 'tianmeizhoubian' : ''
        })
      }
    })
    await bumpForDocumentId(db, owner._id)
  }

  return { success: true, liked: toggleResult.liked, type: event.type }
}

async function toggleBookmark(event, actorId) {
  return db.runTransaction(async (transaction) => {
    const postResult = await transaction.collection('ss').doc(event.id).get()
    if (!postResult.data) return { success: false, errCode: 'POST_NOT_FOUND', errMsg: 'Post not found' }
    const schoolId = getPostSchoolId(postResult.data)
    if (!matchesSchoolContext(event, schoolId)) return { success: false, errCode: 'SCHOOL_MISMATCH', errMsg: 'School mismatch' }
    const detail = postResult.data.ss_xx || {}
    if (detail.lzid === actorId) {
      return { success: false, errCode: 'SELF_POST', errMsg: 'Cannot bookmark own post' }
    }
    const userIds = Array.isArray(detail.Mazhu) ? detail.Mazhu : []
    const bookmarked = !userIds.includes(actorId)
    await transaction.collection('ss').doc(event.id).update({
      data: { 'ss_xx.Mazhu': bookmarked ? _.push(actorId) : _.pull(actorId) }
    })
    return { success: true, bookmarked, schoolId }
  })
}

exports.main = async (event = {}) => {
  const openid = cloud.getWXContext().OPENID
  if (!openid) return { success: false, errCode: 'UNAUTHENTICATED', errMsg: 'Missing OPENID' }
  if (typeof event.id !== 'string' || !event.id) {
    return { success: false, errCode: 'INVALID_ID', errMsg: 'Missing post id' }
  }

  const actor = await getActor(openid)
  if (!actor) return { success: false, errCode: 'USER_NOT_FOUND', errMsg: 'User not found' }
  const collectionName = event.type === 'tianmeizhoubian' || (event.type === 'sspinglun' && event.collection === 'tianmeizhoubian') ? 'tianmeizhoubian' : 'ss'
  if (collectionName === 'ss' && !actor.userId) return { success: false, errCode: 'USER_ID_MISSING' }
  const actorId = collectionName === 'ss' ? actor.userId : actor._id
  if (await activeGlobalRestriction(actorId)) return { success: false, code: 'ACCOUNT_RESTRICTED', errCode: 'ACCOUNT_RESTRICTED', errMsg: 'Account restricted' }
  const trustedEvent = collectionName === 'ss'
    ? Object.assign({}, event, {
      name: actor.userinfo && actor.userinfo.username || '校园用户',
      photo: actor.userinfo && actor.userinfo.userphoto || '/images/message/touxiang1.png'
    })
    : event

  if (event.type === 'mazhu') return toggleBookmark(trustedEvent, actorId)
  if (event.type === 'ss') return togglePostLike(trustedEvent, actorId, 'ss', 'ss')
  if (event.type === 'tianmeizhoubian') {
    return togglePostLike(event, actorId, 'tianmeizhoubian', 'zhoubian')
  }
  if (event.type === 'sspinglun') {
    const commentCollection = event.collection || 'ss'
    if (!['ss', 'tianmeizhoubian'].includes(commentCollection)) {
      return { success: false, errCode: 'INVALID_COLLECTION', errMsg: 'Unsupported collection' }
    }
    return toggleCommentLike(trustedEvent, actorId, commentCollection)
  }
  return { success: false, errCode: 'INVALID_TYPE', errMsg: 'Unsupported like type' }
}
