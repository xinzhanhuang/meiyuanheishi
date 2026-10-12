const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const DEFAULT_SCHOOL_ID = 'tjarts'

function getActorSchoolId(actor) {
  return actor && (actor.homeSchoolId || actor.schoolId) || ''
}

async function resolveActiveSchoolId(db, requestedSchoolId) {
  const schoolId = typeof requestedSchoolId === 'string' ? requestedSchoolId.trim().slice(0, 64) : ''
  if (!schoolId) return ''
  try {
    const result = await db.collection('schools').doc(schoolId).get()
    const school = result.data || {}
    if (['active', 'preparing'].includes(school.status) && (school.id || school.schoolId || school._id) === schoolId) return schoolId
  } catch (error) {
    const result = await db.collection('schools').where({ id: schoolId }).limit(1).get().catch(() => ({ data: [] }))
    if (result.data[0] && ['active', 'preparing'].includes(result.data[0].status)) return schoolId
  }
  return ''
}

function fail(code, message, requestId) {
  return { success: false, code, message: message || '', errCode: code, errMsg: message || '', requestId }
}

function ok(data, requestId) {
  return Object.assign({ success: true, code: 'OK', message: '', data, requestId }, data)
}

function validObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
}

async function activeRestriction(db, userId, schoolId, type) {
  let result
  try {
    result = await db.collection('user_restrictions').where({ userId, active: true }).limit(100).get()
  } catch (error) {
    // 首次部署前集合可能尚不存在；不影响原有发帖链路。
    return null
  }
  const now = Date.now()
  const match = (result.data || []).find(item => {
    const expiresAt = Number(item.expiresAt)
    if (expiresAt && expiresAt <= now) return false
    const inSchool = item.scopeSchoolId === '*' || !item.scopeSchoolId || item.scopeSchoolId === schoolId
    const inType = item.type === type || item.type === 'both' || item.type === 'global_ban' || item.type === 'emergency_freeze'
    return inSchool && inType
  })
  return match || null
}

exports.main = async (event = {}) => {
  const requestId = typeof event.requestId === 'string' ? event.requestId.slice(0, 128) : ''
  const openid = cloud.getWXContext().OPENID
  if (!openid) return fail('UNAUTHENTICATED', 'Missing OPENID', requestId)
  if (!validObject(event.ss_xx)) return fail('INVALID_ARGUMENT', 'Invalid post payload', requestId)

  const db = cloud.database()
  const _ = db.command
  const userResult = await db.collection('users').where({ _openid: openid }).limit(1).get()
  const actor = userResult.data[0]
  if (!actor) return fail('USER_NOT_FOUND', 'User not found', requestId)
  if (event.postType !== 'zhoubian' && !actor.userId) return fail('USER_ID_MISSING', 'User identity is unavailable', requestId)
  if (actor.ban === true) return fail('ACCOUNT_BANNED', 'Account banned', requestId)

  const now = Date.now()
  const profile = actor.userinfo || {}
  const businessAuthorId = event.postType === 'zhoubian' ? actor._id : actor.userId
  // 作者来源必须取云端 users 记录，不能信任客户端随帖传入的字段。
  const authorSchoolId = getActorSchoolId(actor)
  const ss_xx = Object.assign({}, event.ss_xx, {
    firsttime: now,
    lzid: businessAuthorId,
    username: profile.username || '校园用户',
    userphoto: profile.userphoto || '/images/message/touxiang1.png',
    gender: profile.gender || '',
    zhuanye: profile.zhuanye || '',
    authorSchoolId
  })
  // 用户主学校与当前浏览学校分离；发帖归属前端选定且经云端验证的 active 学校。
  const schoolId = await resolveActiveSchoolId(db, event.schoolId)
  if (!schoolId) return fail('INVALID_SCHOOL', 'School is unavailable', requestId)
  const restricted = await activeRestriction(db, businessAuthorId, schoolId, 'post')
  if (restricted) return fail('ACCOUNT_RESTRICTED', '当前账号暂时禁止发帖', requestId)
  ss_xx.schoolId = schoolId
  const orderdetail = ss_xx.orderdetail || {}
  const postType = event.postType === 'zhoubian'
    ? 'zhoubian'
    : (orderdetail.openlocationtitle ? 'order' : (ss_xx.isActivity ? 'activity' : 'post'))
  const commonFields = {
    postType,
    schoolId,
    authorId: businessAuthorId,
    authorSchoolId,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    requestId
  }
  if (requestId) {
    const duplicate = await db.collection(event.postType === 'zhoubian' ? 'tianmeizhoubian' : 'ss')
      .where({ authorId: businessAuthorId, requestId }).limit(1).get()
    if (duplicate.data[0]) {
      console.log(JSON.stringify({ action: 'publishPost', requestId, duplicate: true, postId: duplicate.data[0]._id }))
      const existing = duplicate.data[0]
      return ok({
        id: existing._id,
        duplicate: true,
        schoolId: existing.schoolId || (existing.ss_xx && existing.ss_xx.schoolId) || schoolId,
        postType: existing.postType || postType,
        authorSchoolId: existing.authorSchoolId || (existing.ss_xx && existing.ss_xx.authorSchoolId) || authorSchoolId
      }, requestId)
    }
  }
  if (event.postType === 'zhoubian') {
    ss_xx.checked = false
    if (event.editId) {
      const existing = await db.collection('tianmeizhoubian').doc(event.editId).get()
      if (!existing.data || !existing.data.ss_xx || existing.data.ss_xx.lzid !== actor._id) {
        return fail('PERMISSION_DENIED', 'Post owner required', requestId)
      }
      await db.collection('tianmeizhoubian').doc(event.editId).update({ data: Object.assign({ ss_xx, time: ss_xx.firsttime }, commonFields, { createdAt: existing.data.createdAt || now }) })
      return ok({ id: event.editId, edited: true }, requestId)
    }
    return db.runTransaction(async (transaction) => {
      const addResult = await transaction.collection('tianmeizhoubian').add({ data: Object.assign({ ss_xx, time: ss_xx.firsttime }, commonFields) })
      const record = {
        time: ss_xx.firsttime,
        zilei: ss_xx.zilei,
        nr: ss_xx.nr || ss_xx.zbtitle || `分享了${(ss_xx.tp || []).length}张图片`,
        zbtitle: ss_xx.zbtitle,
        id: addResult._id,
        postId: addResult._id,
        schoolId,
        authorSchoolId,
        postType,
        weigui: false,
        type: 'zhoubiantype'
      }
      await transaction.collection('users').doc(actor._id).update({
        data: { wenzhang: _.push({ each: [record], slice: -50 }) }
      })
      console.log(JSON.stringify({ action: 'publishPost', requestId, postId: addResult._id, postType }))
      return ok({ id: addResult._id, record }, requestId)
    })
  }
  // 新普通内容的参与者和计数由服务端初始化，避免客户端伪造旧结构里的内部字段。
  ss_xx.huifunr = []
  ss_xx.huifunb = 0
  ss_xx.dianzanid = []
  ss_xx.dianzannb = 0
  ss_xx.Mazhu = []
  ss_xx.jubao = [[], 0]
  ss_xx.look = 0
  if (postType === 'order') {
    ss_xx.orderdetail = Object.assign({}, orderdetail, {
      takeorder: false,
      takeorderid: '',
      takeorderphone: '',
      takeordername: ''
    })
  }
  const voteOption = Array.isArray(event.voteOption) ? event.voteOption.slice(0, 5) : []
  return db.runTransaction(async (transaction) => {
    const addResult = await transaction.collection('ss').add({
      data: Object.assign({
        voteNumberPerPerson: event.voteNumberPerPerson,
        votepeopleNumber: 0,
        voteOption,
        isEnd: false,
        ss_xx,
        time: now
      }, commonFields)
    })

    for (const option of voteOption) {
      await transaction.collection('VoteOption').add({
        data: { id: addResult._id, schoolId, voteOption: option, voteNumber: 0 }
      })
    }

    const record = {
      time: now,
      nr: orderdetail.ordertitle || ss_xx.nr || `分享了${(ss_xx.tp || []).length}张图片`,
      id: addResult._id,
      postId: addResult._id,
      schoolId,
      authorSchoolId,
      postType,
      weigui: false,
      tp: ss_xx.tp || [],
      type: orderdetail.ordertitle ? 'order' : 'post',
      ISorderdetail: Boolean(orderdetail.openlocationtitle)
    }
    await transaction.collection('users').doc(actor._id).update({
      data: { wenzhang: _.push({ each: [record], slice: -50 }) }
    })

    console.log(JSON.stringify({ action: 'publishPost', requestId, postId: addResult._id, postType }))
    return ok({ id: addResult._id, record }, requestId)
  })
}

exports._private = { resolveActiveSchoolId }
