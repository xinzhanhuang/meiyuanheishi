// 云函数模板
// 部署：在 cloud-functions/login 文件夹右击选择 “上传并部署”

const cloud = require('wx-server-sdk')
const { newUserId, newUserDocumentId, reserveUserId } = require('./identity')

// 初始化 cloud
cloud.init({
  // API 调用都保持和云函数当前所在环境一致
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const _ = db.command
const DEFAULT_SCHOOL_ID = 'tjarts'

function getActorSchoolId(user) {
  return user && typeof user.schoolId === 'string' && user.schoolId.trim()
    ? user.schoolId.trim().slice(0, 64)
    : DEFAULT_SCHOOL_ID
}

function normalizeSchoolId(value) {
  if (typeof value !== 'string') return ''
  const schoolId = value.trim()
  return schoolId && schoolId.length <= 64 ? schoolId : ''
}

async function isActiveSchool(schoolId) {
  // 单校兼容：默认学校没有 schools 记录时仍可作为合法主学校。
  if (schoolId === DEFAULT_SCHOOL_ID) return true
  try {
    const direct = await db.collection('schools').doc(schoolId).get()
    if (direct.data && direct.data.status === 'active') return true
  } catch (error) {
    // 自定义 schoolId 可能不是文档 _id，继续用字段查询确认。
  }
  try {
    const byId = await db.collection('schools')
      .where({ id: schoolId, status: 'active' })
      .limit(1)
      .get()
    if (byId.data && byId.data.length) return true
  } catch (error) {
    // 兼容尚未建立 id 字段索引的配置，继续尝试 schoolId 精确查询。
  }
  try {
    const bySchoolId = await db.collection('schools')
      .where({ schoolId, status: 'active' })
      .limit(1)
      .get()
    if (bySchoolId.data && bySchoolId.data.length) return true
  } catch (error) {
    // 配置读取失败时拒绝切换，避免把未知学校当作合法学校。
  }
  return false
}

const USER_ACTIONS = new Set([
  'ensureUser',
  'getCurrentUser',
  'getMainSchool',
  'setMainSchool',
  'updateProfile',
  'setOnline',
  'setLoginTime',
  'setMessageBadge',
  'appendLookHistory',
  'recordSearch',
  'removeCommentHistory',
  'removeMessage',
  'clearMessages'
])

async function getUser(openid) {
  const result = await db.collection('users').where({ _openid: openid }).limit(1).get()
  return result.data[0]
}

async function createUser(openid) {
  const now = Date.now()
  const documentId = newUserDocumentId(openid)
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const userId = newUserId()
    const collision = await db.collection('users').where({ userId }).limit(1).get()
    if (collision.data && collision.data.length) continue
    const data = {
      _id: documentId,
      _openid: openid,
      userId,
      createdAt: now,
      updatedAt: now,
      schoolId: DEFAULT_SCHOOL_ID,
      logintime: now, ban: false, msgnb: [0, 0], allow: true, online: true,
      wenzhang: [], message: [], dzmessage: [], pinglunguode: [], weiguinb: 0,
      phone: '', registrationCompleted: false,
      userinfo: {
        userphoto: '/images/message/touxiang1.png', username: '校园用户', gender: '',
        anonymous: '', zhuanye: '', isVIP: false, login: true, LCU: false
      }
    }
    try {
      await db.collection('users').add({ data })
      return data
    } catch (error) {
      const sameOpenid = await getUser(openid)
      if (sameOpenid) return sameOpenid
      const occupied = await db.collection('users').where({ userId }).limit(1).get()
      if (occupied.data && occupied.data.length) continue
      throw error
    }
  }
  throw new Error('USER_ID_GENERATION_FAILED')
}

function validId(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 128
}

async function handleUserAction(event, openid) {
  if (!USER_ACTIONS.has(event.action)) return null
  if (!openid) return { success: false, errCode: 'UNAUTHENTICATED' }
  let user = await getUser(openid)
  if (event.action === 'ensureUser' || event.action === 'getCurrentUser') {
    if (!user) {
      user = await createUser(openid)
    }
    if (!user.userId) {
      const userId = await reserveUserId(db, user._id)
      user = Object.assign({}, user, { userId })
    }
    if (!user.userinfo || user.userinfo.login !== true) {
      const userinfo = Object.assign({
        userphoto: '/images/message/touxiang1.png', username: '校园用户'
      }, user.userinfo, { login: true })
      await db.collection('users').doc(user._id).update({ data: { userinfo, online: true } })
      user = Object.assign({}, user, { userinfo, online: true })
    }
    return { success: true, action: event.action, user }
  }
  if (!user) return { success: false, errCode: 'USER_NOT_FOUND' }

  if (event.action === 'getMainSchool') {
    // 旧用户缺少 schoolId 时只在返回层兼容，不做批量或隐式迁移。
    const schoolId = getActorSchoolId(user)
    return { success: true, action: event.action, schoolId, mainSchoolId: schoolId }
  }

  if (event.action === 'setMainSchool') {
    const schoolId = normalizeSchoolId(event.schoolId)
    if (!schoolId) return { success: false, errCode: 'INVALID_ARGUMENT' }
    if (!(await isActiveSchool(schoolId))) return { success: false, errCode: 'INVALID_SCHOOL' }
    await db.collection('users').doc(user._id).update({ data: { schoolId } })
    return { success: true, action: event.action, schoolId, mainSchoolId: schoolId }
  }

  if (event.action === 'updateProfile') {
    const profile = event.profile || {}
    const data = {}
    let registrationSchoolId = ''
    if (typeof profile.username === 'string') data['userinfo.username'] = profile.username.slice(0, 30)
    if (typeof profile.zhuanye === 'string') data['userinfo.zhuanye'] = profile.zhuanye.slice(0, 60)
    if (typeof profile.gender === 'string') data['userinfo.gender'] = profile.gender.slice(0, 10)
    if (typeof profile.userphoto === 'string') data['userinfo.userphoto'] = profile.userphoto.slice(0, 500)
    if (event.registrationCompleted === true) {
      registrationSchoolId = normalizeSchoolId(event.schoolId)
      if (!registrationSchoolId) return { success: false, errCode: 'INVALID_ARGUMENT' }
      if (!(await isActiveSchool(registrationSchoolId))) return { success: false, errCode: 'INVALID_SCHOOL' }
      data.schoolId = registrationSchoolId
      data.registrationCompleted = true
    }
    if (!Object.keys(data).length) return { success: false, errCode: 'INVALID_ARGUMENT' }
    await db.collection('users').doc(user._id).update({ data })
    if (registrationSchoolId) {
      return {
        success: true,
        action: event.action,
        schoolId: registrationSchoolId,
        mainSchoolId: registrationSchoolId
      }
    }
  } else if (event.action === 'setOnline') {
    if (typeof event.online !== 'boolean') return { success: false, errCode: 'INVALID_ARGUMENT' }
    await db.collection('users').doc(user._id).update({ data: { online: event.online } })
  } else if (event.action === 'setLoginTime') {
    await db.collection('users').doc(user._id).update({ data: { logintime: Date.now() } })
  } else if (event.action === 'setMessageBadge') {
    if (!Array.isArray(event.msgnb) || event.msgnb.length !== 2 || event.msgnb.some(value => !Number.isFinite(Number(value)) || Number(value) < 0)) {
      return { success: false, errCode: 'INVALID_ARGUMENT' }
    }
    await db.collection('users').doc(user._id).update({ data: { msgnb: event.msgnb.map(value => Number(value)) } })
  } else if (event.action === 'appendLookHistory') {
    const entry = event.entry || {}
    if (!validId(entry.id)) return { success: false, errCode: 'INVALID_ARGUMENT' }
    await db.collection('users').doc(user._id).update({
      data: {
        lookhistory: _.push({ each: [{
          id: entry.id,
          timestamp: String(entry.timestamp || ''),
          nr: String(entry.nr || '').slice(0, 500)
        }], slice: -10 })
      }
    })
  } else if (event.action === 'recordSearch') {
    const keyword = typeof event.keyword === 'string' ? event.keyword.trim().slice(0, 100) : ''
    if (!keyword) return { success: false, errCode: 'INVALID_ARGUMENT' }
    await db.runTransaction(async (transaction) => {
      await transaction.collection('searchLogs').add({
        data: {
          schoolId: getActorSchoolId(user),
          searchText: keyword,
          userInfo: {
            _id: user._id,
            username: user.userinfo && user.userinfo.username || '校园用户'
          },
          timestamp: Date.now()
        }
      })
      await transaction.collection('users').doc(user._id).update({
        data: { search: _.push({ each: [keyword], slice: -10 }) }
      })
    })
  } else if (event.action === 'removeCommentHistory') {
    if (!validId(event.postId)) return { success: false, errCode: 'INVALID_ARGUMENT' }
    await db.collection('users').doc(user._id).update({
      data: { pinglunguode: _.pull({ id: _.eq(event.postId) }) }
    })
  } else if (event.action === 'removeMessage' || event.action === 'clearMessages') {
    const field = event.messageType === 'dzmessage' ? 'dzmessage' : 'message'
    const schoolId = normalizeSchoolId(event.schoolId) || getActorSchoolId(user)
    if (event.action === 'removeMessage' && !validId(event.id)) return { success: false, errCode: 'INVALID_ARGUMENT' }
    const matcher = event.action === 'clearMessages'
      ? { schoolId: _.eq(schoolId) }
      : { id: _.eq(event.id), schoolId: _.eq(schoolId) }
    await db.collection('users').doc(user._id).update({ data: { [field]: _.pull(matcher) } })
    // 存量默认院校消息可能没有 schoolId；单独 pull 保持每次 update 的原子性，避免覆盖并发新增。
    if (schoolId === DEFAULT_SCHOOL_ID) {
      const legacyMatcher = event.action === 'clearMessages'
        ? { schoolId: _.exists(false) }
        : { id: _.eq(event.id), schoolId: _.exists(false) }
      await db.collection('users').doc(user._id).update({ data: { [field]: _.pull(legacyMatcher) } })
    }
  }

  return { success: true, action: event.action }
}

/**
 * 这个示例将经自动鉴权过的小程序用户 openid 返回给小程序端
 * 
 * event 参数包含小程序端调用传入的 data
 * 
 */
exports.main = async (event, context) => {
  //console.log(event)
  //console.log(context)

  // 可执行其他自定义逻辑
  // console.log 的内容可以在云开发云函数调用日志查看

  // 获取 WX Context (微信调用上下文)，包括 OPENID、APPID、及 UNIONID（需满足 UNIONID 获取条件）等信息
  const wxContext = cloud.getWXContext()

  const actionResult = await handleUserAction(event || {}, wxContext.OPENID)
  if (actionResult) return actionResult

  return {
    event,
    openid: wxContext.OPENID,
    //appid: wxContext.APPID,
    //unionid: wxContext.UNIONID,
    //env: wxContext.ENV,
  }
}
