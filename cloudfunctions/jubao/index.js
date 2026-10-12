const cloud = require('wx-server-sdk')
const { bumpForDocumentId } = require('./notification-signal')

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

exports.main = async (event = {}) => {
  const db = cloud.database()
  const openid = cloud.getWXContext().OPENID
  if (!openid) return fail('UNAUTHENTICATED')
  if (typeof event.id !== 'string' || !event.id) return fail('INVALID_ARGUMENT')
  const collectionName = event.type === 'tianmeizhoubian' ? 'tianmeizhoubian' : 'ss'

  const actorResult = await db.collection('users').where({ _openid: openid }).limit(1).get()
  const actor = actorResult.data[0]
  if (!actor) return fail('USER_NOT_FOUND')
  if (collectionName === 'ss' && !actor.userId) return fail('USER_ID_MISSING')
  const actorId = collectionName === 'ss' ? actor.userId : actor._id
  if (await activeGlobalRestriction(db, actorId)) return fail('ACCOUNT_RESTRICTED')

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
    const postUpdate = { 'ss_xx.jubao': [reporters, nextTotal] }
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
            message: messages, wenzhang: articles, weiguinb: violationCount,
            ban: owner.weiguinb > 5 ? true : owner.ban === true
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
