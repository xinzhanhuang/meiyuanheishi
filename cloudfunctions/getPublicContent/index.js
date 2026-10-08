const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

const SCOPES = new Set(['home', 'pinned', 'board', 'boardSearch', 'discover', 'globalSearch', 'hot', 'around'])
const SORTS = new Set(['time', 'likes', 'comments', 'rating', 'comprehensive'])
const SCOPE_SORTS = {
  home: ['time'], pinned: ['likes'], board: ['time', 'likes'], boardSearch: ['time'],
  discover: ['time'], globalSearch: ['time'], hot: ['likes', 'comments'],
  around: ['comprehensive', 'rating', 'comments', 'time']
}

function fail(code) { return { success: false, errCode: code, list: [] } }
function validSchoolId(value) { return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value) }
function finiteInteger(value, min, max) { return Number.isInteger(value) && value >= min && value <= max }
function escapeRegex(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }
function safeText(value, max) { return typeof value === 'string' ? value.trim().slice(0, max) : '' }

async function schoolAvailable(schoolId) {
  try {
    const result = await db.collection('schools').doc(schoolId).get()
    const school = result.data || {}
    if ((school.id || school.schoolId || school._id) === schoolId && ['active', 'preparing'].includes(school.status)) return true
  } catch (_) {}
  try {
    const result = await db.collection('schools').where({ id: schoolId, status: _.in(['active', 'preparing']) }).limit(1).get()
    if (result.data && result.data.length) return true
  } catch (_) {}
  try {
    const result = await db.collection('schools').where({ schoolId, status: _.in(['active', 'preparing']) }).limit(1).get()
    return !!(result.data && result.data.length)
  } catch (_) { return false }
}

async function actorDocumentId(openid) {
  if (!openid) return ''
  const result = await db.collection('users').where({ _openid: openid }).field({ _id: true }).limit(1).get()
  return result.data && result.data[0] && result.data[0]._id || ''
}

function visibilityWhere(schoolId, scope) {
  return {
    schoolId,
    status: _.nin(['hidden', 'deleted']),
    moderationStatus: _.nin(['hidden', 'deleted']),
    'ss_xx.jubao.1': _.lte(scope === 'pinned' ? 9 : 19)
  }
}

function ssWhere(event) {
  const scope = event.scope
  const where = visibilityWhere(event.schoolId, scope)
  if (scope === 'home') {
    where['ss_xx.sstype'] = _.neq(true)
    where.time = _.gt(event.contentType === 'all' ? 0 : event.since)
    where['ss_xx.orderdetail.openlocationtitle'] = event.contentType === 'all' ? _.neq('111') : _.neq('')
  } else if (scope === 'pinned') {
    where.time = _.gt(event.since)
    where['ss_xx.orderdetail.openlocationtitle'] = _.eq('')
  } else if (scope === 'board' || scope === 'boardSearch') {
    where['ss_xx.choosetitle'] = event.board
    where.time = _.gt(event.since)
    if (scope === 'boardSearch') where['ss_xx.nr'] = db.RegExp({ regexp: escapeRegex(event.keyword), options: 'i' })
  } else if (scope === 'discover') {
    where.time = _.gt(event.since)
    where['ss_xx.orderdetail.openlocationtitle'] = event.contentType === 'order' ? _.neq('') : _.neq('111')
  } else if (scope === 'hot') {
    where['ss_xx.orderdetail.openlocationtitle'] = _.eq('')
    if (event.minComments) where['ss_xx.huifunb'] = _.gt(event.minComments)
    else where.time = _.gt(event.since)
  }
  return where
}

function orderFields(query, event) {
  if (event.scope === 'around') {
    if (event.sort === 'comprehensive') return query.orderBy('ss_xx.dianzannb', 'desc').orderBy('ss_xx.huifunb', 'desc').orderBy('_createTime', 'desc').orderBy('_id', 'desc')
    const field = { rating: 'ss_xx.remark_num', comments: 'ss_xx.huifunb', likes: 'ss_xx.dianzannb', time: 'time' }[event.sort]
    return query.orderBy(field, 'desc').orderBy('_createTime', 'desc').orderBy('_id', 'desc')
  }
  const field = event.scope === 'pinned' ? 'ss_xx.look'
    : event.sort === 'likes' ? 'ss_xx.dianzannb'
      : event.sort === 'comments' ? 'ss_xx.huifunb' : 'time'
  return query.orderBy(field, 'desc').orderBy('_id', 'desc')
}

function pick(source, keys) {
  const out = {}
  for (const key of keys) if (source && Object.prototype.hasOwnProperty.call(source, key)) out[key] = source[key]
  return out
}

function commentPreview(value) {
  return (Array.isArray(value) ? value : [])
    .slice().sort((a, b) => Number(b && b.pldianzannb || 0) - Number(a && a.pldianzannb || 0))
    .slice(0, 3).map(item => pick(item, ['name', 'wbnr', 'tp', 'pldianzannb']))
}

function publicPost(row, actorId, scope) {
  const detail = row.ss_xx || {}
  const result = pick(row, ['_id', 'schoolId', 'postType', 'time', 'authorSchoolId', 'voteOption', 'votepeopleNumber', 'isEnd'])
  result.ss_xx = pick(detail, [
    'schoolId', 'authorSchoolId', 'firsttime', 'nr', 'tp', 'tuswiper', 'userphoto',
    'username', 'gender', 'zhuanye', 'niming1', 'choosetitle', 'isover', 'look',
    'dianzannb', 'huifunb'
  ])
  if (scope === 'pinned') {
    result.ss_xx = pick(detail, ['nr', 'look'])
    result.ss_xx.orderdetail = { openlocationtitle: '' }
  } else {
    result.ss_xx.huifunr = commentPreview(detail.huifunr)
    result.ss_xx.orderdetail = pick(detail.orderdetail, ['openlocationtitle', 'ordertitle', 'jg', 'takeorder'])
  }
  result.love = !!actorId && Array.isArray(detail.dianzanid) && detail.dianzanid.includes(actorId)
  result.bookmarked = !!actorId && Array.isArray(detail.Mazhu) && detail.Mazhu.includes(actorId)
  return result
}

function publicAround(row, actorId) {
  const detail = row.ss_xx || {}
  const result = pick(row, ['_id', 'schoolId', 'postType', 'time'])
  result.ss_xx = pick(detail, ['zilei', 'type', 'checked', 'zbtitle', 'jg', 'tp', 'remark_num', 'int', 'percent', 'dianzannb'])
  if (Number(detail.zilei) === 0) result.ss_xx.weizhi = detail.weizhi || '' // 店铺现有卡片公开展示的地址；不返回坐标。
  if (Number(detail.zilei) === 1) result.ss_xx.link = detail.link || '' // 资料卡片现有公开链接。
  result.ss_xx.fujian = Array.isArray(detail.fujian) ? detail.fujian.map(file => pick(file, ['name'])) : []
  result.love = !!actorId && Array.isArray(detail.dianzanid) && detail.dianzanid.includes(actorId)
  return result
}

async function list(event, openid) {
  if (!SCOPES.has(event.scope) || !validSchoolId(event.schoolId)) return fail('INVALID_ARGUMENT')
  if (!await schoolAvailable(event.schoolId)) return fail('INVALID_SCHOOL')
  const limit = event.limit === undefined ? 20 : event.limit
  const skip = event.skip === undefined ? 0 : event.skip
  if (!finiteInteger(limit, 1, 20) || !finiteInteger(skip, 0, 10000)) return fail('INVALID_PAGINATION')
  if (!SORTS.has(event.sort) || !SCOPE_SORTS[event.scope].includes(event.sort)) return fail('INVALID_SORT')
  const since = event.since === undefined ? 0 : event.since
  if (!finiteInteger(since, 0, Date.now() + 86400000)) return fail('INVALID_ARGUMENT')
  const input = Object.assign({}, event, { since, limit, skip })
  if (['board', 'boardSearch'].includes(input.scope)) {
    input.board = safeText(event.board, 60)
    if (!input.board) return fail('INVALID_ARGUMENT')
  }
  if (['boardSearch', 'globalSearch'].includes(input.scope)) {
    input.keyword = safeText(event.keyword, 60)
    if (!input.keyword) return fail('INVALID_ARGUMENT')
  }
  if (input.scope === 'around' && (!finiteInteger(event.moduleIndex, 0, 2) || !finiteInteger(event.tabIndex, 0, 20))) return fail('INVALID_ARGUMENT')
  if (input.scope === 'hot' && event.minComments !== undefined && !finiteInteger(event.minComments, 0, 100000)) return fail('INVALID_ARGUMENT')
  if (input.scope === 'discover' && !['all', 'order'].includes(input.contentType)) return fail('INVALID_ARGUMENT')
  if (input.scope === 'home' && !['all', 'order'].includes(input.contentType)) return fail('INVALID_ARGUMENT')

  const actorId = await actorDocumentId(openid)
  let query
  if (input.scope === 'around') {
    query = db.collection('tianmeizhoubian').where({
      schoolId: input.schoolId,
      status: _.nin(['hidden', 'deleted']),
      moderationStatus: _.nin(['hidden', 'deleted']),
      'ss_xx.checked': _.nin([false, 2]),
      'ss_xx.zilei': input.moduleIndex,
      'ss_xx.type': input.tabIndex
    })
  } else if (input.scope === 'globalSearch') {
    const regex = db.RegExp({ regexp: escapeRegex(input.keyword), options: 'i' })
    query = db.collection('ss').where(_.and([
      visibilityWhere(input.schoolId, input.scope),
      _.or([{ 'ss_xx.nr': regex }, { 'ss_xx.huifunr': _.elemMatch({ wbnr: regex }) }])
    ]))
  } else {
    query = db.collection('ss').where(ssWhere(input))
  }
  const result = await orderFields(query, input).skip(skip).limit(limit).get()
  const rows = result.data || []
  const list = rows.map(row => input.scope === 'around' ? publicAround(row, actorId) : publicPost(row, actorId, input.scope))
  return { success: true, list, hasMore: rows.length === limit }
}

exports.main = async (event = {}) => {
  if (event.action !== 'list') return fail('INVALID_ACTION')
  try { return await list(event, cloud.getWXContext().OPENID) }
  catch (error) {
    console.error('公开内容列表读取失败', event.scope, error)
    return fail('READ_FAILED')
  }
}

exports._private = { list, publicPost, publicAround, escapeRegex }
