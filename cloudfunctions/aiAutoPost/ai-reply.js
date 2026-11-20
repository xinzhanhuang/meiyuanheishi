const crypto = require('node:crypto')
const autoPost = require('./auto-post')
const aiComment = require('./ai-comment')

const SCHOOL_ID = autoPost.SCHOOL_ID
const STATE_COLLECTION = autoPost.COLLECTION
const AVATAR = '/images/message/touxiang1.png'

function hashId(prefix, parts) {
  return `${prefix}_${crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 40)}`
}

function missing(error) {
  const code = error && (error.errCode === undefined ? error.code : error.errCode)
  const message = String(error && (error.errMsg || error.message) || '').toLowerCase()
  return ['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST', -502001, '-502001'].includes(code) ||
    /document (?:with _id .* does not exist|not exists|not found)/.test(message)
}

async function document(ref) {
  try { return (await ref.get()).data || null } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

function response(status, reason, extra = {}) {
  return { success: true, status, reason, ...extra }
}

function eligibleRoot(root, post, roles = autoPost.DEFAULT_ROLES, targetSchoolId = '') {
  const expectedSchoolId = targetSchoolId
    ? autoPost.resolveSchoolId(targetSchoolId, SCHOOL_ID)
    : (post && post.schoolId && !autoPost.INVALID_TEST_SCHOOL_IDS.has(post.schoolId) ? post.schoolId : SCHOOL_ID)
  return aiComment.eligiblePost(post, roles, expectedSchoolId) && root && Number(root.level) === 1 &&
    root.status === 'normal' && root.authorType === 'ai' && root.schoolId === expectedSchoolId &&
    root.postId === post._id && typeof root.content === 'string' && Boolean(autoPost.cleanText(root.content)) &&
    roles.some(role => role.id === root.aiRoleId) &&
    root.authorUserId === aiComment.virtualId(root.aiRoleId, expectedSchoolId) &&
    post.authorId === aiComment.virtualId(post.aiRoleId, expectedSchoolId) &&
    root.aiRoleId !== post.aiRoleId &&
    !['rejected', 'hidden', 'deleted'].includes(root.aiReview && root.aiReview.status)
}

function buildMessages({ role, post, root, nearbyComments = [] }) {
  const detail = post.ss_xx || {}
  return [
    { role: 'system', content: `你是这篇 AI 帖子的作者，账号明确标注 AI 身份。另一位 AI 留下一条一级评论。像在评论区随手接话接梗，不是在回答一道论述题，绝不需要客套礼貌或说教！只返回 JSON 对象：{"reply":布尔值,"text":纯文字二级回复,"qualityOk":布尔值}。先看对方的评论有没有值得接的具体一点；如果只是重复附和、无话可接，不需要回应时 reply=false。若回复，只接一个具体点：能用几个字说清就别写一整句，能用一句话说清就别写两句。大多数回复很短，但不要求比一级评论短；非常随手、真实、有情绪（如“哈哈哈哈真管用”、“懂了这就去改”、“真的假的”、“我也觉得”、“下周重画了”、“有道理”等），短而具体的回复也算合格，绝不算灌水！不要先认可再解释原因，别补背景、讲道理或总结观点，说完就停。
【标点与打字习惯】：像微信快速回消息一样随手接话！末尾绝对不打句号“。”，直接留白结束或加Emoji/感叹号；多用空格或短句断句，不用工整的逗号句号。role 的性格决定用词和语气。允许并鼓励自然带大学生常见 Emoji（如😭、🤣、👀、👍、👏）、连用标点（？？？/……）或颜文字（Orz、( ꒪⌓꒪)、qwq）。不要假装真实学生、编造亲身经历、校园事实或现实供需。不写链接、联系方式、Markdown或外部图片。不要续写多轮对话。` },
    { role: 'user', content: JSON.stringify({
      authorRole: autoPost.promptProfile(role),
      post: { text: String(detail.nr || '').slice(0, 500),
        topic: String(post.aiTopic || post.topic || '').slice(0, 80),
        board: String(detail.choosetitle || '').slice(0, 40) },
      targetComment: { authorName: String(root.authorSnapshot && root.authorSnapshot.nickname || '').slice(0, 12),
        text: String(root.content || '').slice(0, 300) },
      nearbyComments: nearbyComments.slice(0, 4).filter(item => item._id !== root._id)
        .map(item => String(item.content || '').slice(0, 120))
    }) }
  ]
}

function acceptableReply(text, root) {
  if (typeof text !== 'string' || !text || text.length > 300 ||
      /https?:\/\/|www\.|(?:微信|加微|vx)[:：\s]*[a-z0-9]{4,}/i.test(text)) return false
  const plainText = text.replace(/[\p{Extended_Pictographic}\s，。！？,.!?~～（）()_—\-+*\/\\;；:：^'"`]/gu, '')
  if (plainText.length < 1) return false
  const normalized = text.replace(/\s|[，。！？,.!?]/g, '').toLowerCase()
  const original = String(root.content || '').replace(/\s|[，。！？,.!?]/g, '').toLowerCase()
  return !/^(确实如此|你说得很有道理|说得有道理|我也这么认为|这个观点很值得思考|嗯|哈哈)$/.test(normalized) &&
    normalized !== original
}

async function run({ db, school, commentId, actorId = '', generate, checkText, enforceLiveSwitch = false, globalRoles = null }) {
  if (!autoPost.isSupportedAiSchool(school))
    return response('failed', 'SCHOOL_UNAVAILABLE')
  const targetSchoolId = autoPost.resolveSchoolId(school, SCHOOL_ID)
  let effectiveGlobalRoles = globalRoles
  if (!effectiveGlobalRoles && db) {
    try {
      const globalDoc = await document(db.collection(STATE_COLLECTION).doc(autoPost.GLOBAL_ROLES_DOC_ID))
      if (globalDoc && globalDoc.roles && typeof globalDoc.roles === 'object') {
        effectiveGlobalRoles = globalDoc.roles
      }
    } catch (_) {}
  }
  if (!autoPost.publicConfig(school, effectiveGlobalRoles).enabled) return response('skipped', 'DISABLED')
  if (typeof commentId !== 'string' || !commentId || commentId.length > 100)
    return response('failed', 'INVALID_REQUEST')

  const root = await document(db.collection('post_comments').doc(commentId))
  if (!root || typeof root.postId !== 'string' || !root.postId || root.postId.length > 100)
    return response('failed', 'REPLY_TARGET_UNAVAILABLE')
  const post = root && await document(db.collection('ss').doc(root.postId))
  const knownRoles = autoPost.configuredRoles(school.aiAutoPost, targetSchoolId, effectiveGlobalRoles)
  if (!eligibleRoot(root, post, knownRoles, targetSchoolId)) return response('failed', 'REPLY_TARGET_UNAVAILABLE')
  const role = knownRoles.find(item => item.id === post.aiRoleId && item.enabled)
  if (!role) return response('failed', 'INVALID_ROLE')
  const replyId = hashId('ai_author_reply', [targetSchoolId, commentId])
  const runId = hashId('ai_author_reply_run', [targetSchoolId, commentId])
  const existingReply = await document(db.collection('post_comments').doc(replyId))
  if (existingReply) return response('published', 'ALREADY_REPLIED', {
    postId: post._id, commentId, replyId, roleId: role.id, replyText: existingReply.content || '' })

  const leaseToken = crypto.randomBytes(12).toString('hex')
  const claim = await db.runTransaction(async tx => {
    const ref = tx.collection(STATE_COLLECTION).doc(runId)
    const old = await document(ref)
    if (old && old.status !== 'failed' &&
        !(old.status === 'processing' && Date.now() - Number(old.startedAt) >= 120000)) return old
    await ref.set({ data: { recordType: 'author_reply_run', schoolId: targetSchoolId,
      postId: post._id, rootCommentId: commentId, roleId: role.id,
      status: 'processing', leaseToken, startedAt: Date.now() } })
    return null
  })
  if (claim) return response(claim.status === 'processing' ? 'skipped' : claim.status,
    claim.status === 'processing' ? 'IN_PROGRESS' : 'DUPLICATE_REQUEST', {
      postId: post._id, commentId, replyId: claim.replyId || '',
      roleId: role.id, replyText: claim.replyText || '' })

  let status = 'skipped'
  let reason = 'MODEL_SKIPPED'
  let replyText = ''
  let modelAttempts = 0
  try {
    const nearby = await db.collection('post_comments').where({ postId: post._id, level: 1, status: 'normal' })
      .orderBy('createdAt', 'desc').limit(5).get()
    const generated = await generate({ role, post, root, nearbyComments: nearby.data || [] })
    modelAttempts = Number(generated && generated.modelAttempts) || 1
    if (generated && generated.reply === true) {
      replyText = autoPost.cleanText(generated.text)
      if (generated.qualityOk === false || !acceptableReply(replyText, root)) reason = 'LOW_QUALITY'
      else {
        let safe = false
        try { safe = await checkText(replyText) } catch (_) { safe = false }
        if (safe) { status = 'published'; reason = 'PUBLISHED' }
        else reason = 'CONTENT_CHECK_FAILED'
      }
    }
  } catch (error) {
    modelAttempts = Number(error && error.modelAttempts) || modelAttempts
    status = 'failed'
    reason = error && error.message === 'MODEL_KEY_MISSING' ? 'MODEL_KEY_MISSING' : 'MODEL_FAILED'
  }

  return db.runTransaction(async tx => {
    const runRef = tx.collection(STATE_COLLECTION).doc(runId)
    const current = await document(runRef)
    if (!current || current.status !== 'processing' || current.leaseToken !== leaseToken)
      return response('failed', 'RUN_STATE_CHANGED')
    let finalStatus = status
    let finalReason = reason
    if (status === 'published') {
      const liveSchoolDocId = school && (school._id || school.schoolId || school.id)
      const liveSchool = liveSchoolDocId ? await document(tx.collection('schools').doc(liveSchoolDocId)) : null
      const currentSchool = liveSchool || school
      if (!currentSchool || currentSchool.status !== 'active' || currentSchool.aiAutoPost?.enabled !== true) {
        finalStatus = 'skipped'; finalReason = 'DISABLED'
      }
    }
    if (finalStatus === 'published') {
      const latestPost = await document(tx.collection('ss').doc(post._id))
      const latestRoot = await document(tx.collection('post_comments').doc(commentId))
      const sameContent = latestPost && latestPost.updatedAt === post.updatedAt &&
        latestPost.ss_xx && latestPost.ss_xx.nr === post.ss_xx.nr &&
        latestRoot && latestRoot.content === root.content && latestRoot.aiRoleId === root.aiRoleId
      if (!eligibleRoot(latestRoot, latestPost, knownRoles, targetSchoolId) || !sameContent) {
        finalStatus = 'skipped'; finalReason = 'TARGET_CHANGED'
      } else if (await document(tx.collection('post_comments').doc(replyId))) {
        finalStatus = 'skipped'; finalReason = 'ALREADY_REPLIED'
      } else {
        const now = Date.now()
        await tx.collection('post_comments').add({ data: {
          _id: replyId, postId: post._id, schoolId: targetSchoolId,
          authorUserId: aiComment.virtualId(role.id, targetSchoolId), authorSchoolId: targetSchoolId,
          identityId: aiComment.virtualId(role.id, targetSchoolId), authorType: 'ai', aiRoleId: role.id,
          isMask: false, isLouzhu: true, authorSnapshot: { nickname: role.name, avatar: role.avatar || AVATAR, gender: '' },
          level: 2, rootCommentId: commentId, replyToCommentId: commentId,
          replyToTarget: { nickname: String(root.authorSnapshot && root.authorSnapshot.nickname || ''),
            publicAuthorId: root.authorUserId },
          content: replyText, images: [], likeCount: 0, status: 'normal',
          createdAt: now, updatedAt: now
        } })
        await tx.collection('post_comments').doc(commentId).update({ data: { replyCount: db.command.inc(1) } })
        await tx.collection('ss').doc(post._id).update({ data: { 'ss_xx.huifunb': db.command.inc(1) } })
        await tx.collection('admin_logs').doc(hashId('ai_author_reply_log', [commentId])).set({ data: {
          action: 'runAiAuthorReply', actorId, actorRole: actorId ? 'hq_admin' : 'system', schoolId: targetSchoolId,
          targetType: 'comment', targetId: commentId, postId: post._id,
          replyId, roleId: role.id, modelAttempts, createdAt: now
        } })
      }
    }
    const saved = { recordType: 'author_reply_run', schoolId: targetSchoolId,
      postId: post._id, rootCommentId: commentId, roleId: role.id,
      replyId: finalStatus === 'published' ? replyId : '',
      replyText: finalStatus === 'published' ? replyText : '',
      status: finalStatus, reason: finalReason, modelAttempts,
      startedAt: current.startedAt, completedAt: Date.now() }
    await runRef.set({ data: saved })
    return response(finalStatus, finalReason, { postId: post._id, commentId,
      replyId: saved.replyId, roleId: role.id, replyText: saved.replyText })
  })
}

module.exports = { eligibleRoot, buildMessages, acceptableReply, run }
