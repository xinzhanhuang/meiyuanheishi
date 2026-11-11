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

async function activeRestriction(userId, schoolId, type) {
  let result
  try {
    result = await db.collection('user_restrictions').where({ userId, active: true }).limit(100).get()
  } catch (error) {
    return null
  }
  const now = Date.now()
  return (result.data || []).find(item => {
    const expiresAt = Number(item.expiresAt)
    if (expiresAt && expiresAt <= now) return false
    const inSchool = item.scopeSchoolId === '*' || !item.scopeSchoolId || (schoolId && item.scopeSchoolId === schoolId)
    const inType = !type || item.type === type || item.type === 'both' || item.type === 'global_ban' || item.type === 'emergency_freeze'
    return inSchool && inType
  }) || null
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
  if (actor.ban === true) {
    return { success: false, code: 'ACCOUNT_BANNED', errCode: 'ACCOUNT_BANNED', errMsg: '当前账号已被封禁' }
  }
  const collectionName = event.liuyan
    ? 'tj'
    : (event.postType === 'zhoubian' ? 'tianmeizhoubian' : 'ss')
  if (collectionName === 'ss' && !actor.userId) return { success: false, errCode: 'USER_ID_MISSING' }
  const actorId = collectionName === 'ss' ? actor.userId : actor._id
  if (await activeGlobalRestriction(actorId)) return { success: false, code: 'ACCOUNT_RESTRICTED', errCode: 'ACCOUNT_RESTRICTED', errMsg: '当前账号暂时受到限制' }
  const postResult = await db.collection(collectionName).doc(event.orderid).get()
  if (!postResult.data) return { success: false, errCode: 'POST_NOT_FOUND' }
  const post = postResult.data
  const detail = post.ss_xx || {}
  const schoolId = getPostSchoolId(post)
  if (!matchesSchoolContext(event, schoolId)) return { success: false, errCode: 'SCHOOL_MISMATCH' }
  if (await activeRestriction(actorId, schoolId, 'post')) {
    return { success: false, code: 'ACCOUNT_RESTRICTED', errCode: 'ACCOUNT_RESTRICTED', errMsg: '当前账号暂时禁止发布或接单' }
  }

  // 校验学校状态：仅 active 状态允许接单，preparing 与 paused / closed 均拦截
  let schoolDoc = null
  try {
    const docRes = await db.collection('schools').doc(schoolId).get()
    if (docRes && docRes.data) schoolDoc = docRes.data
  } catch (_) {
    try {
      const byIdRes = await db.collection('schools').where({ id: schoolId }).limit(1).get()
      if (byIdRes.data && byIdRes.data[0]) {
        schoolDoc = byIdRes.data[0]
      } else {
        const bySchoolIdRes = await db.collection('schools').where({ schoolId }).limit(1).get()
        if (bySchoolIdRes.data && bySchoolIdRes.data[0]) schoolDoc = bySchoolIdRes.data[0]
      }
    } catch (_) {}
  }

  let schoolStatus = 'active'
  if (schoolDoc) {
    const rawStatus = schoolDoc.status !== undefined ? schoolDoc.status : schoolDoc.state
    if (rawStatus === true || rawStatus === 1) {
      schoolStatus = 'active'
    } else if (rawStatus === false || rawStatus === 0) {
      schoolStatus = 'paused'
    } else if (rawStatus !== undefined && rawStatus !== null && rawStatus !== '') {
      const normalized = String(rawStatus).trim().toLowerCase()
      if (['active', 'open', 'opened', 'enabled', 'normal', 'online'].includes(normalized)) {
        schoolStatus = 'active'
      } else {
        schoolStatus = normalized
      }
    }
  }

  if (schoolStatus !== 'active') {
    return { success: false, code: 'SCHOOL_NOT_ACTIVE', errCode: 'SCHOOL_NOT_ACTIVE', errMsg: '该校区尚未开放或已暂停运营，无法接单' }
  }

  if (collectionName === 'ss' && post.postType !== 'order' && !(detail.orderdetail && detail.orderdetail.openlocationtitle)) return { success: false, errCode: 'NOT_ORDER' }
  const ownerId = detail.lzid
  if (!ownerId || ownerId === actorId) return { success: false, errCode: 'INVALID_RECIPIENT' }
  if (await activeGlobalRestriction(ownerId)) {
    return { success: false, code: 'OWNER_RESTRICTED', errCode: 'OWNER_RESTRICTED', errMsg: '发单人账号状态异常，无法接单' }
  }
  if (collectionName === 'ss' && (['hidden', 'deleted'].includes(post.status) || ['hidden', 'deleted'].includes(post.moderationStatus))) {
    return { success: false, errCode: 'ORDER_UNAVAILABLE', errMsg: '订单已被下架或删除' }
  }

  const ownerResult = collectionName === 'ss'
    ? await db.collection('users').where({ userId: ownerId }).limit(1).get()
    : await db.collection('users').doc(ownerId).get()
  const owner = (collectionName === 'ss' ? ownerResult.data && ownerResult.data[0] : ownerResult.data) || {}
  if (!owner._id) return { success: false, errCode: 'OWNER_NOT_FOUND' }
  if (owner.ban === true) {
    return { success: false, code: 'OWNER_RESTRICTED', errCode: 'OWNER_RESTRICTED', errMsg: '发单人账号状态异常，无法接单' }
  }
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
    if (!latestResult.data) return 'POST_NOT_FOUND'
    if (collectionName === 'ss' && (['hidden', 'deleted'].includes(latestResult.data.status) || ['hidden', 'deleted'].includes(latestResult.data.moderationStatus))) {
      return 'ORDER_UNAVAILABLE'
    }
    if (collectionName === 'ss' && getPostSchoolId(latestResult.data) !== schoolId) return 'SCHOOL_MISMATCH'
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

  // 安全写入接单人凭证通知（通知失败绝不影响接单成功）
  try {
    const takerMessage = {
      type: 'takeorder',
      photo: (owner.userinfo && owner.userinfo.userphoto) || '/images/message/touxiang1.png',
      name: (owner.userinfo && owner.userinfo.username) || '发单同学',
      time: Date.now(),
      isorder: true,
      isTaker: true,
      plnr: `点击可查看派单人联系方式与需求详情`,
      ywnr: ordertitle,
      ssid: event.orderid,
      postId: event.orderid,
      postType: event.postType === 'zhoubian' ? 'zhoubian' : 'ss',
      source: 'message',
      schoolId: schoolId,
      id: `${Date.now()}${Math.random().toString(36).slice(2, 11)}`,
      liuyan: Boolean(event.liuyan)
    }
    await db.collection('users').doc(actor._id).update({
      data: { message: _.push(takerMessage) }
    })
    await bumpForDocumentId(db, actor._id).catch(() => {})
  } catch (err) {
    console.warn('接单凭证消息写入降级容错:', err && err.message || err)
  }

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
