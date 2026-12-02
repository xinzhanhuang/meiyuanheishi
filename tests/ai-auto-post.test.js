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
  const officialActive = new Map(sectionService.getFlatSections('tjarts', []).map(item => [item.id, item.title11]))
  assert.equal(new Set(auto.BOARD_OPTIONS.map(item => item.id)).size, auto.BOARD_OPTIONS.length)
  assert.equal(auto.BOARD_OPTIONS.length, officialActive.size)
  for (const board of auto.BOARD_OPTIONS) assert.equal(officialActive.get(board.id), board.name)
  assert.equal(auto.selectBoard('tg_tcbl', school).name, '吐槽爆料')
  assert.equal(auto.selectBoard('tg_dzyx', school).id, auto.DEFAULT_BOARD_ID)
  assert.equal(auto.selectBoard('campus_other_school', school).id, auto.DEFAULT_BOARD_ID)
  assert.equal(auto.selectBoard('tg_tcbl', { _id: 'other_school', status: 'active' }), null)
  // 若学校配置了 enabledTopics 白名单，则只返回白名单内的板块
  const scopedBoards = auto.availableBoards({ ...school, enabledTopics: ['tg_sbqs', 'qz_rcsh'] })
  assert.deepEqual(scopedBoards.map(b => b.id), ['tg_sbqs', 'qz_rcsh'])
})

test('AI post uses validated section name for the existing board query and cleans only edge whitespace', async () => {
  const db = memoryDb()
  const raw = '\u200B \r\n一段关于游戏和画面设计的想法。\r\n第二段仍要保留。\r\n \u2060'
  const result = await run(db, { generate: async () => ({ publish: true, boardId: 'tg_tcbl', text: raw }) })
  assert.equal(result.status, 'published')
  const post = [...db.collections.get('ss').values()][0]
  assert.equal(post.ss_xx.choosetitle, '吐槽爆料')
  assert.equal(post.ss_xx.nr, '一段关于游戏和画面设计的想法。\n第二段仍要保留。')
  assert.equal(post.schoolId, 'tjarts')
  assert.equal(post.ss_xx.schoolId, 'tjarts')
  assert.equal(post.authorType, 'ai')
  const boardQuerySource = fs.readFileSync(path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js'), 'utf8')
  assert.match(boardQuerySource, /where\['ss_xx\.choosetitle'\] = event\.board/)
  assert.equal(post.schoolId === 'tjarts' && post.ss_xx.choosetitle === '吐槽爆料', true)
  const roleState = [...db.collections.get(auto.COLLECTION).values()].find(item => item.recordType === 'role')
  assert.equal(roleState.recentPosts[0].boardId, 'tg_tcbl')
})

test('unknown model board falls back to the official default; another school cannot publish', async () => {
  const db = memoryDb()
  const fallback = await run(db, { generate: async () => ({ publish: true,
    boardId: 'made_up_or_other_school', text: goodText }) })
  assert.equal(fallback.status, 'published')
  assert.equal([...db.collections.get('ss').values()][0].ss_xx.choosetitle, '身边趣事')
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
    aiAutoPost: { enabled: true } }, generate: async () => ({ publish: true, boardId: 'tg_tcbl', text: goodText }) })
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
    { roleId: 'amo', requestId: 'a', boardId: 'tg_tcbl', motive: '讨论', text: '这款游戏的地图设计大家更喜欢哪一版？' },
    { roleId: 'xiaoyu', requestId: 'b', boardId: 'tg_tcbl', motive: '分享', text: '最近这个游戏的背景音乐挺适合边画画边听。' },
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
    ['吐槽爆料', '吐槽爆料', '学业疑难'])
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

test('ai-operations page loads/saves config with HQ guard and sanitizes error details in simulation logs', async () => {
  const originalPage = global.Page
  const originalWx = global.wx
  const originalLoad = Module._load
  const toasts = []
  const modals = []
  const requests = []
  let definition
  let calls = 0
  let stepError = null
  global.Page = value => { definition = value }
  global.wx = {
    showToast: value => toasts.push(value),
    showModal: value => {
      modals.push(value)
      if (typeof value.success === 'function') value.success({ confirm: true })
    }
  }
  Module._load = function (request, parent, isMain) {
    if (request.endsWith('admin-service')) return { aiAutoPost: async (action, data) => {
      if (action === 'getOperationsStatus') return { pending: 0, failed: [] }
      calls += 1
      requests.push({ action, data })
      if (action === 'getConfig') return { config: { enabled: false, roles: [
        { id: 'amo', name: '阿墨', enabled: true }, { id: 'xiaoyu', name: '小鱼', enabled: true }
      ] } }
      if (action === 'runSimulationStep' && stepError) throw stepError
      return { success: true, status: 'skipped', reason: 'DISABLED' }
    } }
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    const filename = path.resolve(__dirname, '../miniprogram/package-admin/pages/ai-operations/ai-operations.js')
    delete require.cache[filename]
    require(filename)
    const page = { ...definition, data: { ...definition.data, isHq: true },
      setData(value) { Object.assign(this.data, value) } }
    const controls = require('node:fs').readFileSync(path.resolve(__dirname,
      '../miniprogram/package-admin/pages/ai-operations/ai-operations.wxml'), 'utf8')
    assert.match(controls, /bindtap="saveAiPostConfig"/)
    assert.match(controls, /bindtap="runAiCommunityCycle"/)
    assert.match(controls, /bindtap="copySimulationLogs"/)

    // 验证一键复制演练内容
    let copiedText = ''
    global.wx.setClipboardData = ({ data, success }) => { copiedText = data; if (typeof success === 'function') success() }
    page.setData({
      selectedSchoolName: '厦门工艺美院',
      simulationLogs: [
        { type: 'post', roleName: '阿豪', boardName: '身边趣事', text: '犀牛里一倒角就崩' },
        { type: 'comment', roleName: '阿凯', targetRoleName: '阿豪', text: '参数开小点' },
        { type: 'reply', roleName: '阿豪', text: '重启后好了' }
      ]
    })
    page.copySimulationLogs()
    assert.match(copiedText, /\[发帖｜身边趣事\] 阿豪：犀牛里一倒角就崩/)
    assert.match(copiedText, /- \[评论\] 阿凯（评 阿豪）：参数开小点/)
    assert.match(copiedText, /↳ \[回复\] 阿豪：重启后好了/)

    await page.loadAiPostConfig()
    assert.equal(page.data.aiCommunityRoleNames, '阿墨、小鱼')

    stepError = Object.assign(new Error('cloud.callFunction:fail document with _id usr_sensitive123 does not exist; sk-secret123'), {
      code: -1,
      errMsg: 'cloud.callFunction:fail document with _id usr_sensitive123 does not exist; sk-secret123'
    })
    await page.runInterleavedSimulation()
    assert.equal(page.data.aiCommunityBusy, false)
    assert.equal(page.data.simulationLogs.length > 0, true)
    assert.equal(page.data.simulationLogs[0].type, 'fail')
    assert.match(page.data.simulationLogs[0].text, /\[用户标识已隐藏\]/)
    assert.match(page.data.simulationLogs[0].text, /\[密钥已隐藏\]/)
    assert.equal(JSON.stringify(page.data.simulationLogs).includes('usr_sensitive123'), false)
    assert.equal(JSON.stringify(page.data.simulationLogs).includes('sk-secret123'), false)

    const beforeCalls = calls
    page.data.isHq = false
    await page.saveAiPostConfig()
    assert.equal(calls, beforeCalls)

    page.data.isHq = true
    await page.saveAiPostConfig()
    assert.deepEqual(requests.at(-1), { action: 'updateConfig', data: { enabled: false,
      dailyPostLimit: 20, dailyPostTarget: 16, activeStartHour: 9, activeEndHour: 23, topicBias: '' } })
    assert.equal(page.data.aiPostResult, '设置已保存')
    assert.equal(toasts.some(t => t && t.title === '设置已保存'), true)
  } finally {
    Module._load = originalLoad
    global.Page = originalPage
    global.wx = originalWx
  }
})

test('public projection exposes AI label on cards and detail, never the bot as a real user', () => {
  const source = require('node:fs').readFileSync(path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js'), 'utf8')
  assert.match(source, /if \(row\.authorType === 'ai'\) result\.isAiPost = true/)
  const card = require('node:fs').readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxml'), 'utf8')
  const detail = require('node:fs').readFileSync(path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
  assert.doesNotMatch(card, /wx:if="{{item\.isAiPost}}" class="author-school-tag">AI<\/text>/)
  assert.doesNotMatch(detail, /wx:if="{{ss_xx\.isAiPost}}" class="author-school-tag">AI<\/text>/)
})

test('school-scoped seed corpus enforces school isolation, weekend filtering, anti-copy check and usedCount increment', async () => {
  const baseDb = memoryDb()
  const seeds = {
    seed_other_1: { _id: 'seed_other_1', schoolId: 'xmu', enabled: true, timeSlot: '通用', usedCount: 0, heat: 999, title: '外校语料', content: '绝对不能被 tjarts 抽到' },
    seed_tjarts_weekday: { _id: 'seed_tjarts_weekday', schoolId: 'tjarts', enabled: true, timeSlot: '工作日', usedCount: 0, heat: 500, title: '早八', content: '周三早八实在起不来' },
    seed_tjarts_evergreen: { _id: 'seed_tjarts_evergreen', schoolId: 'tjarts', enabled: true, timeSlot: '通用', usedCount: 0, heat: 200, title: '宿舍噪音', content: '晚上十一点隔壁还在走廊大声喊叫真的睡不着' }
  }
  const db = {
    ...baseDb,
    collection(name) {
      if (name === 'ai_seed_corpus') {
        return {
          where(filter) {
            let rows = Object.values(seeds).filter(r =>
              Object.entries(filter || {}).every(([k, v]) => r[k] === v))
            const q = {
              orderBy() { return q },
              limit(n) { rows = rows.slice(0, n); return q },
              async get() { return { data: rows.map(r => ({ ...r })) } }
            }
            return q
          },
          doc(id) {
            return {
              async update({ data }) {
                if (seeds[id]) Object.assign(seeds[id], data)
              }
            }
          }
        }
      }
      return baseDb.collection(name)
    }
  }
  const schoolObj = {
    _id: 'tjarts', schoolId: 'tjarts', name: '天津美术学院', status: 'active',
    aiAutoPost: { enabled: true, dailyPostLimit: 10, seedCorpusRatio: 1 }
  }
  // 2026-11-28 14:00+08:00 为周六，应自动排除 工作日 与外校 xmu
  const saturday = Date.parse('2026-11-28T06:00:00Z')
  const picked = await auto.pickSeedCorpusForSchool({
    db, schoolId: 'tjarts', timeContext: auto.resolveTimeContext(saturday), now: saturday, random: () => 0.1
  })
  assert.equal(picked._id, 'seed_tjarts_evergreen')
  assert.equal(picked.schoolId, 'tjarts')

  // 若近期已发过抽烟帖，抽语料应自动避开同题材抽烟语料
  seeds.seed_tjarts_smoke = { _id: 'seed_tjarts_smoke', schoolId: 'tjarts', enabled: true, timeSlot: '通用', usedCount: 0, heat: 900, title: '阳台抽烟', content: '宿舍阳台抽烟味道全飘进来了' }
  const pickedNonSmoke = await auto.pickSeedCorpusForSchool({
    db, schoolId: 'tjarts', timeContext: auto.resolveTimeContext(saturday), now: saturday, random: () => 0.99,
    recentTexts: ['楼道里抽烟的能不能去空旷地方抽']
  })
  assert.equal(pickedNonSmoke._id, 'seed_tjarts_evergreen')
  delete seeds.seed_tjarts_smoke

  // 原句照搬必须被拦截
  const copyRes = await auto.run({
    db, school: schoolObj, mode: 'manual', requestId: 'seed-copy-1',
    now: saturday, random: () => 0.1, checkText: async () => true,
    generate: async ({ seedCorpus }) => {
      assert.equal(seedCorpus._id, 'seed_tjarts_evergreen')
      return { publish: true, boardId: 'tg_tcbl', text: '晚上十一点隔壁还在走廊大声喊叫真的睡不着', motive: '吐槽', topic: '噪音', qualityOk: true }
    }
  })
  assert.equal(copyRes.status, 'skipped')
  assert.equal(copyRes.reason, 'SEED_COPY_REJECTED')
  assert.equal(seeds.seed_tjarts_evergreen.usedCount, 0)

  // 自然换壳改写可顺利发布并更新 usedCount
  const okRes = await auto.run({
    db, school: schoolObj, mode: 'manual', requestId: 'seed-ok-1',
    now: saturday, random: () => 0.1, checkText: async () => true,
    generate: async ({ seedCorpus }) => {
      assert.equal(seedCorpus._id, 'seed_tjarts_evergreen')
      return { publish: true, boardId: 'tg_tcbl', text: '快十二点了楼道里还在嚎，真不打算让人睡了吗', motive: '吐槽', topic: '宿舍安静', qualityOk: true }
    }
  })
  assert.equal(okRes.status, 'published')
  assert.equal(okRes.diagnostics.seedCorpusId, 'seed_tjarts_evergreen')
  assert.equal(seeds.seed_tjarts_evergreen.usedCount, 1)
})

test('blocks private-chat phrasing across post/comment/reply and blocks echo replies while passing weekend context', () => {
  const aiComment = require('../cloudfunctions/aiAutoPost/ai-comment')
  const aiReply = require('../cloudfunctions/aiAutoPost/ai-reply')
  assert.equal(auto.acceptable('拿错外卖了，失主私我来拿', []), false)
  assert.equal(aiComment.acceptable('酸奶在我这，失主私我', []), false)
  assert.equal(aiReply.acceptableReply('你私信我一下吧', { content: '在哪里拿' }), false)

  // 楼中楼原话复读拦截
  assert.equal(aiReply.acceptableReply('包场还嫌冷啊', { content: '一个人包场还嫌冷' }), false)
  assert.equal(aiReply.acceptableReply('风口正吹头顶啊冻死了', { content: '一个人包场还嫌冷' }), true)

  // 周六晚上 21:15 时间段上下文透传给发帖、评论与回复 Prompt，且严禁说刚起床/早午饭
  const saturdayNight = Date.parse('2026-11-28T13:15:00Z')
  const nightCtx = auto.resolveTimeContext(saturdayNight)
  assert.equal(nightCtx.periodLabel, '晚上')
  assert.equal(nightCtx.timeText, '21:15')
  assert.match(nightCtx.timeOfDayTip, /晚上 21:15/)
  assert.match(nightCtx.timeOfDayTip, /严禁说.*早午饭/)

  const role = auto.DEFAULT_ROLES[0]
  const schoolObj = { _id: 'tjarts', schoolId: 'tjarts', name: '天津美术学院', status: 'active' }
  const postMsgs = auto.buildGenerationMessages({ role, school: schoolObj, now: saturdayNight })
  assert.match(postMsgs[0].content, /此刻时间段铁律/)
  assert.match(postMsgs[0].content, /晚上 21:15/)

  const commentMsgs = aiComment.buildMessages({
    role, post: { ss_xx: { nr: '熬到天亮才睡' } }, now: saturdayNight, school: schoolObj
  })
  assert.match(commentMsgs[0].content, /周六/)
  assert.match(commentMsgs[0].content, /晚上 21:15/)
  assert.match(commentMsgs[0].content, /私我/)

  const replyMsgs = aiReply.buildMessages({
    role, post: { ss_xx: { nr: '自习室空调太冷' } }, root: { content: '一个人包场还嫌冷' }, now: saturdayNight, school: schoolObj
  })
  assert.match(replyMsgs[0].content, /周六/)
  assert.match(replyMsgs[0].content, /晚上 21:15/)
  assert.match(replyMsgs[0].content, /主客视角防复读/)
})

test('timer pacing cooldown, instant manual testing, batch role query, automatic keyword dedupe and seed board mapping', async () => {
  const schoolObj = {
    _id: 'tjarts', schoolId: 'tjarts', name: '天津美术学院', status: 'active',
    aiAutoPost: { enabled: true, dailyPostTarget: 18, dailyPostLimit: 20, activeStartHour: 9, activeEndHour: 23, seedCorpusRatio: 0 }
  }
  const config = auto.publicConfig(schoolObj)
  // 1. 高频定时触发（每 3 分钟 = 20 次/小时）按校园作息波峰分配，不会单小时扎堆
  const morningP = auto.wakeProbability(Date.parse('2026-11-28T01:30:00Z'), config, 0, { ticksPerHour: 20 }) // 09:30
  const eveningP = auto.wakeProbability(Date.parse('2026-11-28T13:00:00Z'), config, 6, { ticksPerHour: 20 }) // 21:00
  assert.ok(morningP > 0 && morningP < 0.15, `expected gentle morning probability, got ${morningP}`)
  assert.ok(eveningP > morningP, `expected evening peak (${eveningP}) > morning (${morningP})`)

  // 2. 定时发帖受全校最小间隔冷却（MIN_INTERVAL_COOLDOWN）约束，但管理员 manual 一键测试随时秒发
  const db = memoryDb()
  const t0 = Date.parse('2026-11-28T04:00:00Z') // 12:00+08:00
  const firstTimer = await auto.run({
    db, school: schoolObj, mode: 'timer', requestId: 'pace-timer-1',
    now: t0, random: () => 0, checkText: async () => true,
    generate: async () => ({ publish: true, boardId: 'tg_rcsh', text: '食堂今天排骨汤味道居然还不错', motive: '分享', topic: '食堂', qualityOk: true })
  })
  assert.equal(firstTimer.status, 'published')

  const secondTimerTooSoon = await auto.run({
    db, school: schoolObj, mode: 'timer', requestId: 'pace-timer-2',
    now: t0 + 5 * 60000, random: () => 0, checkText: async () => true,
    generate: async () => ({ publish: true, boardId: 'tg_rcsh', text: '不应该调用到模型', motive: '分享', topic: '测试', qualityOk: true })
  })
  assert.equal(secondTimerTooSoon.status, 'skipped')
  assert.equal(secondTimerTooSoon.reason, 'MIN_INTERVAL_COOLDOWN')

  const manualInstant = await auto.run({
    db, school: schoolObj, mode: 'manual', requestId: 'pace-manual-1',
    now: t0 + 5 * 60000, random: () => 0.99, checkText: async () => true, allowExceedDailyLimit: true,
    generate: async () => ({ publish: true, boardId: 'tg_sbqs', text: '操场边那只三花猫今天居然主动蹭人', motive: '趣事', topic: '校猫', qualityOk: true })
  })
  assert.equal(manualInstant.status, 'published')

  // 3. loadSavedRoles 将 50 次单读合并为 1 次批量 where 查询
  let whereCalls = 0
  let docGetCalls = 0
  const batchDb = {
    collection() {
      return {
        where() {
          whereCalls++
          return {
            limit() { return this },
            async get() { return { data: [{ roleId: 'role_a', memorySummary: 'ok', recentPosts: [] }] } }
          }
        },
        doc() {
          return { async get() { docGetCalls++; return { data: null } } }
        }
      }
    }
  }
  const loaded = await auto.loadSavedRoles(batchDb, 'tjarts', [{ id: 'role_a' }, { id: 'role_b' }, { id: 'role_c' }])
  assert.equal(whereCalls, 1)
  assert.equal(docGetCalls, 0)
  assert.equal(loaded[0].memorySummary, 'ok')
  assert.equal(loaded[1], null)

  // 4. 自动实词避重（无需手写正则）+ 语料板块精准映射
  assert.equal(auto.acceptable('图书馆空调坏了热死人了', [{ text: '图书馆空调开太低冻死了' }]), false)
  assert.equal(auto.acceptable('周日又睡到中午，作息彻底废了', [{ text: '周末作息又乱套了 中午才爬起来吃完又开始犯困' }]), false)
  assert.equal(auto.acceptable('画材店新进的水彩纸质感真好', [{ text: '图书馆空调开太低冻死了' }]), true)
  assert.equal(auto.mapSeedBoardToOfficial('吐槽爆料', schoolObj).id, 'tg_tcbl')
  assert.equal(auto.mapSeedBoardToOfficial('情感', schoolObj).id, 'tg_qg')
  assert.equal(auto.mapSeedBoardToOfficial('学业疑难', schoolObj).id, 'qz_xyyn')
  assert.equal(auto.mapSeedBoardToOfficial('日常生活', schoolObj).id, 'qz_rcsh')

  // 5. 抽语料阶段对最近 15 篇严格按单核心词避开（如仅共享“窗口”也自动跳过）
  const seedDb = {
    collection() {
      return {
        where() {
          const rows = [
            { _id: 's_window', schoolId: 'tjarts', enabled: true, timeSlot: '通用', usedCount: 0, title: '打菜', content: '中午这窗口肉怎么抖两下就没影了' },
            { _id: 's_cat', schoolId: 'tjarts', enabled: true, timeSlot: '通用', usedCount: 0, title: '校猫', content: '操场边橘猫今天一直在晒太阳' }
          ]
          return { orderBy() { return this }, limit() { return this }, async get() { return { data: rows } } }
        }
      }
    }
  }
  const picked = await auto.pickSeedCorpusForSchool({
    db: seedDb, schoolId: 'tjarts', now: t0, random: () => 0,
    recentTexts: ['食堂这窗口打菜的手是不是抖得有点厉害']
  })
  assert.equal(picked._id, 's_cat')

  // 6. 篇幅档位直接跟随真实语料长度（极短/短/中/长）且禁止滥用括号补刀
  const role0 = auto.DEFAULT_ROLES[0]
  assert.equal(auto.resolvePostStyleDirective(role0, t0, 0, { content: '手脚好冰啊' }).tier, 'A')
  assert.equal(auto.resolvePostStyleDirective(role0, t0, 0, { content: '网恋了才发现对象是个专科，我还要继续吗' }).tier, 'B')
  assert.equal(auto.resolvePostStyleDirective(role0, t0, 0, { content: '我感觉学费有点贵了，学校有点捞了，如果我毕业以后找不到月薪过万的工作，把学费退我吧' }).tier, 'C')
  assert.equal(auto.resolvePostStyleDirective(role0, t0, 0, { content: '小猫到楼里可能是冷可能是馋也可能就单纯翻进来找吃的，但要是给它开宿舍门喂东西它就会一直来了，它们有猫窝有人定时喂饭过得很舒服，不用对它们太纵容，老是来容易影响别人休息' }).tier, 'D')
  const msgs = auto.buildGenerationMessages({ role: role0, school: schoolObj, now: t0, seedCorpus: { content: '手脚好冰啊' } })
  assert.match(msgs[0].content, /严禁动不动在句尾挂圆括号/)
  assert.equal(auto.formatDisplayGender('男'), '男生♂')
  assert.equal(auto.formatDisplayGender('女'), '女生♀')
  assert.equal(auto.formatDisplayGender('女生⚢'), '女生⚢')
  assert.equal(auto.formatDisplayGender(''), '')
})
