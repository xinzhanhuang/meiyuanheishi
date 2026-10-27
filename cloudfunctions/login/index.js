// 云函数模板
// 部署：在 cloud-functions/login 文件夹右击选择 “上传并部署”

const cloud = require('wx-server-sdk')
const { newUserId, newUserDocumentId, reserveUserId } = require('./identity')
const { ensureSignal, bumpForUser } = require('./notification-signal')
const { pendingReferral, settlePendingReferral } = require('./referral')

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

const READABLE_SCHOOL_STATUSES = ['active', 'preparing', 'paused']

async function isSchoolReadable(schoolId) {
  if (!schoolId) return true
  try {
    const direct = await db.collection('schools').doc(schoolId).get()
    const school = direct.data || {}
    if ((school.id || school.schoolId || school._id) === schoolId && READABLE_SCHOOL_STATUSES.includes(school.status)) return true
  } catch (error) {}
  try {
    const byId = await db.collection('schools')
      .where({ id: schoolId, status: _.in(READABLE_SCHOOL_STATUSES) })
      .limit(1)
      .get()
    if (byId.data && byId.data.length) return true
  } catch (error) {}
  try {
    const bySchoolId = await db.collection('schools')
      .where({ schoolId, status: _.in(READABLE_SCHOOL_STATUSES) })
      .limit(1)
      .get()
    if (bySchoolId.data && bySchoolId.data.length) return true
  } catch (error) {}
  return false
}

function isPostExplicitlyRestored(post) {
  const restoredAt = post && Number(post.restoredAt)
  if (!restoredAt) return false
  if (post.status !== 'active' || post.moderationStatus !== 'active') return false
  const moderatedAt = Number(post.moderatedAt)
  return !moderatedAt || restoredAt >= moderatedAt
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
  'clearMessages',
  'createMaskIdentity',
  'updateMaskIdentity',
  'deleteMaskIdentity',
  'getMyIdentities',
  'markMessageRead',
  'getPublicProfile',
  'getUserPublicPosts',
  'getMyFavorites',
  'getMyFavoritesCount',
  'recordProfileVisit'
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
  for (const key of ['_id', 'userId', 'homeSchoolId', 'schoolId', 'registrationCompleted', 'createdAt', 'updatedAt', 'ban', 'allow', 'online', 'logintime', 'msgnb', 'wenzhang', 'message', 'dzmessage', 'pinglunguode', 'lookhistory', 'search', 'weiguinb', 'masks', 'showPersonalInfo', 'showIdOnProfile']) {
    if (Object.prototype.hasOwnProperty.call(user, key)) view[key] = user[key]
  }
  if (!view.masks) view.masks = []
  if (view.showPersonalInfo === undefined) view.showPersonalInfo = true
  if (view.showIdOnProfile === undefined) view.showIdOnProfile = true
  return view
}

function userUpdatesView(user) {
  const full = publicUserView(user)
  const view = {}
  for (const key of ['_id', 'userId', 'homeSchoolId', 'schoolId', 'registrationCompleted', 'ban', 'allow', 'online', 'msgnb', 'message', 'dzmessage', 'userinfo', 'masks']) {
    if (Object.prototype.hasOwnProperty.call(full, key)) view[key] = full[key]
  }
  return view
}

function configView(config) {
  const system = config && config.system || {}
  const view = { system: {} }
  for (const key of ['about', 'tpcheck', 'ADcheck', 'lunbotu', 'lunbotutool']) {
    if (Object.prototype.hasOwnProperty.call(system, key)) view.system[key] = system[key]
  }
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
      masks: [],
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
    if (user.pendingReferral && user.registrationCompleted === true) {
      try { await settlePendingReferral(db, user) }
      catch (error) { console.warn('待处理分享归因稍后重试', error && error.code || 'UNKNOWN') }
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
  if (['getClientConfig', 'getSelfContact', 'getPublicProfile', 'getUserPublicPosts', 'getMyFavorites', 'getMyFavoritesCount', 'recordProfileVisit'].includes(event.action) && !user) user = await createUser(openid)
  if (!user) return { success: false, errCode: 'USER_NOT_FOUND' }

  if (event.action === 'getSelfContact') {
    return { success: true, action: event.action, phone: user.phone || '' }
  }
  if (event.action === 'getClientConfig') {
    const result = await db.collection('system').doc('system01').get()
    const config = configView(result.data || {})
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
    if (Array.isArray(profile.zhuanye)) {
      data['userinfo.zhuanye'] = profile.zhuanye
      data.zhuanye = profile.zhuanye
    } else if (typeof profile.zhuanye === 'string') {
      data['userinfo.zhuanye'] = profile.zhuanye.slice(0, 60)
      data.zhuanye = profile.zhuanye.slice(0, 60)
    }
    if (typeof profile.gender === 'string') data['userinfo.gender'] = profile.gender.slice(0, 10)
    if (typeof profile.userphoto === 'string') data['userinfo.userphoto'] = profile.userphoto.slice(0, 500)
    if (typeof profile.showPersonalInfo === 'boolean') data.showPersonalInfo = profile.showPersonalInfo
    if (typeof profile.showIdOnProfile === 'boolean') data.showIdOnProfile = profile.showIdOnProfile

    const targetSchoolId = normalizeSchoolId(event.schoolId || profile.schoolId)
    if (targetSchoolId && (await isActiveSchool(targetSchoolId))) {
      const currentActorSchool = getActorSchoolId(user)
      if (!currentActorSchool) {
        data.homeSchoolId = targetSchoolId
        data.schoolId = targetSchoolId
        registrationSchoolId = targetSchoolId
      } else if (currentActorSchool === targetSchoolId) {
        data.homeSchoolId = targetSchoolId
        data.schoolId = targetSchoolId
      } else if (event.registrationCompleted === true) {
        return { success: false, errCode: 'SCHOOL_CHANGE_REQUIRES_REVIEW' }
      }
    }

    if (event.registrationCompleted === true || data.homeSchoolId || getActorSchoolId(user)) {
      data.registrationCompleted = true
      if (user.registrationCompleted !== true) {
        const pending = pendingReferral(event, user)
        if (pending) data.pendingReferral = pending
      }
    }

    if (!Object.keys(data).length) return { success: false, errCode: 'INVALID_ARGUMENT' }
    await db.collection('users').doc(user._id).update({ data })
    if (registrationSchoolId) {
      if (data.pendingReferral) {
        try { await settlePendingReferral(db, { ...user, ...data }) }
        catch (error) { console.warn('分享归因已暂存，稍后重试', error && error.code || 'UNKNOWN') }
      }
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
    return { success: true, action: event.action }
  } else if (event.action === 'markMessageRead') {
    if (typeof db.runTransaction !== 'function') {
      return { success: false, errCode: 'TRANSACTION_NOT_SUPPORTED', errMsg: '数据库事务不可用，拒绝执行非事务覆盖操作' }
    }

    const targetId = typeof event.id === 'string' ? event.id.trim() : ''
    const targetTab = typeof event.tab === 'string' ? event.tab.trim() : ''
    const isSystemType = (t) => ['jubao', 'jubaoplus', 'post_moderation', 'appeal_result', 'user_restriction', 'announcement', 'host_grant', 'host_assessment', 'reject'].includes(t)
    const isOrderType = (t, isorder) => ['takeorder', 'order_reopened', 'order_completed', 'order_canceled'].includes(t) || Boolean(isorder)

    // 锁定本次标读请求的作用域 ID 集合，确保事务开始后新到达的通知绝不被意外误标已读
    const eligibleIdSet = new Set()
    if (targetId) {
      eligibleIdSet.add(targetId)
    } else {
      const isEligible = (item) => {
        if (targetTab === 'like_fav' && !['dianzan', 'pldianzan', 'shoucang'].includes(item.type)) return false
        if (targetTab === 'comment_reply' && (isSystemType(item.type) || isOrderType(item.type, item.isorder) || ['dianzan', 'pldianzan', 'shoucang'].includes(item.type))) return false
        if (targetTab === 'interactive' && (isSystemType(item.type) || isOrderType(item.type, item.isorder))) return false
        if (targetTab === 'order' && !isOrderType(item.type, item.isorder)) return false
        if (targetTab === 'system' && !isSystemType(item.type)) return false
        return true
      }
      const initialMsg = Array.isArray(user.message) ? user.message : []
      const initialDz = Array.isArray(user.dzmessage) ? user.dzmessage : []
      initialMsg.forEach(m => { if (isEligible(m)) eligibleIdSet.add(m.id) })
      if (targetTab !== 'order' && targetTab !== 'system' && targetTab !== 'comment_reply') {
        initialDz.forEach(m => { if (isEligible(m)) eligibleIdSet.add(m.id) })
      }
    }

    if (eligibleIdSet.size === 0) {
      return { success: true, action: 'markMessageRead', updated: false }
    }

    let updated = false
    await db.runTransaction(async (transaction) => {
      const userRes = await transaction.collection('users').doc(user._id).get()
      const userData = userRes.data || {}
      const currentMsg = Array.isArray(userData.message) ? userData.message : []
      const currentDz = Array.isArray(userData.dzmessage) ? userData.dzmessage : []

      let localUpdated = false
      const markItem = (item) => {
        if (!item || !item.id) return item
        if (eligibleIdSet.has(item.id) && !item.read) {
          localUpdated = true
          return Object.assign({}, item, { read: true })
        }
        return item
      }

      const newMsg = currentMsg.map(markItem)
      const newDz = currentDz.map(markItem)

      if (localUpdated) {
        await transaction.collection('users').doc(user._id).update({
          data: { message: newMsg, dzmessage: newDz }
        })
        updated = true
      }
    })

    if (updated) {
      await bumpForUser(db, user)
    }
    return { success: true, action: 'markMessageRead', updated }
  } else if (event.action === 'getMyIdentities') {
    const currentMasks = Array.isArray(user.masks) ? user.masks : []
    const primary = {
      identityId: user.userId,
      nickname: user.userinfo && user.userinfo.username || '校园用户',
      avatar: user.userinfo && user.userinfo.userphoto || '/images/message/touxiang1.png',
      isPrimary: true,
      createdAt: user.createdAt || Date.now()
    }
    return {
      success: true,
      action: event.action,
      primary,
      masks: currentMasks,
      identities: [primary, ...currentMasks.map(m => Object.assign({}, m, { isPrimary: false }))]
    }
  } else if (event.action === 'createMaskIdentity') {
    if (user.ban === true) return { success: false, errCode: 'ACCOUNT_BANNED', errMsg: '账号已封禁' }
    const currentMasks = Array.isArray(user.masks) ? user.masks : []
    if (currentMasks.length >= 2) {
      return { success: false, errCode: 'MASK_LIMIT_REACHED', errMsg: '最多只能创建2个马甲' }
    }
    const nickname = typeof event.nickname === 'string' ? event.nickname.trim().slice(0, 20) : ''
    if (!nickname) {
      return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: '请填写马甲昵称' }
    }
    const avatar = typeof event.avatar === 'string' && event.avatar.trim()
      ? event.avatar.trim().slice(0, 2048)
      : '/images/message/touxiang1.png'
    const now = Date.now()
    const identityId = 'mask_' + now.toString(36) + Math.random().toString(36).slice(2, 6)
    const newMask = {
      identityId,
      nickname,
      avatar,
      createdAt: now,
      updatedAt: now
    }
    const updatedMasks = currentMasks.concat(newMask)
    await db.collection('users').doc(user._id).update({
      data: { masks: updatedMasks }
    })
    return {
      success: true,
      action: event.action,
      mask: newMask,
      masks: updatedMasks
    }
  } else if (event.action === 'updateMaskIdentity') {
    const identityId = typeof event.identityId === 'string' ? event.identityId.trim() : ''
    if (!identityId) return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: '缺少 identityId' }
    const currentMasks = Array.isArray(user.masks) ? user.masks : []
    const index = currentMasks.findIndex(m => m.identityId === identityId)
    if (index === -1) return { success: false, errCode: 'MASK_NOT_FOUND', errMsg: '马甲不存在' }
    const nickname = typeof event.nickname === 'string' && event.nickname.trim()
      ? event.nickname.trim().slice(0, 20)
      : currentMasks[index].nickname
    const avatar = typeof event.avatar === 'string' && event.avatar.trim()
      ? event.avatar.trim().slice(0, 2048)
      : currentMasks[index].avatar
    const updatedMask = Object.assign({}, currentMasks[index], {
      nickname,
      avatar,
      updatedAt: Date.now()
    })
    const updatedMasks = currentMasks.slice()
    updatedMasks[index] = updatedMask
    await db.collection('users').doc(user._id).update({
      data: { masks: updatedMasks }
    })
    return {
      success: true,
      action: event.action,
      mask: updatedMask,
      masks: updatedMasks
    }
  } else if (event.action === 'deleteMaskIdentity') {
    const identityId = typeof event.identityId === 'string' ? event.identityId.trim() : ''
    if (!identityId) return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: '缺少 identityId' }
    const currentMasks = Array.isArray(user.masks) ? user.masks : []
    const updatedMasks = currentMasks.filter(m => m.identityId !== identityId)
    await db.collection('users').doc(user._id).update({
      data: { masks: updatedMasks }
    })
    return {
      success: true,
      action: event.action,
      masks: updatedMasks
    }
  } else if (event.action === 'getPublicProfile') {
    const targetUserId = typeof event.targetUserId === 'string' ? event.targetUserId.trim() : ''
    if (!targetUserId) {
      return { success: false, errCode: 'INVALID_ARGUMENT' }
    }
    const result = await db.collection('users').where(_.or([
      { userId: targetUserId },
      { _id: targetUserId },
      { _openid: targetUserId }
    ])).limit(1).get()

    const raw = result.data && result.data[0]
    if (!raw) {
      return { success: false, errCode: 'USER_NOT_FOUND', profile: null }
    }
    const rawInfo = raw.userinfo || {}
    const isSelf = !!(user && (user.userId === raw.userId || user._id === raw._id))
    const showPersonalInfo = raw.showPersonalInfo !== false
    const showIdOnProfile = raw.showIdOnProfile !== false
    const effectiveUserId = raw.userId || raw._id
    const recentVisitors = Array.isArray(raw.recentVisitors) ? raw.recentVisitors.slice(0, 20) : []

    const profile = {
      userId: effectiveUserId,
      displayId: !showIdOnProfile ? '' : effectiveUserId,
      showPersonalInfo,
      showIdOnProfile,
      isSelf,
      username: raw.username || rawInfo.username || '校园同学',
      userphoto: raw.userphoto || rawInfo.userphoto || '/images/user/default-avatar.png',
      gender: raw.gender || rawInfo.gender || '保密',
      zhuanye: !showPersonalInfo ? [] : (Array.isArray(raw.zhuanye) ? raw.zhuanye : (Array.isArray(rawInfo.zhuanye) ? rawInfo.zhuanye : [])),
      schoolId: !showPersonalInfo ? '' : (raw.schoolId || raw.homeSchoolId || ''),
      homeSchoolId: raw.homeSchoolId || '',
      role: raw.role || 'user',
      recentVisitors: recentVisitors,
      visitorCount: typeof raw.visitorCount === 'number' ? raw.visitorCount : recentVisitors.length
    }
    return { success: true, action: event.action, profile }
  } else if (event.action === 'getUserPublicPosts') {
    const targetUserId = typeof event.targetUserId === 'string' ? event.targetUserId.trim() : ''
    const maskId = typeof event.maskId === 'string' ? event.maskId.trim() : ''
    const skip = Math.max(0, parseInt(event.skip, 10) || 0)
    const limit = Math.min(20, Math.max(1, parseInt(event.limit, 10) || 20))

    if (!targetUserId && !maskId) {
      return { success: false, errCode: 'INVALID_ARGUMENT', list: [] }
    }

    function sanitizePublicPostItem(item, isMask, maskIdentifier) {
      if (!item) return item
      const cloned = Object.assign({}, item)
      const detail = Object.assign({}, cloned.ss_xx || {})

      // 彻底剥离 OpenID 与 AI 审核内部状态
      delete cloned._openid
      delete cloned.openid
      delete detail._openid
      delete detail.openid
      delete cloned.aiReview

      // 彻底剥离点赞人、马住人、举报人等内部账号 ID 列表与敏感联系方式
      delete detail.dianzanid
      delete detail.Mazhu
      delete detail.jubao
      delete detail.wechat
      delete detail.phone
      delete detail.lianxi
      // 彻底剥离旧版内嵌评论，避免个人主页公开响应携带旧评论
      delete detail.huifunr
      detail.huifunr = []

      if (detail.orderdetail && typeof detail.orderdetail === 'object') {
        const od = detail.orderdetail
        detail.orderdetail = {
          openlocationtitle: od.openlocationtitle || '',
          ordertitle: od.ordertitle || '',
          jg: od.jg || '',
          takeorder: !!od.takeorder
        }
      }

      if (isMask) {
        // 马甲主页：统一覆写所有可能泄露真实主账号的业务身份字段
        cloned.authorId = maskIdentifier
        cloned.userId = maskIdentifier
        cloned.identityId = maskIdentifier
        cloned.maskId = maskIdentifier
        detail.lzid = maskIdentifier
        detail.identityId = maskIdentifier
        detail.maskId = maskIdentifier
        if (detail.authorId) detail.authorId = maskIdentifier
        if (detail.userId) detail.userId = maskIdentifier
      }

      cloned.ss_xx = detail
      return cloned
    }

    try {
      if (maskId) {
        if (maskId === 'mask') {
          // 缺少有效 maskId 的历史记录无法可靠确定归属，严禁猜测归入
          return { success: true, action: event.action, list: [] }
        }

        const maskQuery = _.and([
          {
            status: _.nin(['deleted', 'hidden']),
            moderationStatus: _.nin(['hidden', 'deleted'])
          },
          _.or([
            { isMask: true },
            { 'ss_xx.isMask': true }
          ]),
          _.or([
            { maskId: maskId },
            { identityId: maskId },
            { 'ss_xx.maskId': maskId },
            { 'ss_xx.identityId': maskId }
          ])
        ])

        let res
        try {
          res = await db.collection('ss').where(maskQuery)
            .orderBy('time', 'desc')
            .skip(skip)
            .limit(limit)
            .get()
        } catch (_) {
          const fallback = await db.collection('ss').where(maskQuery).limit(limit * 2).get()
          const sorted = (fallback.data || []).sort((a, b) => (b.time || 0) - (a.time || 0))
          res = { data: sorted.slice(skip, skip + limit) }
        }
        const sanitizedList = (res.data || []).map(item => sanitizePublicPostItem(item, true, maskId))
        return { success: true, action: event.action, list: sanitizedList }
      }

      // 普通用户公开帖子：先定位该用户的所有可能标识（userId, _id, _openid）以及 wenzhang 历史记录
      const userRes = await db.collection('users').where(_.or([
        { userId: targetUserId },
        { _id: targetUserId },
        { _openid: targetUserId }
      ])).limit(1).get()

      const u = (userRes.data && userRes.data[0]) || null
      const authorIds = [targetUserId]
      let userOpenid = ''
      let postIds = []

      if (u) {
        if (u.userId) authorIds.push(u.userId)
        if (u._id) authorIds.push(u._id)
        if (u._openid) userOpenid = u._openid
        if (Array.isArray(u.wenzhang)) {
          postIds = u.wenzhang.map(item => item && (item.id || item.postId)).filter(Boolean)
        }
      }

      const uniqueAuthorIds = Array.from(new Set(authorIds.filter(Boolean)))
      const authorMatchConditions = [
        { authorId: _.in(uniqueAuthorIds) },
        { userId: _.in(uniqueAuthorIds) },
        { 'ss_xx.lzid': _.in(uniqueAuthorIds) }
      ]
      if (userOpenid) {
        authorMatchConditions.push({ _openid: userOpenid })
        authorMatchConditions.push({ 'ss_xx.lzid': userOpenid })
      }
      if (postIds.length > 0) {
        authorMatchConditions.push({ _id: _.in(postIds.slice(-50)) })
      }

      const finalQuery = _.and([
        {
          status: _.nin(['deleted', 'hidden']),
          moderationStatus: _.nin(['hidden', 'deleted']),
          isMask: _.neq(true),
          'ss_xx.isMask': _.neq(true),
          'ss_xx.niming1': _.neq(true),
          isAnonymous: _.neq(true)
        },
        _.or(authorMatchConditions)
      ])

      let res
      try {
        res = await db.collection('ss').where(finalQuery)
          .orderBy('time', 'desc')
          .skip(skip)
          .limit(limit)
          .get()
      } catch (_) {
        const fallback = await db.collection('ss').where(finalQuery).limit(limit * 2).get()
        const sorted = (fallback.data || []).sort((a, b) => (b.time || 0) - (a.time || 0))
        res = { data: sorted.slice(skip, skip + limit) }
      }

      const sanitizedList = (res.data || []).map(item => sanitizePublicPostItem(item, false, ''))
      return { success: true, action: event.action, list: sanitizedList }
    } catch (err) {
      console.error('getUserPublicPosts error:', err)
      return { success: false, errCode: 'QUERY_FAILED', list: [] }
    }
  } else if (event.action === 'getMyFavoritesCount') {
    const userId = user.userId || user._id
    if (!userId) return { success: true, count: 0 }
    try {
      const res = await db.collection('user_favorites').where({ userId }).count()
      return { success: true, count: (res && res.total) || 0 }
    } catch (_) {
      return { success: true, count: 0 }
    }
  } else if (event.action === 'getMyFavorites') {
    const userId = user.userId || user._id
    if (!userId) return { success: true, list: [] }
    const skip = Math.max(0, parseInt(event.skip, 10) || 0)
    const limit = Math.min(50, Math.max(1, parseInt(event.limit, 10) || 20))

    try {
      let favRes
      try {
        favRes = await db.collection('user_favorites')
          .where({ userId })
          .orderBy('createdAt', 'desc')
          .skip(skip)
          .limit(limit)
          .get()
      } catch (_) {
        favRes = await db.collection('user_favorites').where({ userId }).limit(limit).get()
      }

      const favList = (favRes && favRes.data) || []
      if (favList.length === 0) {
        return { success: true, list: [] }
      }

      const postIds = favList.map(f => f.postId).filter(Boolean)
      const postMap = {}
      if (postIds.length > 0) {
        try {
          const ssDocs = await db.collection('ss').where({
            _id: _.in(postIds)
          }).limit(postIds.length).get()
          ;(ssDocs.data || []).forEach(p => {
            postMap[p._id] = p
          })
        } catch (_) {}
      }

      // 预先缓存学校有效性状态，避免重复查询（对齐公开内容读取接口：active/preparing/paused 均为可读状态）
      const schoolStatusCache = {}
      async function isSchoolAccessible(sId) {
        if (!sId) return true
        if (schoolStatusCache[sId] !== undefined) return schoolStatusCache[sId]
        const readable = await isSchoolReadable(sId)
        schoolStatusCache[sId] = readable
        return readable
      }

      const list = []
      for (const fav of favList) {
        const p = postMap[fav.postId]
        let isUnavailable = false
        let unavailableReason = ''

        const postSchoolId = (p && (p.schoolId || (p.ss_xx && p.ss_xx.schoolId))) || fav.schoolId || ''

        if (!p) {
          isUnavailable = true
          unavailableReason = '该内容已被删除'
        } else if (p.status === 'deleted' || p.status === 'hidden' || p.status === 'pending_review' || p.moderationStatus === 'hidden' || p.moderationStatus === 'deleted') {
          isUnavailable = true
          unavailableReason = '该内容已被下架'
        } else if (p.ss_xx && Array.isArray(p.ss_xx.jubao) && Number(p.ss_xx.jubao[1]) >= 10 && !isPostExplicitlyRestored(p)) {
          isUnavailable = true
          unavailableReason = '该内容已被下架'
        } else if (postSchoolId) {
          const accessible = await isSchoolAccessible(postSchoolId)
          if (!accessible) {
            isUnavailable = true
            unavailableReason = '内容所在校区暂未开放'
          }
        }

        if (isUnavailable) {
          list.push({
            _id: fav._id,
            postId: fav.postId,
            postType: fav.postType || 'ss',
            schoolId: postSchoolId,
            title: unavailableReason,
            cover: '',
            authorName: '校园同学',
            createdAt: fav.createdAt,
            isUnavailable: true,
            unavailableReason,
            rawPost: null
          })
          continue
        }

        const detail = (p && p.ss_xx) || {}
        const isAnon = !!(detail.niming1 || p.isAnonymous)
        let safeDetail

        if (isAnon) {
          // 匿名帖服务端白名单投影：严格抹除真实用户名、真实头像、真实专业、性别，绝无 lzid, authorId, userId, openid, phone
          safeDetail = {
            nr: typeof detail.nr === 'string' ? detail.nr : '',
            tp: Array.isArray(detail.tp) ? detail.tp : [],
            tuswiper: !!detail.tuswiper,
            choosetitle: typeof detail.choosetitle === 'string' ? detail.choosetitle : '',
            tags: Array.isArray(detail.tags) ? detail.tags : [],
            firsttime: detail.firsttime || p.time || 0,
            username: '匿名同学',
            userphoto: '/images/message/touxiang1.png',
            tx: '/images/message/touxiang1.png',
            gender: '保密',
            zhuanye: '',
            dianzannb: Number(detail.dianzannb) || 0,
            huifunb: Number(detail.huifunb) || 0,
            look: Number(detail.look) || 0,
            niming1: true
          }
        } else {
          // 公开帖白名单投影：严格剔除 authorId, userId, openid, lzid 等不应公开的身份字段
          safeDetail = {
            nr: typeof detail.nr === 'string' ? detail.nr : '',
            tp: Array.isArray(detail.tp) ? detail.tp : [],
            tuswiper: !!detail.tuswiper,
            choosetitle: typeof detail.choosetitle === 'string' ? detail.choosetitle : '',
            tags: Array.isArray(detail.tags) ? detail.tags : [],
            firsttime: detail.firsttime || p.time || 0,
            username: typeof detail.username === 'string' && detail.username ? detail.username : '校园同学',
            userphoto: typeof detail.userphoto === 'string' && detail.userphoto ? detail.userphoto : (detail.tx || '/images/message/touxiang1.png'),
            tx: typeof detail.tx === 'string' && detail.tx ? detail.tx : (detail.userphoto || '/images/message/touxiang1.png'),
            gender: typeof detail.gender === 'string' ? detail.gender : '',
            zhuanye: Array.isArray(detail.zhuanye) ? detail.zhuanye : (typeof detail.zhuanye === 'string' ? detail.zhuanye : ''),
            dianzannb: Number(detail.dianzannb) || 0,
            huifunb: Number(detail.huifunb) || 0,
            look: Number(detail.look) || 0,
            niming1: false
          }
          if (detail.orderdetail && typeof detail.orderdetail === 'object') {
            safeDetail.orderdetail = {
              ordertitle: typeof detail.orderdetail.ordertitle === 'string' ? detail.orderdetail.ordertitle : '',
              openlocationtitle: typeof detail.orderdetail.openlocationtitle === 'string' ? detail.orderdetail.openlocationtitle : '',
              jg: typeof detail.orderdetail.jg === 'string' ? detail.orderdetail.jg : '',
              takeorder: !!detail.orderdetail.takeorder
            }
          }
        }

        const safeRawPost = {
          _id: p._id,
          schoolId: postSchoolId,
          time: p.time || 0,
          ss_xx: safeDetail
        }

        list.push({
          _id: fav._id,
          postId: fav.postId,
          postType: fav.postType || 'ss',
          schoolId: postSchoolId,
          title: safeDetail.nr || '收藏内容',
          cover: (safeDetail.tp && safeDetail.tp[0]) || '',
          authorName: safeDetail.username,
          createdAt: fav.createdAt,
          isUnavailable: false,
          unavailableReason: '',
          rawPost: safeRawPost
        })
      }

      return { success: true, list }
    } catch (err) {
      console.error('getMyFavorites error:', err)
      return { success: false, errCode: 'QUERY_FAILED', list: [] }
    }
  } else if (event.action === 'recordProfileVisit') {
    const targetUserId = typeof event.targetUserId === 'string' ? event.targetUserId.trim() : ''
    if (!targetUserId) {
      return { success: false, errCode: 'INVALID_ARGUMENT' }
    }

    // 获取当前访客身份
    const visitorUser = user
    if (!visitorUser) {
      return { success: false, errCode: 'AUTH_REQUIRED' }
    }

    const visitorUserId = visitorUser.userId || visitorUser._id
    // 自访排除：自己访问自己的主页，不记录
    if (visitorUserId === targetUserId || visitorUser._openid === targetUserId || visitorUser._id === targetUserId) {
      return { success: true, isSelf: true }
    }

    // 查找目标用户
    const targetRes = await db.collection('users').where(_.or([
      { userId: targetUserId },
      { _id: targetUserId },
      { _openid: targetUserId }
    ])).limit(1).get()

    const targetUser = targetRes.data && targetRes.data[0]
    if (!targetUser) {
      return { success: false, errCode: 'TARGET_NOT_FOUND' }
    }

    // 准备访客基本公开资料
    const visitorInfo = visitorUser.userinfo || {}
    const visitorItem = {
      visitorUserId: visitorUserId,
      visitorName: visitorUser.username || visitorInfo.username || '校园同学',
      visitorAvatar: visitorUser.userphoto || visitorInfo.userphoto || '/images/user/default-avatar.png',
      visitorGender: visitorUser.gender || visitorInfo.gender || '保密',
      visitedAt: Date.now(),
      schoolId: event.schoolId || visitorUser.schoolId || visitorUser.homeSchoolId || ''
    }

    // 更新目标用户的 recentVisitors（按 visitorUserId 去重合并并排在最前面，保留最多 30 条）
    const existingList = Array.isArray(targetUser.recentVisitors) ? targetUser.recentVisitors : []
    const filteredList = existingList.filter(item => item && item.visitorUserId !== visitorUserId)
    const oldItem = existingList.find(item => item && item.visitorUserId === visitorUserId)
    visitorItem.visitCount = (oldItem && typeof oldItem.visitCount === 'number' ? oldItem.visitCount : 0) + 1

    const newRecentVisitors = [visitorItem, ...filteredList].slice(0, 30)
    const newVisitorCount = (typeof targetUser.visitorCount === 'number' ? targetUser.visitorCount : existingList.length) + (oldItem ? 0 : 1)

    await db.collection('users').doc(targetUser._id).update({
      data: {
        recentVisitors: newRecentVisitors,
        visitorCount: newVisitorCount,
        lastVisitedAt: visitorItem.visitedAt
      }
    })

    return {
      success: true,
      action: 'recordProfileVisit',
      recentVisitors: newRecentVisitors.slice(0, 20),
      visitorCount: newVisitorCount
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

exports._private = { publicUserView, userUpdatesView, configView }
