const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const cycle = require('../cloudfunctions/aiAutoPost/community-cycle')

function database({ missingError, queryError } = {}) {
  const tables = new Map()
  let queue = Promise.resolve()
  const clone = value => JSON.parse(JSON.stringify(value))
  const table = (name, view = tables) => {
    if (!view.has(name)) view.set(name, new Map())
    return view.get(name)
  }
  function context(view) {
    return {
      command: { inc: value => ({ increment: value }) },
      collection(name) {
        return {
          doc(id) {
            return {
              async get() {
                const value = table(name, view).get(id)
                if (!value) throw missingError ? missingError() :
                  Object.assign(new Error('missing'), { code: 'DOCUMENT_NOT_FOUND' })
                return { data: { ...clone(value), _id: id } }
              },
              async set({ data }) {
                if (Object.prototype.hasOwnProperty.call(data, '_id')) throw new Error('CANNOT_SET_ID')
                table(name, view).set(id, clone(data))
              },
              async update({ data }) {
                const value = table(name, view).get(id)
                if (!value) throw new Error('missing')
                for (const [key, change] of Object.entries(data)) {
                  const parts = key.split('.')
                  let owner = value
                  for (const part of parts.slice(0, -1)) owner = owner[part]
                  const field = parts.at(-1)
                  owner[field] = change && change.increment !== undefined
                    ? (Number(owner[field]) || 0) + change.increment : change
                }
              }
            }
          },
          async add({ data }) {
            const id = data._id || `added_${table(name, view).size}`
            if (table(name, view).has(id)) throw new Error('duplicate')
            const row = clone(data)
            delete row._id
            table(name, view).set(id, row)
            return { _id: id }
          },
          where(query) {
            if (queryError) queryError(name, query)
            let field = ''
            let direction = 'asc'
            let max = Infinity
            const builder = {
              orderBy(name, dir) { field = name; direction = dir; return builder },
              limit(value) { max = value; return builder },
              async get() {
                const rows = [...table(name, view)].map(([id, row]) => ({ ...clone(row), _id: id }))
                  .filter(row => Object.entries(query).every(([key, value]) => row[key] === value))
                if (field) rows.sort((a, b) => direction === 'desc'
                  ? (Number(b[field]) || 0) - (Number(a[field]) || 0)
                  : (Number(a[field]) || 0) - (Number(b[field]) || 0))
                return { data: rows.slice(0, max) }
              }
            }
            return builder
          }
        }
      }
    }
  }
  const db = context(tables)
  db.put = (name, id, row) => table(name).set(id, clone(row))
  db.get = (name, id) => table(name).get(id)
  db.rows = name => [...table(name).values()]
  db.runTransaction = fn => {
    const job = queue.then(async () => {
      const snapshot = new Map([...tables].map(([name, rows]) =>
        [name, new Map([...rows].map(([id, row]) => [id, clone(row)]))]))
      const result = await fn(context(snapshot))
      tables.clear()
      for (const [name, rows] of snapshot) tables.set(name, rows)
      return result
    })
    queue = job.catch(() => {})
    return job
  }
  return db
}

const school = { _id: 'tjarts', name: '天津美术学院', status: 'active', aiAutoPost: { enabled: true } }
function seed(db, id = 'history') {
  db.put('ss', id, { schoolId: 'tjarts', schoolName: '天津美术学院', postType: 'post',
    authorType: 'ai', aiRoleId: 'mutou', authorId: 'ai:tjarts:mutou', status: 'active',
    moderationStatus: 'active', aiReview: { status: 'done' }, createdAt: 1, updatedAt: 1,
    ss_xx: { schoolId: 'tjarts', nr: '这个软件的导出设置能不能简单一点？', username: '木头',
      choosetitle: '创作分享', jubao: [[], 0], huifunb: 0 } })
}
function deps(db, overrides = {}) {
  return { db, school, actorId: 'hq-1', random: () => 0,
    generatePost: async () => ({ publish: true, text: '想聊聊最近看到的画面构图。',
      boardId: 'tg_czfx', qualityOk: true }),
    generateBrowse: async () => ({ participate: true, candidateIndex: 1 }),
    generateComment: async () => ({ publish: true, text: '导出菜单确实藏得深。', qualityOk: true }),
    generateReply: async () => ({ reply: true, text: '得翻两层。', qualityOk: true }),
    checkText: async () => true, ...overrides }
}
async function runAll(args, requestId = 'cycle-1') {
  const started = await cycle.start({ db: args.db, school: args.school, actorId: args.actorId, requestId })
  let result = started
  while (result.cycle.status === 'running') result = await cycle.advance({ ...args, cycleId: result.cycle.cycleId })
  return result.cycle
}

test('one click can publish one post, one AI comment and one author reply with matching counters', async () => {
  const db = database(); seed(db)
  const calls = { post: 0, browse: 0, comment: 0, reply: 0 }
  const args = deps(db, {
    generatePost: async () => { calls.post++; return { publish: true, text: '想聊聊最近看到的画面构图。', boardId: 'tg_czfx', qualityOk: true } },
    generateBrowse: async input => { calls.browse++; assert.ok(input.candidates.length <= 10)
      return { participate: true, candidateIndex: input.candidates.findIndex(item => item._id === 'history') + 1 } },
    generateComment: async () => { calls.comment++; return { publish: true, text: '导出菜单确实藏得深。', qualityOk: true } },
    generateReply: async () => { calls.reply++; return { reply: true, text: '得翻两层。', qualityOk: true } }
  })
  const result = await runAll(args)
  assert.equal(result.status, 'completed')
  assert.deepEqual(['post', 'browse', 'reply'].map(key => result.stages[key].status),
    ['published', 'published', 'published'])
  assert.deepEqual(calls, { post: 1, browse: 1, comment: 1, reply: 1 })
  assert.equal(db.rows('post_comments').length, 2)
  assert.equal(db.get('ss', 'history').ss_xx.huifunb, 2)
  assert.equal(db.rows('users').length, 0)
})

test('post skip still browses history; comment skip does not trigger reply', async () => {
  const db = database(); seed(db)
  const result = await runAll(deps(db, { generatePost: async () => ({ publish: false }),
    generateComment: async () => ({ publish: false }) }))
  assert.equal(result.stages.post.status, 'skipped')
  assert.equal(result.stages.browse.status, 'skipped')
  assert.equal(result.stages.reply.reason, 'NO_NEW_COMMENT')
  assert.equal(db.rows('post_comments').length, 0)
})

test('author may skip after a successful comment', async () => {
  const db = database(); seed(db)
  const result = await runAll(deps(db, { generateReply: async () => ({ reply: false }) }))
  assert.equal(result.stages.browse.status, 'published')
  assert.equal(result.stages.reply.status, 'skipped')
  assert.equal(db.rows('post_comments').length, 1)
})

test('all stages may skip without any content', async () => {
  const db = database()
  const result = await runAll(deps(db, { generatePost: async () => ({ publish: false }) }))
  assert.equal(result.stages.post.status, 'skipped')
  assert.equal(result.stages.browse.reason, 'NO_AI_POSTS')
  assert.equal(result.stages.reply.reason, 'NO_NEW_COMMENT')
})

test('a model failure is distinct from model skip and later independent stages continue', async () => {
  const db = database(); seed(db)
  const result = await runAll(deps(db, { generatePost: async () => { throw new Error('MODEL_HTTP_ERROR') } }))
  assert.equal(result.stages.post.status, 'failed')
  assert.equal(result.stages.browse.status, 'published')
  assert.equal(result.stages.reply.status, 'published')
})

test('browse model failure reports a safe reason and preserves the browsed count', async () => {
  const db = database(); seed(db)
  const result = await runAll(deps(db, { generatePost: async () => ({ publish: false }),
    generateBrowse: async () => { throw new Error('MODEL_INVALID_RESPONSE') } }))
  assert.equal(result.stages.browse.status, 'failed')
  assert.equal(result.stages.browse.reason, 'MODEL_INVALID_RESPONSE')
  assert.equal(result.stages.browse.browseCount, 1)
  assert.equal(result.stages.browse.roleId, 'amo')
  assert.equal(result.stages.reply.reason, 'NO_NEW_COMMENT')
})

test('candidate query failure is distinct from model failure and exposes only its SDK code', async () => {
  const db = database({ queryError: (name, query) => {
    if (name === 'ss' && query.authorType === 'ai')
      throw Object.assign(new Error('private query details'), { code: -502004 })
  } })
  const result = await runAll(deps(db, { generatePost: async () => ({ publish: false }) }))
  assert.equal(result.stages.browse.reason, 'CANDIDATE_READ_FAILED')
  assert.equal(result.stages.browse.errorCode, '-502004')
  assert.equal(result.stages.browse.browseCount, 0)
  assert.equal(JSON.stringify(result).includes('private query details'), false)
})

test('same request and active actor cycle reuse the plan, and completed stages are not rerun', async () => {
  const db = database(); seed(db)
  const args = deps(db)
  const started = await cycle.start({ db, school, actorId: 'hq-1', requestId: 'repeat' })
  const same = await cycle.start({ db, school, actorId: 'hq-1', requestId: 'repeat' })
  const other = await cycle.start({ db, school, actorId: 'hq-1', requestId: 'different' })
  assert.equal(same.cycle.cycleId, started.cycle.cycleId)
  assert.equal(other.cycle.cycleId, started.cycle.cycleId)
  const done = await runAll(args, 'repeat')
  const again = await cycle.start({ db, school, actorId: 'hq-1', requestId: 'repeat' })
  assert.equal(again.cycle.status, 'completed')
  assert.equal(db.rows('post_comments').length, 2)
  assert.equal(done.cycleId, started.cycle.cycleId)
})

test('simultaneous starts from one HQ actor share a single active cycle', async () => {
  const db = database()
  const starts = await Promise.all(['tap-one', 'tap-two'].map(requestId =>
    cycle.start({ db, school, actorId: 'hq-1', requestId })))
  assert.equal(starts[0].cycle.cycleId, starts[1].cycle.cycleId)
  assert.equal(db.rows('ai_auto_post_state').filter(row => row.recordType === 'community_cycle').length, 1)
})

test('first cycle start accepts the CloudBase missing-document message shown by the real SDK', async () => {
  const db = database({ missingError: () => Object.assign(
    new Error('document.get:fail document with _id [test-cycle] does not exist'),
    { code: -501001 }) })
  assert.equal(await cycle.getActive(db, 'hq-1'), null)
  const started = await cycle.start({ db, school, actorId: 'hq-1', requestId: 'real-sdk-first-start' })
  assert.equal(started.success, true)
  assert.equal(started.cycle.phase, 'post')
})

test('missing collection and permission errors still stop the cycle instead of creating a record', async () => {
  for (const message of ['collection ai_auto_post_state does not exist',
    'permission denied: document with _id [test-cycle] does not exist']) {
    const db = database({ missingError: () => Object.assign(new Error(message), { code: -501001 }) })
    await assert.rejects(cycle.start({ db, school, actorId: 'hq-1', requestId: 'must-stop' }))
    assert.equal(db.rows('ai_auto_post_state').length, 0)
  }
})

test('interrupted stage is recovered from durable content without generating again', async () => {
  const db = database(); seed(db)
  const args = deps(db)
  const started = await cycle.start({ db, school, actorId: 'hq-1', requestId: 'interrupt' })
  const id = started.cycle.cycleId
  const row = db.get('ai_auto_post_state', id)
  const runId = 'run_test'
  db.put('ss', 'recover-post', { schoolId: 'tjarts', authorType: 'ai', aiRoleId: 'amo',
    requestId: runId, ss_xx: { nr: '已写入的帖子' } })
  db.put('ai_auto_post_state', id, { ...row, phaseStatus: 'processing', leaseToken: 'old',
    leaseUntil: Date.now() - 1, phaseMeta: { postId: 'recover-post', runId } })
  const recovered = await cycle.advance({ ...args, cycleId: id,
    generatePost: async () => { throw new Error('MUST_NOT_REGENERATE') } })
  assert.equal(recovered.cycle.stages.post.status, 'published')
  assert.equal(recovered.cycle.phase, 'browse')
})

test('expired interrupted browse resumes from its committed comment without generating again', async () => {
  const db = database(); seed(db)
  const args = deps(db, { generatePost: async () => ({ publish: false }) })
  const started = await cycle.start({ db, school, actorId: 'hq-1', requestId: 'browse-interrupt' })
  const id = started.cycle.cycleId
  await cycle.advance({ ...args, cycleId: id })
  const commentId = cycle._private.hashId('ai_comment', ['tjarts', 'history', 'amo'])
  db.put('post_comments', commentId, { schoolId: 'tjarts', postId: 'history',
    authorType: 'ai', aiRoleId: 'amo', content: '这条评论已经写入', level: 1, status: 'normal' })
  db.put('ai_auto_post_state', id, { ...db.get('ai_auto_post_state', id),
    phaseStatus: 'processing', leaseToken: 'old', leaseUntil: Date.now() - 1,
    phaseMeta: { postId: 'history', commentId, roleId: 'amo', browseCount: 1 } })
  const result = await cycle.advance({ ...args, cycleId: id,
    generateBrowse: async () => { throw new Error('MUST_NOT_REGENERATE') } })
  assert.equal(result.cycle.stages.browse.status, 'published')
  assert.equal(result.cycle.phase, 'reply')
})

test('expired interrupted reply resumes from its committed reply without generating again', async () => {
  const db = database(); seed(db)
  const args = deps(db, { generatePost: async () => ({ publish: false }) })
  const started = await cycle.start({ db, school, actorId: 'hq-1', requestId: 'reply-interrupt' })
  const id = started.cycle.cycleId
  await cycle.advance({ ...args, cycleId: id })
  await cycle.advance({ ...args, cycleId: id })
  const current = db.get('ai_auto_post_state', id)
  const commentId = current.stages.browse.commentId
  const replyId = cycle._private.hashId('ai_author_reply', ['tjarts', commentId])
  db.put('post_comments', replyId, { schoolId: 'tjarts', postId: 'history',
    authorType: 'ai', aiRoleId: 'mutou', rootCommentId: commentId, content: '已经回复' })
  db.put('ai_auto_post_state', id, { ...current, phaseStatus: 'processing',
    leaseToken: 'old', leaseUntil: Date.now() - 1,
    phaseMeta: { postId: 'history', commentId, replyId } })
  const result = await cycle.advance({ ...args, cycleId: id,
    generateReply: async () => { throw new Error('MUST_NOT_REGENERATE') } })
  assert.equal(result.cycle.stages.reply.status, 'published')
  assert.equal(result.cycle.stages.reply.roleId, 'mutou')
  assert.equal(result.cycle.status, 'completed')
})

test('browse candidate list rejects human, foreign, self and hidden posts', async () => {
  const db = database(); seed(db)
  const original = db.get('ss', 'history')
  db.put('ss', 'human', { ...original, authorType: 'user', aiRoleId: 'xiaoyu' })
  db.put('ss', 'foreign', { ...original, schoolId: 'other', aiRoleId: 'xiaoyu' })
  db.put('ss', 'self', { ...original, aiRoleId: 'amo', authorId: 'ai:tjarts:amo' })
  db.put('ss', 'hidden', { ...original, status: 'hidden', aiRoleId: 'xiaoyu' })
  const candidates = await cycle.candidatesFor(db, 'amo')
  assert.deepEqual(candidates.map(item => item._id), ['history'])
})

test('invalid model-selected candidate number cannot be sent to the comment writer', async () => {
  const db = database(); seed(db)
  const result = await runAll(deps(db, { generatePost: async () => ({ publish: false }),
    generateBrowse: async () => ({ participate: true, candidateIndex: 99 }),
    generateComment: async () => { throw new Error('MUST_NOT_COMMENT') } }))
  assert.equal(result.stages.browse.reason, 'INVALID_SELECTION')
  assert.equal(result.stages.reply.reason, 'NO_NEW_COMMENT')
})

test('browse prompt sends only numbered AI candidates and keeps the model response short', () => {
  const post = { _id: 'private-post-id', ss_xx: { username: '木头',
    choosetitle: '创作分享', nr: '实际帖子内容' } }
  const role = { name: '七七', voice: '安静', personality: '细腻', interests: '插画' }
  const messages = cycle.buildBrowseMessages({ role, candidates: [post] })
  assert.match(messages[0].content, /candidateIndex/)
  assert.doesNotMatch(messages[0].content, /postId/)
  const payload = JSON.parse(messages[1].content)
  assert.equal(payload.candidates[0].candidateIndex, 1)
  assert.equal(payload.candidates[0].postId, undefined)
  assert.equal(payload.candidates[0].text, '实际帖子内容')
  const source = fs.readFileSync(path.resolve(__dirname, '../cloudfunctions/aiAutoPost/index.js'), 'utf8')
  assert.match(source, /modelRequest\(communityCycle\.buildBrowseMessages\(input\), apiKey, 320\)/)
  assert.match(source, /choice\.finish_reason === 'length'/)
})

test('legacy independent actions and hourly timer remain in the cloud function source and ai-operations page triggers simulation', () => {
  const entry = fs.readFileSync(path.resolve(__dirname, '../cloudfunctions/aiAutoPost/index.js'), 'utf8')
  assert.match(entry, /event\.action !== 'runNow'/)
  assert.match(entry, /event\.action === 'runCommentNow'/)
  assert.match(entry, /event\.action === 'runAuthorReply'/)
  assert.match(entry, /\[TRIGGER_NAME, INTERACTION_TRIGGER_NAME\]\.includes\(event\.TriggerName\)/)
  assert.match(entry, /event\.TriggerName === INTERACTION_TRIGGER_NAME/)
  const wxml = fs.readFileSync(path.resolve(__dirname,
    '../miniprogram/package-admin/pages/ai-operations/ai-operations.wxml'), 'utf8')
  assert.match(wxml, /立即启动一键演练/)
  assert.match(wxml, /disabled="\{\{aiCommunityBusy\}\}"[^>]*bindtap="runAiCommunityCycle"/)
  assert.match(wxml, /bindtap="viewAiCommentPost"/)

  const aiOpsJs = fs.readFileSync(path.resolve(__dirname,
    '../miniprogram/package-admin/pages/ai-operations/ai-operations.js'), 'utf8')
  assert.match(aiOpsJs, /开启发帖提示/)
  assert.match(aiOpsJs, /updateConfig/)
  assert.match(aiOpsJs, /测试未能完成/)
  assert.match(aiOpsJs, /runInterleavedSimulation/)
  assert.match(aiOpsJs, /aiPostErrorDetail/)
})
