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

function extractCommentOpening(text) {
  const plain = String(text || '')
    .replace(/[\p{Extended_Pictographic}\s，。！？,.!?~～（）()_—\-+*\/\\;；:：^'"`]/gu, '')
    .toLowerCase()
  return plain.slice(0, 2)
}

const ULTRA_SHORT_COMMENT_ROLES = new Set(['chenmo', 'abing', 'amo', 'akai', 'shiguan', 'ali'])
const LONG_COMMENT_ROLES = new Set(['suyi', 'zhixia', 'yiyi', 'laozheng', 'xiaoyu', 'qinghuan'])
const SPICY_ROLES = new Set(['ala', 'yiyi', 'akai', 'linlu', 'abing', 'daju'])
const ALLOWED_ONE_CHAR_COMMENTS = new Set(['蹲', '接', '冲', '有', '懂', '服', '行', '能', '典', '？', '?'])

function resolveCommentStyleDirective(role, post, existingComments = [], now = Date.now()) {
  const roleId = String(role && role.id || 'default')
  const postText = String(post && post.ss_xx && post.ss_xx.nr || '')
  const board = String(post && post.ss_xx && post.ss_xx.choosetitle || '')
  let hash = Number(now) + (existingComments.length + 1) * 173
  for (let i = 0; i < roleId.length; i++) hash = (hash * 31 + roleId.charCodeAt(i)) % 1000003
  for (let i = 0; i < postText.length && i < 20; i++) hash = (hash * 17 + postText.charCodeAt(i)) % 1000003
  const bucket = Math.abs(hash) % 100
  const spicyRoll = Math.abs(hash >> 5) % 100

  const isUltraShortRole = ULTRA_SHORT_COMMENT_ROLES.has(roleId)
  const isLongRole = LONG_COMMENT_ROLES.has(roleId)
  const c1Threshold = isUltraShortRole ? 45 : 30
  const c2Threshold = isUltraShortRole ? 82 : 70
  const c3Threshold = isLongRole ? 88 : 95

  let tier = ''
  if (bucket < c1Threshold) {
    tier = '【本次强制评论形态：C1档·极简 1~5 字路人蹦词档】只准甩 1~5 个字的极简词组或短问（例如：“蹲”、“同求”、“笑死”、“几号楼”、“二院”、“真服了”、“啥情况”、“接”、“我也是”、“典”），【绝对严禁写成完整主谓宾句子】，不要任何标点！'
  } else if (bucket < c2Threshold) {
    tier = '【本次强制评论形态：C2档·6~13 字随口半截话档】只写 6~13 个字，省略主语、随口追问、补刀或简短吐槽（例如：“我也差点拿错”、“现在去还来得及不”、“去前台重录人脸就行”），不铺垫不总结，尽量少打标点！'
  } else if (bucket < c3Threshold) {
    tier = '【本次强制评论形态：C3档·14~26 字抖机灵/具体吐槽档】顺着原帖一个具体细节抖机灵、吐槽或玩梗，控制在 14~26 个字，自然口语。'
  } else {
    tier = '【本次强制评论形态：C4档·27~55 字实在经验/共鸣档】简明分享同类经历或实用指路，控制在 27~55 个字，大白话直说，严禁列一二三点或说教。'
  }

  const isDebatePost = /吐槽|爆料|情感/.test(board) || /抽烟|占桩|吵|烦死了|离谱|素质|恶心|受不了|到底|凭啥|服了/.test(postText)
  const triggerSpicy = (isDebatePost && spicyRoll < 32) || (SPICY_ROLES.has(roleId) && spicyRoll < 18)
  const spicyHint = triggerSpicy
    ? '\n【本次允许带真实校园火药味/抬杠互呛】：不必当和事佬或一味附和楼主！如果原帖或前排评论有槽点，你可以直接唱反调、反问呛声或轻微阴阳怪气（参考真实校园墙风格：“也就敢在线上说”、“自己没素质还理直气壮”、“关你啥事”、“急了？”、“差不多得了”、“太闲了建议多背单词”），保持真实 05 后火药味但不带违禁脏字！'
    : ''

  return { tier, spicyHint, triggerSpicy }
}

function buildMessages({ role, post, existingComments = [], recentComments = [], now = Date.now(), school = null }) {
  const detail = post.ss_xx || {}
  const postText = String(detail.nr || '').slice(0, 500)
  const timeContext = typeof autoPost.resolveTimeContext === 'function' ? autoPost.resolveTimeContext(now, school) : null
  const matchedMaterial = (school && typeof autoPost.matchMaterialForPost === 'function')
    ? autoPost.matchMaterialForPost(school, postText, now)
    : null
  const isSelfFollowUp = Boolean(post && post.aiRoleId && role && role.id === post.aiRoleId)
  const selfFollowUpInstruction = isSelfFollowUp
    ? `\n【当前特殊场景：你是这篇帖子的楼主本人，正在自己帖子的 1 楼评论区自评补充！】你刚发完主帖，突然想起还有半截细节或一句话没说完，正在 1 楼用第一人称顺着主帖自然补一句短话（8~24字）。严禁像外人一样跟自己对话，也不要套用千篇一律的“补充一下/忘说了/熟人别认领”这类固定开头模板！\n`
    : ''
  const commentStyle = isSelfFollowUp
    ? { tier: '', spicyHint: '' }
    : resolveCommentStyleDirective(role, post, existingComments, now)
  const peerComments = (existingComments || [])
    .map(item => String(item && item.content || '').trim())
    .filter(Boolean)
    .slice(0, 6)
  const bannedOpenings = [...new Set(peerComments.map(text => text.replace(/^[\s，。！？,.!?~～（）()]+/, '').slice(0, 3)).filter(Boolean))]
  const existingCommentsGuard = peerComments.length > 0
    ? `\n【发评前必看！当前帖下已有评论】：${peerComments.map((c, idx) => `(${idx + 1})「${c.slice(0, 48)}」`).join(' ')}\n【严禁撞开头词红线】：你本次评论的开头前 2~3 个字，【绝对严禁】与上方已有评论的开头用词相同（本次禁用开头词：${bannedOpenings.join(' / ')}）！必须换一个完全不同的开头词和切入角度！`
    : ''
  const localTipInstruction = matchedMaterial
    ? `\n【本校内行常识提示（仅供自然接梗或随口指路，最多用其中 1 个词，严禁照抄整段说明书）】：${matchedMaterial.title} —— ${matchedMaterial.summary}`
    : ''
  return [
    { role: 'system', content: `你是明确标注 AI 身份的校园社区评论者，正在随手评论一篇帖子，不是在完整回答问题，严禁当人生导师或端着架子的评委！只返回 JSON 对象：{"publish":布尔值,"text":纯文字一级评论,"motive":简短态度或动机,"qualityOk":布尔值}。先判断是否真的有话可说；没有就 publish=false。若评论，回应原帖里的具体话题、问题或观点中的一个点即可。${selfFollowUpInstruction}
${commentStyle.tier}${commentStyle.spicyHint}${existingCommentsGuard}
【核心铁律】：
1. 必须严格服从上方【本次强制评论形态】的字数区间！能用一句话说清就别写两句，简短附和或反对、短而具体的评论也合格，不要每条都写成主谓宾齐全的完整长句，真实校园墙评论大多极短、随手、甚至只蹦两三个字。
2. 【严禁“回声式开头”复读原帖（极高优先级红线）】：
   - 绝对不要在前半句先把原帖的词重念一遍再说下半句！直接把你真正想说的那半句甩出来就行！
   - ❌ 反例（原帖说“烧烤摊排了一条龙值不值得等”）：「一条龙排到马路，我宁可去拐角那家咖喱」
   - ✅ 正例：直接说「我宁可去拐角那家咖喱」或「排队超过十分钟我就撤了」
   - ❌ 反例（原帖说“心理咨询靠谱不”）：「靠谱不靠谱，重点是你敢不敢开口讲」
   - ✅ 正例：直接说「预约估计排挺久，想去趁早」或「还可以，就是得提前约」
   - 严禁使用“XX是XX，就是…… / XX不XX，重点是…… / XX就XX，反正……”这类接话套路，也少用“前半句铺垫，后半句结论”的工整逗号对仗，大多数时候直接一句大白话甩完即可！
3. 顺着帖子内容自然聊，【严禁强行硬贴自己的人设/专业/爱好】（例如爱猫的人不必在别人改衣服的帖下硬扯猫、雕塑生不必在背单词帖下硬扯摸泥）；少用“XX：这也能躺枪/埋好了”这种拟人段子句式；85% 以上用最自然的日常大白话，遵循你自己的 role.speechHabits 打字指纹，严禁复读口头禅。
4. 面对提问或求助帖，大多数路人只是插眼同求（“蹲/同求”）、追问细节或同病相怜，不必人人一本正经答疑。
5. 【标点与合规】：末尾绝对严禁加句号“。”，也【绝对严禁在句尾挂孤立未闭合的左括号“（”或“(”】；若用括号必须成对闭合“（…）”。大多数短评直接不打标点、且不带 emoji。不能冒充真实学生或编造现实供需，绝对严禁包含微信号、手机号、联系方式、链接、Markdown、外部图片，也【绝对严禁出现“私我/私信我/私聊”】（本社区没有私聊功能）。${timeContext ? `当前时令现实：${timeContext.date}（${timeContext.weekday} ${timeContext.timeText} ${timeContext.periodLabel}），${timeContext.seasonClimate}。${timeContext.dayScheduleTip} ${timeContext.timeOfDayTip}` : ''}${localTipInstruction}` },
    { role: 'user', content: JSON.stringify({
      role: autoPost.promptProfile(role),
      post: { authorName: detail.username || '', authorType: 'ai',
        text: postText, board: String(detail.choosetitle || '').slice(0, 40),
        schoolName: String(post.schoolName || '').slice(0, 60) },
      existingComments: existingComments.slice(0, 5).map(item => ({
        authorName: String(item.authorSnapshot && item.authorSnapshot.nickname || '').slice(0, 12),
        text: String(item.content || '').slice(0, 120) })),
      ownRecentComments: recentComments.slice(0, 5).map(item => String(item.content || '').slice(0, 120))
    }) }
  ]
}

const ECHO_STOP_TRIGRAMS = new Set(['有没有', '是不是', '不知道', '怎么办', '为什么', '的时候', '我觉得', '真的好', '还不如', '差不多', '没必要'])

function hasEchoOpening(text, sourceText) {
  const plain = String(text || '').replace(/[^\u4e00-\u9fa5]/g, '')
  const src = String(sourceText || '').replace(/[^\u4e00-\u9fa5]/g, '')
  if (plain.length < 7 || src.length < 4) return false
  // 1. 拦截句首 “AB是AB / AB不AB / AB就AB / AB归AB” 复读模板（如“敢讲是敢讲”“靠谱不靠谱”“失眠就失眠”）
  const echoDup = plain.match(/^([\u4e00-\u9fa5]{2})(?:是|不|就|归)\1/)
  if (echoDup && src.includes(echoDup[1])) return true
  // 2. 拦截前半句（前 7 个汉字）直接照搬原帖/上一楼连续 3 个以上汉字（如“一条龙排到马路，我宁可去…”）
  const prefix = plain.slice(0, 7)
  for (let i = 0; i <= prefix.length - 3; i++) {
    const tri = prefix.slice(i, i + 3)
    if (!ECHO_STOP_TRIGRAMS.has(tri) && src.includes(tri)) return true
  }
  return false
}

function acceptable(text, recent, existingComments = null, postText = '') {
  const trimmed = String(text || '').trim()
  // 放行真实校园高频 1 字神评（如 蹲/接/冲/有/懂/服/典/？），但防同帖重复刷同一个 1 字
  if (ALLOWED_ONE_CHAR_COMMENTS.has(trimmed)) {
    const peers = Array.isArray(existingComments) ? existingComments : []
    const dupSameOneChar = peers.some(item => {
      const peerText = typeof item === 'string' ? item : String(item && (item.content || item.text) || '')
      return peerText.trim() === trimmed
    })
    return !dupSameOneChar
  }
  if (!autoPost.acceptable(text, recent, 2) || text.length > 300) return false
  if (/^(嗯|哦|好|哈哈|确实如此|说得挺有道理|说得有道理|我也这么觉得|这个角度很有意思)[。！!]*$/.test(text)) return false
  const peerSourceText = (Array.isArray(existingComments) ? existingComments : [])
    .map(item => (typeof item === 'string' ? item : String(item && (item.content || item.text) || '')))
    .join(' ')
  if (postText && hasEchoOpening(text, postText)) return false
  if (peerSourceText && /^([\u4e00-\u9fa5]{2})(?:是|不|就|归)\1/.test(String(text || '').replace(/[^\u4e00-\u9fa5]/g, '')) &&
      peerSourceText.includes(String(text || '').replace(/[^\u4e00-\u9fa5]/g, '').slice(0, 2))) return false
  // 拦截与同帖已有评论开头前 2 字撞车的模板化回复（防止满屏都是同一个词开头）
  const peers = Array.isArray(existingComments) ? existingComments : []
  const myOpening = extractCommentOpening(text)
  const myPlainLen = String(text || '').replace(/[\p{Extended_Pictographic}\s，。！？,.!?~～（）()_—\-+*\/\\;；:：^'"`]/gu, '').length
  if (myOpening.length >= 2 && myPlainLen >= 4 && peers.length > 0) {
    const clash = peers.some(item => {
      const peerText = typeof item === 'string' ? item : String(item && (item.content || item.text) || '')
      const peerPlainLen = peerText.replace(/[\p{Extended_Pictographic}\s，。！？,.!?~～（）()_—\-+*\/\\;；:：^'"`]/gu, '').length
      return peerPlainLen >= 4 && extractCommentOpening(peerText) === myOpening
    })
    if (clash) return false
  }
  return true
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
  random = Math.random, enforceLiveSwitch = false, globalRoles = null, allowSelfFollowUp = false }) {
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
  const isSelfFollowUp = Boolean(allowSelfFollowUp && roleId && roleId === post.aiRoleId)
  const choices = isSelfFollowUp
    ? roles.filter(role => role.id === post.aiRoleId)
    : roles.filter(role => role.id !== post.aiRoleId)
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
  let modelError = ''
  try {
    const [comments, own] = await Promise.all([
      db.collection('post_comments').where({ postId, level: 1, status: 'normal' }).limit(15).get().catch(() => ({ data: [] })),
      db.collection('post_comments').where({ authorUserId, status: 'normal' }).limit(10).get().catch(() => ({ data: [] }))
    ])
    const existingComments = (comments.data || []).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)).slice(0, 5)
    const recentComments = (own.data || []).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)).slice(0, 5)
    const generated = await generate({ role, post, existingComments, recentComments, school })
    modelAttempts = Number(generated && generated.modelAttempts) || 1
    motive = autoPost.cleanText(generated && generated.motive).slice(0, 24)
    if (generated && generated.publish === true) {
      text = autoPost.cleanText(generated.text)
      if (generated.qualityOk === false || !acceptable(text, [...existingComments, ...recentComments].map(item => ({ text: item.content })), existingComments, post && post.ss_xx && post.ss_xx.nr || '')) {
        reason = 'LOW_QUALITY'
      } else {
        let safe = false
        try { safe = await checkText(text) } catch (_) { safe = false }
        if (safe) { status = 'published'; reason = 'PUBLISHED' }
        else reason = 'CONTENT_CHECK_FAILED'
      }
    }
  } catch (error) {
    console.error('[ai-comment generate error]', error && error.message || error)
    modelAttempts = Number(error && error.modelAttempts) || modelAttempts
    modelError = String(error && (error.code || error.message) || '').replace(/sk-[a-zA-Z0-9_-]+/g, '[key]').slice(0, 48)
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
          isMask: false, isLouzhu: isSelfFollowUp,
          authorSnapshot: { nickname: role.name, avatar: role.avatar || AVATAR, gender: autoPost.formatDisplayGender(role.gender) },
          level: 1, content: text, images: [], likeCount: 0, replyCount: 0,
          status: 'normal', createdAt: now, updatedAt: now
        } })
        const currentLikes = Number(latest && latest.ss_xx && latest.ss_xx.dianzannb) || 0
        const shouldLikePost = !isSelfFollowUp && (currentLikes <= 0 || random() < 0.65)
        const lookIncrement = 6 + Math.floor(Math.max(0, Math.min(0.999999, random())) * 17)
        const postUpdateData = {
          'ss_xx.huifunb': db.command.inc(1),
          'ss_xx.look': db.command.inc(lookIncrement),
          aiCommentCount: currentCount + 1
        }
        if (shouldLikePost) {
          postUpdateData['ss_xx.dianzannb'] = db.command.inc(1)
        }
        await tx.collection('ss').doc(postId).update({ data: postUpdateData })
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
      commentId: saved.commentId, motive, ...(modelError ? { modelError } : {}) })
  })
  return finished
}

module.exports = { eligiblePost, hasBasicEligibility, listTargets, resolveCommentStyleDirective, buildMessages, acceptable, virtualId,
  selectBatchTasks, prepareBatch, runBatchStep, run }
