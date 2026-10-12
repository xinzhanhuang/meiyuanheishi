const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

async function currentUser(openid) {
  if (!openid) return null
  const result = await db.collection('users').where({ _openid: openid }).limit(1).get()
  return result.data && result.data[0] || null
}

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
  if (!userId) return null
  let result
  try {
    result = await db.collection('user_restrictions').where({ userId, active: true }).limit(100).get()
  } catch (error) {
    return null
  }
  const now = Date.now()
  return (result.data || []).find(item => (item.scopeSchoolId === '*' || !item.scopeSchoolId) && ['global_ban', 'emergency_freeze'].includes(item.type) && (!Number(item.expiresAt) || Number(item.expiresAt) > now)) || null
}

async function legacyVote(event) {
  if (!event.id || !event.itemid) {
    return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: 'Missing vote target' }
  }
  const postResult = await db.collection('ss').doc(event.itemid).get()
  if (!postResult.data) return { success: false, errCode: 'POST_NOT_FOUND', errMsg: 'Post not found' }
  const schoolId = getPostSchoolId(postResult.data)
  if (!matchesSchoolContext(event, schoolId)) return { success: false, errCode: 'SCHOOL_MISMATCH', errMsg: 'School mismatch' }
  const optionResult = await db.collection('VoteOption').doc(event.id).get()
  if (!optionResult.data || optionResult.data.id !== event.itemid) {
    return { success: false, errCode: 'OPTION_MISMATCH', errMsg: 'Vote option does not belong to post' }
  }
  const results = await Promise.all([
    db.collection('VoteOption').doc(event.id).update({ data: { voteNumber: _.inc(1) } }),
    db.collection('ss').doc(event.itemid).update({ data: { votepeopleNumber: _.inc(1) } })
  ])
  return { success: true, legacy: true, schoolId, stats: results.map((result) => result.stats) }
}

async function getVoteState(event) {
  if (!event.itemid) {
    return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: 'Missing post id' }
  }
  const postResult = await db.collection('ss').doc(event.itemid).get()
  if (!postResult.data) return { success: false, errCode: 'POST_NOT_FOUND', errMsg: 'Post not found' }
  const schoolId = getPostSchoolId(postResult.data)
  if (!matchesSchoolContext(event, schoolId)) return { success: false, errCode: 'SCHOOL_MISMATCH', errMsg: 'School mismatch' }
  const openid = cloud.getWXContext().OPENID
  const actor = await currentUser(openid)
  const optionResult = await db.collection('VoteOption').where({ id: event.itemid }).get()
  const recordResult = actor && actor.userId
    ? await db.collection('VoteRecord').where({ voteItemId: event.itemid, voterId: actor.userId }).get()
    : { data: [] }
  return {
    success: true,
    options: optionResult.data || [],
    record: recordResult.data && recordResult.data[0] ? recordResult.data[0] : null,
    schoolId
  }
}

exports.main = async (event = {}) => {
  if (event.action === 'getVoteState') return getVoteState(event)
  const openid = cloud.getWXContext().OPENID
  const actor = await currentUser(openid)
  if (actor && await activeGlobalRestriction(actor.userId)) return { success: false, code: 'ACCOUNT_RESTRICTED', errCode: 'ACCOUNT_RESTRICTED', errMsg: 'Account restricted' }
  // 当前小程序统一使用事务投票协议；旧直写计数入口无法保证用户唯一性。
  if (event.actionVersion !== 2) return { success: false, errCode: 'VOTE_CLIENT_UPGRADE_REQUIRED', errMsg: '请更新小程序后投票' }

  const optionId = event.id
  const itemId = event.itemid
  const voteNumber = Number(event.voteNumber || 1)
  const colorIndex = Number(event.colorIndex)
  if (!openid) return { success: false, errCode: 'UNAUTHENTICATED', errMsg: 'Missing OPENID' }
  if (!actor || !actor.userId) return { success: false, errCode: 'USER_ID_MISSING', errMsg: 'User identity is unavailable' }
  if (!optionId || !itemId || !Number.isInteger(voteNumber) || voteNumber < 1) {
    return { success: false, errCode: 'INVALID_ARGUMENT', errMsg: 'Invalid vote payload' }
  }

  return db.runTransaction(async (transaction) => {
    const postResult = await transaction.collection('ss').doc(itemId).get()
    const optionResult = await transaction.collection('VoteOption').doc(optionId).get()
    const recordResult = await transaction.collection('VoteRecord').where({
      voteItemId: itemId,
      voterId: actor.userId
    }).get()
    const post = postResult.data
    const option = optionResult.data
    if (!post) return { success: false, errCode: 'POST_NOT_FOUND', errMsg: 'Post not found' }
    const schoolId = getPostSchoolId(post)
    if (!matchesSchoolContext(event, schoolId)) {
      return { success: false, errCode: 'SCHOOL_MISMATCH', errMsg: 'School mismatch' }
    }
    const usedVotes = recordResult.data.reduce((total, record) => total + Number(record.voteNumber || 0), 0)
    const voteLimit = Number(post.voteNumberPerPerson || 1)

    if (!option || option.id !== itemId) {
      return { success: false, errCode: 'OPTION_MISMATCH', errMsg: 'Vote option does not belong to post' }
    }
    if (usedVotes + voteNumber > voteLimit) {
      return { success: false, errCode: 'ALREADY_VOTED', errMsg: 'Vote limit reached' }
    }

    await transaction.collection('VoteRecord').add({
      data: {
        voteTime: db.serverDate(),
        voteItemId: itemId,
        schoolId,
        voteOptionId: optionId,
        voterId: actor.userId,
        voteNumber,
        colorIndex: Number.isInteger(colorIndex) ? colorIndex : 0
      }
    })
    await transaction.collection('VoteOption').doc(optionId).update({ data: { voteNumber: _.inc(voteNumber) } })
    await transaction.collection('ss').doc(itemId).update({ data: { votepeopleNumber: _.inc(voteNumber) } })

    return { success: true, remaining: voteLimit - usedVotes - voteNumber }
  })
}
