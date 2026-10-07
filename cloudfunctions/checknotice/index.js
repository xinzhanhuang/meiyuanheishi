const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const DEFAULT_SCHOOL_ID = 'tjarts'

function normalizeSchoolId(value) {
  const schoolId = typeof value === 'string' ? value.trim() : ''
  return schoolId && schoolId.length <= 64 ? schoolId : DEFAULT_SCHOOL_ID
}

function schoolWhere(schoolId, where) {
  const ownSchool = { schoolId }
  const schoolFilter = schoolId === DEFAULT_SCHOOL_ID
    ? db.command.or([ownSchool, { schoolId: db.command.exists(false) }])
    : ownSchool
  return db.command.and([where || {}, schoolFilter])
}

function userInSchool(user, schoolId) {
  return user && (user.schoolId ? user.schoolId === schoolId : schoolId === DEFAULT_SCHOOL_ID)
}

exports.main = async (event = {}) => {
  const openid = cloud.getWXContext().OPENID
  const userResult = await db.collection('users').where({ _openid: openid }).limit(1).get()
  const actor = userResult.data[0]
  const systemResult = await db.collection('system').doc('system01').get()
  const systemData = systemResult.data || {}
  const adminIds = (systemData.system && systemData.system.glids) || []
  if (!actor || !adminIds.includes(actor._id)) {
    return { success: false, errCode: 'PERMISSION_DENIED' }
  }
  if (event.action === 'listUsers') {
    const schoolId = normalizeSchoolId(event.schoolId)
    const mode = event.mode || 'recent'
    if (mode === 'count' || mode === 'countToday') {
      const where = mode === 'countToday' ? { logintime: db.command.gte(Number(event.since) || 0) } : {}
      const result = await db.collection('users').where(schoolWhere(schoolId, where)).count()
      return { success: true, total: result.total || 0 }
    }
    if (mode === 'search') {
      const keyword = typeof event.keyword === 'string' ? event.keyword.trim().slice(0, 64) : ''
      if (!keyword) return { success: true, users: [] }
      const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const regexp = '.*' + escaped + '.*'
      const result = await db.collection('users').where(schoolWhere(schoolId, db.command.or([
        { 'userinfo.username': db.RegExp({ regexp, options: 'i' }) },
        { phone: db.RegExp({ regexp, options: 'i' }) }
      ]))).field({
        _id: true, 'userinfo.username': true, 'userinfo.userphoto': true,
        logintime: true, online: true, schoolId: true
      }).limit(100).get()
      return { success: true, users: result.data || [] }
    }
    const skip = Math.max(Number(event.skip) || 0, 0)
    const limit = Math.min(Math.max(Number(event.limit) || 20, 1), 100)
    const result = await db.collection('users').where(schoolWhere(schoolId, {}))
      .orderBy('logintime', 'desc').skip(skip).limit(limit).field({
        _id: true, 'userinfo.userphoto': true, 'userinfo.username': true,
        online: true, logintime: true, schoolId: true
      }).get()
    return { success: true, users: result.data || [] }
  }
  if (event.action === 'getUser') {
    if (typeof event.userId !== 'string' || !event.userId) return { success: false, errCode: 'INVALID_ARGUMENT' }
    const schoolId = normalizeSchoolId(event.schoolId)
    const result = await db.collection('users').where(schoolWhere(schoolId, { _id: event.userId })).limit(1).get()
    return { success: true, user: result.data && result.data[0] || null }
  }
  if (event.action === 'setUserBan') {
    if (typeof event.userId !== 'string' || typeof event.ban !== 'boolean') {
      return { success: false, errCode: 'INVALID_ARGUMENT' }
    }
    const schoolId = normalizeSchoolId(event.schoolId)
    const target = await db.collection('users').doc(event.userId).get()
    if (!userInSchool(target.data, schoolId)) return { success: false, errCode: 'SCHOOL_MISMATCH' }
    await db.collection('users').doc(event.userId).update({ data: { ban: event.ban } })
    return { success: true, ban: event.ban }
  }
  if (!event.id || typeof event.wbnr !== 'string') {
    return { success: false, errCode: 'INVALID_ARGUMENT' }
  }

  const recipients = Array.isArray(systemData.glids_openid) ? systemData.glids_openid : []
  const time = new Date().toLocaleString('zh-CN', { hour12: false })
  const path = `pages/plate2/plate2?id=${event.id}&fenxiang=true`
  const results = await Promise.allSettled(recipients.map((recipient) => {
    return cloud.openapi.uniformMessage.send({
      touser: recipient,
      mp_template_msg: {
        appid: 'wx7f35c8e296de76cf',
        url: 'http://weixin.qq.com/download',
        miniprogram: { appid: 'wx3280f3d41b172606', path },
        data: {
          first: { value: `用户：${event.username || '校园用户'}`, color: '#173177' },
          keyword1: { value: event.wbnr.slice(0, 20), color: '#173177' },
          keyword2: { value: time, color: '#173177' },
          keyword3: { value: '待审核', color: '#173177' },
          remark: { value: '违规发帖用户，管理员可封帖', color: '#B6B9BA' }
        },
        template_id: 'dG3toKiiIiGr3hLy3lrbC5XVqvouq_UDiXe5BAG4H0c'
      }
    })
  }))

  return {
    success: true,
    sent: results.filter((result) => result.status === 'fulfilled').length,
    failed: results.filter((result) => result.status === 'rejected').length
  }
}
