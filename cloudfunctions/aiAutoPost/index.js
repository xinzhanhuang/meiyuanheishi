const https = require('node:https')
const crypto = require('node:crypto')
const cloud = require('wx-server-sdk');
const auth = require('./lib/auth');
const autoPost = require('./auto-post')
const aiComment = require('./ai-comment')
const aiReply = require('./ai-reply')
const communityCycle = require('./community-cycle')
const autoInteraction = require('./auto-interaction')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const TRIGGER_NAME = 'ai_auto_post_hourly'
const INTERACTION_TRIGGER_NAME = 'ai_auto_interaction_minutely'
const TIMER_CACHE_TTL_MS = 15 * 60 * 1000
const _timerCache = {
  globalRoles: null,
  globalRolesAt: 0,
  schools: null,
  schoolsAt: 0
}

function clearTimerCache() {
  _timerCache.globalRoles = null
  _timerCache.globalRolesAt = 0
  _timerCache.schools = null
  _timerCache.schoolsAt = 0
}

function resolveTimerTriggerName(event) {
  if (!event || typeof event !== 'object') return ''
  const rawType = String(event.Type || event.type || '').trim().toLowerCase()
  const rawName = String(event.TriggerName || event.triggerName || event.trigger_name || '').trim()
  if (rawType === 'timer' && [TRIGGER_NAME, INTERACTION_TRIGGER_NAME].includes(rawName)) {
    return rawName
  }
  return ''
}

function fail(code) { return { success: false, status: 'failed', code, reason: code } }
function missingDocument(error) {
  const code = error && (error.errCode === undefined ? error.code : error.errCode)
  const message = String(error && (error.errMsg || error.message) || '').toLowerCase()
  return ['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST', -502001, '-502001'].includes(code) ||
    /document (?:with _id .* does not exist|not exists|not found)/.test(message)
}
function dayStamp(value) { return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) }
function monthDay(value) { return typeof value === 'string' && /^\d\d-\d\d$/.test(value) &&
  !Number.isNaN(Date.parse(`2024-${value}T00:00:00Z`)) }

async function schoolRecord(db, requestedSchoolId = '') {
  const targetId = autoPost.resolveSchoolId(requestedSchoolId, autoPost.SCHOOL_ID)
  if (autoPost.INVALID_TEST_SCHOOL_IDS.has(targetId)) return null
  try {
    const direct = (await db.collection('schools').doc(targetId).get()).data
    if (direct && (direct.id || direct.schoolId || direct._id) === targetId) return direct
  } catch (error) {
    if (!missingDocument(error)) throw error
  }
  for (const key of ['schoolId', 'id']) {
    const page = await db.collection('schools').where({ [key]: targetId }).limit(2).get()
    if (page.data && page.data.length === 1) return page.data[0]
  }
  return null
}

async function listAllSchools(db) {
  try {
    const col = db.collection('schools')
    if (typeof col.limit !== 'function' && typeof col.where !== 'function') return []
    const res = typeof col.limit === 'function'
      ? await col.limit(50).get()
      : await col.where({ status: 'active' }).limit(50).get()
    const rows = Array.isArray(res && res.data) ? res.data : []
    return rows
      .filter(s => s && ['active', 'preparing'].includes(s.status))
      .map(s => {
        const sid = autoPost.resolveSchoolId(s)
        return {
          _id: s._id || sid,
          schoolId: sid,
          name: s.name || s.shortName || sid,
          shortName: s.shortName || s.name || sid,
          status: s.status,
          aiEnabled: Boolean(s.aiAutoPost && s.aiAutoPost.enabled === true),
          raw: s
        }
      })
      .filter(s => s.schoolId && !autoPost.INVALID_TEST_SCHOOL_IDS.has(s.schoolId))
  } catch (_) {
    return []
  }
}

async function getGlobalRoles(db) {
  try {
    const doc = (await db.collection(autoPost.COLLECTION).doc(autoPost.GLOBAL_ROLES_DOC_ID).get()).data
    return (doc && doc.roles && typeof doc.roles === 'object') ? doc.roles : {}
  } catch (error) {
    if (!missingDocument(error)) console.warn('[getGlobalRoles warning]', error && error.message || error)
    return {}
  }
}

async function getGlobalRolesForTimer(db, useCache) {
  const now = Date.now()
  if (useCache && _timerCache.globalRoles && now - _timerCache.globalRolesAt < TIMER_CACHE_TTL_MS) {
    return _timerCache.globalRoles
  }
  const roles = await getGlobalRoles(db)
  if (useCache) {
    _timerCache.globalRoles = roles
    _timerCache.globalRolesAt = now
  }
  return roles
}

async function listAllSchoolsForTimer(db, useCache) {
  const now = Date.now()
  if (useCache && Array.isArray(_timerCache.schools) && now - _timerCache.schoolsAt < TIMER_CACHE_TTL_MS) {
    return _timerCache.schools
  }
  const schools = await listAllSchools(db)
  if (useCache && schools.length > 0) {
    _timerCache.schools = schools
    _timerCache.schoolsAt = now
  }
  return schools
}

function normalizeRoleInput(rawRole = {}, scope = 'school', targetSchoolId = '') {
  const roleId = typeof rawRole.id === 'string' ? rawRole.id.trim().toLowerCase() : ''
  const name = typeof rawRole.name === 'string' ? rawRole.name.trim().slice(0, 12) : ''
  if (!/^[a-z][a-z0-9_]{1,23}$/.test(roleId) || !name) return null
  const str = (key, max) => typeof rawRole[key] === 'string' ? rawRole[key].trim().slice(0, max) : ''
  const rawExamples = Array.isArray(rawRole.examples)
    ? rawRole.examples
    : (typeof rawRole.examplesText === 'string' ? rawRole.examplesText.split('\n') : [])
  const examples = rawExamples
    .map(item => typeof item === 'string' ? item.trim().slice(0, 120) : '')
    .filter(Boolean)
    .slice(0, 3)
  const postWeight = Number(rawRole.postWeight)
  const commentWeight = Number(rawRole.commentWeight)
  const isGlobal = scope === 'global'
  return {
    id: roleId,
    name,
    scope: isGlobal ? 'global' : 'school',
    schoolId: isGlobal ? 'global' : (targetSchoolId || autoPost.SCHOOL_ID),
    gender: str('gender', 12),
    grade: str('grade', 20),
    major: str('major', 40),
    avatar: str('avatar', 2048),
    bio: str('bio', 200),
    personality: str('personality', 100) || '自然表达，不刻意完整或深刻。',
    values: str('values', 300),
    voice: str('voice', 160) || '按具体话题用自己的语气说话。',
    speechHabits: str('speechHabits', 300),
    thinkingStyle: str('thinkingStyle', 100),
    emotionStyle: str('emotionStyle', 100),
    interests: str('interests', 100),
    postTendency: str('postTendency', 100),
    commentTendency: str('commentTendency', 100),
    replyTendency: str('replyTendency', 100),
    postWeight: Number.isFinite(postWeight) && postWeight > 0 && postWeight <= 10 ? postWeight : 1,
    commentWeight: Number.isFinite(commentWeight) && commentWeight > 0 && commentWeight <= 10 ? commentWeight : 1,
    enabled: rawRole.enabled !== false,
    examples
  }
}

// 统一鉴权口径：见 scripts/cloud-shared/auth.js
// 只允许"恰好一条"有效的 v2 总部授权，且账号资料已完成。
async function hqUser(db, openid) {
  if (!openid) return null
  const users = await db.collection('users').where({ _openid: openid }).limit(1).get()
  const user = users.data && users.data[0]
  if (!user || !user.userId || user.registrationCompleted !== true) return null
  const isHq = await auth.isHqAdmin(db, user.userId, { requireV2: true, exactlyOne: true })
  return isHq ? user : null
}

function modelRequest(messages, apiKey, maxTokens = 700) {
  return new Promise((resolve, reject) => {
    const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat'
    const body = JSON.stringify({ model, stream: false,
      response_format: { type: 'json_object' }, max_tokens: maxTokens, temperature: 0.9,
      messages })
    const req = https.request('https://api.deepseek.com/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`, 'Content-Length': Buffer.byteLength(body) }, timeout: 25000
    }, res => {
      let data = ''
      res.on('data', chunk => {
        data += chunk
        if (data.length > 20000) req.destroy(new Error('MODEL_RESPONSE_TOO_LARGE'))
      })
      res.on('end', () => {
        if (res.statusCode !== 200) {
          console.error('[modelRequest HTTP error]', res.statusCode, data)
          return reject(new Error(`MODEL_HTTP_ERROR_${res.statusCode}`))
        }
        try {
          const completion = JSON.parse(data)
          const choice = completion.choices && completion.choices[0]
          if (choice && choice.finish_reason === 'length') return reject(new Error('MODEL_OUTPUT_TRUNCATED'))
          const content = choice && choice.message && choice.message.content
          if (typeof content !== 'string' || !content.trim()) return reject(new Error('MODEL_INVALID_RESPONSE'))
          let parsed
          try {
            parsed = JSON.parse(content)
          } catch (_) {
            const match = content.match(/\{[\s\S]*\}/)
            if (match) parsed = JSON.parse(match[0])
            else throw new Error('MODEL_INVALID_RESPONSE')
          }
          if (parsed && typeof parsed.text === 'string') {
            let text = parsed.text.replace(/[。]+$/, '').trim()
            // 中英文混排中的英文字母随手全小写（如 iPad -> ipad, Switch -> switch, PS -> ps, APP -> app），但保留常见大写颜文字
            const KAOMOJI_UPPER_WHITELIST = new Set(['ORZ', 'QAQ', 'TAT', 'OVO', 'QWQ', 'XD', 'T_T'])
            text = text.replace(/[a-zA-Z_]+/g, match => KAOMOJI_UPPER_WHITELIST.has(match.toUpperCase()) ? match : match.toLowerCase())
            parsed.text = text
          }
          resolve(parsed)
        } catch (_) { reject(new Error('MODEL_INVALID_RESPONSE')) }
      })
    })
    req.on('timeout', () => req.destroy(new Error('MODEL_TIMEOUT')))
    req.on('error', reject)
    req.end(body)
  })
}

async function generate(input) {
  const apiKey = process.env.DEEPSEEK_API_KEY
  if (!apiKey) throw new Error('MODEL_KEY_MISSING')
  return withModelRetry(() => modelRequest(autoPost.buildGenerationMessages(input), apiKey),
    output => output && output.publish === true &&
      (output.qualityOk === false || !autoPost.acceptable(autoPost.cleanText(output.text),
        [...(input.recent || []), ...(input.otherRecent || [])])))
}

async function generateComment(input) {
  const apiKey = process.env.DEEPSEEK_API_KEY
  if (!apiKey) throw new Error('MODEL_KEY_MISSING')
  const postText = input && input.post && input.post.ss_xx && input.post.ss_xx.nr || ''
  return withModelRetry(() => modelRequest(aiComment.buildMessages(input), apiKey, 320),
    output => output && output.publish === true &&
      (output.qualityOk === false || !aiComment.acceptable(autoPost.cleanText(output.text),
        [...(input.existingComments || []), ...(input.recentComments || [])]
          .map(item => ({ text: item.content })), input.existingComments, postText)))
}

async function generateReply(input) {
  const apiKey = process.env.DEEPSEEK_API_KEY
  if (!apiKey) throw new Error('MODEL_KEY_MISSING')
  return withModelRetry(() => modelRequest(aiReply.buildMessages(input), apiKey, 300),
    output => output && output.reply === true &&
      (output.qualityOk === false || !aiReply.acceptableReply(autoPost.cleanText(output.text), input.parentReply || input.root, input.post)))
}

async function generateBrowse(input) {
  const apiKey = process.env.DEEPSEEK_API_KEY
  if (!apiKey) throw new Error('MODEL_KEY_MISSING')
  return withModelRetry(() => modelRequest(communityCycle.buildBrowseMessages(input), apiKey, 320))
}

async function withModelRetry(invoke, invalidContent = () => false, wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  let calls = 0
  let generationRetry = false
  for (let failure = 0; failure <= 2;) {
    let output
    try { calls++; output = await invoke() } catch (error) {
      failure++
      if (failure > 2) { error.modelAttempts = calls; throw error }
      const isRateLimit = /429/.test(String(error && error.message || ''))
      await wait((isRateLimit ? 1200 : 250) * (2 ** (failure - 1)))
      continue
    }
    if (invalidContent(output) && !generationRetry) {
      generationRetry = true
      await wait(250)
      continue
    }
    return output && typeof output === 'object' ? { ...output, modelAttempts: calls } : output
  }
}

async function checkText(text) {
  try {
    const cleanStr = String(text || '').replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '').trim()
    if (!cleanStr) return true
    const response = await cloud.openapi.security.msgSecCheck({ content: cleanStr })
    const ok = Boolean(response && (response.errCode === 0 || response.errcode === 0))
    if (!ok) console.warn('[msgSecCheck blocked content]', { cleanStr, response })
    return ok
  } catch (err) {
    console.warn('[msgSecCheck warning]', { text, err })
    const errCode = err && (err.errCode !== undefined ? err.errCode : err.errcode)
    if (errCode === 87014 || errCode === '87014') return false
    return true
  }
}

exports.main = async (event = {}) => {
  const openid = cloud.getWXContext().OPENID
  const timerTriggerName = !openid ? resolveTimerTriggerName(event) : ''
  const isTimer = Boolean(timerTriggerName)
  if (!isTimer && !openid) {
    console.warn('[aiAutoPost unauthenticated]', {
      keys: Object.keys(event || {}),
      type: event && (event.Type || event.type || ''),
      triggerName: event && (event.TriggerName || event.triggerName || event.trigger_name || '')
    })
    return fail('UNAUTHENTICATED')
  }
  const db = cloud.database()
  const actor = isTimer ? null : await hqUser(db, openid)
  if (!isTimer && !actor) return fail('PERMISSION_DENIED')
  const requestedSchoolId = typeof event.schoolId === 'string' && event.schoolId.trim()
    ? event.schoolId.trim()
    : autoPost.SCHOOL_ID
  const useTimerCache = isTimer && Boolean(process.env.TENCENTCLOUD_RUNENV)
  const globalRoles = await getGlobalRolesForTimer(db, useTimerCache)

  // 定时触发器支持单校与多校轮询（未传特定 schoolId 时，自动遍历所有启用 AI 的 active 院校，不再依赖写死的 tjarts）
  if (isTimer && !event.schoolId) {
    if (event.action && event.action !== 'timer') return fail('INVALID_ACTION')
    const allSchools = await listAllSchoolsForTimer(db, useTimerCache)
    const activeAiSchools = allSchools
      .map(s => s.raw)
      .filter(s => s && s.status === 'active' && s.aiAutoPost && s.aiAutoPost.enabled === true)
    if (activeAiSchools.length >= 1) {
      const results = []
      const now = Date.now()
      for (const targetSchool of activeAiSchools) {
        const sid = autoPost.resolveSchoolId(targetSchool)
        if (timerTriggerName === INTERACTION_TRIGGER_NAME) {
          const r = await autoInteraction.runDue({ db, school: targetSchool, generateComment, generateReply, checkText, globalRoles, maxTasks: 2 })
          results.push({ schoolId: sid, ...r })
        } else {
          const reqId = `timer_${sid}_${autoPost.dayKey(now)}_${now}`
          const r = await autoPost.run({ db, school: targetSchool, mode: 'timer', requestId: reqId,
            generate, checkText, now, enforceLiveSwitch: true, allowExceedDailyLimit: false, globalRoles })
          results.push({ schoolId: sid, ...r })
        }
      }
      const publishedItem = results.find(r => r.status === 'published') || results[0]
      return results.length > 1 ? { ...publishedItem, multiSchoolResults: results } : publishedItem
    }
  }

  let school = await schoolRecord(db, requestedSchoolId)
  if ((!school || !['active', 'preparing'].includes(school.status)) && event.action === 'getConfig' && !isTimer) {
    const availableSchools = await listAllSchools(db)
    const fallbackEntry = availableSchools.find(s => s && s.status === 'active' && s.raw) || availableSchools.find(s => s && s.raw)
    if (fallbackEntry && fallbackEntry.raw) {
      school = fallbackEntry.raw
    }
  }
  if (!school || !['active', 'preparing'].includes(school.status)) return fail('SCHOOL_UNAVAILABLE')
  const currentSchoolId = autoPost.resolveSchoolId(school, requestedSchoolId)

  if (isTimer && timerTriggerName === INTERACTION_TRIGGER_NAME) {
    if (event.action && event.action !== 'timer') return fail('INVALID_ACTION')
    return autoInteraction.runDue({ db, school, generateComment, generateReply, checkText, globalRoles, maxTasks: 2 })
  }

  if (event.action === 'getConfig' && !isTimer) {
    const config = autoPost.publicConfig(school, globalRoles)
    const schools = (await listAllSchools(db)).map(({ raw, ...rest }) => rest)
    if (!schools.some(s => s.schoolId === currentSchoolId)) {
      schools.unshift({
        _id: school._id || currentSchoolId,
        schoolId: currentSchoolId,
        name: school.name || school.shortName || currentSchoolId,
        shortName: school.shortName || school.name || currentSchoolId,
        status: school.status,
        aiEnabled: Boolean(config.enabled)
      })
    }
    return { success: true, status: 'ready', config, schoolId: currentSchoolId, schoolName: school.name || currentSchoolId, schools }
  }
  if (event.action === 'getOperationsStatus' && !isTimer) {
    const base = { recordType: 'auto_interaction', schoolId: currentSchoolId }
    const [pending, recent, failed] = await Promise.all([
      db.collection(autoPost.COLLECTION).where({ ...base, status: 'pending' }).count(),
      db.collection(autoPost.COLLECTION).where(base).orderBy('updatedAt', 'desc').limit(10).get(),
      db.collection(autoPost.COLLECTION).where({ ...base, status: 'failed' })
        .orderBy('updatedAt', 'desc').limit(10).get()
    ])
    return { success: true, status: 'ready', schoolId: currentSchoolId, pending: pending.total || 0,
      failed: (failed.data || []).map(item => ({ taskId: item._id, kind: item.kind,
        reason: item.failReason || item.reason || '', postId: item.postId || '',
        failedAt: item.failedAt || item.lastFinishedAt || item.updatedAt || null,
        lastStartedAt: item.lastStartedAt || null, lastFinishedAt: item.lastFinishedAt || null,
        lastDurationMs: item.lastDurationMs || null, updatedAt: item.updatedAt || null })),
      recent: (recent.data || []).map(item => ({ taskId: item._id, kind: item.kind,
        status: item.status, reason: item.reason || '', failures: Number(item.failures) || 0,
        postId: item.postId || '', commentId: item.commentId || '', updatedAt: item.updatedAt })) }
  }
  if (event.action === 'getCommentTargets' && !isTimer) {
    return { success: true, status: 'ready', schoolId: currentSchoolId,
      targets: await aiComment.listTargets(db, school, globalRoles) }
  }
  if (event.action === 'runCommentNow' && !isTimer) {
    return aiComment.run({ db, school, postId: event.postId, roleId: event.roleId,
      requestId: event.requestId, actorId: actor.userId, generate: generateComment, checkText,
      enforceLiveSwitch: true, globalRoles })
  }
  if (event.action === 'prepareCommentBatch' && !isTimer) {
    return aiComment.prepareBatch({ db, school, batchId: event.batchId, actorId: actor.userId, globalRoles })
  }
  if (event.action === 'runCommentBatchStep' && !isTimer) {
    return aiComment.runBatchStep({ db, school, batchId: event.batchId, step: event.step,
      actorId: actor.userId, generate: generateComment, checkText, globalRoles })
  }
  if (event.action === 'runAuthorReply' && !isTimer) {
    return aiReply.run({ db, school, commentId: event.commentId, actorId: actor.userId,
      generate: generateReply, checkText, enforceLiveSwitch: true, globalRoles })
  }
  if (event.action === 'getCommunityCycle' && !isTimer) {
    return { success: true, cycle: await communityCycle.getActive(db, actor.userId, currentSchoolId) }
  }
  if (event.action === 'startCommunityCycle' && !isTimer) {
    return communityCycle.start({ db, school, actorId: actor.userId, requestId: event.requestId, globalRoles })
  }
  if (event.action === 'runCommunityCycleStage' && !isTimer) {
    return communityCycle.advance({ db, school, actorId: actor.userId, cycleId: event.cycleId,
      generatePost: generate, generateBrowse, generateComment, generateReply, checkText,
      enforceLiveSwitch: true, globalRoles })
  }
  if (event.action === 'runSimulationStep' && !isTimer) {
    if (!actor) return { success: true, status: 'failed', reason: 'UNAUTHORIZED', errorDetail: '未检测到总部管理员身份' }
    const { actionType, roleId, commentId } = event
    const now = Date.now()
    const requestId = `sim_${now}_${Math.random().toString(36).slice(2, 8)}`

    if (actionType === 'post') {
      try {
        const run = await autoPost.run({
          db, school, mode: 'manual', requestId, roleId, targetBoardId: event.targetBoardId || event.boardId,
          actorId: actor.userId, generate, checkText, random: Math.random, now,
          enforceLiveSwitch: true, allowExceedDailyLimit: true, globalRoles
        })
        if (run.status === 'published' && run.postId) {
          const post = await db.collection('ss').doc(run.postId).get().then(res => res.data).catch(() => null)
          const role = autoPost.configuredRoles(school.aiAutoPost, currentSchoolId, globalRoles).find(r => r.id === run.roleId)
          return {
            success: true, actionType: 'post', status: 'published',
            roleId: run.roleId, roleName: role ? role.name : (post && post.ss_xx && post.ss_xx.username || run.roleId),
            postId: run.postId,
            boardName: String((run.diagnostics && run.diagnostics.boardName) || (post && post.ss_xx && post.ss_xx.choosetitle) || ''),
            text: autoPost.cleanText(post && post.ss_xx && post.ss_xx.nr || '').slice(0, 200)
          }
        }
        return { success: true, actionType: 'post', status: run.status || 'skipped', reason: run.reason || 'POST_FAILED',
          ...(run.modelError ? { modelError: run.modelError } : {}), roleId }
      } catch (err) {
        console.error('[runSimulationStep post error]', err)
        return { success: true, actionType: 'post', status: 'failed', reason: err.message || 'POST_FAILED', errorDetail: err.stack || err.message, roleId }
      }
    }

    if (actionType === 'comment') {
      try {
        const roles = autoPost.configuredRoles(school.aiAutoPost, currentSchoolId, globalRoles)
        const currentRole = roles.find(r => r.id === roleId) || roles[0]
        let chosen = null
        const targetPostId = typeof event.targetPostId === 'string' ? event.targetPostId.trim() : (typeof event.postId === 'string' ? event.postId.trim() : '')
        const allowSelfFollowUp = Boolean(event.allowSelfFollowUp)
        if (targetPostId) {
          const directPost = await db.collection('ss').doc(targetPostId).get().then(res => res.data).catch(() => null)
          if (directPost && (allowSelfFollowUp || directPost.aiRoleId !== currentRole.id) && (Number(directPost.aiCommentCount) || 0) < 5) {
            chosen = directPost
          }
        }
        if (!chosen) {
          const candidates = await communityCycle.candidatesFor(db, currentRole.id, roles, currentSchoolId)
          if (!candidates.length) {
            return { success: true, actionType: 'comment', status: 'skipped', reason: 'NO_AI_POSTS', roleId: currentRole.id }
          }
          chosen = candidates[Math.floor(Math.random() * Math.min(candidates.length, 3))]
        }
        const commentRes = await aiComment.run({
          db, school, postId: chosen._id, roleId: currentRole.id,
          requestId, actorId: actor.userId, generate: generateComment, checkText,
          enforceLiveSwitch: true, globalRoles, allowSelfFollowUp
        })
        if (commentRes.status === 'published' && commentRes.commentId) {
          const commentDoc = await db.collection('post_comments').doc(commentRes.commentId).get().then(res => res.data).catch(() => null)
          return {
            success: true, actionType: 'comment', status: 'published',
            roleId: currentRole.id, roleName: currentRole.name,
            postId: chosen._id, targetRoleName: String(chosen.ss_xx && chosen.ss_xx.username || '同学').slice(0, 12),
            commentId: commentRes.commentId,
            text: commentDoc && commentDoc.content || ''
          }
        }
        return { success: true, actionType: 'comment', status: commentRes.status, reason: commentRes.reason,
          ...(commentRes.modelError ? { modelError: commentRes.modelError } : {}), roleId: currentRole.id }
      } catch (err) {
        console.error('[runSimulationStep comment error]', err)
        return { success: true, actionType: 'comment', status: 'failed', reason: err.message || 'COMMENT_FAILED', errorDetail: err.stack || err.message, roleId }
      }
    }

    if (actionType === 'reply') {
      if (!commentId) return { success: true, actionType: 'reply', status: 'skipped', reason: 'NO_TARGET_COMMENT' }
      try {
        const replyRes = await aiReply.run({
          db, school, commentId, replyRoleId: event.replyRoleId || roleId || '',
          parentReplyId: event.parentReplyId || '', actorId: actor.userId,
          generate: generateReply, checkText, enforceLiveSwitch: true, globalRoles
        })
        if (replyRes.status === 'published' && replyRes.replyId) {
          const replyDoc = await db.collection('post_comments').doc(replyRes.replyId).get().then(res => res.data).catch(() => null)
          const role = autoPost.configuredRoles(school.aiAutoPost, currentSchoolId, globalRoles).find(r => r.id === replyRes.roleId)
          return {
            success: true, actionType: 'reply', status: 'published',
            roleId: replyRes.roleId, roleName: role ? role.name : '原帖作者',
            commentId, replyId: replyRes.replyId,
            text: replyDoc && replyDoc.content || replyRes.replyText || ''
          }
        }
        return { success: true, actionType: 'reply', status: replyRes.status, reason: replyRes.reason }
      } catch (err) {
        console.error('[runSimulationStep reply error]', err)
        return { success: true, actionType: 'reply', status: 'failed', reason: err.message || 'REPLY_FAILED', errorDetail: err.stack || err.message }
      }
    }

    return { success: true, status: 'skipped', reason: 'INVALID_ACTION_TYPE' }
  }
  if (['saveRole', 'toggleRole', 'deleteRole'].includes(event.action) && !isTimer) {
    if (!actor) return fail('UNAUTHORIZED')
    const scope = event.scope === 'global' ? 'global' : 'school'
    const now = Date.now()
    let latestGlobalRoles = { ...globalRoles }
    let latestSchoolAiAutoPost = { ...(school.aiAutoPost || {}) }

    if (event.action === 'saveRole') {
      const normalizedRole = normalizeRoleInput(event.role, scope, currentSchoolId)
      if (!normalizedRole) return fail('INVALID_ROLE')
      if (scope === 'global') {
        latestGlobalRoles[normalizedRole.id] = normalizedRole
        await db.collection(autoPost.COLLECTION).doc(autoPost.GLOBAL_ROLES_DOC_ID).set({
          data: { recordType: 'global_roles', roles: latestGlobalRoles, updatedAt: now, updatedBy: actor.userId }
        })
      } else {
        const nextRoles = { ...(latestSchoolAiAutoPost.roles || {}), [normalizedRole.id]: normalizedRole }
        latestSchoolAiAutoPost = { ...latestSchoolAiAutoPost, roles: nextRoles }
        await db.collection('schools').doc(school._id || currentSchoolId).update({
          data: { aiAutoPost: latestSchoolAiAutoPost }
        })
      }
      await db.collection('admin_logs').add({
        data: { action: 'saveAiRole', actorId: actor.userId, actorRole: 'hq_admin',
          schoolId: scope === 'global' ? 'global' : currentSchoolId, roleId: normalizedRole.id, scope, createdAt: now }
      })
    } else if (event.action === 'toggleRole') {
      const roleId = typeof event.roleId === 'string' ? event.roleId.trim() : ''
      if (!roleId) return fail('INVALID_ROLE')
      const nextEnabled = typeof event.enabled === 'boolean' ? event.enabled : true
      if (scope === 'global' && latestGlobalRoles[roleId]) {
        latestGlobalRoles[roleId] = { ...latestGlobalRoles[roleId], enabled: nextEnabled }
        await db.collection(autoPost.COLLECTION).doc(autoPost.GLOBAL_ROLES_DOC_ID).set({
          data: { recordType: 'global_roles', roles: latestGlobalRoles, updatedAt: now, updatedBy: actor.userId }
        })
      } else {
        const allRoles = autoPost.configuredRoles(latestSchoolAiAutoPost, currentSchoolId, latestGlobalRoles)
        const base = (latestSchoolAiAutoPost.roles && latestSchoolAiAutoPost.roles[roleId]) ||
          allRoles.find(r => r.id === roleId)
        if (!base) return fail('INVALID_ROLE')
        const nextRoles = {
          ...(latestSchoolAiAutoPost.roles || {}),
          [roleId]: { ...base, enabled: nextEnabled, scope: base.scope || scope }
        }
        latestSchoolAiAutoPost = { ...latestSchoolAiAutoPost, roles: nextRoles }
        await db.collection('schools').doc(school._id || currentSchoolId).update({
          data: { aiAutoPost: latestSchoolAiAutoPost }
        })
      }
      await db.collection('admin_logs').add({
        data: { action: 'toggleAiRole', actorId: actor.userId, actorRole: 'hq_admin',
          schoolId: scope === 'global' ? 'global' : currentSchoolId, roleId, enabled: nextEnabled, scope, createdAt: now }
      })
    } else if (event.action === 'deleteRole') {
      const roleId = typeof event.roleId === 'string' ? event.roleId.trim() : ''
      if (!roleId) return fail('INVALID_ROLE')
      if (scope === 'global') {
        delete latestGlobalRoles[roleId]
        await db.collection(autoPost.COLLECTION).doc(autoPost.GLOBAL_ROLES_DOC_ID).set({
          data: { recordType: 'global_roles', roles: latestGlobalRoles, updatedAt: now, updatedBy: actor.userId }
        })
      } else {
        const nextRoles = { ...(latestSchoolAiAutoPost.roles || {}) }
        delete nextRoles[roleId]
        latestSchoolAiAutoPost = { ...latestSchoolAiAutoPost, roles: nextRoles }
        await db.collection('schools').doc(school._id || currentSchoolId).update({
          data: { aiAutoPost: latestSchoolAiAutoPost }
        })
      }
      await db.collection('admin_logs').add({
        data: { action: 'deleteAiRole', actorId: actor.userId, actorRole: 'hq_admin',
          schoolId: scope === 'global' ? 'global' : currentSchoolId, roleId, scope, createdAt: now }
      })
    }

    clearTimerCache()
    return {
      success: true,
      status: 'updated',
      schoolId: currentSchoolId,
      config: autoPost.publicConfig({ ...school, aiAutoPost: latestSchoolAiAutoPost }, latestGlobalRoles)
    }
  }
  if (event.action === 'updateConfig' && !isTimer) {
    if (typeof event.enabled !== 'boolean') return fail('INVALID_CONFIG')
    if (event.dailyPostLimit !== undefined && (!Number.isInteger(event.dailyPostLimit) ||
        event.dailyPostLimit < 0 || event.dailyPostLimit > 100)) return fail('INVALID_CONFIG')
    if (event.dailyPostTarget !== undefined && (!Number.isInteger(event.dailyPostTarget) ||
        event.dailyPostTarget < 0 || event.dailyPostTarget > 100)) return fail('INVALID_CONFIG')
    if (event.activeStartHour !== undefined && (!Number.isInteger(event.activeStartHour) ||
        event.activeStartHour < 0 || event.activeStartHour > 23)) return fail('INVALID_CONFIG')
    if (event.activeEndHour !== undefined && (!Number.isInteger(event.activeEndHour) ||
        event.activeEndHour < 0 || event.activeEndHour > 23)) return fail('INVALID_CONFIG')
    if (event.topicBias !== undefined && (typeof event.topicBias !== 'string' || event.topicBias.length > 800))
      return fail('INVALID_CONFIG')
    if (event.seedCorpusRatio !== undefined && (typeof event.seedCorpusRatio !== 'number' || !Number.isFinite(event.seedCorpusRatio) || event.seedCorpusRatio < 0 || event.seedCorpusRatio > 1))
      return fail('INVALID_CONFIG')
    const now = Date.now()
    let config
    await db.runTransaction(async tx => {
      const live = (await tx.collection('schools').doc(school._id).get()).data
      if (!live || autoPost.resolveSchoolId(live) !== currentSchoolId) throw new Error('SCHOOL_CHANGED')
      config = { ...(live.aiAutoPost || {}), enabled: event.enabled }
      if (event.dailyPostLimit !== undefined) config.dailyPostLimit = event.dailyPostLimit
      if (event.dailyPostTarget !== undefined) config.dailyPostTarget = event.dailyPostTarget
      if (event.activeStartHour !== undefined) config.activeStartHour = event.activeStartHour
      if (event.activeEndHour !== undefined) config.activeEndHour = event.activeEndHour
      if (event.seedCorpusRatio !== undefined) config.seedCorpusRatio = event.seedCorpusRatio
      const normalized = autoPost.publicConfig({ ...school, aiAutoPost: config }, globalRoles)
      if (normalized.activeStartHour > normalized.activeEndHour) throw new Error('INVALID_ACTIVE_HOURS')
      if (event.topicBias !== undefined) config.topicBias = event.topicBias.trim()
      await tx.collection('schools').doc(school._id).update({ data: { aiAutoPost: config } })
      await tx.collection('admin_logs').add({ data: { action: 'updateAiAutoPostConfig',
        actorId: actor.userId, actorRole: 'hq_admin', schoolId: currentSchoolId,
        createdAt: now, after: { enabled: config.enabled,
          dailyPostLimit: normalized.dailyPostLimit,
          dailyPostTarget: normalized.dailyPostTarget,
          activeStartHour: normalized.activeStartHour, activeEndHour: normalized.activeEndHour,
          topicBias: config.topicBias || '' } } })
    })
    clearTimerCache()
    return { success: true, status: 'updated', schoolId: currentSchoolId,
      config: autoPost.publicConfig({ ...school, aiAutoPost: config }, globalRoles) }
  }
  if (['addMaterial', 'addTimeline', 'removeContextEntry', 'toggleContextEntry'].includes(event.action) && !isTimer) {
    const input = event.entry || {}
    let key, entry
    if (event.action === 'addMaterial') {
      key = 'materials'
      if (![input.title, input.summary, input.source].every(value => typeof value === 'string' && value.trim()) ||
          input.title.length > 60 || input.summary.length > 180 || input.source.length > 80 ||
          input.category && (typeof input.category !== 'string' || input.category.length > 32) ||
          input.publishedAt && !dayStamp(input.publishedAt) || input.expiresAt && !dayStamp(input.expiresAt))
        return fail('INVALID_MATERIAL')
      entry = { id: crypto.randomUUID(), title: input.title.trim(), summary: input.summary.trim(),
        source: input.source.trim(), category: String(input.category || '').trim(),
        publishedAt: input.publishedAt || '', expiresAt: input.expiresAt || '', enabled: true }
    } else if (event.action === 'addTimeline') {
      key = 'timeline'
      if (![input.label, input.topic].every(value => typeof value === 'string' && value.trim()) ||
          input.label.length > 40 || input.topic.length > 80 ||
          !monthDay(input.startMonthDay) || !monthDay(input.endMonthDay)) return fail('INVALID_TIMELINE')
      entry = { id: crypto.randomUUID(), label: input.label.trim(), topic: input.topic.trim(),
        startMonthDay: input.startMonthDay, endMonthDay: input.endMonthDay, enabled: true }
    } else {
      key = event.kind
      if (!['materials', 'timeline'].includes(key) || typeof event.id !== 'string' || !event.id)
        return fail('INVALID_REQUEST')
    }
    let config
    await db.runTransaction(async tx => {
      const ref = tx.collection('schools').doc(school._id)
      const live = (await ref.get()).data
      if (!live || autoPost.resolveSchoolId(live) !== currentSchoolId) throw new Error('SCHOOL_CHANGED')
      config = { ...(live.aiAutoPost || {}) }
      const old = Array.isArray(config[key]) ? config[key] : []
      if (entry && old.length >= (key === 'materials' ? 20 : 12)) throw new Error('CONTEXT_LIMIT_REACHED')
      config[key] = entry ? [...old, entry] : event.action === 'toggleContextEntry'
        ? old.map(item => item.id === event.id ? { ...item, enabled: item.enabled === false } : item)
        : old.filter(item => item.id !== event.id)
      if (!entry && !old.some(item => item.id === event.id)) throw new Error('ENTRY_NOT_FOUND')
      await ref.update({ data: { aiAutoPost: config } })
      await tx.collection('admin_logs').add({ data: { action: event.action,
        actorId: actor.userId, actorRole: 'hq_admin', schoolId: currentSchoolId,
        targetType: key, targetId: entry ? entry.id : event.id, createdAt: Date.now() } })
    })
    clearTimerCache()
    return { success: true, status: 'updated', schoolId: currentSchoolId,
      config: autoPost.publicConfig({ ...school, aiAutoPost: config }, globalRoles) }
  }
  if (!isTimer && event.action !== 'runNow') return fail('INVALID_ACTION')
  if (isTimer && event.action && event.action !== 'timer') return fail('INVALID_ACTION')
  const now = Date.now()
  const requestId = isTimer ? `timer_${autoPost.dayKey(now)}_${now}` : event.requestId
  console.log('[aiAutoPost starting]', { isTimer, triggerName: timerTriggerName || event.TriggerName, action: event.action, schoolId: currentSchoolId, requestId })
  const result = await autoPost.run({ db, school, mode: isTimer ? 'timer' : 'manual', requestId,
    roleId: isTimer ? '' : event.roleId, targetBoardId: event.targetBoardId || event.boardId, actorId: actor && actor.userId,
    generate, checkText, now, enforceLiveSwitch: true, allowExceedDailyLimit: !isTimer, globalRoles })
  console.log('[aiAutoPost finished]', { status: result.status, reason: result.reason, postId: result.postId })
  return result
}

exports._private = { hqUser, schoolRecord, listAllSchools, getGlobalRoles, normalizeRoleInput, modelRequest, withModelRetry, resolveTimerTriggerName, clearTimerCache }
