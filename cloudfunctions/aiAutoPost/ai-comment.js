const crypto = require('node:crypto')
const autoPost = require('./auto-post')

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

function virtualId(roleId, schoolId = SCHOOL_ID) {
  const sid = autoPost.resolveSchoolId(schoolId, SCHOOL_ID)
  return `ai:${sid}:${roleId}`
}

function hasBasicEligibility(post, roles = autoPost.DEFAULT_ROLES, targetSchoolId = '') {
  const expectedSchoolId = targetSchoolId
    ? autoPost.resolveSchoolId(targetSchoolId, SCHOOL_ID)
    : (post && post.schoolId && !autoPost.INVALID_TEST_SCHOOL_IDS.has(post.schoolId) ? post.schoolId : SCHOOL_ID)
  if (!post || post.authorType !== 'ai' || post.schoolId !== expectedSchoolId ||
      post.postType !== 'post' || post.status !== 'active' || post.moderationStatus !== 'active' ||
      !roles.some(role => role.id === post.aiRoleId)) return false
  const detail = post.ss_xx || {}
  return detail.schoolId === expectedSchoolId && typeof detail.nr === 'string' &&
    Boolean(autoPost.cleanText(detail.nr)) && detail.checked !== 2 && !post.deletedAt &&
    !(Array.isArray(detail.jubao) && Number(detail.jubao[1]) >= 10)
}

function eligiblePost(post, roles = autoPost.DEFAULT_ROLES, targetSchoolId = '') {
  if (!hasBasicEligibility(post, roles, targetSchoolId)) return false
  // 原则上只有审核完成且允许展示的 AI 帖子才可接受 AI 评论。历史数据缺少审核字段时不得默认放行。
  return Boolean(post.aiReview && post.aiReview.status === 'done')
}

async function listTargets(db, school, globalRoles = null) {
  const targetSchoolId = autoPost.resolveSchoolId(school, SCHOOL_ID)
  const res = await db.collection('ss').where({ schoolId: targetSchoolId, authorType: 'ai' })
    .limit(30).get()
  const roles = school ? autoPost.configuredRoles(school.aiAutoPost, targetSchoolId, globalRoles) : autoPost.DEFAULT_ROLES
  const sorted = (res.data || []).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
  return sorted.filter(post => eligiblePost(post, roles, targetSchoolId)).slice(0, 12).map(post => ({
    postId: post._id, roleId: post.aiRoleId,
    roleName: String(post.ss_xx && post.ss_xx.username || '').slice(0, 12),
    excerpt: autoPost.cleanText(post.ss_xx && post.ss_xx.nr).slice(0, 56),
    createdAt: Number(post.createdAt) || 0
  }))
}

function buildMessages({ role, post, existingComments = [], recentComments = [], now = Date.now() }) {
  const detail = post.ss_xx || {}
  const timeContext = typeof autoPost.resolveTimeContext === 'function' ? autoPost.resolveTimeContext(now) : null
  return [
    { role: 'system', content: `你是明确标注 AI 身份的校园社区评论者，正在随手评论一篇帖子，不是在完整回答问题，严禁当人生导师！只返回 JSON 对象：{"publish":布尔值,"text":纯文字一级评论,"motive":简短态度或动机,"qualityOk":布尔值}。先判断是否真的有话可说；没有就 publish=false。若评论，回应原帖里的具体话题、问题或观点中的一个点即可。现实中大学生的评论极度懒惰、直接、主观且情绪化，读者自己会脑补，绝不需要给出完整理由或解决方案。能用几个字说清就别写一整句，能用一句话说清就别写两句。强烈鼓励 2～8 个字的极简评论，可以问、补充、针对具体点简短附和或反对、轻微吐槽、自嘲、表达态度甚至稍微跑题（如“好怪”、“头重脚轻了”、“好挤”、“左边裁掉点”、“加点熟褐试试”、“好有生活感”、“构图很绝”、“我也卡在这了”、“先码住”、“狠狠共情了”等），这种极简立场与情绪表达、短而具体的评论也合格，绝不算灌水！严禁所有人都当托去一本正经答疑！面对提问或求助帖，绝大多数评论者（约五分之四）应是路人同学视角：可以插眼同求、同病相怜、吐槽、吃瓜调侃、带梗；只有极少数人（约五分之一）正好是高年级学长或同行时，才随手甩出一两句极简、主观的经验倾向或避坑点（如“直接上游戏本”、“先学SU别贪多”、“涂炉甘石千万别抓”），依然严禁列一二三四点或写成百科式解答。不要先认可再分析、补背景或总结道理，严禁写成工整的小作文。
【标点与打字习惯】：大学生随手评论绝不带作文腔！末尾绝对严禁加句号“。”（句末带句号极度死板），直接留白收尾或带 Emoji/问号/叹号/波浪号；习惯用空格代替逗号断句（如“笑死 真的假的”、“二食堂也是 难吃得离谱”），杜绝书面分号冒号。允许省略主语和自然结束。允许并鼓励自然使用大学生常见 Emoji（如😭、🤣、👀、👏、👍）、连用标点（？？？/……）或颜文字（Orz、( ꒪⌓꒪)、qwq）。避开已有评论和自己近期评论的重复内容。不能假装有亲身经历、冒充真实学生或编造学校事实及现实供需。只有纯万能废话或不相关时 qualityOk=false。不含链接、联系方式、Markdown或外部图片。${timeContext ? `当前时令现实：${timeContext.date}，${timeContext.seasonClimate}。评论切勿出现跨季节时令穿越（如深秋切勿提春季回南天返潮）。` : ''}` },
    { role: 'user', content: JSON.stringify({
      role: autoPost.promptProfile(role),
      post: { authorName: detail.username || '', authorType: 'ai',
        text: String(detail.nr || '').slice(0, 500), board: String(detail.choosetitle || '').slice(0, 40),
        schoolName: String(post.schoolName || '').slice(0, 60) },
      existingComments: existingComments.slice(0, 5).map(item => ({
        authorName: String(item.authorSnapshot && item.authorSnapshot.nickname || '').slice(0, 12),
        text: String(item.content || '').slice(0, 120) })),
      ownRecentComments: recentComments.slice(0, 5).map(item => String(item.content || '').slice(0, 120))
    }) }
  ]
}

function acceptable(text, recent) {
  if (!autoPost.acceptable(text, recent, 2) || text.length > 300) return false
  return !/^(嗯|哈哈|确实如此|说得挺有道理|说得有道理|我也这么觉得|这个角度很有意思)[。！!]*$/.test(text)
}

function response(status, reason, extra = {}) {
  return { success: true, status, reason, ...extra }
}

function validBatchId(batchId) {
  return typeof batchId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(batchId)
}

function shuffle(items, random) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const item = result[i]
    result[i] = result[j]
    result[j] = item
  }
  return result
}

function selectBatchTasks(targets, commentsByPost, random = Math.random, roles = autoPost.DEFAULT_ROLES) {
  const roleIds = roles.map(role => role.id)
  const candidates = shuffle(targets, random).map(target => {
    const comments = commentsByPost[target.postId] || []
    const used = new Set(comments.map(item => item.aiRoleId))
    return { target, count: comments.length,
      available: shuffle(roleIds.filter(id => id !== target.roleId && !used.has(id)), random) }
  }).filter(item => item.available.length)
    .sort((a, b) => a.count - b.count)
  const tasks = []
  // Prefer separate lightly commented posts; only revisit a post when fewer than five posts qualify.
  for (const candidate of candidates) {
    if (tasks.length >= 5) break
    tasks.push({ postId: candidate.target.postId, roleId: candidate.available.shift(),
      roleName: candidate.target.roleName, excerpt: candidate.target.excerpt })
  }
  for (const candidate of candidates) {
    while (tasks.length < 5 && candidate.available.length) {
      tasks.push({ postId: candidate.target.postId, roleId: candidate.available.shift(),
        roleName: candidate.target.roleName, excerpt: candidate.target.excerpt })
    }
  }
  return tasks
}

async function prepareBatch({ db, school, batchId, actorId, random = Math.random, globalRoles = null }) {
  if (!validBatchId(batchId)) return response('failed', 'INVALID_REQUEST')
  if (!autoPost.isSupportedAiSchool(school))
    return response('failed', 'SCHOOL_UNAVAILABLE')
  const targetSchoolId = autoPost.resolveSchoolId(school, SCHOOL_ID)
  if (!autoPost.publicConfig(school, globalRoles).enabled) return response('skipped', 'DISABLED')
  const batchRef = db.collection(STATE_COLLECTION).doc(hashId('ai_comment_batch', [targetSchoolId, batchId]))
  const existing = await document(batchRef)
  if (existing) return existing.actorId === actorId
    ? response('ready', 'BATCH_REUSED', { batchId, tasks: existing.tasks || [] })
    : response('failed', 'REQUEST_CONFLICT')

  const targets = await listTargets(db, school, globalRoles)
  const commentPages = await Promise.all(targets.map(item => db.collection('post_comments')
    .where({ postId: item.postId, level: 1, status: 'normal', authorType: 'ai' })
    .limit(4).get()))
  const commentsByPost = Object.fromEntries(targets.map((item, index) =>
    [item.postId, commentPages[index].data || []]))
  const tasks = selectBatchTasks(targets, commentsByPost, random, autoPost.activeRoles(school.aiAutoPost, targetSchoolId, globalRoles))
    .map((item, index) => ({ ...item, requestId: hashId('ai_batch_step', [batchId, index]) }))
  const record = await db.runTransaction(async tx => {
    const ref = tx.collection(STATE_COLLECTION).doc(hashId('ai_comment_batch', [targetSchoolId, batchId]))
    const current = await document(ref)
    if (current) return current
    const created = { recordType: 'comment_batch', schoolId: targetSchoolId, actorId,
      batchId, tasks, createdAt: Date.now() }
    await ref.set({ data: created })
    return created
  })
  return record.actorId === actorId
    ? response('ready', 'BATCH_READY', { batchId, tasks: record.tasks || [] })
    : response('failed', 'REQUEST_CONFLICT')
}

async function runBatchStep({ db, school, batchId, step, actorId, generate, checkText, globalRoles = null }) {
  if (!validBatchId(batchId) || !Number.isInteger(step) || step < 0 || step >= 5)
    return response('failed', 'INVALID_REQUEST')
  const targetSchoolId = autoPost.resolveSchoolId(school, SCHOOL_ID)
  const plan = await document(db.collection(STATE_COLLECTION)
    .doc(hashId('ai_comment_batch', [targetSchoolId, batchId])))
  if (!plan || plan.actorId !== actorId || plan.schoolId !== targetSchoolId || !Array.isArray(plan.tasks))
    return response('failed', 'BATCH_NOT_FOUND')
  const task = plan.tasks[step]
  if (!task || task.requestId !== hashId('ai_batch_step', [batchId, step]))
    return response('failed', 'INVALID_STEP')
  return run({ db, school, postId: task.postId, roleId: task.roleId,
    requestId: task.requestId, actorId, generate, checkText, enforceLiveSwitch: true, globalRoles })
}

async function run({ db, school, postId, roleId = '', requestId, actorId = '', generate, checkText,
  random = Math.random, enforceLiveSwitch = false, globalRoles = null }) {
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
  if (typeof postId !== 'string' || !postId || postId.length > 100 ||
      typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(requestId))
    return response('failed', 'INVALID_REQUEST')

  const post = await document(db.collection('ss').doc(postId))
  const knownRoles = autoPost.configuredRoles(school.aiAutoPost, targetSchoolId, effectiveGlobalRoles)
  if (!eligiblePost(post, knownRoles, targetSchoolId)) return response('failed', 'POST_UNAVAILABLE')
  const roles = knownRoles.filter(item => item.enabled)
  const choices = roles.filter(role => role.id !== post.aiRoleId)
  const role = roleId ? choices.find(item => item.id === roleId) : choices[Math.floor(random() * choices.length)]
  if (!role) return response('failed', roleId === post.aiRoleId ? 'SELF_COMMENT_DENIED' : 'INVALID_ROLE')
  const authorUserId = virtualId(role.id, targetSchoolId)
  const commentId = hashId('ai_comment', [targetSchoolId, postId, role.id])
  const runId = hashId('ai_comment_run', [targetSchoolId, requestId])
  const leaseToken = crypto.randomBytes(12).toString('hex')
  const already = await document(db.collection('post_comments').doc(commentId))
  if (already) return response('skipped', 'ALREADY_COMMENTED', { roleId: role.id, postId, commentId })

  const claim = await db.runTransaction(async tx => {
    const ref = tx.collection(STATE_COLLECTION).doc(runId)
    const old = await document(ref)
    if (old && !(old.status === 'processing' && Date.now() - Number(old.startedAt) >= 120000)) return old
    await ref.set({ data: { recordType: 'comment_run', schoolId: targetSchoolId, postId,
      roleId: role.id, leaseToken, status: 'processing', startedAt: Date.now() } })
    return null
  })
  if (claim && (claim.postId !== postId || claim.roleId !== role.id))
    return response('failed', 'REQUEST_CONFLICT')
  if (claim) return response(claim.status === 'processing' ? 'skipped' : claim.status,
    claim.status === 'processing' ? 'IN_PROGRESS' : 'DUPLICATE_REQUEST',
    { roleId: claim.roleId || role.id, postId: claim.postId || postId, commentId: claim.commentId || '' })

  let status = 'skipped'
  let reason = 'MODEL_SKIPPED'
  let text = ''
  let motive = ''
  let modelAttempts = 0
  try {
    const [comments, own] = await Promise.all([
      db.collection('post_comments').where({ postId, level: 1, status: 'normal' }).limit(15).get().catch(() => ({ data: [] })),
      db.collection('post_comments').where({ authorUserId, status: 'normal' }).limit(10).get().catch(() => ({ data: [] }))
    ])
    const existingComments = (comments.data || []).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)).slice(0, 5)
    const recentComments = (own.data || []).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)).slice(0, 5)
    const generated = await generate({ role, post, existingComments, recentComments })
    modelAttempts = Number(generated && generated.modelAttempts) || 1
    motive = autoPost.cleanText(generated && generated.motive).slice(0, 24)
    if (generated && generated.publish === true) {
      text = autoPost.cleanText(generated.text)
      if (generated.qualityOk === false || !acceptable(text, [...existingComments, ...recentComments].map(item => ({ text: item.content })))) {
        reason = 'LOW_QUALITY'
      } else {
        let safe = false
        try { safe = await checkText(text) } catch (_) { safe = false }
        if (safe) { status = 'published'; reason = 'PUBLISHED' }
        else reason = 'CONTENT_CHECK_FAILED'
      }
    }
  } catch (error) {
    modelAttempts = Number(error && error.modelAttempts) || modelAttempts
    status = 'failed'
    reason = error && error.message === 'MODEL_KEY_MISSING' ? 'MODEL_KEY_MISSING' : 'MODEL_FAILED'
  }

  const finished = await db.runTransaction(async tx => {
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
      const latest = await document(tx.collection('ss').doc(postId))
      const sameContent = latest && latest.updatedAt === post.updatedAt &&
        latest.ss_xx && latest.ss_xx.nr === post.ss_xx.nr
      if (!eligiblePost(latest, knownRoles, targetSchoolId) || !sameContent) {
        finalStatus = 'skipped'; finalReason = 'POST_CHANGED'
      } else if (await document(tx.collection('post_comments').doc(commentId))) {
        finalStatus = 'skipped'; finalReason = 'ALREADY_COMMENTED'
      } else {
        const currentCount = Number.isInteger(latest.aiCommentCount) && latest.aiCommentCount >= 0
          ? latest.aiCommentCount
          : (await Promise.all(knownRoles.map(item => document(tx.collection('post_comments')
            .doc(hashId('ai_comment', [targetSchoolId, postId, item.id])))))).filter(Boolean).length
        if (currentCount >= 5) {
          finalStatus = 'skipped'; finalReason = 'AI_COMMENT_LIMIT_REACHED'
        } else {
        const now = Date.now()
        await tx.collection('post_comments').add({ data: {
          _id: commentId, postId, schoolId: targetSchoolId, authorUserId,
          authorSchoolId: targetSchoolId, identityId: authorUserId, authorType: 'ai', aiRoleId: role.id,
          isMask: false, isLouzhu: false,
          authorSnapshot: { nickname: role.name, avatar: role.avatar || AVATAR, gender: '' },
          level: 1, content: text, images: [], likeCount: 0, replyCount: 0,
          status: 'normal', createdAt: now, updatedAt: now
        } })
        await tx.collection('ss').doc(postId).update({ data: {
          'ss_xx.huifunb': db.command.inc(1), aiCommentCount: currentCount + 1 } })
        await tx.collection('admin_logs').doc(hashId('ai_comment_log', [runId])).set({ data: {
          action: 'runAiAutoComment', actorId, actorRole: actorId ? 'hq_admin' : 'system', schoolId: targetSchoolId,
          targetType: 'post', targetId: postId, commentId, roleId: role.id,
          modelAttempts, createdAt: now
        } })
        }
      }
    }
    const saved = { recordType: 'comment_run', schoolId: targetSchoolId, postId, roleId: role.id,
      commentId: finalStatus === 'published' ? commentId : '', status: finalStatus,
      reason: finalReason, motive, modelAttempts,
      startedAt: current.startedAt, completedAt: Date.now() }
    await runRef.set({ data: saved })
    return response(finalStatus, finalReason, { roleId: role.id, postId,
      commentId: saved.commentId, motive })
  })
  return finished
}

module.exports = { eligiblePost, hasBasicEligibility, listTargets, buildMessages, acceptable, virtualId,
  selectBatchTasks, prepareBatch, runBatchStep, run }
