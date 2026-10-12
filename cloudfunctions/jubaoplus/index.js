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

async function getAdmin(db, openid) {
  const userResult = await db.collection('users').where({ _openid: openid }).limit(1).get()
  const user = userResult.data[0]
  if (!user) return null
  const systemResult = await db.collection('system').doc('system01').get()
  const ids = systemResult.data && systemResult.data.system && systemResult.data.system.glids
  return Array.isArray(ids) && ids.includes(user._id) ? user : null
}

exports.main = async (event = {}) => {
  const db = cloud.database()
  const admin = await getAdmin(db, cloud.getWXContext().OPENID)
  if (!admin) return fail('PERMISSION_DENIED')
  if (typeof event.id !== 'string' || !event.id || !['ss', 'tianmeizhoubian'].includes(event.type)) {
    return fail('INVALID_ARGUMENT')
  }

  let notifiedOwnerId = ''
  const outcome = await db.runTransaction(async transaction => {
    const postResult = await transaction.collection(event.type).doc(event.id).get()
    const post = postResult.data
    if (!post || !post.ss_xx) return fail('POST_NOT_FOUND')
    const ordinaryPost = event.type === 'ss' && post.postType !== 'order' &&
      !(post.ss_xx.orderdetail && post.ss_xx.orderdetail.openlocationtitle)
    const schoolId = getPostSchoolId(post)
    if (!matchesSchoolContext(event, schoolId)) return fail('SCHOOL_MISMATCH')

    const reportState = Array.isArray(post.ss_xx.jubao) ? post.ss_xx.jubao : [[], 0]
    const reporters = Array.isArray(reportState[0]) ? reportState[0].slice() : []
    if (event.type === 'ss' && !admin.userId) return fail('USER_ID_MISSING')
    const reporterId = event.type === 'ss' ? admin.userId : admin._id
    if (!reporters.includes(reporterId)) reporters.push(reporterId)
    const nextTotal = ordinaryPost
      ? Math.min(20, Number(reportState[1] || 0) + 10)
      : Number(reportState[1] || 0) + 10
    const ownerId = post.ss_xx.lzid
    let owner = null
    if (ownerId) {
      if (event.type === 'ss') {
        const byUserId = await transaction.collection('users').where({ userId: ownerId }).limit(1).get()
        owner = byUserId.data && byUserId.data[0]
      }
      if (!owner && !ordinaryPost) {
        const byDocumentId = await transaction.collection('users').doc(ownerId).get()
        owner = byDocumentId.data
      }
    }
    if (ordinaryPost && (post.status === 'hidden' || post.moderationStatus === 'hidden'))
      return fail('POST_ALREADY_HIDDEN')
    const postUpdate = { 'ss_xx.jubao': [reporters, nextTotal] }
    if (ordinaryPost) Object.assign(postUpdate, {
      status: 'hidden', moderationStatus: 'hidden', moderationSource: 'legacy_admin',
      moderationReasonPublic: typeof event.reason === 'string' && event.reason.trim()
        ? event.reason.trim().slice(0, 500) : '管理员已隐藏该帖子',
      moderatedAt: Date.now()
    })
    await transaction.collection(event.type).doc(event.id).update({ data: postUpdate })

    if (ownerId) {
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
        const eventId = `jubaoplus:${event.id}:hidden`
        const existingIdx = messages.findIndex(m => m && (m.id === eventId || (m.postId === event.id && (m.type === 'jubao' || m.type === 'jubaoplus' || m.type === 'post_moderation'))))
        const notification = {
          type: 'jubaoplus', time: now, ssid: event.id, postId: event.id,
          postType: event.type === 'ss' ? 'ss' : 'zhoubian', source: 'message',
          schoolId,
          plnr: ordinaryPost ? postUpdate.moderationReasonPublic : event.ywnr || '',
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
