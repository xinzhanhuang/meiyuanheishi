// 云函数模板
// 部署：在 cloud-functions/login 文件夹右击选择 “上传并部署”

const cloud = require('wx-server-sdk')
const { newUserId, newUserDocumentId, reserveUserId } = require('./identity')
const { ensureSignal, bumpForUser } = require('./notification-signal')

// 初始化 cloud
cloud.init({
  // API 调用都保持和云函数当前所在环境一致
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const _ = db.command
const DEFAULT_SCHOOL_ID = 'tjarts'

function getActorSchoolId(user) {
  return user && (user.homeSchoolId || user.schoolId) || ''
}

function normalizeSchoolId(value) {
  if (typeof value !== 'string') return ''
  const schoolId = value.trim()
  return schoolId && schoolId.length <= 64 ? schoolId : ''
}

async function isActiveSchool(schoolId) {
  try {
    const direct = await db.collection('schools').doc(schoolId).get()
    if (direct.data && ['active', 'preparing'].includes(direct.data.status) && (direct.data.id || direct.data.schoolId || direct.data._id) === schoolId) return true
  } catch (error) {
    // 自定义 schoolId 可能不是文档 _id，继续用字段查询确认。
  }
  try {
    const byId = await db.collection('schools')
      .where({ id: schoolId, status: _.in(['active', 'preparing']) })
      .limit(1)
      .get()
    if (byId.data && byId.data.length) return true
  } catch (error) {
    // 兼容尚未建立 id 字段索引的配置，继续尝试 schoolId 精确查询。
  }
  try {
    const bySchoolId = await db.collection('schools')
      .where({ schoolId, status: _.in(['active', 'preparing']) })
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
  'getUserUpdates',
  'getSelfContact',
  'getClientConfig',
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

function publicUserView(user) {
  const info = user.userinfo || {}
  const userinfo = {}
  for (const key of ['userphoto', 'username', 'gender', 'anonymous', 'zhuanye', 'isVIP', 'login', 'LCU']) {
    if (Object.prototype.hasOwnProperty.call(info, key)) userinfo[key] = info[key]
  }
  const view = { userinfo }
  for (const key of ['_id', 'userId', 'homeSchoolId', 'schoolId', 'registrationCompleted', 'createdAt', 'updatedAt', 'ban', 'allow', 'online', 'logintime', 'msgnb', 'wenzhang', 'message', 'dzmessage', 'pinglunguode', 'lookhistory', 'search', 'weiguinb']) {
    if (Object.prototype.hasOwnProperty.call(user, key)) view[key] = user[key]
  }
  return view
}

function userUpdatesView(user) {
  const full = publicUserView(user)
  const view = {}
  for (const key of ['_id', 'userId', 'homeSchoolId', 'schoolId', 'registrationCompleted', 'ban', 'allow', 'online', 'msgnb', 'message', 'dzmessage', 'userinfo']) {
    if (Object.prototype.hasOwnProperty.call(full, key)) view[key] = full[key]
  }
  return view
}

function configView(config, actorId) {
  const system = config && config.system || {}
  const view = { system: {} }
  for (const key of ['about', 'tpcheck', 'ADcheck', 'lunbotu', 'lunbotutool']) {
    if (Object.prototype.hasOwnProperty.call(system, key)) view.system[key] = system[key]
  }
  view.system.glids = Array.isArray(system.glids) && system.glids.includes(actorId) ? [actorId] : []
  view.glid = view.system.glids.length && config.glid || '9999'
  view.glids_openid = []
  return view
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
      homeSchoolId: '',
      schoolId: '',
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
  if (['ensureUser', 'getCurrentUser', 'getUserUpdates'].includes(event.action)) {
    if (!user) {
      user = await createUser(openid)
    }
    if (!user.userId) {
      const userId = await reserveUserId(db, user._id)
      user = Object.assign({}, user, { userId })
    }
    // 集合或权限尚未配置时记录错误；登录与已有消息读取仍可继续。
    if (event.action !== 'getUserUpdates') await ensureSignal(db, user)
    if (!user.userinfo || user.userinfo.login !== true) {
      const userinfo = Object.assign({
        userphoto: '/images/message/touxiang1.png', username: '校园用户'
      }, user.userinfo, { login: true })
      await db.collection('users').doc(user._id).update({ data: { userinfo, online: true } })
      user = Object.assign({}, user, { userinfo, online: true })
    }
    return { success: true, action: event.action, user: event.action === 'getUserUpdates' ? userUpdatesView(user) : publicUserView(user) }
  }
  if (['getClientConfig', 'getSelfContact'].includes(event.action) && !user) user = await createUser(openid)
  if (!user) return { success: false, errCode: 'USER_NOT_FOUND' }

  if (event.action === 'getSelfContact') {
    return { success: true, action: event.action, phone: user.phone || '' }
  }
  if (event.action === 'getClientConfig') {
    const results = await Promise.all([
      db.collection('system').doc('system01').get(),
      db.collection('system').doc('001').get().catch(() => ({ data: {} }))
    ])
    const config = configView(results[0].data || {}, user._id)
    config.glid = config.system.glids.length && results[1].data && results[1].data.glid || config.glid
    return { success: true, action: event.action, config }
  }

  if (event.action === 'getMainSchool') {
    const schoolId = getActorSchoolId(user)
    return { success: true, action: event.action, schoolId, mainSchoolId: schoolId }
  }

  if (event.action === 'setMainSchool') {
    const schoolId = normalizeSchoolId(event.schoolId)
    if (!schoolId) return { success: false, errCode: 'INVALID_ARGUMENT' }
    if (!(await isActiveSchool(schoolId))) return { success: false, errCode: 'INVALID_SCHOOL' }
    if (getActorSchoolId(user)) return { success: false, errCode: 'SCHOOL_CHANGE_REQUIRES_REVIEW' }
    await db.collection('users').doc(user._id).update({ data: { homeSchoolId: schoolId, schoolId } })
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
      if (getActorSchoolId(user) && getActorSchoolId(user) !== registrationSchoolId) return { success: false, errCode: 'SCHOOL_CHANGE_REQUIRES_REVIEW' }
      data.homeSchoolId = registrationSchoolId
      data.schoolId = registrationSchoolId
      data.registrationCompleted = true

      // P1-2: 首次注册归因给合法主持人，以 ref_${user.userId} 保证幂等防重
      if (user.registrationCompleted !== true && event.inviterUserId && typeof event.inviterUserId === 'string') {
        const inviterId = event.inviterUserId.trim()
        if (inviterId && inviterId !== user.userId) {
          try {
            const roleRecord = await db.collection('admin_roles').where({
              userId: inviterId,
              schoolId: registrationSchoolId,
              active: true,
              schemaVersion: 2
            }).limit(1).get()
            if (roleRecord.data && roleRecord.data.length > 0) {
              const referralId = `ref_${user.userId}`
              await db.collection('host_referral_events').doc(referralId).set({
                data: {
                  inviteeUserId: user.userId,
                  inviterUserId: inviterId,
                  schoolId: registrationSchoolId,
                  sourcePostId: typeof event.sourcePostId === 'string' ? event.sourcePostId.slice(0, 128) : '',
                  createdAt: Date.now()
                }
              })
            }
          } catch (refErr) {
            console.warn('拉新归因事件写入失败（降级容错）:', refErr && refErr.message || refErr)
          }
        }
      }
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
    if (event.action === 'removeMessage' && !validId(event.id)) return { success: false, errCode: 'INVALID_ARGUMENT' }
    const matcher = event.action === 'clearMessages'
      ? { schoolId: _.exists(true) }
      : { id: _.eq(event.id) }
    await db.collection('users').doc(user._id).update({ data: { [field]: _.pull(matcher) } })
    await bumpForUser(db, user)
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

exports._private = { publicUserView, userUpdatesView, configView }
