const https = require('node:https')
const crypto = require('node:crypto')
const cloud = require('wx-server-sdk')
const autoPost = require('./auto-post')
const aiComment = require('./ai-comment')
const aiReply = require('./ai-reply')
const communityCycle = require('./community-cycle')
const autoInteraction = require('./auto-interaction')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const TRIGGER_NAME = 'ai_auto_post_hourly'
const INTERACTION_TRIGGER_NAME = 'ai_auto_interaction_minutely'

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

async function schoolRecord(db) {
  try {
    const direct = (await db.collection('schools').doc(autoPost.SCHOOL_ID).get()).data
    if (direct && (direct.id || direct.schoolId || direct._id) === autoPost.SCHOOL_ID) return direct
  } catch (error) {
    if (!missingDocument(error)) throw error
  }
  for (const key of ['schoolId', 'id']) {
    const page = await db.collection('schools').where({ [key]: autoPost.SCHOOL_ID }).limit(2).get()
    if (page.data && page.data.length === 1) return page.data[0]
  }
  return null
}

async function hqUser(db, openid) {
  if (!openid) return null
  const users = await db.collection('users').where({ _openid: openid }).limit(1).get()
  const user = users.data && users.data[0]
  if (!user || !user.userId || user.registrationCompleted !== true) return null
  const grants = await db.collection('admin_roles').where({ userId: user.userId, role: 'hq_admin', active: true }).limit(10).get()
  const now = Date.now()
  const active = (grants.data || []).filter(item => item.schemaVersion === 2 &&
    item.subjectIdType === 'userId' && item.userId === user.userId &&
    item.schoolId === '*' && item.schoolIds == null && item.revokedAt == null &&
    (item.startsAt == null || Number.isFinite(item.startsAt) && item.startsAt <= now) &&
    (item.expiresAt == null || Number.isFinite(item.expiresAt) && item.expiresAt > now))
  return active.length === 1 ? user : null
}

function modelRequest(messages, apiKey, maxTokens = 700) {
  return new Promise((resolve, reject) => {
    const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat'
    const body = JSON.stringify({ model, stream: false,
      response_format: { type: 'json_object' }, max_tokens: maxTokens, temperature: 0.9,
      messages })
    const req = https.request('https://api.deepseek.com/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`, 'Content-Length': Buffer.byteLength(body) }, timeout: 15000
    }, res => {
      let data = ''
      res.on('data', chunk => {
        data += chunk
        if (data.length > 20000) req.destroy(new Error('MODEL_RESPONSE_TOO_LARGE'))
      })
      res.on('end', () => {
        if (res.statusCode !== 200) {
          console.error('[modelRequest HTTP error]', res.statusCode, data)
          return reject(new Error('MODEL_HTTP_ERROR'))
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
            // 中英文混排中的英文字母随手全小写（如 iPad -> ipad, Switch -> switch, PS -> ps, APP -> app）
            text = text.replace(/[a-zA-Z]+/g, match => match.toLowerCase())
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
  return withModelRetry(() => modelRequest(aiComment.buildMessages(input), apiKey, 320),
    output => output && output.publish === true &&
      (output.qualityOk === false || !aiComment.acceptable(autoPost.cleanText(output.text),
        [...(input.existingComments || []), ...(input.recentComments || [])]
          .map(item => ({ text: item.content })))))
}

async function generateReply(input) {
  const apiKey = process.env.DEEPSEEK_API_KEY
  if (!apiKey) throw new Error('MODEL_KEY_MISSING')
  return withModelRetry(() => modelRequest(aiReply.buildMessages(input), apiKey, 300),
    output => output && output.reply === true &&
      (output.qualityOk === false || !aiReply.acceptableReply(autoPost.cleanText(output.text), input.root)))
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
      await wait(250 * (2 ** (failure - 1)))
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
  const isTimer = !openid && event.Type === 'Timer' &&
    [TRIGGER_NAME, INTERACTION_TRIGGER_NAME].includes(event.TriggerName)
  if (!isTimer && !openid) return fail('UNAUTHENTICATED')
  const db = cloud.database()
  const actor = isTimer ? null : await hqUser(db, openid)
  if (!isTimer && !actor) return fail('PERMISSION_DENIED')
  const school = await schoolRecord(db)
  if (!school || !['active', 'preparing'].includes(school.status)) return fail('SCHOOL_UNAVAILABLE')

  if (isTimer && event.TriggerName === INTERACTION_TRIGGER_NAME) {
    if (event.action && event.action !== 'timer') return fail('INVALID_ACTION')
    return autoInteraction.runDue({ db, school, generateComment, generateReply, checkText })
  }

  if (event.action === 'getConfig' && !isTimer) {
    const config = autoPost.publicConfig(school)
    return { success: true, status: 'ready', config, schoolId: autoPost.SCHOOL_ID }
  }
  if (event.action === 'getOperationsStatus' && !isTimer) {
    const base = { recordType: 'auto_interaction', schoolId: autoPost.SCHOOL_ID }
    const [pending, recent, failed] = await Promise.all([
      db.collection(autoPost.COLLECTION).where({ ...base, status: 'pending' }).count(),
      db.collection(autoPost.COLLECTION).where(base).orderBy('updatedAt', 'desc').limit(10).get(),
      db.collection(autoPost.COLLECTION).where({ ...base, status: 'failed' })
        .orderBy('updatedAt', 'desc').limit(10).get()
    ])
    return { success: true, status: 'ready', pending: pending.total || 0,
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
    return { success: true, status: 'ready', schoolId: autoPost.SCHOOL_ID,
      targets: await aiComment.listTargets(db, school) }
  }
  if (event.action === 'runCommentNow' && !isTimer) {
    return aiComment.run({ db, school, postId: event.postId, roleId: event.roleId,
      requestId: event.requestId, actorId: actor.userId, generate: generateComment, checkText,
      enforceLiveSwitch: true })
  }
  if (event.action === 'prepareCommentBatch' && !isTimer) {
    return aiComment.prepareBatch({ db, school, batchId: event.batchId, actorId: actor.userId })
  }
  if (event.action === 'runCommentBatchStep' && !isTimer) {
    return aiComment.runBatchStep({ db, school, batchId: event.batchId, step: event.step,
      actorId: actor.userId, generate: generateComment, checkText })
  }
  if (event.action === 'runAuthorReply' && !isTimer) {
    return aiReply.run({ db, school, commentId: event.commentId, actorId: actor.userId,
      generate: generateReply, checkText, enforceLiveSwitch: true })
  }
  if (event.action === 'getCommunityCycle' && !isTimer) {
    return { success: true, cycle: await communityCycle.getActive(db, actor.userId) }
  }
  if (event.action === 'startCommunityCycle' && !isTimer) {
    return communityCycle.start({ db, school, actorId: actor.userId, requestId: event.requestId })
  }
  if (event.action === 'runCommunityCycleStage' && !isTimer) {
    return communityCycle.advance({ db, school, actorId: actor.userId, cycleId: event.cycleId,
      generatePost: generate, generateBrowse, generateComment, generateReply, checkText,
      enforceLiveSwitch: true })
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
          enforceLiveSwitch: true, allowExceedDailyLimit: true
        })
        if (run.status === 'published' && run.postId) {
          const post = await db.collection('ss').doc(run.postId).get().then(res => res.data).catch(() => null)
          const role = autoPost.configuredRoles(school.aiAutoPost).find(r => r.id === run.roleId)
          return {
            success: true, actionType: 'post', status: 'published',
            roleId: run.roleId, roleName: role ? role.name : (post && post.ss_xx && post.ss_xx.username || run.roleId),
            postId: run.postId,
            text: autoPost.cleanText(post && post.ss_xx && post.ss_xx.nr || '').slice(0, 120)
          }
        }
        return { success: true, actionType: 'post', status: run.status || 'skipped', reason: run.reason || 'POST_FAILED', roleId }
      } catch (err) {
        console.error('[runSimulationStep post error]', err)
        return { success: true, actionType: 'post', status: 'failed', reason: err.message || 'POST_FAILED', errorDetail: err.stack || err.message, roleId }
      }
    }

    if (actionType === 'comment') {
      try {
        const roles = autoPost.configuredRoles(school.aiAutoPost)
        const currentRole = roles.find(r => r.id === roleId) || roles[0]
        let chosen = null
        const targetPostId = typeof event.targetPostId === 'string' ? event.targetPostId.trim() : (typeof event.postId === 'string' ? event.postId.trim() : '')
        if (targetPostId) {
          const directPost = await db.collection('ss').doc(targetPostId).get().then(res => res.data).catch(() => null)
          if (directPost && directPost.aiRoleId !== currentRole.id && (Number(directPost.aiCommentCount) || 0) < 5) {
            chosen = directPost
          }
        }
        if (!chosen) {
          const candidates = await communityCycle.candidatesFor(db, currentRole.id, roles)
          if (!candidates.length) {
            return { success: true, actionType: 'comment', status: 'skipped', reason: 'NO_AI_POSTS', roleId: currentRole.id }
          }
          chosen = candidates[Math.floor(Math.random() * Math.min(candidates.length, 3))]
        }
        const commentRes = await aiComment.run({
          db, school, postId: chosen._id, roleId: currentRole.id,
          requestId, actorId: actor.userId, generate: generateComment, checkText,
          enforceLiveSwitch: true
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
        return { success: true, actionType: 'comment', status: commentRes.status, reason: commentRes.reason, roleId: currentRole.id }
      } catch (err) {
        console.error('[runSimulationStep comment error]', err)
        return { success: true, actionType: 'comment', status: 'failed', reason: err.message || 'COMMENT_FAILED', errorDetail: err.stack || err.message, roleId }
      }
    }

    if (actionType === 'reply') {
      if (!commentId) return { success: true, actionType: 'reply', status: 'skipped', reason: 'NO_TARGET_COMMENT' }
      try {
        const replyRes = await aiReply.run({
          db, school, commentId, actorId: actor.userId,
          generate: generateReply, checkText, enforceLiveSwitch: true
        })
        if (replyRes.status === 'published' && replyRes.replyId) {
          const replyDoc = await db.collection('post_comments').doc(replyRes.replyId).get().then(res => res.data).catch(() => null)
          const role = autoPost.configuredRoles(school.aiAutoPost).find(r => r.id === replyRes.roleId)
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
  if (event.action === 'importPreset' && !isTimer) {
    if (!actor) return fail('UNAUTHORIZED')
    let presetData
    try {
      const presetModule = require('./presets/xiamen-arts.js')
      presetData = presetModule.XIAMEN_ARTS_PRESET
    } catch (e) {
      return fail('PRESET_NOT_FOUND')
    }
    const now = Date.now()
    let updatedConfig
    await db.runTransaction(async tx => {
      const live = (await tx.collection('schools').doc(school._id).get()).data
      if (!live || (live.id || live.schoolId || live._id) !== autoPost.SCHOOL_ID) throw new Error('SCHOOL_CHANGED')
      const current = live.aiAutoPost || {}
      updatedConfig = {
        ...current,
        replaceDefaultRoles: true,
        topicBias: presetData.topicBias || current.topicBias || '',
        roles: presetData.roles || current.roles || {},
        materials: Array.isArray(presetData.materials) && presetData.materials.length ? presetData.materials : (current.materials || []),
        timeline: Array.isArray(presetData.timeline) && presetData.timeline.length ? presetData.timeline : (current.timeline || [])
      }
      await tx.collection('schools').doc(school._id).update({ data: { aiAutoPost: updatedConfig } })
      await tx.collection('admin_logs').add({
        data: {
          action: 'importAiPreset', actorId: actor.userId, actorRole: 'hq_admin', schoolId: autoPost.SCHOOL_ID,
          createdAt: now, presetName: 'xiamen-arts'
        }
      })
    })
    return { success: true, status: 'imported', config: autoPost.publicConfig({ aiAutoPost: updatedConfig }) }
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
    const now = Date.now()
    let config
    await db.runTransaction(async tx => {
      const live = (await tx.collection('schools').doc(school._id).get()).data
      if (!live || (live.id || live.schoolId || live._id) !== autoPost.SCHOOL_ID) throw new Error('SCHOOL_CHANGED')
      config = { ...(live.aiAutoPost || {}), enabled: event.enabled }
      if (event.dailyPostLimit !== undefined) config.dailyPostLimit = event.dailyPostLimit
      if (event.dailyPostTarget !== undefined) config.dailyPostTarget = event.dailyPostTarget
      if (event.activeStartHour !== undefined) config.activeStartHour = event.activeStartHour
      if (event.activeEndHour !== undefined) config.activeEndHour = event.activeEndHour
      const normalized = autoPost.publicConfig({ aiAutoPost: config })
      if (normalized.activeStartHour > normalized.activeEndHour) throw new Error('INVALID_ACTIVE_HOURS')
      if (event.topicBias !== undefined) config.topicBias = event.topicBias.trim()
      await tx.collection('schools').doc(school._id).update({ data: { aiAutoPost: config } })
      await tx.collection('admin_logs').add({ data: { action: 'updateAiAutoPostConfig',
        actorId: actor.userId, actorRole: 'hq_admin', schoolId: autoPost.SCHOOL_ID,
        createdAt: now, after: { enabled: config.enabled,
          dailyPostLimit: autoPost.publicConfig({ aiAutoPost: config }).dailyPostLimit,
          dailyPostTarget: normalized.dailyPostTarget,
          activeStartHour: normalized.activeStartHour, activeEndHour: normalized.activeEndHour,
          topicBias: config.topicBias || '' } } })
    })
    return { success: true, status: 'updated', config: autoPost.publicConfig({ aiAutoPost: config }) }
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
      if (!live || (live.id || live.schoolId || live._id) !== autoPost.SCHOOL_ID) throw new Error('SCHOOL_CHANGED')
      config = { ...(live.aiAutoPost || {}) }
      const old = Array.isArray(config[key]) ? config[key] : []
      if (entry && old.length >= (key === 'materials' ? 20 : 12)) throw new Error('CONTEXT_LIMIT_REACHED')
      config[key] = entry ? [...old, entry] : event.action === 'toggleContextEntry'
        ? old.map(item => item.id === event.id ? { ...item, enabled: item.enabled === false } : item)
        : old.filter(item => item.id !== event.id)
      if (!entry && !old.some(item => item.id === event.id)) throw new Error('ENTRY_NOT_FOUND')
      await ref.update({ data: { aiAutoPost: config } })
      await tx.collection('admin_logs').add({ data: { action: event.action,
        actorId: actor.userId, actorRole: 'hq_admin', schoolId: autoPost.SCHOOL_ID,
        targetType: key, targetId: entry ? entry.id : event.id, createdAt: Date.now() } })
    })
    return { success: true, status: 'updated', config: autoPost.publicConfig({ aiAutoPost: config }) }
  }
  if (!isTimer && event.action !== 'runNow') return fail('INVALID_ACTION')
  if (isTimer && event.action && event.action !== 'timer') return fail('INVALID_ACTION')
  const now = Date.now()
  const requestId = isTimer ? `timer_${autoPost.dayKey(now)}_${now}` : event.requestId
  console.log('[aiAutoPost starting]', { isTimer, triggerName: event.TriggerName, action: event.action, requestId })
  const result = await autoPost.run({ db, school, mode: isTimer ? 'timer' : 'manual', requestId,
    roleId: isTimer ? '' : event.roleId, targetBoardId: event.targetBoardId || event.boardId, actorId: actor && actor.userId,
    generate, checkText, now, enforceLiveSwitch: true, allowExceedDailyLimit: true })
  console.log('[aiAutoPost finished]', { status: result.status, reason: result.reason, postId: result.postId })
  return result
}

exports._private = { hqUser, schoolRecord, modelRequest, withModelRetry }
