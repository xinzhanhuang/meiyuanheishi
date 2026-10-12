const cloud = require('wx-server-sdk')
const { bumpForDocumentId } = require('./notification-signal')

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

async function activeGlobalRestriction(userId) {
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
  const openid = cloud.getWXContext().OPENID
  if (!openid || !event.orderid) return { success: false, errCode: 'INVALID_ARGUMENT' }

  const actorResult = await db.collection('users').where({ _openid: openid }).limit(1).get()
  const actor = actorResult.data[0]
  if (!actor) return { success: false, errCode: 'USER_NOT_FOUND' }
  const collectionName = event.liuyan
    ? 'tj'
    : (event.postType === 'zhoubian' ? 'tianmeizhoubian' : 'ss')
  if (collectionName === 'ss' && !actor.userId) return { success: false, errCode: 'USER_ID_MISSING' }
  const actorId = collectionName === 'ss' ? actor.userId : actor._id
  if (await activeGlobalRestriction(actorId)) return { success: false, code: 'ACCOUNT_RESTRICTED', errCode: 'ACCOUNT_RESTRICTED', errMsg: 'Account restricted' }
  const postResult = await db.collection(collectionName).doc(event.orderid).get()
  if (!postResult.data) return { success: false, errCode: 'POST_NOT_FOUND' }
  const post = postResult.data
  const detail = post.ss_xx || {}
  const schoolId = getPostSchoolId(post)
  if (!matchesSchoolContext(event, schoolId)) return { success: false, errCode: 'SCHOOL_MISMATCH' }
  if (collectionName === 'ss' && post.postType !== 'order' && !(detail.orderdetail && detail.orderdetail.openlocationtitle)) return { success: false, errCode: 'NOT_ORDER' }
  const ownerId = detail.lzid
  if (!ownerId || ownerId === actorId) return { success: false, errCode: 'INVALID_RECIPIENT' }

  const ownerResult = collectionName === 'ss'
    ? await db.collection('users').where({ userId: ownerId }).limit(1).get()
    : await db.collection('users').doc(ownerId).get()
  const owner = (collectionName === 'ss' ? ownerResult.data && ownerResult.data[0] : ownerResult.data) || {}
  if (!owner._id) return { success: false, errCode: 'OWNER_NOT_FOUND' }
  const profile = actor.userinfo || {}
  const takeordername = collectionName === 'ss' ? (profile.username || '校园用户') : (profile.username || event.takeordername || '校园用户')
  const takeorderphoto = collectionName === 'ss' ? (profile.userphoto || '/images/message/touxiang1.png') : (profile.userphoto || event.takeorderphoto || '/images/message/touxiang1.png')
  const takeorderphone = event.takeorderphone || profile.userphone || ''
  const ordertitle = (detail.orderdetail && detail.orderdetail.ordertitle) || event.ordertitle || '派单'
  const message = {
    type: 'takeorder',
    photo: takeorderphoto,
    name: takeordername,
    time: Date.now(),
    isorder: true,
    plnr: `🎉请及时联系：${takeorderphone}`,
    ywnr: ordertitle,
    ssid: event.orderid,
    postId: event.orderid,
    postType: event.postType === 'zhoubian' ? 'zhoubian' : 'ss',
    source: 'message',
    schoolId: schoolId,
    id: `${Date.now()}${Math.random().toString(36).slice(2, 11)}`,
    liuyan: Boolean(event.liuyan)
  }

  const accepted = await db.runTransaction(async (transaction) => {
    const latestResult = await transaction.collection(collectionName).doc(event.orderid).get()
    if (collectionName === 'ss' && (!latestResult.data || getPostSchoolId(latestResult.data) !== schoolId)) return 'SCHOOL_MISMATCH'
    const latestDetail = (latestResult.data && latestResult.data.ss_xx) || {}
    if (collectionName === 'ss' && latestResult.data.postType !== 'order' && !(latestDetail.orderdetail && latestDetail.orderdetail.openlocationtitle)) return 'NOT_ORDER'
    if (collectionName === 'ss' && latestDetail.lzid !== ownerId) return 'OWNER_CHANGED'
    if (latestDetail.orderdetail && latestDetail.orderdetail.takeorder) return false
    await transaction.collection(collectionName).doc(event.orderid).update({ data: {
      'ss_xx.orderdetail.takeorder': true,
      'ss_xx.orderdetail.takeorderid': actorId,
      'ss_xx.orderdetail.takeorderphone': takeorderphone,
      'ss_xx.orderdetail.takeordername': takeordername
    } })
    await transaction.collection('users').doc(owner._id).update({ data: { message: _.push(message) } })
    return true
  })
  if (typeof accepted === 'string') return { success: false, errCode: accepted }
  if (!accepted) return { success: false, errCode: 'ORDER_ALREADY_TAKEN' }
  await bumpForDocumentId(db, owner._id)

  let subscriptionSent = false
  if (!owner.online && Array.isArray(owner.msgnb) && owner.msgnb[0] > 0 && owner._openid) {
    const now = new Date()
    const dateText = `${now.getFullYear()}年${String(now.getMonth() + 1).padStart(2, '0')}月${String(now.getDate()).padStart(2, '0')}日`
    try {
      await cloud.openapi.subscribeMessage.send({
        touser: owner._openid,
        page: event.postType === 'zhoubian'
          ? `pages/plate-zhoubian/plate-zhoubian?id=${event.orderid}&zhoubianfenxiang=true&schoolId=${encodeURIComponent(schoolId)}`
          : `pages/plate2/plate2?id=${event.orderid}&fenxiang=true&liuyan=${Boolean(event.liuyan)}&schoolId=${encodeURIComponent(schoolId)}`,
        lang: 'zh_CN',
        data: {
          thing1: { value: ordertitle.slice(0, 20) },
          thing6: { value: takeordername.slice(0, 20) },
          phone_number5: { value: takeorderphone },
          time2: { value: dateText }
        },
        templateId: 'ZVDufG3eOY6D9c9JOJe_81ADKqBGf0-TVuALiqUTd58',
        miniprogramState: 'formal'
      })
      await db.collection('users').doc(owner._id).update({ data: { 'msgnb.0': _.inc(-1) } })
      subscriptionSent = true
    } catch (error) {
      console.error('派单订阅消息发送失败', error)
    }
  }

  return { success: true, ownerId, subscriptionSent }
}
