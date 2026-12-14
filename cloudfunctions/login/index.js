// 云函数模板
// 部署：在 cloud-functions/login 文件夹右击选择 “上传并部署”

const cloud = require('wx-server-sdk')
const { newUserId, newUserDocumentId, reserveUserId } = require('./identity')
const { ensureSignal, bumpForUser } = require('./lib/notification-signal')
const identity = require('./lib/identity')
const { pendingReferral, settlePendingReferral } = require('./referral')
let CONSCIOUSNESS_FALLBACK = { global_base: { version: 1, reviewMode: false, items: [] }, school_artfzu: { version: 1, items: [] } }
try {
  CONSCIOUSNESS_FALLBACK = require('./consciousness-codes-fallback.json')
} catch (_) {}

const MAX_CONSCIOUSNESS_CODES = 30

function normalizeConsciousnessCodes(rawList) {
  if (!Array.isArray(rawList)) return []
  const seen = new Set()
  const result = []
  for (const item of rawList) {
    if (typeof item !== 'string') continue
    const clean = item.trim()
    if (!clean || clean.length > 32 || seen.has(clean)) continue
    seen.add(clean)
    result.push(clean)
    if (result.length >= MAX_CONSCIOUSNESS_CODES) break
  }
  return result
}

async function loadConsciousnessCodeCatalog(schoolId) {
  const cleanSchoolId = normalizeSchoolId(schoolId)
  let globalDoc = null
  try {
    const res = await db.collection('consciousness_codes').doc('global_base').get()
    if (res && res.data && Array.isArray(res.data.items) && res.data.items.length > 0) {
      globalDoc = res.data
    }
  } catch (_) {}

  if (!globalDoc && CONSCIOUSNESS_FALLBACK && CONSCIOUSNESS_FALLBACK.global_base) {
    globalDoc = CONSCIOUSNESS_FALLBACK.global_base
  }

  let schoolDoc = null
  if (cleanSchoolId) {
    try {
      const sRes = await db.collection('consciousness_codes').doc(`school_${cleanSchoolId}`).get()
      if (sRes && sRes.data && Array.isArray(sRes.data.items)) {
        schoolDoc = sRes.data
      }
    } catch (_) {}
    if (!schoolDoc && cleanSchoolId === 'artfzu' && CONSCIOUSNESS_FALLBACK && CONSCIOUSNESS_FALLBACK.school_artfzu) {
      schoolDoc = CONSCIOUSNESS_FALLBACK.school_artfzu
    }
  }

  const reviewMode = Boolean(globalDoc && globalDoc.reviewMode)
  const rawGlobalItems = (globalDoc && Array.isArray(globalDoc.items)) ? globalDoc.items : []
  const rawSchoolItems = (schoolDoc && Array.isArray(schoolDoc.items)) ? schoolDoc.items : []
  const merged = []
  const seenIds = new Set()

  const pushItem = (it, scopeVal) => {
    if (!it || !it.codeId || !it.name || seenIds.has(it.codeId)) return
    if (reviewMode && it.reviewSensitive) return
    seenIds.add(it.codeId)
    merged.push({
      codeId: String(it.codeId),
      dimension: String(it.dimension || ''),
      subCategory: String(it.subCategory || ''),
      name: String(it.name),
      desc: typeof it.desc === 'string' ? it.desc : '',
      scope: scopeVal,
      recommended: Boolean(it.recommended),
      reviewSensitive: Boolean(it.reviewSensitive)
    })
  }

  for (const it of rawSchoolItems) pushItem(it, cleanSchoolId)
  for (const it of rawGlobalItems) pushItem(it, 'global')

  const gVer = Number(globalDoc && globalDoc.version) || 1
  const sVer = Number(schoolDoc && schoolDoc.version) || 0
  return {
    version: `${gVer}_${sVer}_${reviewMode ? 1 : 0}_${cleanSchoolId || 'none'}`,
    reviewMode,
    schoolId: cleanSchoolId,
    items: merged
  }
}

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

function normalizeAiVisitorGender(gender) {
  const raw = String(gender || '').trim()
  if (raw === '男') return '男生♂'
  if (raw === '女') return '女生♀'
  return raw
}

function buildSeededAiVisitors(schoolId, targetRoleId, schoolRolesMap, now = Date.now()) {
  if (!schoolId || !targetRoleId || !schoolRolesMap || typeof schoolRolesMap !== 'object') return []
  const candidates = Object.entries(schoolRolesMap)
    .filter(([rId, r]) => rId && rId !== targetRoleId && r && r.enabled !== false && r.name)
    .map(([rId, r]) => ({ id: rId, role: r }))
  if (!candidates.length) return []

  const seedStr = `${schoolId}:${targetRoleId}`
  let h = 2166136261
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  const nextRand = () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0
    return h / 4294967296
  }

  const targetCount = Math.min(candidates.length, 4 + Math.floor(nextRand() * 6)) // 4 ~ 9 位同校 AI 访客
  const pool = candidates.slice()
  const picked = []
  for (let i = 0; i < targetCount && pool.length > 0; i++) {
    const idx = Math.floor(nextRand() * pool.length)
    picked.push(pool.splice(idx, 1)[0])
  }

  const anchor = Math.floor(now / (30 * 60000)) * (30 * 60000)
  let offsetMinutes = 35 + Math.floor(nextRand() * 55)
  return picked.map(({ id, role }) => {
    const visitedAt = anchor - offsetMinutes * 60000
    offsetMinutes += 45 + Math.floor(nextRand() * 360)
    return {
      visitorUserId: `ai:${schoolId}:${id}`,
      visitorName: role.name || '校园同学',
      visitorAvatar: role.avatar || '/images/message/touxiang1.png',
      visitorGender: normalizeAiVisitorGender(role.gender),
      visitedAt,
      count: nextRand() < 0.25 ? 2 : 1
    }
  })
}

function mergeAiSeededVisitors(realVisitors, realCount, schoolId, targetRoleId, schoolRolesMap) {
  const realList = Array.isArray(realVisitors) ? realVisitors : []
  const seeded = buildSeededAiVisitors(schoolId, targetRoleId, schoolRolesMap)
  if (!seeded.length) {
    return {
      recentVisitors: realList.slice(0, 20),
      visitorCount: typeof realCount === 'number' ? realCount : realList.length
    }
  }
  const seen = new Set(realList.map(v => v && v.visitorUserId).filter(Boolean))
  const combined = realList.slice()
  let added = 0
  for (const item of seeded) {
    if (!seen.has(item.visitorUserId)) {
      seen.add(item.visitorUserId)
      combined.push(item)
      added++
    }
  }
  combined.sort((a, b) => (Number(b && b.visitedAt) || 0) - (Number(a && a.visitedAt) || 0))
  const baseCount = typeof realCount === 'number' ? realCount : realList.length
  return {
    recentVisitors: combined.slice(0, 20),
    visitorCount: baseCount + added
  }
}

async function isActiveSchool(schoolId) {
  if (schoolId === DEFAULT_SCHOOL_ID) return true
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
  'getMainSchool',
  'getConsciousnessCodes',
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
  'getMyPosts',
  'getMyAssetsCount',
  'recordProfileVisit',
  'removeTrackMessages',
  'submitCampusAuth',
  'getCampusAuthStatus',
  'getSchoolPetitionStatus',
  'supportSchoolPetition',
  'deleteAccount'
])

async function getUser(openid) {
  const result = await db.collection('users').where({ _openid: openid }).limit(1).get()
  return result.data[0]
}

function publicUserView(user) {
  const info = user.userinfo || {}
  const userinfo = {}
  for (const key of ['userphoto', 'username', 'gender', 'hometown', 'consciousnessCodes', 'anonymous', 'zhuanye', 'isVIP', 'login', 'LCU', 'schoolId', 'schoolName', 'homeSchoolId', 'showPersonalInfo', 'showIdOnProfile']) {
    if (Object.prototype.hasOwnProperty.call(info, key)) userinfo[key] = info[key]
  }
  const view = { userinfo }
  for (const key of ['_id', 'userId', 'homeSchoolId', 'schoolId', 'registrationCompleted', 'createdAt', 'updatedAt', 'allow', 'online', 'logintime', 'msgnb', 'message', 'dzmessage', 'pinglunguode', 'lookhistory', 'search', 'weiguinb', 'masks', 'hometown', 'gender', 'consciousnessCodes', 'showPersonalInfo', 'showIdOnProfile', 'isCampusVerified', 'campusAuthStatus', 'campusAuthRejectReason', 'hasPhone', 'recentVisitors', 'visitorCount']) {
    if (Object.prototype.hasOwnProperty.call(user, key)) view[key] = user[key]
  }
  if (!Array.isArray(view.consciousnessCodes)) {
    view.consciousnessCodes = Array.isArray(info.consciousnessCodes) ? info.consciousnessCodes.slice(0, MAX_CONSCIOUSNESS_CODES) : []
  }
  view.userinfo.consciousnessCodes = view.consciousnessCodes
  if (view.hasPhone === undefined) {
    view.hasPhone = Boolean(user.phone && String(user.phone).trim().length >= 7)
  }
  if (!view.masks) view.masks = []
  const rawPersonalInfo = typeof user.showPersonalInfo === 'boolean'
    ? user.showPersonalInfo
    : (typeof info.showPersonalInfo === 'boolean' ? info.showPersonalInfo : (user.showPersonalInfo === 'false' || info.showPersonalInfo === 'false' ? false : undefined))
  view.showPersonalInfo = rawPersonalInfo !== undefined ? rawPersonalInfo : true
  view.userinfo.showPersonalInfo = view.showPersonalInfo

  const rawShowId = typeof user.showIdOnProfile === 'boolean'
    ? user.showIdOnProfile
    : (typeof info.showIdOnProfile === 'boolean' ? info.showIdOnProfile : (user.showIdOnProfile === 'false' || info.showIdOnProfile === 'false' ? false : undefined))
  view.showIdOnProfile = rawShowId !== undefined ? rawShowId : true
  view.userinfo.showIdOnProfile = view.showIdOnProfile
  if (view.isCampusVerified === undefined) view.isCampusVerified = false
  if (view.campusAuthStatus === undefined) view.campusAuthStatus = view.isCampusVerified ? 'verified' : 'unverified'
  return view
}

function userUpdatesView(user) {
  const full = publicUserView(user)
  const view = {}
  for (const key of ['_id', 'userId', 'homeSchoolId', 'schoolId', 'registrationCompleted', 'allow', 'online', 'msgnb', 'message', 'dzmessage', 'userinfo', 'masks', 'hometown', 'gender', 'consciousnessCodes', 'isCampusVerified', 'campusAuthStatus', 'showPersonalInfo', 'showIdOnProfile']) {
    if (Object.prototype.hasOwnProperty.call(full, key)) view[key] = full[key]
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
      logintime: now, msgnb: [0, 0], allow: true, online: true,
      message: [], dzmessage: [], pinglunguode: [], weiguinb: 0,
      phone: '', registrationCompleted: false,
      postVisibility: 'all',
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
    const view = event.action === 'getUserUpdates' ? userUpdatesView(user) : publicUserView(user)
    if (event.action !== 'getUserUpdates') {
      try {
        const countRes = await db.collection('ss').where({ authorId: user.userId }).count()
        view.postCount = Number(countRes && countRes.total) || 0
      } catch (_) {
        view.postCount = 0
      }
    }
    return { success: true, action: event.action, user: view }
  }
  if (['getSelfContact', 'getPublicProfile', 'getUserPublicPosts', 'getMyFavorites', 'getMyFavoritesCount', 'recordProfileVisit', 'getCampusAuthStatus', 'getSchoolPetitionStatus', 'supportSchoolPetition'].includes(event.action) && !user) user = await createUser(openid)
  if (!user) return { success: false, errCode: 'USER_NOT_FOUND' }

  if (event.action === 'getSelfContact') {
    return { success: true, action: event.action, phone: user.phone || '' }
  }

  if (event.action === 'getMainSchool') {
    const schoolId = getActorSchoolId(user)
    return { success: true, action: event.action, schoolId, mainSchoolId: schoolId }
  }

  if (event.action === 'submitCampusAuth') {
    const realName = typeof event.realName === 'string' && event.realName.trim() ? event.realName.trim() : (user.username || '校园认证同学')
    const studentId = typeof event.studentId === 'string' && event.studentId.trim() ? event.studentId.trim() : '待核验'
    const schoolId = normalizeSchoolId(event.schoolId) || getActorSchoolId(user)
    if (!schoolId) return { success: false, errCode: 'INVALID_SCHOOL', errMsg: '请先选择学校' }
    const schoolName = typeof event.schoolName === 'string' ? event.schoolName.trim().slice(0, 50) : ''
    const department = typeof event.department === 'string' ? event.department.trim().slice(0, 50) : ''
    const educationLevel = typeof event.educationLevel === 'string' ? event.educationLevel.trim().slice(0, 20) : '本科'
    const idCardPhoto = typeof event.idCardPhoto === 'string' ? event.idCardPhoto.trim() : ''

    if (!schoolId) {
      return { success: false, errCode: 'INVALID_SCHOOL', errMsg: '请选择认证学校' }
    }
    if (!idCardPhoto) {
      return { success: false, errCode: 'MISSING_PHOTO', errMsg: '请上传学生证或校园卡清晰照片' }
    }

    const pendingList = await db.collection('campus_auth').where({
      userId: user.userId,
      status: 'pending'
    }).limit(1).get()

    if (pendingList.data && pendingList.data.length > 0) {
      return { success: false, errCode: 'ALREADY_PENDING', errMsg: '已有正在审核中的校园认证申请，请耐心等待核验' }
    }

    if (user.isCampusVerified === true) {
      return { success: false, errCode: 'ALREADY_VERIFIED', errMsg: '您已完成校园学籍认证，无需重复提交' }
    }

    const now = Date.now()
    const docData = {
      userId: user.userId,
      openid,
      realName,
      studentId,
      schoolId,
      schoolName: schoolName || schoolId,
      department,
      educationLevel,
      idCardPhoto,
      status: 'pending',
      createdAt: now,
      updatedAt: now
    }

    const addRes = await db.collection('campus_auth').add({ data: docData })
    await db.collection('users').doc(user._id).update({
      data: {
        campusAuthStatus: 'pending',
        campusAuthRejectReason: '',
        updatedAt: now
      }
    })

    return {
      success: true,
      action: event.action,
      authId: addRes._id,
      status: 'pending'
    }
  }

  if (event.action === 'getCampusAuthStatus') {
    const listRes = await db.collection('campus_auth')
      .where({ userId: user.userId })
      .orderBy('createdAt', 'desc')
      .limit(1)
      .get()

    const latest = (listRes.data && listRes.data[0]) || null
    if (!latest) {
      return {
        success: true,
        action: event.action,
        status: user.isCampusVerified ? 'verified' : (user.campusAuthStatus || 'unverified'),
        isCampusVerified: user.isCampusVerified === true,
        record: null
      }
    }

    const maskName = name => {
      if (!name) return ''
      if (name.length <= 2) return name.slice(0, 1) + '*'
      return name.slice(0, 1) + '*'.repeat(name.length - 2) + name.slice(-1)
    }
    const maskId = id => {
      if (!id) return ''
      if (id.length <= 4) return '****'
      return '*'.repeat(id.length - 4) + id.slice(-4)
    }

    return {
      success: true,
      action: event.action,
      status: latest.status === 'approved' ? 'verified' : latest.status,
      isCampusVerified: user.isCampusVerified === true || latest.status === 'approved',
      record: {
        _id: latest._id,
        schoolId: latest.schoolId,
        schoolName: latest.schoolName,
        department: latest.department,
        educationLevel: latest.educationLevel,
        realNameMasked: maskName(latest.realName),
        studentIdMasked: maskId(latest.studentId),
        idCardPhoto: latest.idCardPhoto,
        status: latest.status === 'approved' ? 'verified' : latest.status,
        rejectReason: latest.rejectReason || '',
        createdAt: latest.createdAt,
        updatedAt: latest.updatedAt
      }
    }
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
    if (typeof profile.username === 'string') data['userinfo.username'] = profile.username.trim().slice(0, 10)
    if (Array.isArray(profile.zhuanye)) {
      data['userinfo.zhuanye'] = profile.zhuanye
      data.zhuanye = profile.zhuanye
    } else if (typeof profile.zhuanye === 'string') {
      data['userinfo.zhuanye'] = profile.zhuanye.slice(0, 60)
      data.zhuanye = profile.zhuanye.slice(0, 60)
    }
    if (typeof profile.gender === 'string') {
      const cleanGender = profile.gender.slice(0, 10)
      data['userinfo.gender'] = cleanGender
      data.gender = cleanGender
    }
    if (typeof profile.hometown === 'string') {
      const cleanHometown = profile.hometown.trim().slice(0, 50)
      data['userinfo.hometown'] = cleanHometown
      data.hometown = cleanHometown
    }
    if (Array.isArray(profile.consciousnessCodes)) {
      const catalog = await loadConsciousnessCodeCatalog(getActorSchoolId(user) || event.schoolId || profile.schoolId || '')
      const allowedSet = new Set((catalog.items || []).map(it => it.codeId))
      const rawValid = allowedSet.size > 0
        ? profile.consciousnessCodes.filter(cid => typeof cid === 'string' && allowedSet.has(cid.trim()))
        : profile.consciousnessCodes
      const validCodes = normalizeConsciousnessCodes(rawValid)
      data.consciousnessCodes = validCodes
      data['userinfo.consciousnessCodes'] = validCodes
      data.consciousnessCodesUpdatedAt = Date.now()
    }
    if (typeof profile.userphoto === 'string') data['userinfo.userphoto'] = profile.userphoto.slice(0, 500)
    if (typeof profile.showPersonalInfo === 'boolean') {
      data.showPersonalInfo = profile.showPersonalInfo
      data['userinfo.showPersonalInfo'] = profile.showPersonalInfo
    }
    if (typeof profile.showIdOnProfile === 'boolean') {
      data.showIdOnProfile = profile.showIdOnProfile
      data['userinfo.showIdOnProfile'] = profile.showIdOnProfile
    }
    if (['all', 'half_year', 'three_months', 'three_days', 'private'].includes(profile.postVisibility)) {
      data.postVisibility = profile.postVisibility
    }

    const targetSchoolId = normalizeSchoolId(event.schoolId || profile.schoolId)
    const targetSchoolName = typeof profile.schoolName === 'string' ? profile.schoolName.trim().slice(0, 50) : ''
    if (targetSchoolId && (await isActiveSchool(targetSchoolId))) {
      const currentActorSchool = getActorSchoolId(user)
      if (!currentActorSchool || user.isCampusVerified !== true) {
        data.homeSchoolId = targetSchoolId
        data.schoolId = targetSchoolId
        data['userinfo.schoolId'] = targetSchoolId
        data['userinfo.homeSchoolId'] = targetSchoolId
        if (targetSchoolName) {
          data['userinfo.schoolName'] = targetSchoolName
        } else if (targetSchoolId === DEFAULT_SCHOOL_ID) {
          data['userinfo.schoolName'] = '天津美术学院'
        }
        registrationSchoolId = targetSchoolId
      } else if (currentActorSchool === targetSchoolId) {
        data.homeSchoolId = targetSchoolId
        data.schoolId = targetSchoolId
        data['userinfo.schoolId'] = targetSchoolId
        data['userinfo.homeSchoolId'] = targetSchoolId
        if (targetSchoolName) {
          data['userinfo.schoolName'] = targetSchoolName
        } else if (targetSchoolId === DEFAULT_SCHOOL_ID) {
          data['userinfo.schoolName'] = '天津美术学院'
        }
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
    const oldUserPhoto = (user.userinfo && typeof user.userinfo.userphoto === 'string') ? user.userinfo.userphoto.trim() : ''
    const nextUserPhoto = typeof data['userinfo.userphoto'] === 'string' ? data['userinfo.userphoto'].trim() : ''
    await db.collection('users').doc(user._id).update({ data })
    if (nextUserPhoto && oldUserPhoto && oldUserPhoto !== nextUserPhoto && oldUserPhoto.startsWith('cloud://') && typeof cloud.deleteFile === 'function') {
      cloud.deleteFile({ fileList: [oldUserPhoto] }).catch(() => {})
    }
    if (registrationSchoolId && data.pendingReferral) {
      try { await settlePendingReferral(db, { ...user, ...data }) }
      catch (error) { console.warn('分享归因已暂存，稍后重试', error && error.code || 'UNKNOWN') }
    }
    const resolvedSchoolId = registrationSchoolId || getActorSchoolId(user) || ''
    const updatedUserinfo = Object.assign({}, user.userinfo || {}, {
      ...(data['userinfo.username'] ? { username: data['userinfo.username'] } : {}),
      ...(data['userinfo.gender'] ? { gender: data['userinfo.gender'] } : {}),
      ...(data['userinfo.hometown'] !== undefined ? { hometown: data['userinfo.hometown'] } : {}),
      ...(Array.isArray(data.consciousnessCodes) ? { consciousnessCodes: data.consciousnessCodes } : {}),
      ...(data['userinfo.userphoto'] ? { userphoto: data['userinfo.userphoto'] } : {}),
      ...(data['userinfo.schoolId'] ? { schoolId: data['userinfo.schoolId'], schoolName: data['userinfo.schoolName'], homeSchoolId: data['userinfo.homeSchoolId'] } : {}),
      ...(typeof data.showPersonalInfo === 'boolean' ? { showPersonalInfo: data.showPersonalInfo } : {}),
      ...(typeof data.showIdOnProfile === 'boolean' ? { showIdOnProfile: data.showIdOnProfile } : {})
    })
    const updatedUser = Object.assign({}, user, data, { userinfo: updatedUserinfo })
    return {
      success: true,
      action: event.action,
      schoolId: resolvedSchoolId,
      mainSchoolId: resolvedSchoolId,
      user: publicUserView(updatedUser)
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
  } else if (event.action === 'removeTrackMessages') {
    const targetPostId = typeof event.postId === 'string' ? event.postId.trim() : ''
    if (!targetPostId) return { success: false, errCode: 'INVALID_ARGUMENT' }
    await db.collection('users').doc(user._id).update({
      data: {
        message: _.pull({
          postId: _.eq(targetPostId),
          type: _.eq('Mazhupinglun')
        })
      }
    })
    await db.collection('users').doc(user._id).update({
      data: {
        message: _.pull({
          ssid: _.eq(targetPostId),
          type: _.eq('Mazhupinglun')
        })
      }
    }).catch(() => {})
    await bumpForUser(db, user)
    return { success: true, action: 'removeTrackMessages' }
  } else if (event.action === 'removeMessage' || event.action === 'clearMessages') {
    const field = event.messageType === 'dzmessage' ? 'dzmessage' : 'message'
    if (event.action === 'removeMessage' && !validId(event.id)) return { success: false, errCode: 'INVALID_ARGUMENT' }
    const matcher = event.action === 'clearMessages'
      ? { schoolId: _.exists(true) }
      : { id: _.eq(event.id) }
    await db.collection('users').doc(user._id).update({ data: { [field]: _.pull(matcher) } })
    await bumpForUser(db, user)
    return { success: true, action: event.action }
  } else if (event.action === 'appendMessage' || event.action === 'addMessage') {
    if (!event.message || !event.message.id) return { success: false, errCode: 'INVALID_ARGUMENT' }
    const field = event.messageType === 'dzmessage' ? 'dzmessage' : 'message'
    await db.collection('users').doc(user._id).update({
      data: { [field]: _.unshift(event.message) }
    })
    await bumpForUser(db, user)
    return { success: true, action: 'appendMessage' }
  } else if (event.action === 'markMessageRead') {
    if (typeof db.runTransaction !== 'function') {
      return { success: false, errCode: 'TRANSACTION_NOT_SUPPORTED', errMsg: '数据库事务不可用，拒绝执行非事务覆盖操作' }
    }

    const targetId = typeof event.id === 'string' ? event.id.trim() : ''
    const targetPostId = typeof event.postId === 'string' ? event.postId.trim() : ''
    const targetTab = typeof event.tab === 'string' ? event.tab.trim() : ''
    const isSystemType = (t) => ['jubao', 'post_moderation', 'user_restriction', 'announcement', 'host_grant', 'host_assessment', 'campus_auth', 'comment_moderation', 'post_audit_fail', 'post_network_retry', 'lottery_win', 'lottery_draw'].includes(t)
    const isOrderType = (t, isorder) => ['takeorder', 'order_reopened', 'order_completed', 'order_canceled'].includes(t) || Boolean(isorder)

    // 锁定本次标读请求的作用域 ID 集合，确保事务开始后新到达的通知绝不被意外误标已读
    const eligibleIdSet = new Set()
    if (targetId) {
      eligibleIdSet.add(targetId)
    }
    if (targetPostId) {
      const initialMsg = Array.isArray(user.message) ? user.message : []
      const initialDz = Array.isArray(user.dzmessage) ? user.dzmessage : []
      initialMsg.forEach(m => {
        if (m && (m.postId === targetPostId || m.ssid === targetPostId)) {
          if (m.id) eligibleIdSet.add(m.id)
        }
      })
      initialDz.forEach(m => {
        if (m && (m.postId === targetPostId || m.ssid === targetPostId)) {
          if (m.id) eligibleIdSet.add(m.id)
        }
      })
    }
    if (!targetId && !targetPostId) {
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

    if (eligibleIdSet.size === 0 && !targetPostId) {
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
        if (!item) return item
        const matchId = item.id && eligibleIdSet.has(item.id)
        const matchPost = targetPostId && (item.postId === targetPostId || item.ssid === targetPostId)
        if ((matchId || matchPost) && !item.read) {
          localUpdated = true
          return Object.assign({}, item, { read: true })
        }
        return item
      }

      const newMsg = currentMsg.map(markItem)
      const newDz = currentDz.map(markItem)

      if (localUpdated) {
        await transaction.collection('users').doc(user._id).update({
          data: { message: newMsg.slice(-99), dzmessage: newDz.slice(-99) }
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
    // 强制校验个人信息页 4 项必填资料：头像、昵称、学校、手机号，未完成注册禁止创建马甲
    {
      const info = user.userinfo || {}
      const photo = String(info.userphoto || user.userphoto || '').trim()
      const hasAvatar = Boolean(photo && photo !== '/images/message/touxiang1.png' && !photo.includes('touxiang1.png'))
      const uname = String(info.username || user.username || '').trim()
      const invalidNames = ['校园用户', '微信用户', '未登陆', '请设置昵称']
      const hasNickname = Boolean(uname && !invalidNames.includes(uname))
      const school = String(user.homeSchoolId || user.schoolId || info.homeSchoolId || info.schoolId || '').trim()
      const hasSchool = Boolean(school)
      const phone = String(user.phone || info.phone || '').trim()
      const hasPhone = Boolean(phone && phone.length >= 7)
      const missing = []
      if (!hasAvatar) missing.push('头像')
      if (!hasNickname) missing.push('昵称')
      if (!hasSchool) missing.push('学校')
      if (!hasPhone) missing.push('手机号')
      if (missing.length > 0) {
        return { success: false, errCode: 'PROFILE_INCOMPLETE', errMsg: `请先在个人信息页完善：${missing.join('、')}` }
      }
    }
    const currentMasks = Array.isArray(user.masks) ? user.masks : []
    if (currentMasks.length >= 2) {
      return { success: false, errCode: 'MASK_LIMIT_REACHED', errMsg: '最多只能创建2个马甲' }
    }
    const nickname = typeof event.nickname === 'string' ? event.nickname.trim().slice(0, 10) : ''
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
      ? event.nickname.trim().slice(0, 10)
      : currentMasks[index].nickname
    const avatar = typeof event.avatar === 'string' && event.avatar.trim()
      ? event.avatar.trim().slice(0, 2048)
      : currentMasks[index].avatar
    const oldMaskAvatar = typeof currentMasks[index].avatar === 'string' ? currentMasks[index].avatar.trim() : ''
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
    if (avatar && oldMaskAvatar && oldMaskAvatar !== avatar && oldMaskAvatar.startsWith('cloud://') && typeof cloud.deleteFile === 'function') {
      cloud.deleteFile({ fileList: [oldMaskAvatar] }).catch(() => {})
    }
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
    const removedMask = currentMasks.find(m => m.identityId === identityId)
    const removedAvatar = removedMask && typeof removedMask.avatar === 'string' ? removedMask.avatar.trim() : ''
    const updatedMasks = currentMasks.filter(m => m.identityId !== identityId)
    await db.collection('users').doc(user._id).update({
      data: { masks: updatedMasks }
    })
    if (removedAvatar && removedAvatar.startsWith('cloud://') && typeof cloud.deleteFile === 'function') {
      cloud.deleteFile({ fileList: [removedAvatar] }).catch(() => {})
    }
    return {
      success: true,
      action: event.action,
      masks: updatedMasks
    }
  } else if (event.action === 'getPublicProfile') {
    const targetUserId = typeof event.targetUserId === 'string' ? event.targetUserId.trim() : ''
    const maskId = typeof event.maskId === 'string' ? event.maskId.trim() : ''
    if (!targetUserId && !maskId) {
      return { success: false, errCode: 'INVALID_ARGUMENT' }
    }

    // 1. 马甲公开资料：只返回该马甲自身的公开信息与独立访客，严禁暴露主账号任何字段
    if (maskId) {
      let maskDoc = null
      let isOwnMask = false
      if (maskId !== 'mask') {
        try {
          const ownerRes = await db.collection('users').where({ 'masks.identityId': maskId }).limit(1).get()
          const owner = ownerRes.data && ownerRes.data[0]
          if (owner && Array.isArray(owner.masks)) {
            maskDoc = owner.masks.find(m => m && m.identityId === maskId) || null
            isOwnMask = Boolean(user && identity.sameActor(user, owner))
          }
        } catch (_) {}
      }
      const recentVisitors = (maskDoc && Array.isArray(maskDoc.recentVisitors)) ? maskDoc.recentVisitors.slice(0, 20) : []
      const visitorCount = (maskDoc && typeof maskDoc.visitorCount === 'number') ? maskDoc.visitorCount : recentVisitors.length
      const profile = {
        userId: '',
        maskId: maskId,
        displayId: '',
        showPersonalInfo: false,
        showIdOnProfile: false,
        isSelf: false,
        isOwnMask: isOwnMask,
        isMask: true,
        username: (maskDoc && maskDoc.nickname) || (typeof event.maskName === 'string' && event.maskName.trim()) || '校园同学',
        userphoto: (maskDoc && maskDoc.avatar) || (typeof event.maskAvatar === 'string' && event.maskAvatar.trim()) || '/images/message/touxiang1.png',
        gender: '保密',
        hometown: '',
        consciousnessCodes: [],
        zhuanye: [],
        schoolId: (typeof event.schoolId === 'string' && event.schoolId.trim()) || '',
        role: 'user',
        postVisibility: 'all',
        recentVisitors: recentVisitors,
        visitorCount: visitorCount
      }
      return { success: true, action: event.action, profile }
    }

    if (targetUserId.startsWith('ai:')) {
      const parts = targetUserId.split(':')
      const schoolId = parts[1] || ''
      const roleId = parts[2] || ''
      let role = null
      let schoolName = ''

      let schoolRolesMap = null
      if (schoolId) {
        try {
          const sRes = await db.collection('schools').doc(schoolId).get()
          const sData = (sRes && sRes.data) || null
          if (sData) {
            schoolName = sData.name || ''
            if (sData.aiAutoPost && sData.aiAutoPost.roles && typeof sData.aiAutoPost.roles === 'object') {
              schoolRolesMap = sData.aiAutoPost.roles
              if (schoolRolesMap[roleId]) {
                role = schoolRolesMap[roleId]
              }
            }
          }
        } catch (_) {}
      }

      if (!role) {
        try {
          const gRes = await db.collection('ai_auto_post_state').doc('global_ai_roles').get()
          const gData = (gRes && gRes.data) || null
          if (gData && gData.roles && gData.roles[roleId]) {
            role = gData.roles[roleId]
          }
        } catch (_) {}
      }

      if (!role) {
        const fallbackRoles = {
          akai: { name: '阿凯', gender: '男', major: '工业设计（产品方向）', grade: '大四', bio: '3D打印机比我更懂通宵，少搞自我感动。' },
          yiyi: { name: '依依', gender: '女', major: '服饰设计 / 视觉传达', grade: '大三', bio: '色号强迫症晚期，假国潮缝合怪退散。' },
          ahao: { name: '阿豪', gender: '男', major: '工艺美术（漆艺）', grade: '大二', bio: '水砂纸半永久，大漆过敏中勿扰。' },
          chenmo: { name: '陈默', gender: '男', major: '雕塑专业（泥塑方向）', grade: '大三', bio: '少装逼多搬砖，泥房勿扰。' },
          xiaofeng: { name: '小峰', gender: '男', major: '服设 / 环境设计', grade: '大四', bio: '衣服是穿的，不是挂空中装神弄鬼的。' },
          laozheng: { name: '老郑', gender: '男', major: '工业设计（手办涂装）', grade: '大四', bio: '现实残酷劝退师，醒醒别做梦了。' },
          qizai: { name: '七仔', gender: '女', major: '数字媒体（动画设计）', grade: '大一', bio: '反内卷急先锋，卷王工贼别来沾边 💀' },
          linlu: { name: '林鹭', gender: '女', major: '艺术学（漆画实验）', grade: '研究生', bio: '学院高傲精英，看不惯浮躁中专风。' },
          xiaoqing: { name: '晓晴', gender: '女', major: '美术学 / 艺术理论', grade: '研二', bio: '在美术馆消磨整个下午，大家消消气 ☕️' },
          xiaonan: { name: '小南', gender: '女', major: '数媒艺术（动画插画）', grade: '大二', bio: '原画画崩了，前排卖爆米花看戏 ✨' },
          amo: { name: '阿墨', gender: '男', major: '视觉与设计', grade: '大二', bio: '随意观察，慢热看戏。' },
          xiaoyu: { name: '小鱼', gender: '女', major: '新媒体艺术', grade: '大一', bio: '热爱生活，捕捉一切美好与奶茶 ✨' },
          mutou: { name: '木头', gender: '男', major: '设计技术与数码', grade: '大三', bio: '务实过日子，少点套路多点真诚。' }
        }
        if (fallbackRoles[roleId]) {
          role = fallbackRoles[roleId]
        }
      }

      if (!role) {
        return { success: false, errCode: 'USER_NOT_FOUND', profile: null }
      }

      let aiRecentVisitors = []
      let aiVisitorCount = 0
      const aiVisitDocId = 'visit_' + targetUserId.replace(/[^a-zA-Z0-9_-]/g, '_')
      try {
        const vRes = await db.collection('ai_auto_post_state').doc(aiVisitDocId).get()
        const vData = (vRes && vRes.data) || null
        if (vData) {
          aiRecentVisitors = Array.isArray(vData.recentVisitors) ? vData.recentVisitors.slice(0, 20) : []
          aiVisitorCount = typeof vData.visitorCount === 'number' ? vData.visitorCount : aiRecentVisitors.length
        }
      } catch (_) {}

      const mergedAiVisitors = mergeAiSeededVisitors(
        aiRecentVisitors,
        aiVisitorCount,
        schoolId,
        roleId,
        schoolRolesMap
      )

      const rawGrade = String(role.grade || '').trim()
      const aiIsGraduated = rawGrade.includes('毕业')
      const aiEducationLevel = aiIsGraduated ? '已毕业校友' : '本科在读'
      const profile = {
        userId: targetUserId,
        displayId: '',
        showPersonalInfo: true,
        showIdOnProfile: false,
        isSelf: false,
        isAi: true,
        username: role.name || '校园同学',
        userphoto: role.avatar || '/images/message/touxiang1.png',
        gender: role.gender === '男' ? '男生♂' : (role.gender === '女' ? '女生♀' : (role.gender || '保密')),
        department: '',
        educationLevel: aiEducationLevel,
        isGraduated: aiIsGraduated,
        isCampusVerified: true,
        zhuanye: [],
        consciousnessCodes: Array.isArray(role.consciousnessCodes) ? role.consciousnessCodes.slice(0, MAX_CONSCIOUSNESS_CODES) : [],
        schoolId: schoolId,
        schoolName: schoolName || '',
        homeSchoolId: schoolId,
        bio: '',
        role: 'user',
        postVisibility: 'all',
        recentVisitors: mergedAiVisitors.recentVisitors,
        visitorCount: mergedAiVisitors.visitorCount
      }
      return { success: true, action: event.action, profile }
    }

    const targetStr = String(targetUserId).trim()
    const targetNum = Number(targetStr)
    const isTargetNum = !isNaN(targetNum) && String(targetNum) === targetStr
    const userOr = [
      { userId: targetStr },
      { _id: targetStr },
      { _openid: targetStr }
    ]
    if (isTargetNum) {
      userOr.push({ userId: targetNum })
      userOr.push({ _id: targetNum })
    }

    const result = await db.collection('users').where(_.or(userOr)).limit(1).get()

    const raw = result.data && result.data[0]
    if (!raw) {
      return { success: false, errCode: 'USER_NOT_FOUND', profile: null }
    }
    const rawInfo = raw.userinfo || {}
    const isSelf = identity.sameActor(user, raw)
    const rawShowPersonal = typeof raw.showPersonalInfo === 'boolean'
      ? raw.showPersonalInfo
      : (typeof rawInfo.showPersonalInfo === 'boolean' ? rawInfo.showPersonalInfo : true)
    const showPersonalInfo = rawShowPersonal !== false
    const rawShowId = typeof raw.showIdOnProfile === 'boolean'
      ? raw.showIdOnProfile
      : (typeof rawInfo.showIdOnProfile === 'boolean' ? rawInfo.showIdOnProfile : true)
    const showIdOnProfile = rawShowId !== false
    let effectiveUserId = raw.userId || ''
    if (!effectiveUserId && isSelf && user._id) {
      try {
        effectiveUserId = await reserveUserId(db, user._id)
        await db.collection('users').doc(user._id).update({ data: { userId: effectiveUserId } })
      } catch (_) {}
    }
    if (!effectiveUserId) effectiveUserId = raw._id

    const rawHometown = raw.hometown || rawInfo.hometown || ''
    const rawConsciousnessCodes = Array.isArray(raw.consciousnessCodes)
      ? raw.consciousnessCodes
      : (Array.isArray(rawInfo.consciousnessCodes) ? rawInfo.consciousnessCodes : [])
    const hometown = showPersonalInfo ? rawHometown : ''
    const consciousnessCodes = showPersonalInfo ? rawConsciousnessCodes.slice(0, MAX_CONSCIOUSNESS_CODES) : []

    const recentVisitors = Array.isArray(raw.recentVisitors) ? raw.recentVisitors.slice(0, 20) : []

    const profile = {
      userId: effectiveUserId,
      displayId: !showIdOnProfile ? '' : effectiveUserId,
      showPersonalInfo,
      showIdOnProfile,
      isSelf,
      username: raw.username || rawInfo.username || '校园同学',
      userphoto: raw.userphoto || rawInfo.userphoto || '/images/user/default-avatar.png',
      gender: !showPersonalInfo ? '保密' : ((rawInfo.gender && rawInfo.gender !== '保密') ? rawInfo.gender : (raw.gender || rawInfo.gender || '保密')),
      hometown: hometown,
      consciousnessCodes: consciousnessCodes,
      department: !showPersonalInfo ? '' : (raw.department || rawInfo.department || ''),
      educationLevel: !showPersonalInfo ? '' : (raw.educationLevel || rawInfo.educationLevel || ''),
      isGraduated: !showPersonalInfo ? false : Boolean(raw.isGraduated || rawInfo.isGraduated),
      isCampusVerified: Boolean(raw.isCampusVerified || rawInfo.isCampusVerified),
      zhuanye: !showPersonalInfo ? [] : (Array.isArray(raw.zhuanye) ? raw.zhuanye : (Array.isArray(rawInfo.zhuanye) ? rawInfo.zhuanye : [])),
      schoolId: !showPersonalInfo ? '' : (raw.schoolId || raw.homeSchoolId || ''),
      homeSchoolId: raw.homeSchoolId || '',
      role: raw.role || 'user',
      postVisibility: raw.postVisibility || 'all',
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

    if (targetUserId.startsWith('ai:')) {
      // AI 用户历史帖子全部公开可见
      const aiQuery = _.and([
        {
          status: _.nin(['deleted', 'hidden']),
          moderationStatus: _.nin(['hidden', 'deleted'])
        },
        _.or([
          { authorId: targetUserId },
          { 'ss_xx.lzid': targetUserId }
        ])
      ])
      try {
        let aiRes
        try {
          aiRes = await db.collection('ss').where(aiQuery)
            .orderBy('time', 'desc')
            .skip(skip)
            .limit(limit)
            .get()
        } catch (_) {
          const fallback = await db.collection('ss').where(aiQuery).limit(limit * 2).get()
          const sorted = (fallback.data || []).sort((a, b) => (b.time || 0) - (a.time || 0))
          aiRes = { data: sorted.slice(skip, skip + limit) }
        }
        const sanitizedList = (aiRes.data || []).map(item => sanitizePublicPostItem(item, false, ''))
        return { success: true, action: event.action, list: sanitizedList, postVisibility: 'all' }
      } catch (err) {
        console.error('getUserPublicPosts AI error:', err)
        return { success: true, action: event.action, list: [], postVisibility: 'all' }
      }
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

      // 普通用户公开帖子：按 userId / _id / _openid 定位作者
      const userRes = await db.collection('users').where(_.or([
        { userId: targetUserId },
        { _id: targetUserId },
        { _openid: targetUserId }
      ])).limit(1).get()

      const u = (userRes.data && userRes.data[0]) || null
      const authorIds = [targetUserId]
      let userOpenid = ''

      if (u) {
        if (u.userId) authorIds.push(u.userId)
        if (u._id) authorIds.push(u._id)
        if (u._openid) userOpenid = u._openid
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

      const isSelf = !!(user && (user.userId === targetUserId || user._id === targetUserId || (u && (user.userId === u.userId || user._id === u._id))))
      const targetVisibility = (u && u.postVisibility) || 'all'

      if (!isSelf && targetVisibility === 'private') {
        return { success: true, action: event.action, list: [], postVisibility: 'private' }
      }

      const andConditions = [
        {
          status: _.nin(['deleted', 'hidden']),
          moderationStatus: _.nin(['hidden', 'deleted']),
          isMask: _.neq(true),
          'ss_xx.isMask': _.neq(true),
          'ss_xx.niming1': _.neq(true),
          isAnonymous: _.neq(true)
        },
        _.or(authorMatchConditions)
      ]

      if (!isSelf) {
        const now = Date.now()
        if (targetVisibility === 'three_days') {
          andConditions.push({ time: _.gte(now - 3 * 24 * 3600 * 1000) })
        } else if (targetVisibility === 'three_months') {
          andConditions.push({ time: _.gte(now - 90 * 24 * 3600 * 1000) })
        } else if (targetVisibility === 'half_year') {
          andConditions.push({ time: _.gte(now - 180 * 24 * 3600 * 1000) })
        }
      }

      const finalQuery = _.and(andConditions)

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
      return { success: true, action: event.action, list: sanitizedList, postVisibility: targetVisibility }
    } catch (err) {
      console.error('getUserPublicPosts error:', err)
      return { success: false, errCode: 'QUERY_FAILED', list: [] }
    }
  } else if (event.action === 'getMyPosts') {
    // 我的发布：直接按 authorId 查询 ss，替代 users.wenzhang 内嵌索引
    const skip = Math.max(0, parseInt(event.skip, 10) || 0)
    const limit = Math.min(50, Math.max(1, parseInt(event.limit, 10) || 50))
    const typeFilter = (event.type === 'post' || event.type === 'order') ? event.type : ''
    const authorMatch = _.or([
      { authorId: user.userId },
      { 'ss_xx.lzid': user.userId }
    ])
    let res
    try {
      res = await db.collection('ss').where(authorMatch)
        .orderBy('time', 'desc')
        .skip(skip)
        .limit(limit)
        .get()
    } catch (_) {
      const fallback = await db.collection('ss').where(authorMatch).limit(limit * 2).get()
      const sorted = (fallback.data || []).sort((a, b) => (Number(b.time) || 0) - (Number(a.time) || 0))
      res = { data: sorted.slice(skip, skip + limit) }
    }
    const list = (res.data || []).map(row => {
      const detail = row.ss_xx || {}
      const type = row.postType === 'order' ? 'order' : 'post'
      return {
        id: row._id,
        postId: row._id,
        time: Number(row.time) || 0,
        nr: detail.nr || '',
        tp: Array.isArray(detail.tp) ? detail.tp : [],
        type,
        ISorderdetail: type === 'order',
        schoolId: row.schoolId || detail.schoolId || '',
        status: row.status || 'active',
        moderationStatus: row.moderationStatus || '',
        moderationReason: row.moderationReason || '',
        moderatedAt: Number(row.moderatedAt) || 0,
        weigui: row.weigui === true
      }
    }).filter(item => !typeFilter || item.type === typeFilter)
    return { success: true, action: event.action, list, hasMore: (res.data || []).length === limit }
  } else if (event.action === 'getMyAssetsCount') {
    const authorMatch = _.or([
      { authorId: user.userId },
      { 'ss_xx.lzid': user.userId }
    ])
    let postCount = 0
    let orderCount = 0
    try {
      const allRes = await db.collection('ss').where(authorMatch)
        .field({ _id: true, postType: true, 'ss_xx.orderdetail.openlocationtitle': true })
        .limit(1000).get()
      ;(allRes.data || []).forEach(row => {
        const detail = row.ss_xx || {}
        const isOrder = row.postType === 'order' || Boolean(detail.orderdetail && detail.orderdetail.openlocationtitle)
        if (isOrder) orderCount += 1
        else postCount += 1
      })
    } catch (_) {}
    let favCount = 0
    try {
      const favRes = await db.collection('user_favorites').where({ userId: user.userId }).count()
      favCount = Number(favRes && favRes.total) || 0
    } catch (_) {}
    return { success: true, action: event.action, postCount, orderCount, favCount }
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
    const maskId = typeof event.maskId === 'string' ? event.maskId.trim() : ''
    if (!targetUserId && !maskId) {
      return { success: false, errCode: 'INVALID_ARGUMENT' }
    }

    // 获取当前访客身份
    const visitorUser = user
    if (!visitorUser) {
      if (targetUserId.startsWith('ai:')) {
        return {
          success: true,
          action: 'recordProfileVisit',
          recentVisitors: [],
          visitorCount: 0
        }
      }
      return { success: false, errCode: 'AUTH_REQUIRED' }
    }

    const visitorUserId = visitorUser.userId || visitorUser._id
    const visitorInfo = visitorUser.userinfo || {}
    const buildVisitorItem = () => ({
      visitorUserId: visitorUserId,
      visitorName: visitorUser.username || visitorInfo.username || '校园同学',
      visitorAvatar: visitorUser.userphoto || visitorInfo.userphoto || '/images/message/touxiang1.png',
      visitorGender: visitorUser.gender || visitorInfo.gender || '保密',
      visitedAt: Date.now(),
      schoolId: event.schoolId || visitorUser.schoolId || visitorUser.homeSchoolId || ''
    })
    const mergeVisitors = (existingList, existingCount) => {
      const list = Array.isArray(existingList) ? existingList : []
      const filteredList = list.filter(item => item && item.visitorUserId !== visitorUserId)
      const oldItem = list.find(item => item && item.visitorUserId === visitorUserId)
      const visitorItem = buildVisitorItem()
      visitorItem.visitCount = (oldItem && typeof oldItem.visitCount === 'number' ? oldItem.visitCount : 0) + 1
      const newRecentVisitors = [visitorItem, ...filteredList].slice(0, 30)
      const newVisitorCount = (typeof existingCount === 'number' ? existingCount : list.length) + (oldItem ? 0 : 1)
      return { visitorItem, newRecentVisitors, newVisitorCount }
    }

    // 1. 马甲主页访问：独立写入该马甲对象，绝不与主账号访客混用
    if (maskId) {
      if (maskId === 'mask') {
        return { success: true, action: 'recordProfileVisit', recentVisitors: [], visitorCount: 0 }
      }
      // 自访排除：自己访问自己的马甲主页不计入
      const ownMasks = Array.isArray(visitorUser.masks) ? visitorUser.masks : []
      if (ownMasks.some(m => m && m.identityId === maskId)) {
        return { success: true, isSelf: true }
      }

      const ownerRes = await db.collection('users').where({ 'masks.identityId': maskId }).limit(1).get()
      const owner = ownerRes.data && ownerRes.data[0]
      if (!owner || !Array.isArray(owner.masks)) {
        return { success: false, errCode: 'TARGET_NOT_FOUND' }
      }
      if (identity.sameActor(visitorUser, owner)) {
        return { success: true, isSelf: true }
      }

      const maskIndex = owner.masks.findIndex(m => m && m.identityId === maskId)
      if (maskIndex === -1) {
        return { success: false, errCode: 'TARGET_NOT_FOUND' }
      }

      const targetMask = owner.masks[maskIndex]
      const { visitorItem, newRecentVisitors, newVisitorCount } = mergeVisitors(
        targetMask.recentVisitors,
        targetMask.visitorCount
      )
      const updatedMasks = owner.masks.slice()
      updatedMasks[maskIndex] = Object.assign({}, targetMask, {
        recentVisitors: newRecentVisitors,
        visitorCount: newVisitorCount,
        lastVisitedAt: visitorItem.visitedAt
      })

      await db.collection('users').doc(owner._id).update({
        data: { masks: updatedMasks }
      })

      return {
        success: true,
        action: 'recordProfileVisit',
        recentVisitors: newRecentVisitors.slice(0, 20),
        visitorCount: newVisitorCount
      }
    }

    // 2. AI 角色主页访问：独立写入 ai_auto_post_state 集合
    if (targetUserId.startsWith('ai:')) {
      const aiVisitDocId = 'visit_' + targetUserId.replace(/[^a-zA-Z0-9_-]/g, '_')
      let existingDoc = null
      try {
        const vRes = await db.collection('ai_auto_post_state').doc(aiVisitDocId).get()
        existingDoc = (vRes && vRes.data) || null
      } catch (_) {}

      const { visitorItem, newRecentVisitors, newVisitorCount } = mergeVisitors(
        existingDoc && existingDoc.recentVisitors,
        existingDoc && existingDoc.visitorCount
      )
      const payload = {
        type: 'ai_profile_visit',
        targetUserId: targetUserId,
        recentVisitors: newRecentVisitors,
        visitorCount: newVisitorCount,
        lastVisitedAt: visitorItem.visitedAt
      }

      try {
        if (existingDoc) {
          await db.collection('ai_auto_post_state').doc(aiVisitDocId).update({ data: payload })
        } else {
          await db.collection('ai_auto_post_state').add({
            data: Object.assign({ _id: aiVisitDocId }, payload)
          })
        }
      } catch (_) {
        try {
          await db.collection('ai_auto_post_state').doc(aiVisitDocId).update({ data: payload })
        } catch (__) {}
      }

      let aiSchoolRoles = null
      const aiParts = targetUserId.split(':')
      const aiSchoolId = aiParts.length >= 3 ? aiParts[1] : ''
      const aiRoleId = aiParts.length >= 3 ? aiParts.slice(2).join(':') : ''
      if (aiSchoolId) {
        try {
          const sRes = await db.collection('schools').doc(aiSchoolId).get()
          const sData = (sRes && sRes.data) || null
          if (sData && sData.aiAutoPost && sData.aiAutoPost.roles && typeof sData.aiAutoPost.roles === 'object') {
            aiSchoolRoles = sData.aiAutoPost.roles
          }
        } catch (_) {}
      }
      const mergedVisitResp = mergeAiSeededVisitors(
        newRecentVisitors,
        newVisitorCount,
        aiSchoolId,
        aiRoleId,
        aiSchoolRoles
      )

      return {
        success: true,
        action: 'recordProfileVisit',
        recentVisitors: mergedVisitResp.recentVisitors,
        visitorCount: mergedVisitResp.visitorCount
      }
    }

    // 3. 普通主账号主页访问
    // 自访排除：自己访问自己的主页，不记录
    if (visitorUserId === targetUserId || visitorUser._openid === targetUserId || visitorUser._id === targetUserId) {
      return { success: true, isSelf: true }
    }

    // 查找目标用户（兼容 userId 字符串/数字、_id 与 _openid）
    const targetOr = [
      { userId: targetUserId },
      { _id: targetUserId },
      { _openid: targetUserId }
    ]
    if (/^\d+$/.test(targetUserId)) {
      targetOr.push({ userId: Number(targetUserId) })
    }
    const targetRes = await db.collection('users').where(_.or(targetOr)).limit(1).get()

    const targetUser = targetRes.data && targetRes.data[0]
    if (!targetUser) {
      return { success: false, errCode: 'TARGET_NOT_FOUND' }
    }

    const { visitorItem, newRecentVisitors, newVisitorCount } = mergeVisitors(
      targetUser.recentVisitors,
      targetUser.visitorCount
    )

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

  if (event.action === 'getSchoolPetitionStatus') {
    const schoolId = normalizeSchoolId(event.schoolId)
    if (!schoolId) return { success: false, errCode: 'INVALID_SCHOOL_ID', errMsg: '缺少学校标识' }
    const actorUserId = user.userId || user._id || openid
    const docId = `${schoolId}__${actorUserId}`
    let realCount = 0
    let existing = null
    try {
      const countRes = await db.collection('school_petitions').where({ schoolId }).count()
      realCount = Number(countRes && countRes.total) || 0
    } catch (_) {}
    try {
      const docRes = await db.collection('school_petitions').doc(docId).get()
      existing = docRes && docRes.data
    } catch (_) {}
    return {
      success: true,
      action: event.action,
      schoolId,
      realCount,
      hasSupported: Boolean(existing),
      subscribed: Boolean(existing && existing.subscribed)
    }
  }

  if (event.action === 'supportSchoolPetition') {
    const schoolId = normalizeSchoolId(event.schoolId)
    if (!schoolId) return { success: false, errCode: 'INVALID_SCHOOL_ID', errMsg: '缺少学校标识' }
    const schoolName = typeof event.schoolName === 'string' ? event.schoolName.trim().slice(0, 64) : schoolId
    const subscribed = Boolean(event.subscribed)
    const actorUserId = user.userId || user._id || openid
    const docId = `${schoolId}__${actorUserId}`
    const now = Date.now()

    let existing = null
    try {
      const docRes = await db.collection('school_petitions').doc(docId).get()
      existing = docRes && docRes.data
    } catch (_) {}

    const finalSubscribed = Boolean((existing && existing.subscribed) || subscribed)
    if (existing) {
      await db.collection('school_petitions').doc(docId).update({
        data: {
          schoolName: schoolName || existing.schoolName || schoolId,
          openid,
          subscribed: finalSubscribed,
          updatedAt: now
        }
      })
    } else {
      await db.collection('school_petitions').doc(docId).set({
        data: {
          schoolId,
          schoolName: schoolName || schoolId,
          userId: actorUserId,
          openid,
          subscribed: finalSubscribed,
          notified: false,
          createdAt: now,
          updatedAt: now
        }
      })
    }

    let realCount = 1
    try {
      const countRes = await db.collection('school_petitions').where({ schoolId }).count()
      realCount = Number(countRes && countRes.total) || 1
    } catch (_) {}

    return {
      success: true,
      action: event.action,
      schoolId,
      realCount,
      hasSupported: true,
      subscribed: finalSubscribed,
      alreadySupported: Boolean(existing)
    }
  } else if (event.action === 'getConsciousnessCodes') {
    const reqSchoolId = normalizeSchoolId(event.schoolId) || getActorSchoolId(user) || ''
    const catalog = await loadConsciousnessCodeCatalog(reqSchoolId)
    return {
      success: true,
      action: event.action,
      ...catalog
    }
  } else if (event.action === 'deleteAccount') {
    if (!user || !user._id) {
      return { success: true, action: event.action, alreadyDeleted: true }
    }
    const now = Date.now()
    const targetUserId = user.userId || ''
    const targetDocId = user._id

    // 1. 软删除该用户发布的帖子与派单（保留审计，前台彻底不可见）
    if (targetUserId) {
      try {
        await db.collection('ss').where(_.or([
          { authorId: targetUserId },
          { 'ss_xx.lzid': targetUserId }
        ])).update({
          data: {
            status: 'deleted',
            deletedAt: now,
            deleteReason: 'account_deleted'
          }
        })
      } catch (err) {
        console.warn('[deleteAccount] 软删除帖子容错跳过:', err && err.message)
      }

      // 2. 软删除该用户发布的评论
      try {
        await db.collection('post_comments').where({
          authorId: targetUserId
        }).update({
          data: {
            status: 'deleted',
            content: '该用户已注销',
            images: [],
            deletedAt: now,
            deleteReason: 'account_deleted'
          }
        })
      } catch (err) {
        console.warn('[deleteAccount] 软删除评论容错跳过:', err && err.message)
      }

      // 3. 清理个人收藏、通知与红点信号
      for (const col of ['user_favorites', 'user_notifications', 'user_notification_signals']) {
        try {
          await db.collection(col).where({ userId: targetUserId }).remove()
        } catch (_) {}
      }
    }

    // 4. 彻底移除 users 主文档（含手机号、头像、昵称、马甲、意识代码等全部个人资料）
    await db.collection('users').doc(targetDocId).remove()

    return {
      success: true,
      action: event.action,
      deletedUserId: targetUserId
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

exports._private = { publicUserView, userUpdatesView }
