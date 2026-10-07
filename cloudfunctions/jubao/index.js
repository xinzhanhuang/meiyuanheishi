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
  if (await activeGlobalRestriction(db, actor._id)) return fail('ACCOUNT_RESTRICTED')

  let notifiedOwnerId = ''
  const outcome = await db.runTransaction(async transaction => {
    const postResult = await transaction.collection(collectionName).doc(event.id).get()
    const post = postResult.data
    if (!post || !post.ss_xx) return fail('POST_NOT_FOUND')
    const schoolId = getPostSchoolId(post)
    if (!matchesSchoolContext(event, schoolId)) return fail('SCHOOL_MISMATCH')

    const reportState = Array.isArray(post.ss_xx.jubao) ? post.ss_xx.jubao : [[], 0]
    const reporters = Array.isArray(reportState[0]) ? reportState[0].slice() : []
    const total = Number(reportState[1] || 0)
    if (reporters.includes(actor._id)) return fail('ALREADY_REPORTED')
    if (total > 9) return fail('REPORT_LIMIT_REACHED')

    const nextTotal = total + 1
    const ownerResult = nextTotal >= 10 && post.ss_xx.lzid
      ? await transaction.collection('users').doc(post.ss_xx.lzid).get()
      : { data: null }
    reporters.push(actor._id)
    await transaction.collection(collectionName).doc(event.id).update({ data: { 'ss_xx.jubao': [reporters, nextTotal] } })

    if (nextTotal >= 10 && post.ss_xx.lzid) {
      const owner = ownerResult.data
      if (owner) {
        const articles = Array.isArray(owner.wenzhang) ? owner.wenzhang.slice() : []
        const article = articles.find(item => item && item.id === event.id)
        if (article) article.weigui = true
        const now = event.time || Date.now()
        const messages = Array.isArray(owner.message) ? owner.message.slice() : []
        messages.push({
          type: 'jubao', time: now, ssid: event.id, postId: event.id,
          postType: collectionName === 'ss' ? 'ss' : 'zhoubian', source: 'message', plnr: event.ywnr || '',
          schoolId,
          name: '帖子被封：', id: event.id + now, liuyan: false
        })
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
