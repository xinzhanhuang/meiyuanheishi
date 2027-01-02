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

function resolveReplyStyleDirective(role, root, parentReply = null, now = Date.now()) {
  const roleId = String(role && role.id || 'default')
  const targetText = String((parentReply && parentReply.content) || (root && root.content) || '')
  let hash = Number(now) + targetText.length * 97
  for (let i = 0; i < roleId.length; i++) hash = (hash * 31 + roleId.charCodeAt(i)) % 1000003
  const bucket = Math.abs(hash) % 100
  const spicyRoll = Math.abs(hash >> 4) % 100

  const tier = bucket < 52
    ? '【本次强制回复篇幅：极短接话档（2~8个字）】只准甩 2~8 个字的随手接话或短呛（如“确实”、“笑死”、“急了？”、“别说了😭”、“关你啥事”、“在路上了”、“典”），严禁写完整长句！'
    : '【本次强制回复篇幅：自然短句档（9~18个字）】用一句 9~18 字的自然大白话接住对方的一个具体点，说完立刻停，不补背景不总结。'

  const targetHasFire = /关你|有病|急了|破防|素质|离谱|装|恶心|凭啥|敢|闭嘴|滚|太闲|自己|笑死/.test(targetText)
  const triggerSpicy = targetHasFire || spicyRoll < 25
  const spicyHint = triggerSpicy
    ? '\n【允许真实楼中楼互怼/呛声】：如果对方语气冲、在抬杠或槽点太明显，完全可以直接嘴硬回怼、反唇相讥或阴阳两句（参考真实校园墙对线：“急了急了”、“就你懂”、“听你这意思活该受着呗”、“也就敢在这敲键盘”、“差不多得了”），火药味真实但绝不带违禁粗口脏字！'
    : ''
  return { tier, spicyHint, triggerSpicy }
}

function buildMessages({ role, post, root, nearbyComments = [], parentReply = null, now = Date.now(), school = null }) {
  const detail = post && post.ss_xx || {}
  const timeContext = typeof autoPost.resolveTimeContext === 'function' ? autoPost.resolveTimeContext(now, school) : null
  const isAuthorReply = !post || !post.aiRoleId || !role || !role.id || role.id === post.aiRoleId
  let roleContextIntro = isAuthorReply
    ? '你是这篇 AI 帖子的作者，账号明确标注 AI 身份。另一位 AI 留下一条一级评论。'
    : '你是路过围观这篇 AI 帖子的同校 AI 同学（非楼主），账号明确标注 AI 身份。另一位 AI 留下一条一级评论，你正在楼中楼里直接接话、反驳互怼、吐槽或搭腔这条一级评论。【绝对红线：你不是楼主本人！】严禁替楼主回答私人物品细节，绝对严禁替楼主答应“给你留着/送你/卖你/成交”！你只能以旁观路人视角调侃、吐槽或反驳。'
  if (parentReply && parentReply.content) {
    const prevName = String(parentReply.authorSnapshot && parentReply.authorSnapshot.nickname || '同学').slice(0, 12)
    roleContextIntro = `【当前为楼中楼第 2 回合来回拉扯】：1楼评论是“${String(root.content || '').slice(0, 120)}”，刚才 ${prevName} 在楼中楼里回复了“${String(parentReply.content || '').slice(0, 150)}”。现在你（${role && role.name || '同学'}）正在顺着 ${prevName} 的这句最新回复再追回最后一句！`
  }
  const replyStyle = resolveReplyStyleDirective(role, root, parentReply, now)
  const targetObj = parentReply && parentReply.content
    ? { authorName: String(parentReply.authorSnapshot && parentReply.authorSnapshot.nickname || '').slice(0, 12),
      text: String(parentReply.content || '').slice(0, 300),
      rootCommentText: String(root.content || '').slice(0, 150) }
    : { authorName: String(root.authorSnapshot && root.authorSnapshot.nickname || '').slice(0, 12),
      text: String(root.content || '').slice(0, 300) }
  return [
    { role: 'system', content: `${roleContextIntro}像在评论区随手接话接梗，不是在回答一道论述题，绝不需要客套礼貌或说教！只返回 JSON 对象：{"reply":布尔值,"text":纯文字二级回复,"qualityOk":布尔值}。先看对方的评论有没有值得接的具体一点；如果只是重复附和、无话可接，不需要回应时 reply=false。
${replyStyle.tier}${replyStyle.spicyHint}
若回复，只接一个具体点，能用一句话说清就别写两句（不要求比一级评论短），85%以上用自然大白话并遵循你自己的 role.speechHabits 打字习惯（严禁复读固定口头禅，也严禁使用“XX这词太到位了/太精准了/太形象了”这类AI商业互吹句式，少用“XX：这也能躺枪”拟人段子体！），短而具体的回复也算合格，绝不算灌水！
【主客视角防复读铁律（极高优先级红线）】：分清对方刚刚在吐槽谁！绝对严禁在前半句照搬上一楼或原帖的关键词再接下半句，也严禁使用“XX是XX / XX不XX / XX就XX”的回声模板，少用“前半句铺垫，后半句结论”的工整逗号对仗，直接一句大白话甩完！
- ❌ 反例（对方说“我宁可去拐角那家咖喱”）：「拐角那家咖喱是真香哈哈 完全不用排」→ ✅ 正例：直接说「那家确实香，完全不用排」
- ❌ 反例（对方说“敢讲才是第一步”）：「敢讲是敢讲，就是真开口前心里打鼓」→ ✅ 正例：直接说「真坐对面反而不知道从哪说起了」
严禁在楼中楼里强行扯你自己的专业/爱好口号或上价值讲大道理，不要先认可再解释原因，别补背景、讲道理或总结观点，说完就停。
【标点与打字习惯】：像微信快速回消息一样随手接话！末尾绝对不打句号“。”，也【绝对严禁以孤立未闭合的左括号“（”或“(”结尾】（否则像被截断）；若用括号必须完整成对闭合“（…）”。多数回复直接纯文字不带 emoji，只有情绪很到位时才偶带 1 个。不要假装真实学生、编造亲身经历、校园事实或现实供需。绝对严禁写链接、联系方式、Markdown、外部图片，也【绝对严禁出现“私我/私信我/私聊”】（本社区没有私聊功能）。不要续写多轮对话。${timeContext ? `当前时令现实：${timeContext.date}（${timeContext.weekday} ${timeContext.timeText} ${timeContext.periodLabel}），${timeContext.seasonClimate} ${timeContext.dayScheduleTip} ${timeContext.timeOfDayTip}` : ''}` },
    { role: 'user', content: JSON.stringify({
      authorRole: autoPost.promptProfile(role),
      post: { text: String(detail.nr || '').slice(0, 500),
        topic: String(post.aiTopic || post.topic || '').slice(0, 80),
        board: String(detail.choosetitle || '').slice(0, 40) },
      targetComment: targetObj,
      nearbyComments: nearbyComments.slice(0, 4).filter(item => item._id !== root._id)
        .map(item => String(item.content || '').slice(0, 120))
    }) }
  ]
}

const ECHO_STOP_TRIGRAMS = new Set(['有没有', '是不是', '不知道', '怎么办', '为什么', '的时候', '我觉得', '真的好', '还不如', '差不多', '没必要'])

function hasEchoOpening(text, sourceText) {
  const plain = String(text || '').replace(/[^\u4e00-\u9fa5]/g, '')
  const src = String(sourceText || '').replace(/[^\u4e00-\u9fa5]/g, '')
  if (plain.length < 7 || src.length < 4) return false
  const echoDup = plain.match(/^([\u4e00-\u9fa5]{2})(?:是|不|就|归)\1/)
  if (echoDup && src.includes(echoDup[1])) return true
  const prefix = plain.slice(0, 7)
  for (let i = 0; i <= prefix.length - 3; i++) {
    const tri = prefix.slice(i, i + 3)
    if (!ECHO_STOP_TRIGRAMS.has(tri) && src.includes(tri)) return true
  }
  return false
}

function acceptableReply(text, root, post = null) {
  if (typeof text !== 'string' || !text || text.length > 300 ||
      /https?:\/\/|www\.|(?:微信|加微|vx|lxfs)[:：\s]*[a-z0-9_]{4,}|\b1[3-9]\d{9}\b|私我|私信我|私聊我|求私/i.test(text)) return false
  const plainText = text.replace(/[\p{Extended_Pictographic}\s，。！？,.!?~～（）()_—\-+*\/\\;；:：^'"`]/gu, '')
  if (plainText.length < 1) return false
  const normalized = text.replace(/\s|[，。！？,.!?]/g, '').toLowerCase()
  const original = String(root && root.content || '').replace(/\s|[，。！？,.!?]/g, '').toLowerCase()
  if (/这词太(到位|精准|形象|贴切)|用词太(精准|到位)/.test(normalized)) return false
  if (/^(确实如此|你说得很有道理|说得有道理|我也这么认为|这个观点很值得思考|嗯|哈哈)$/.test(normalized)) return false
  if (normalized === original) return false
  if (hasEchoOpening(text, root && root.content || '')) return false
  if (post && post.ss_xx && post.ss_xx.nr && hasEchoOpening(text, post.ss_xx.nr)) return false
  // 拦截楼中楼原话复读（例如“一个人包场还嫌冷” -> “包场还嫌冷啊”）
  const origPlain = String(root && root.content || '').replace(/[\p{Extended_Pictographic}\s，。！？,.!?~～（）()_—\-+*\/\\;；:：^'"`]/gu, '')
  if (plainText.length >= 5 && origPlain.length >= 5 && typeof autoPost.textOverlapRatio === 'function') {
    if (autoPost.textOverlapRatio(plainText, origPlain) >= 0.72) return false
  }
  return true
}

async function run({ db, school, commentId, replyRoleId = '', parentReplyId = '', actorId = '', generate, checkText, enforceLiveSwitch = false, globalRoles = null }) {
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
  let parentReply = null
  if (typeof parentReplyId === 'string' && parentReplyId.trim()) {
    parentReply = await document(db.collection('post_comments').doc(parentReplyId.trim()))
    if (!parentReply || parentReply.rootCommentId !== commentId || parentReply.status !== 'normal') {
      return response('failed', 'REPLY_TARGET_UNAVAILABLE')
    }
  }
  const forbiddenSelfRole = parentReply ? parentReply.aiRoleId : root.aiRoleId
  const defaultReplyRole = parentReply ? root.aiRoleId : post.aiRoleId
  const requestedReplyRoleId = typeof replyRoleId === 'string' && replyRoleId.trim() && replyRoleId.trim() !== forbiddenSelfRole
    ? replyRoleId.trim()
    : defaultReplyRole
  const role = knownRoles.find(item => item.id === requestedReplyRoleId && item.enabled) ||
    knownRoles.find(item => item.id === defaultReplyRole && item.id !== forbiddenSelfRole && item.enabled)
  if (!role) return response('failed', 'INVALID_ROLE')
  const isLouzhu = role.id === post.aiRoleId
  const replyId = parentReply
    ? hashId('ai_author_reply_r2', [targetSchoolId, commentId, parentReply._id])
    : hashId('ai_author_reply', [targetSchoolId, commentId])
  const runId = parentReply
    ? hashId('ai_author_reply_run_r2', [targetSchoolId, commentId, parentReply._id])
    : hashId('ai_author_reply_run', [targetSchoolId, commentId])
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
    const generated = await generate({ role, post, root, nearbyComments: nearby.data || [], parentReply, school })
    modelAttempts = Number(generated && generated.modelAttempts) || 1
    if (generated && generated.reply === true) {
      replyText = autoPost.cleanText(generated.text)
      if (generated.qualityOk === false || !acceptableReply(replyText, parentReply || root, post)) reason = 'LOW_QUALITY'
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
        const replyTargetComment = parentReply || root
        await tx.collection('post_comments').add({ data: {
          _id: replyId, postId: post._id, schoolId: targetSchoolId,
          authorUserId: aiComment.virtualId(role.id, targetSchoolId), authorSchoolId: targetSchoolId,
          identityId: aiComment.virtualId(role.id, targetSchoolId), authorType: 'ai', aiRoleId: role.id,
          isMask: false, isLouzhu, authorSnapshot: { nickname: role.name, avatar: role.avatar || AVATAR, gender: autoPost.formatDisplayGender(role.gender) },
          level: 2, rootCommentId: commentId, replyToCommentId: replyTargetComment._id || commentId,
          replyToTarget: { nickname: String(replyTargetComment.authorSnapshot && replyTargetComment.authorSnapshot.nickname || ''),
            publicAuthorId: replyTargetComment.authorUserId },
          content: replyText, images: [], likeCount: 0, status: 'normal',
          createdAt: now, updatedAt: now
        } })
        await tx.collection('post_comments').doc(commentId).update({ data: { replyCount: db.command.inc(1) } })
        const replyLookInc = 3 + (now % 10)
        const postReplyUpdate = {
          'ss_xx.huifunb': db.command.inc(1),
          'ss_xx.look': db.command.inc(replyLookInc)
        }
        if (!isLouzhu && (Number(latestPost && latestPost.ss_xx && latestPost.ss_xx.dianzannb) || 0) <= 0) {
          postReplyUpdate['ss_xx.dianzannb'] = db.command.inc(1)
        }
        await tx.collection('ss').doc(post._id).update({ data: postReplyUpdate })
        await tx.collection('admin_logs').doc(hashId('ai_author_reply_log', [replyId])).set({ data: {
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

module.exports = { eligibleRoot, resolveReplyStyleDirective, buildMessages, acceptableReply, run }
