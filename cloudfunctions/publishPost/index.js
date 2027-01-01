const cloud = require('wx-server-sdk')
const auth = require('./lib/auth')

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

async function resolveSchoolRecord(db, requestedSchoolId) {
  const schoolId = typeof requestedSchoolId === 'string' ? requestedSchoolId.trim().slice(0, 64) : ''
  if (!schoolId) return null
  try {
    const result = await db.collection('schools').doc(schoolId).get()
    const school = result.data || {}
    if (school.status && (school.id || school.schoolId || school._id) === schoolId) return { schoolId, status: school.status }
  } catch (error) {
    const result = await db.collection('schools').where({ id: schoolId }).limit(1).get().catch(() => ({ data: [] }))
    if (result.data[0] && result.data[0].status) return { schoolId, status: result.data[0].status }
  }
  return null
}

// 统一鉴权口径：见 scripts/cloud-shared/auth.js
// 筹备校发布种子内容仅限 v2 授权的 总部 或 本校大主持（不含小主持），与历史口径一致。
async function isSchoolOperationUser(db, userId, schoolId) {
  return auth.isAdminForSchool(db, userId, schoolId, { roles: ['hq_admin', 'big_host'], requireV2: true })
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

async function triggerReferralActivationSafely(db, userId, postId) {
  if (!db || !userId) return
  try {
    const referralId = `ref_${userId}`
    const refDoc = await db.collection('host_referral_events').doc(referralId).get().catch(() => null)
    if (refDoc && refDoc.data && !refDoc.data.hasActiveBehavior) {
      await db.collection('host_referral_events').doc(referralId).update({
        data: {
          hasActiveBehavior: true,
          firstActiveAt: Date.now(),
          firstActiveType: 'post',
          firstActivePostId: postId || ''
        }
      }).catch(() => {})
    }
  } catch (err) {
    // 降级容错，绝不阻断发帖主链路
  }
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
  const t_start = Date.now()
  const requestId = typeof event.requestId === 'string' ? event.requestId.slice(0, 128) : ''
  const openid = cloud.getWXContext().OPENID
  if (!openid) return fail('UNAUTHENTICATED', 'Missing OPENID', requestId)
  if (!validObject(event.ss_xx)) return fail('INVALID_ARGUMENT', 'Invalid post payload', requestId)

  const db = cloud.database()
  const _ = db.command
  // 并行拉取用户信息与目标学校记录（入参独立）
  const [userResult, schoolRec] = await Promise.all([
    db.collection('users').where({ _openid: openid }).limit(1).get(),
    resolveSchoolRecord(db, event.schoolId)
  ])
  const actor = userResult.data && userResult.data[0]
  if (!actor) return fail('USER_NOT_FOUND', 'User not found', requestId)

  // 周边（tianmeizhoubian）已下线：页面与入口早已移除，这里显式关闭写入。
  // 目的是不再产生以 users._id 作为作者主键的历史脏数据；历史内容保持只读。
  if (event.postType === 'zhoubian') {
    return fail('FEATURE_NOT_AVAILABLE', '周边功能已下线', requestId)
  }
  if (!actor.userId) return fail('USER_ID_MISSING', 'User identity is unavailable', requestId)

  // 强制校验个人信息页 4 项带 * 号必填资料：头像、昵称、学校、手机号
  {
    const info = actor.userinfo || {}
    const photo = String(info.userphoto || actor.userphoto || '').trim()
    const hasAvatar = Boolean(photo && photo !== '/images/message/touxiang1.png' && !photo.includes('touxiang1.png'))
    const name = String(info.username || actor.username || '').trim()
    const invalidNames = ['校园用户', '微信用户', '未登陆', '请设置昵称']
    const hasNickname = Boolean(name && !invalidNames.includes(name))
    const school = String(actor.homeSchoolId || actor.schoolId || info.homeSchoolId || info.schoolId || '').trim()
    const hasSchool = Boolean(school)
    const phone = String(actor.phone || info.phone || '').trim()
    const hasPhone = Boolean(phone && phone.length >= 7)
    const missing = []
    if (!hasAvatar) missing.push('头像')
    if (!hasNickname) missing.push('昵称')
    if (!hasSchool) missing.push('学校')
    if (!hasPhone) missing.push('手机号')
    if (missing.length > 0) {
      return fail('PROFILE_INCOMPLETE', `请先在个人信息页完善：${missing.join('、')}`, requestId)
    }
  }

  const now = Date.now()
  const profile = actor.userinfo || {}
  const businessAuthorId = actor.userId
  // 作者来源必须取云端 users 记录，不能信任客户端随帖传入的字段。
  const authorSchoolId = getActorSchoolId(actor)
  const cleanSsXx = Object.assign({}, event.ss_xx)
  delete cleanSsXx.commentStorageVersion
  delete cleanSsXx.authorConsciousnessCodes
  const ss_xx = Object.assign({}, cleanSsXx, {
    firsttime: now,
    lzid: businessAuthorId,
    username: profile.username || '校园用户',
    userphoto: profile.userphoto || '/images/message/touxiang1.png',
    gender: profile.gender || '',
    zhuanye: profile.zhuanye || '',
    authorSchoolId,
    commentStorageVersion: 2
  })

  if (!schoolRec) return fail('INVALID_SCHOOL', 'School is unavailable', requestId)
  const schoolId = schoolRec.schoolId
  const schoolStatus = schoolRec.status

  // 1. 暂停状态 (paused)：硬拦截所有发帖与派单
  if (schoolStatus === 'paused') {
    return fail('SCHOOL_PAUSED', '该校区已暂停运营，无法发布新内容', requestId)
  }

  const orderdetail = ss_xx.orderdetail || {}
  const postType = orderdetail.openlocationtitle ? 'order' : (ss_xx.isActivity ? 'activity' : 'post')

  // 2. 筹备状态 (preparing)：
  // 仅授权运营人员（超管/本校大主持）可发布种子内容与互助派单；小主持与普通学生仍然受限
  if (schoolStatus === 'preparing') {
    const isOp = await isSchoolOperationUser(db, actor.userId, schoolId)
    if (!isOp) {
      if (postType === 'order') {
        return fail('ORDER_FORBIDDEN_IN_PREPARING', '筹备中学校暂未开放派单', requestId)
      }
      return fail('SCHOOL_PREPARING', '该校区正在筹备中，暂未开放公开讨论发帖', requestId)
    }
  }

  const restricted = await activeRestriction(db, businessAuthorId, schoolId, 'post')
  if (restricted) return fail('ACCOUNT_RESTRICTED', '当前账号暂时禁止发帖', requestId)
  ss_xx.schoolId = schoolId

  const requestedIdentityId = typeof event.identityId === 'string' ? event.identityId.trim() : ''
  const isMaskRequested = !!requestedIdentityId && requestedIdentityId !== businessAuthorId

  // 派单涉及线下履约与敏感位置，严禁使用马甲
  if (postType === 'order' && isMaskRequested) {
    return fail('MASK_IDENTITY_FORBIDDEN', '派单涉及实际履约与位置，必须使用真实主号身份', requestId)
  }

  let matchedMask = null
  if (isMaskRequested) {
    const masks = Array.isArray(actor.masks) ? actor.masks : []
    matchedMask = masks.find(m => m.identityId === requestedIdentityId)
    if (!matchedMask) {
      return fail('IDENTITY_NOT_FOUND', '指定的马甲身份不存在', requestId)
    }
  }

  if (matchedMask) {
    ss_xx.username = matchedMask.nickname
    ss_xx.userphoto = matchedMask.avatar
    ss_xx.isMask = true
    ss_xx.identityId = matchedMask.identityId
  } else {
    ss_xx.isMask = false
    ss_xx.identityId = businessAuthorId
  }

  // 非派单、非马甲、非匿名且用户开启了“在主页展示个人信息”时，快照写入作者当前意识代码（0 额外查库，已发旧帖不受后续开关变更影响）
  const allowPublicPersonalInfo = actor.showPersonalInfo !== false && profile.showPersonalInfo !== false
  const rawAuthorCodes = Array.isArray(actor.consciousnessCodes)
    ? actor.consciousnessCodes
    : (Array.isArray(profile.consciousnessCodes) ? profile.consciousnessCodes : [])
  const cleanAuthorCodes = rawAuthorCodes
    .filter(id => typeof id === 'string' && id.trim())
    .map(id => id.trim())
    .slice(0, 30)
  if (allowPublicPersonalInfo && postType !== 'order' && !matchedMask && !ss_xx.niming1 && cleanAuthorCodes.length > 0) {
    ss_xx.authorConsciousnessCodes = cleanAuthorCodes
  }

  const commonFields = {
    postType,
    schoolId,
    schoolName: typeof event.schoolName === 'string' ? event.schoolName.trim() : '',
    authorId: businessAuthorId,
    authorSchoolId,
    isMask: ss_xx.isMask,
    identityId: ss_xx.identityId,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    requestId,
    commentStorageVersion: 2
  }
  const targetCollection = 'ss'
  let duplicateDoc = null
  if (requestId) {
    const duplicate = await db.collection(targetCollection)
      .where({ authorId: businessAuthorId, requestId }).limit(1).get()
    if (duplicate && duplicate.data && duplicate.data[0]) {
      duplicateDoc = duplicate.data[0]
    }
  }

  // 二级内容指纹防重：同一作者 60 秒内发布的完全相同内容，判定为网络重试/二次提交，绝不生成第二条重复帖子
  if (!duplicateDoc) {
    const windowStart = now - 60 * 1000
    const query = {
      authorId: businessAuthorId,
      schoolId: schoolId
    }
    if (_ && typeof _.gte === 'function') {
      try {
        query.createdAt = _.gte(windowStart)
      } catch (_) {}
    }
    const recentCandidates = await db.collection(targetCollection)
      .where(query)
      .limit(5)
      .get()
      .catch(() => ({ data: [] }))

    const candidateList = (recentCandidates && Array.isArray(recentCandidates.data)) ? recentCandidates.data : []
    const incomingText = String((ss_xx && ss_xx.nr) || '').trim()
    const incomingImgs = Array.isArray(ss_xx && ss_xx.tp) ? ss_xx.tp.join(',') : ''
    const incomingOrderTitle = String((ss_xx && ss_xx.orderdetail && ss_xx.orderdetail.ordertitle) || '').trim()

    duplicateDoc = candidateList.find(c => {
      const cTime = Number(c && (c.createdAt || (c.ss_xx && c.ss_xx.firsttime) || c.time)) || 0
      if (cTime && cTime < windowStart) return false
      const cPost = (c && c.ss_xx) || {}
      const cText = String(cPost.nr || '').trim()
      const cImgs = Array.isArray(cPost.tp) ? cPost.tp.join(',') : ''
      const cOrderTitle = String((cPost.orderdetail && cPost.orderdetail.ordertitle) || '').trim()
      return cText === incomingText && cImgs === incomingImgs && cOrderTitle === incomingOrderTitle
    }) || null
  }

  if (duplicateDoc) {
    console.log(JSON.stringify({ action: 'publishPost', requestId, duplicate: true, postId: duplicateDoc._id }))
    return ok({
      id: duplicateDoc._id,
      duplicate: true,
      schoolId: duplicateDoc.schoolId || (duplicateDoc.ss_xx && duplicateDoc.ss_xx.schoolId) || schoolId,
      postType: duplicateDoc.postType || postType,
      authorSchoolId: duplicateDoc.authorSchoolId || (duplicateDoc.ss_xx && duplicateDoc.ss_xx.authorSchoolId) || authorSchoolId
    }, requestId)
  }
  // 新普通内容的参与者和计数由服务端初始化，避免客户端伪造旧结构里的内部字段。
  ss_xx.huifunr = []
  ss_xx.huifunb = 0
  ss_xx.dianzannb = 0
  ss_xx.jubao = [[], 0]
  ss_xx.look = 1 + Math.floor(Math.random() * 3)
  if (postType === 'order') {
    ss_xx.orderdetail = Object.assign({}, orderdetail, {
      takeorder: false,
      takeorderid: '',
      takeorderphone: '',
      takeordername: ''
    })
  }
  let vote = null
  if (event.vote && typeof event.vote === 'object' && Array.isArray(event.vote.options)) {
    const rawOpts = event.vote.options.slice(0, 10).map(opt => ({
      text: typeof (opt && opt.text) === 'string' ? opt.text.trim().slice(0, 20) : '',
      image: typeof (opt && opt.image) === 'string' ? opt.image.trim() : '',
      amount: 0
    })).filter(opt => opt.text || opt.image)
    if (rawOpts.length >= 2) {
      const voteType = Number(event.vote.type) === 2 ? 2 : 1
      const rawDays = Math.round(Number(event.vote.duration || 86400) / 86400)
      const validDays = Math.min(30, Math.max(1, Number.isFinite(rawDays) && rawDays >= 1 ? rawDays : 1))
      const durationSec = validDays * 86400
      vote = {
        type: voteType,
        duration: durationSec,
        endAt: now + durationSec * 1000,
        amount: 0,
        options: rawOpts
      }
    }
  }

  let lottery = null
  if (event.lottery && typeof event.lottery === 'object' && event.lottery.enabled) {
    const rawName = String(event.lottery.prizeName || '').trim().slice(0, 50)
    const rawContact = String(event.lottery.contact || '').trim().slice(0, 50)
    const prizeCount = Math.min(Math.max(Number(event.lottery.prizeCount) || 1, 1), 10)
    const durationHours = [24, 48, 72, 168].includes(Number(event.lottery.durationHours)) ? Number(event.lottery.durationHours) : 24
    const durationDays = Math.min(Math.max(Math.round(durationHours / 24) || 1, 1), 7)
    // 统一按北京时间（UTC+8）固定每日 21:00:00 开奖
    const bjOffset = 8 * 3600 * 1000
    const bjNow = new Date(now + bjOffset)
    const fixedDrawTime = Date.UTC(bjNow.getUTCFullYear(), bjNow.getUTCMonth(), bjNow.getUTCDate() + durationDays, 21, 0, 0, 0) - bjOffset
    if (rawName) {
      lottery = {
        enabled: true,
        prizeName: rawName,
        prizeCount,
        durationHours: durationDays * 24,
        durationDays,
        contact: rawContact,
        drawTime: fixedDrawTime,
        condition: 'comment',
        isEnd: false,
        joinUserIds: [],
        winners: []
      }
    }
  }
  const t_pre_check_ms = Date.now() - t_start
  const t_tx_start = Date.now()
  const result = await db.runTransaction(async (transaction) => {
    const postDocData = Object.assign({
      voteNumberPerPerson: vote ? (vote.type === 2 ? vote.options.length : 1) : 1,
      votepeopleNumber: 0,
      isEnd: false,
      ss_xx,
      time: now
    }, commonFields, { aiReview: { status: 'pending', requestedAt: now, requestId,
      attempts: 0, nextAttemptAt: now, leaseToken: null, leaseUntil: null, lastErrorCode: null } })
    if (vote) {
      postDocData.vote = vote
    }
    if (lottery) {
      postDocData.lottery = lottery
      if (postDocData.ss_xx) {
        postDocData.ss_xx.lottery = lottery
      }
    }
    const addResult = await transaction.collection('ss').add({
      data: postDocData
    })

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
    console.log(JSON.stringify({ action: 'publishPost', requestId, postId: addResult._id, postType }))
    triggerReferralActivationSafely(db, businessAuthorId, addResult._id).catch(() => {})
    return ok({ id: addResult._id, record }, requestId)
  })
  const t_db_write_ms = Date.now() - t_tx_start
  const t_total_ms = Date.now() - t_start
  console.log(JSON.stringify({
    action: 'publishPost_metrics',
    requestId,
    schoolId,
    postType,
    pre_check_ms: t_pre_check_ms,
    db_write_ms: t_db_write_ms,
    total_ms: t_total_ms
  }))
  if (result && result.success) {
    result.perfMetrics = {
      pre_check_ms: t_pre_check_ms,
      db_write_ms: t_db_write_ms,
      total_ms: t_total_ms
    }
  }
  // 待审核任务随帖子一起提交；定时补偿在后台领取，发帖响应不等待 AI。
  return result
}

exports._private = { resolveActiveSchoolId }
