const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const Module = require('node:module')
const auto = require('../cloudfunctions/aiAutoPost/auto-post')
const sectionService = require('../miniprogram/services/section-service')

function memoryDb() {
  const clone = value => JSON.parse(JSON.stringify(value))
  const collections = new Map()
  const writes = []
  let queue = Promise.resolve()
  function table(name) {
    if (!collections.has(name)) collections.set(name, new Map())
    return collections.get(name)
  }
  const db = {
    collections, writes,
    collection(name) {
      return { doc(id) {
        return {
          async get() {
            const value = table(name).get(id)
            if (!value) throw Object.assign(new Error('missing'), { code: 'DOCUMENT_NOT_FOUND' })
            return { data: clone(value) }
          },
          async set({ data }) {
            table(name).set(id, clone(data))
            writes.push([name, id, 'set'])
          }
        }
      }, async add({ data }) {
        writes.push([name, '', 'add'])
        return { _id: String(writes.length), data }
      } }
    },
    runTransaction(fn) {
      const work = queue.then(() => fn(db))
      queue = work.catch(() => {})
      return work
    }
  }
  return db
}

const school = { _id: 'tjarts', name: '天津美术学院', status: 'active',
  aiAutoPost: { enabled: true, maxPostsPerDay: 1 } }
const now = Date.UTC(2026, 9, 29, 3)
const goodText = '下课路上看到一片很安静的云，突然想把今天画画时的心情记下来。'
function run(db, overrides = {}) {
  return auto.run({ db, school, mode: 'manual', requestId: 'r1', roleId: 'amo',
    now, generate: async () => ({ publish: true, text: goodText, memorySummary: '最近关注画画与日常观察。' }),
    checkText: async () => true, ...overrides })
}

function sdkIdentityDb() {
  const db = memoryDb()
  const collection = db.collection.bind(db)
  db.collection = name => {
    const table = collection(name)
    return {
      ...table,
      doc(id) {
        const ref = table.doc(id)
        return {
          ...ref,
          async get() {
            const response = await ref.get()
            return { data: { ...response.data, _id: id } }
          },
          async set({ data }) {
            if (Object.prototype.hasOwnProperty.call(data, '_id')) {
              throw Object.assign(new Error('document.set:fail -501007 invalid parameters. 不能更新_id的值'), { errCode: -501007 })
            }
            return ref.set({ data })
          }
        }
      }
    }
  }
  return db
}

test('SDK returned _id is never written back when publishing or recording a skipped run', async () => {
  const publishedDb = sdkIdentityDb()
  const published = await run(publishedDb)
  assert.equal(published.status, 'published')
  assert.equal(publishedDb.collections.get('ss').size, 1)
  const day = [...publishedDb.collections.get(auto.COLLECTION).values()].find(item => item.recordType === 'day')
  assert.equal(day.published, 1)
  assert.equal(day.reserved, 0)

  const skippedDb = sdkIdentityDb()
  const skipped = await run(skippedDb, { generate: async () => ({ publish: false }) })
  assert.equal(skipped.status, 'skipped')
  assert.equal(skippedDb.collections.get('ss'), undefined)
  const completedRun = [...skippedDb.collections.get(auto.COLLECTION).values()].find(item => item.recordType === 'run')
  assert.equal(completedRun.status, 'skipped')
})

test('first run accepts real SDK missing-document error without masking missing collection', async () => {
  const db = memoryDb()
  const originalCollection = db.collection.bind(db)
  db.collection = name => {
    const collection = originalCollection(name)
    if (name !== auto.COLLECTION) return collection
    return {
      ...collection,
      doc(id) {
        const ref = collection.doc(id)
        return {
          ...ref,
          async get() {
            try { return await ref.get() } catch (error) {
              if (error.code === 'DOCUMENT_NOT_FOUND') {
                throw Object.assign(new Error(`document with _id ${id} does not exist`), {
                  errCode: -502001,
                  errMsg: `document.get:fail document with _id ${id} does not exist`
                })
              }
              throw error
            }
          }
        }
      }
    }
  }
  const result = await run(db)
  assert.equal(result.status, 'published')
  assert.equal(db.collections.get('ss').size, 1)

  const absentCollectionDb = memoryDb()
  const missingCollection = absentCollectionDb.collection.bind(absentCollectionDb)
  absentCollectionDb.collection = name => name === auto.COLLECTION
    ? { doc() { return { async get() {
      throw Object.assign(new Error('collection not exists'), { errCode: -502005 })
    } } } }
    : missingCollection(name)
  await assert.rejects(run(absentCollectionDb), /collection not exists/)
  assert.equal(absentCollectionDb.writes.length, 0)
})

test('four role defaults are separate; switch is closed unless explicitly enabled', async () => {
  assert.deepEqual(auto.DEFAULT_ROLES.map(role => role.name), ['阿墨', '小鱼', '木头', '七七'])
  assert.equal(new Set(auto.DEFAULT_ROLES.map(role => role.personality)).size, 4)
  assert.equal(new Set(auto.DEFAULT_ROLES.map(role => role.voice)).size, 4)
  assert.equal(auto.DEFAULT_ROLES.every(role => role.examples.length === 2), true)
  const edited = auto.configuredRoles({ roles: { amo: {
    personality: '云端覆盖的人设', voice: '云端覆盖的表达方式',
    examples: ['短句。', '一段稍长的观点。']
  } } })
  assert.deepEqual(edited[0].examples, ['短句。', '一段稍长的观点。'])
  assert.equal(edited[0].personality, '云端覆盖的人设')
  assert.equal(edited[0].voice, '云端覆盖的表达方式')
  assert.equal(edited[1].voice, auto.DEFAULT_ROLES[1].voice)
  const db = memoryDb()
  const res = await run(db, { school: { ...school, aiAutoPost: {} } })
  assert.equal(res.reason, 'DISABLED')
  assert.equal(res.success, true)
  assert.equal(db.writes.length, 0)
  const preparing = await run(db, { school: { ...school, status: 'preparing' } })
  assert.equal(preparing.reason, 'SCHOOL_UNAVAILABLE')
})

test('generation prompt combines one role, trusted school facts, own history and recent other AI topics', () => {
  const role = auto.configuredRoles({})[1]
  const recent = Array.from({ length: 12 }, (_, i) => ({ text: '我的近期帖子' + i, topic: '话题' + i }))
  const otherRecent = Array.from({ length: 10 }, (_, i) => ({ roleId: 'amo', topic: '其他话题' + i }))
  const messages = auto.buildGenerationMessages({ role, school: { _id: 'tjarts', name: '天津美术学院', city: '天津',
    description: '已核实的学校简介', customSecret: '不应传入' },
  recent, otherRecent, mode: 'timer' })
  assert.equal(messages.length, 2)
  assert.match(messages[0].content, /同一次生成中自检/)
  assert.match(messages[0].content, /先自主决定表达动机和具体话题/)
  assert.match(messages[0].content, /细节观察→解释→生活道理/)
  assert.match(messages[0].content, /boardId 必须是 availableBoards 中某项的 id 原值/)
  assert.match(messages[0].content, /不虚构亲身经历/)
  const context = JSON.parse(messages[1].content)
  assert.deepEqual(context.school, { name: '天津美术学院', city: '天津', description: '已核实的学校简介' })
  assert.equal(context.role.name, '小鱼')
  assert.equal(context.role.examples.length, 2)
  assert.equal(context.role.voice, role.voice)
  assert.equal(context.availableBoards.length, auto.BOARD_OPTIONS.length)
  assert.match(messages[0].content, /role.voice/)
  assert.match(messages[0].content, /availableBoards/)
  assert.equal(context.ownRecentPosts.length, 10)
  assert.equal(context.ownRecentPosts[0].text, '我的近期帖子2')
  assert.equal(context.otherAiRecentTopics.length, 0)
  assert.match(messages[0].content, /独立发帖禁止隔空接话/)
  assert.match(context.task, /随机唤醒/)
})

test('AI board choices are real official sections and never accept another school custom board', () => {
  const official = new Map(sectionService.getFlatSections('tjarts').map(item => [item.id, item.title11]))
  assert.equal(new Set(auto.BOARD_OPTIONS.map(item => item.id)).size, auto.BOARD_OPTIONS.length)
  for (const board of auto.BOARD_OPTIONS) assert.equal(official.get(board.id), board.name)
  assert.equal(auto.selectBoard('tg_dzyx', school).name, '电子游戏')
  assert.equal(auto.selectBoard('campus_other_school', school).id, auto.DEFAULT_BOARD_ID)
  assert.equal(auto.selectBoard('tg_dzyx', { _id: 'other_school', status: 'active' }), null)
})

test('AI post uses validated section name for the existing board query and cleans only edge whitespace', async () => {
  const db = memoryDb()
  const raw = '\u200B \r\n一段关于游戏和画面设计的想法。\r\n第二段仍要保留。\r\n \u2060'
  const result = await run(db, { generate: async () => ({ publish: true, boardId: 'tg_dzyx', text: raw }) })
  assert.equal(result.status, 'published')
  const post = [...db.collections.get('ss').values()][0]
  assert.equal(post.ss_xx.choosetitle, '电子游戏')
  assert.equal(post.ss_xx.nr, '一段关于游戏和画面设计的想法。\n第二段仍要保留。')
  assert.equal(post.schoolId, 'tjarts')
  assert.equal(post.ss_xx.schoolId, 'tjarts')
  assert.equal(post.authorType, 'ai')
  const boardQuerySource = fs.readFileSync(path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js'), 'utf8')
  assert.match(boardQuerySource, /where\['ss_xx\.choosetitle'\] = event\.board/)
  assert.equal(post.schoolId === 'tjarts' && post.ss_xx.choosetitle === '电子游戏', true)
  const roleState = [...db.collections.get(auto.COLLECTION).values()].find(item => item.recordType === 'role')
  assert.equal(roleState.recentPosts[0].boardId, 'tg_dzyx')
})

test('unknown model board falls back to the official default; another school cannot publish', async () => {
  const db = memoryDb()
  const fallback = await run(db, { generate: async () => ({ publish: true,
    boardId: 'made_up_or_other_school', text: goodText }) })
  assert.equal(fallback.status, 'published')
  assert.equal([...db.collections.get('ss').values()][0].ss_xx.choosetitle, '校园随想')
  assert.equal(fallback.diagnostics.rawBoardId, 'made_up_or_other_school')
  assert.equal(fallback.diagnostics.boardId, auto.DEFAULT_BOARD_ID)
  assert.equal(fallback.diagnostics.boardFallback, true)
  assert.equal(fallback.diagnostics.boardFallbackReason, 'INVALID_BOARD_ID')
  assert.equal(fallback.boardFallbacksToday, 1)
  const loggedRun = [...db.collections.get(auto.COLLECTION).values()].find(item => item.recordType === 'run')
  assert.deepEqual(loggedRun.diagnostics, fallback.diagnostics)
  const repeat = await run(db, { generate: async () => { throw new Error('should not run') } })
  assert.equal(repeat.reason, 'DUPLICATE_REQUEST')
  assert.equal(repeat.diagnostics.boardFallback, true)
  assert.equal([...db.collections.get(auto.COLLECTION).values()].find(item => item.recordType === 'day').boardFallbacks, 1)
  const blockedDb = memoryDb()
  const blocked = await run(blockedDb, { school: { _id: 'other_school', name: '外校', status: 'active',
    aiAutoPost: { enabled: true } }, generate: async () => ({ publish: true, boardId: 'tg_dzyx', text: goodText }) })
  assert.equal(blocked.reason, 'SCHOOL_UNAVAILABLE')
  assert.equal(blockedDb.writes.length, 0)
})

test('missing board choice is observable; valid board keeps raw and final IDs without fallback', async () => {
  const db = memoryDb()
  const missing = await run(db, { generate: async () => ({ publish: true, text: goodText,
    motive: '求助', topic: '绘画工具' }) })
  assert.equal(missing.diagnostics.boardFallbackReason, 'MISSING_BOARD_ID')
  assert.equal(missing.boardFallbacksToday, 1)
  const valid = await run(db, { requestId: 'valid', roleId: 'mutou',
    generate: async () => ({ publish: true, text: '设计软件导出设置在哪里找？',
      motive: '求助', topic: '设计软件', boardId: 'qz_xyyn' }) })
  assert.equal(valid.status, 'published')
  assert.equal(valid.diagnostics.rawBoardId, 'qz_xyyn')
  assert.equal(valid.diagnostics.boardName, '学业疑难')
  assert.equal(valid.diagnostics.boardFallback, false)
  assert.equal(valid.boardFallbacksToday, 1)
})

test('roles may share a board or choose different boards and motives without forced quotas', async () => {
  const db = memoryDb()
  const cases = [
    { roleId: 'amo', requestId: 'a', boardId: 'tg_dzyx', motive: '讨论', text: '这款游戏的地图设计大家更喜欢哪一版？' },
    { roleId: 'xiaoyu', requestId: 'b', boardId: 'tg_dzyx', motive: '分享', text: '最近这个游戏的背景音乐挺适合边画画边听。' },
    { roleId: 'mutou', requestId: 'c', boardId: 'qz_xyyn', motive: '求助', text: '设计软件导出文件总是模糊，设置在哪里？' }
  ]
  for (const item of cases) {
    const res = await run(db, { requestId: item.requestId, roleId: item.roleId,
      generate: async () => ({ publish: true, text: item.text, boardId: item.boardId,
        motive: item.motive, topic: item.text.slice(0, 12) }) })
    assert.equal(res.status, 'published')
    assert.equal(res.diagnostics.motive, item.motive)
    assert.equal(res.diagnostics.boardId, item.boardId)
    assert.equal(res.diagnostics.boardFallback, false)
  }
  assert.deepEqual([...db.collections.get('ss').values()].map(post => post.ss_xx.choosetitle),
    ['电子游戏', '电子游戏', '学业疑难'])
})

test('timer and manual paths share board validation; templates have no literal blank line before body', async () => {
  const db = memoryDb()
  const timed = await run(db, { mode: 'timer', random: () => 0,
    generate: async () => ({ publish: true, boardId: 'qz_xyyn', text: goodText }) })
  assert.equal(timed.status, 'published')
  assert.equal([...db.collections.get('ss').values()][0].ss_xx.choosetitle, '学业疑难')
  const card = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxml'), 'utf8')
  const detail = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
  assert.match(card, /post-content-text[^>]*><text/)
  assert.match(detail, /post-content-text[^>]*><text/)
  assert.match(card, /\}\}{{item\.ss_xx\.nr}}<\/view>/)
  assert.match(detail, /\}\}{{ss_xx\.ss_xx\.nr}}<\/text>/)
})

test('cross-role recent topics are supplied to generator without extra model or database calls', async () => {
  const db = memoryDb()
  const first = await run(db, { requestId: 'amo-1', roleId: 'amo',
    generate: async () => ({ publish: true, text: goodText, topic: '画画', motive: '观察' }) })
  assert.equal(first.status, 'published')
  let input
  const second = await run(db, { requestId: 'xiaoyu-1', roleId: 'xiaoyu',
    generate: async value => { input = value; return { publish: false } } })
  assert.equal(second.status, 'skipped')
  assert.equal(input.otherRecent.length, 1)
  assert.equal(input.otherRecent[0].roleId, 'amo')
  assert.equal(input.otherRecent[0].topic, '画画')
  assert.equal(input.school.name, school.name)
  const roleDoc = [...db.collections.get(auto.COLLECTION).values()].find(value => value.recordType === 'role')
  assert.equal(roleDoc.recentPosts[0].motive, '观察')
})

test('same-call quality rejection skips writing and short natural text is acceptable', async () => {
  assert.equal(auto.acceptable('草图先放着。', []), true)
  const db = memoryDb()
  const skipped = await run(db, { generate: async () => ({ publish: true,
    text: goodText, qualityOk: false }) })
  assert.equal(skipped.reason, 'LOW_QUALITY')
  assert.equal(db.collections.get('ss'), undefined)
})

test('local comparison CLI validates bounded options without loading CloudBase', () => {
  const tool = require('../tools/ai-auto-post-compare')
  assert.equal(tool.options(['--help']).help, true)
  const options = tool.options(['--school-name', '天津美术学院', '--count', '10'])
  assert.equal(options.count, 10)
  assert.equal(options.school.id, auto.SCHOOL_ID)
  assert.equal(auto.buildGenerationMessages({ role: auto.configuredRoles({})[0], school: options.school })[1]
    .content.includes('availableBoards'), true)
  assert.throws(() => tool.options(['--school-name', '天津美术学院', '--count', '100']), /INVALID_ARGUMENT/)
  const baseline = tool.oldMessages({ role: auto.configuredRoles({})[0], school, recent: [],
    otherRecent: [], memorySummary: '', otherRoles: [] })
  assert.equal(baseline.length, 2)
})

test('manual publishing writes one compatible AI-labelled text post and ten-entry memory only', async () => {
  const db = memoryDb()
  const res = await run(db, { actorId: 'hq-user' })
  assert.equal(res.status, 'published')
  const posts = [...db.collections.get('ss').values()]
  assert.equal(posts.length, 1)
  assert.equal(posts[0].authorType, 'ai')
  assert.equal(posts[0].schoolId, 'tjarts')
  assert.equal(posts[0].ss_xx.nr, goodText)
  assert.equal(posts[0].commentStorageVersion, 2)
  assert.equal(posts[0].ss_xx.commentStorageVersion, 2)
  assert.equal(posts[0].isMask, false)
  assert.deepEqual(posts[0].ss_xx.tp, [])
  assert.equal(posts[0].aiReview.status, 'done')
  assert.equal(db.writes.some(item => item[0] === 'users'), false)
  assert.equal(db.writes.some(item => item[0] === 'admin_logs'), true)
  const role = [...db.collections.get(auto.COLLECTION).values()].find(item => item.recordType === 'role')
  assert.equal(role.recentPosts.length, 1)
  assert.match(role.memorySummary, /画画/)
})

test('duplicate request stays idempotent while legacy daily maximum no longer limits publishing', async () => {
  const db = memoryDb()
  await run(db)
  const repeat = await run(db)
  assert.equal(repeat.reason, 'DUPLICATE_REQUEST')
  const [second, third] = await Promise.all([
    run(db, { requestId: 'r2', roleId: 'xiaoyu', generate: async () => ({ publish: true, text: '今天走过校园时想起一首歌，旋律和傍晚的风很搭，想分享给大家。' }) }),
    run(db, { requestId: 'r3', roleId: 'qiqi', generate: async () => ({ publish: true, text: '今晚翻书读到一段关于秋天的文字，想把这份安静留在这里。' }) })
  ])
  assert.deepEqual([second.status, third.status].sort(), ['published', 'published'])
  assert.equal(db.collections.get('ss').size, 3)
  const day = [...db.collections.get(auto.COLLECTION).values()].find(item => item.recordType === 'day')
  assert.equal(day.published, 3)
  assert.equal(auto.publicConfig(school).maxPostsPerDay, undefined)
})

test('configured daily cap is enforced by the shared day transaction, including concurrent claims and zero cap', async () => {
  const cappedSchool = { ...school, aiAutoPost: { enabled: true, dailyPostLimit: 1 } }
  const db = memoryDb()
  const [first, second] = await Promise.all([
    run(db, { school: cappedSchool, requestId: 'cap-a' }),
    run(db, { school: cappedSchool, requestId: 'cap-b' })
  ])
  assert.deepEqual([first.status, second.status].sort(), ['published', 'skipped'])
  assert.equal([first.reason, second.reason].includes('DAILY_LIMIT_REACHED'), true)
  assert.equal(db.collections.get('ss').size, 1)
  const empty = memoryDb()
  const result = await run(empty, { school: { ...school, aiAutoPost: { enabled: true, dailyPostLimit: 0 } } })
  assert.equal(result.reason, 'DAILY_LIMIT_REACHED')
  assert.equal(empty.writes.length, 0)
})

test('timer uses local-hour probability, role active hours, cooldown and weights; manual role remains selectable', () => {
  const noon = Date.UTC(2026, 9, 29, 5)
  const roles = auto.configuredRoles({ roles: {
    amo: { activeHours: [13], postWeight: 1 },
    xiaoyu: { activeHours: [13], postWeight: 9 },
    mutou: { activeHours: [9] }, qiqi: { enabled: false }
  } }).filter(role => role.enabled)
  assert.equal(auto.wakeProbability(noon), 0.35)
  assert.equal(auto.wakeProbability(Date.UTC(2026, 9, 29, 19)), 0.06)
  const states = [{ recentPosts: [{ createdAt: noon - 1000 }] }, null, null]
  assert.equal(auto.pickRole(roles, states, noon, () => 0, 'timer').id, 'xiaoyu')
  assert.equal(auto.pickRole(roles, states, noon, () => 0, 'manual').id, 'amo')
  const none = roles.map(role => ({ ...role, activeHours: [9] }))
  assert.equal(auto.pickRole(none, states, noon, () => 0, 'timer'), null)
})

test('model skip, unsafe text and cross-role duplicate leave no post and release claim', async () => {
  const db = memoryDb()
  assert.equal((await run(db, { generate: async () => ({ publish: false }) })).reason, 'MODEL_SKIPPED')
  assert.equal((await run(db, { requestId: 'r2', generate: async () => ({ publish: true, text: 'https://example.com 报名私聊' }) })).reason, 'LOW_QUALITY')
  assert.equal((await run(db, { requestId: 'r3', checkText: async () => false })).reason, 'CONTENT_CHECK_FAILED')
  assert.equal(db.collections.get('ss'), undefined)
  await run(db, { requestId: 'r4' })
  const repeat = await run(db, { requestId: 'r5', roleId: 'xiaoyu' })
  assert.equal(repeat.reason, 'LOW_QUALITY')
  assert.equal(db.collections.get('ss').size, 1)
})

test('timer probabilistic skip and model failure never create a post', async () => {
  const db = memoryDb()
  assert.equal((await run(db, { mode: 'timer', random: () => 0.8 })).reason, 'NOT_AWAKE')
  const failed = await run(db, { mode: 'timer', random: () => 0, generate: async () => { throw new Error('timeout') } })
  assert.equal(failed.status, 'failed')
  assert.equal(db.collections.get('ss'), undefined)
})

test('missing or invalid model key is reported after task claim, not as an uncaught first-read error', async () => {
  const db = memoryDb()
  const missingKey = await run(db, { generate: async () => { throw new Error('MODEL_KEY_MISSING') } })
  assert.equal(missingKey.status, 'failed')
  assert.equal(missingKey.reason, 'MODEL_KEY_MISSING')
  const invalidKey = await run(db, { requestId: 'invalid-key',
    generate: async () => { throw new Error('MODEL_HTTP_ERROR') } })
  assert.equal(invalidKey.status, 'failed')
  assert.equal(invalidKey.reason, 'MODEL_FAILED')
  assert.equal(db.collections.get('ss'), undefined)
})

test('expired reservation is reclaimed and a stale worker cannot publish after losing its claim', async () => {
  const db = memoryDb()
  let release
  const first = run(db, { school: { ...school, aiAutoPost: { enabled: true, maxPostsPerDay: 1 } },
    generate: () => new Promise(resolve => { release = resolve }) })
  while (!release) await new Promise(resolve => setImmediate(resolve))
  const second = await run(db, { requestId: 'r2', now: now + 121000,
    school: { ...school, aiAutoPost: { enabled: true, maxPostsPerDay: 1 } } })
  assert.equal(second.status, 'published')
  release({ publish: true, text: goodText })
  const late = await first
  assert.equal(late.reason, 'RUN_STATE_CHANGED')
  assert.equal(db.collections.get('ss').size, 1)
})

test('unsafe checker failure and oversized model text skip without writing a post', async () => {
  const db = memoryDb()
  const checkFailure = await run(db, { checkText: async () => { throw new Error('service unavailable') } })
  assert.equal(checkFailure.reason, 'CONTENT_CHECK_FAILED')
  assert.equal(checkFailure.success, true)
  const oversized = await run(db, { requestId: 'r2', generate: async () => ({ publish: true, text: '校园生活'.repeat(200) }) })
  assert.equal(oversized.reason, 'LOW_QUALITY')
  assert.equal(db.collections.get('ss'), undefined)
})

test('client with forged Timer payload cannot enter privileged function', async () => {
  const original = Module._load
  const filename = path.resolve(__dirname, '../cloudfunctions/aiAutoPost/index.js')
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return { DYNAMIC_CURRENT_ENV: 'test', init() {},
      getWXContext: () => ({ OPENID: 'ordinary-user' }),
      database: () => ({ collection: () => ({ where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }) }) }
    return original.call(this, request, parent, isMain)
  }
  delete require.cache[filename]
  let fn
  try { fn = require(filename) } finally { Module._load = original }
  const res = await fn.main({ Type: 'Timer', TriggerName: 'ai_auto_post_hourly', action: 'timer' })
  assert.equal(res.reason, 'PERMISSION_DENIED')
  assert.equal(res.code, 'PERMISSION_DENIED')
})

test('immediate-post button shows progress and safe diagnostics for skips and cloud failures', async () => {
  const originalPage = global.Page
  const originalWx = global.wx
  const originalLoad = Module._load
  const originalInfo = console.info
  const originalWarn = console.warn
  const logs = []
  const toasts = []
  const requests = []
  let definition
  let calls = 0
  let next = { status: 'skipped', reason: 'DISABLED', requestId: 'cloud-1' }
  global.Page = value => { definition = value }
  global.wx = { showToast: value => toasts.push(value) }
  console.info = (...args) => logs.push(args)
  console.warn = (...args) => logs.push(args)
  Module._load = function (request, parent, isMain) {
    if (request.endsWith('admin-service')) return { aiAutoPost: async (action, data) => {
      if (action === 'getOperationsStatus') return { pending: 0, recent: [] }
      calls += 1
      requests.push({ action, data })
      if (action === 'getConfig') return { config: { enabled: false, roles: [
        { id: 'amo', name: '阿墨', enabled: true }, { id: 'xiaoyu', name: '小鱼', enabled: true },
        { id: 'mutou', name: '木头', enabled: true }, { id: 'qiqi', name: '七七', enabled: true }
      ] } }
      return next
    } }
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    const filename = path.resolve(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.js')
    delete require.cache[filename]
    require(filename)
    const page = { ...definition, data: { ...definition.data, isHq: true },
      setData(value) { Object.assign(this.data, value) } }
    const controls = require('node:fs').readFileSync(path.resolve(__dirname,
      '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
    assert.match(controls, /bindtap="onAiPostRoleTap"/)
    assert.doesNotMatch(controls, /每日最多|onAiPostMaxInput/)
    await page.loadAiPostConfig()
    assert.deepEqual(page.data.aiPostRoleIds, ['', 'amo', 'xiaoyu', 'mutou', 'qiqi'])
    page.onAiPostRoleTap({ currentTarget: { dataset: { index: 2 } } })
    assert.equal(page.data.aiPostRoleIndex, 2)
    page.onAiPostRoleTap({ currentTarget: { dataset: { index: 99 } } })
    assert.equal(page.data.aiPostRoleIndex, 2)
    const pending = page.runAiPostNow()
    assert.equal(page.data.aiPostResult, '正在生成并检查文字…')
    await pending
    assert.match(page.data.aiPostResult, /总开关未开启/)
    assert.equal(page.data.aiPostBusy, false)
    assert.equal(logs.some(([, item]) => item && item.stage === 'request' && item.roleId === 'xiaoyu'), true)
    assert.equal(logs.some(([, item]) => item && item.stage === 'response' && item.cloudRequestId === 'cloud-1'), true)

    next = { status: 'published', roleId: 'xiaoyu', diagnostics: { motive: '讨论', topic: '游戏地图',
      rawBoardId: 'unknown', boardId: 'tg_xysx', boardName: '校园随想',
      boardFallback: true, boardFallbackReason: 'INVALID_BOARD_ID' }, boardFallbacksToday: 2 }
    await page.runAiPostNow()
    assert.match(page.data.aiPostResult, /角色：小鱼.*动机：讨论.*板块：校园随想（默认回退）/)
    assert.equal(logs.some(([, item]) => item && item.stage === 'response' &&
      item.rawBoardId === 'unknown' && item.boardFallbacksToday === 2), true)

    next = Promise.reject(Object.assign(new Error('internal details'), {
      code: 'PERMISSION_DENIED', requestId: 'cloud-2', result: { reason: 'PERMISSION_DENIED' }
    }))
    await page.runAiPostNow()
    assert.match(page.data.aiPostResult, /没有总部权限.*cloud-2/)
    assert.equal(logs.some(([, item]) => item && item.stage === 'error' && item.cloudRequestId === 'cloud-2'), true)

    next = Promise.reject(Object.assign(new Error('cloud.callFunction:fail document with _id usr_sensitive123 does not exist; sk-secret123'), {
      code: -1,
      errMsg: 'cloud.callFunction:fail document with _id usr_sensitive123 does not exist; sk-secret123'
    }))
    await page.runAiPostNow()
    assert.match(page.data.aiPostResult, /document with _id.*does not exist/)
    assert.equal(logs.some(([, item]) => item && item.stage === 'error' && item.code === -1 &&
      item.hasServerResult === false && item.detail.includes('document with _id')), true)
    assert.equal(logs.some(entry => JSON.stringify(entry).includes('usr_sensitive123') ||
      JSON.stringify(entry).includes('sk-secret123')), false)

    page.data.isHq = false
    await page.runAiPostNow()
    assert.match(page.data.aiPostResult, /没有总部权限/)
    assert.equal(calls, 5)
    assert.equal(toasts.length, 4)

    page.data.isHq = true
    next = { status: 'updated' }
    await page.saveAiPostConfig()
    assert.deepEqual(requests.at(-1), { action: 'updateConfig', data: { enabled: false,
      dailyPostLimit: 8, dailyPostTarget: 5, activeStartHour: 9, activeEndHour: 23, topicBias: '' } })
    assert.equal(calls, 6)
  } finally {
    Module._load = originalLoad
    console.info = originalInfo
    console.warn = originalWarn
    global.Page = originalPage
    global.wx = originalWx
  }
})

test('public projection exposes AI label on cards and detail, never the bot as a real user', () => {
  const source = require('node:fs').readFileSync(path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js'), 'utf8')
  assert.match(source, /if \(row\.authorType === 'ai'\) result\.isAiPost = true/)
  const card = require('node:fs').readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxml'), 'utf8')
  const detail = require('node:fs').readFileSync(path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
  assert.match(card, /item\.isAiPost.*AI/)
  assert.match(detail, /ss_xx\.isAiPost.*AI/)
})
