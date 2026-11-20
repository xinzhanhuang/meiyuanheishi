const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

const autoPost = require('../cloudfunctions/aiAutoPost/auto-post')
const aiComment = require('../cloudfunctions/aiAutoPost/ai-comment')
const aiReply = require('../cloudfunctions/aiAutoPost/ai-reply')
const autoInteraction = require('../cloudfunctions/aiAutoPost/auto-interaction')
const communityCycle = require('../cloudfunctions/aiAutoPost/community-cycle')

function createMemoryDb() {
  const clone = value => JSON.parse(JSON.stringify(value))
  const collections = new Map()
  let queue = Promise.resolve()

  function table(name) {
    if (!collections.has(name)) collections.set(name, new Map())
    return collections.get(name)
  }

  function matchDoc(doc, query = {}) {
    return Object.entries(query).every(([k, v]) => {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (v._op === 'eq') return doc[k] === v.val
        if (v._op === 'neq') return doc[k] !== v.val
        if (v._op === 'in') return Array.isArray(v.val) && v.val.includes(doc[k])
      }
      return doc[k] === v
    })
  }

  const db = {
    collections,
    command: {
      eq: val => ({ _op: 'eq', val }),
      neq: val => ({ _op: 'neq', val }),
      in: val => ({ _op: 'in', val }),
      inc: val => ({ _op: 'inc', val })
    },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              const value = table(name).get(id)
              if (!value) throw Object.assign(new Error('document.get:fail document does not exist'), { code: 'DOCUMENT_NOT_FOUND' })
              return { data: clone({ _id: id, ...value }) }
            },
            async set({ data }) {
              table(name).set(id, clone(data))
            },
            async update({ data }) {
              const existing = table(name).get(id) || {}
              const next = { ...existing }
              for (const [k, v] of Object.entries(data || {})) {
                if (v && typeof v === 'object' && v._op === 'inc') {
                  next[k] = Number(next[k] || 0) + Number(v.val || 0)
                } else {
                  next[k] = v
                }
              }
              table(name).set(id, clone(next))
            }
          }
        },
        where(query) {
          return {
            orderBy() { return this },
            limit(n) {
              return {
                async get() {
                  const list = [...table(name).entries()]
                    .map(([id, doc]) => ({ _id: id, ...clone(doc) }))
                    .filter(doc => matchDoc(doc, query))
                    .slice(0, n)
                  return { data: list }
                }
              }
            },
            async count() {
              const total = [...table(name).entries()]
                .map(([id, doc]) => ({ _id: id, ...clone(doc) }))
                .filter(doc => matchDoc(doc, query)).length
              return { total }
            },
            async get() {
              const list = [...table(name).entries()]
                .map(([id, doc]) => ({ _id: id, ...clone(doc) }))
                .filter(doc => matchDoc(doc, query))
              return { data: list }
            }
          }
        },
        limit(n) {
          return {
            async get() {
              const list = [...table(name).entries()]
                .map(([id, doc]) => ({ _id: id, ...clone(doc) }))
                .slice(0, n)
              return { data: list }
            }
          }
        },
        async add({ data }) {
          const id = (data && data._id) || `${name}_${table(name).size + 1}`
          table(name).set(id, clone(data))
          return { _id: id, data }
        }
      }
    },
    runTransaction(fn) {
      const work = queue.then(() => fn(db))
      queue = work.catch(() => {})
      return work
    }
  }
  return db
}

test('1. Global vs School-Specific AI Roles: merge, override, and school isolation', () => {
  const globalRoles = {
    global_foodie: {
      name: '干饭大王',
      major: '市场营销',
      grade: '大二',
      voice: '永远在问哪家好吃',
      postWeight: 2,
      commentWeight: 3,
      enabled: true
    }
  }
  const xmuConfig = {
    enabled: true,
    roles: {
      xmu_singer: {
        name: '芙蓉湖歌手',
        schoolId: 'xmu',
        major: '音乐学',
        grade: '大三',
        voice: '喜欢聊练琴和演出',
        enabled: true
      }
    }
  }
  const tjartsConfig = {
    enabled: true,
    roles: {
      // tjarts locally disables global_foodie while adding its own school role
      global_foodie: {
        name: '干饭大王',
        enabled: false
      },
      tj_painter: {
        name: '天美油画生',
        schoolId: 'tjarts',
        major: '油画',
        enabled: true
      }
    }
  }

  const xmuRoles = autoPost.configuredRoles(xmuConfig, 'xmu', globalRoles)
  const tjRoles = autoPost.configuredRoles(tjartsConfig, 'tjarts', globalRoles)

  // XMU gets 4 default global roles + global_foodie (scope: 'global') + xmu_singer (scope: 'school')
  const xmuFoodie = xmuRoles.find(r => r.id === 'global_foodie')
  const xmuSinger = xmuRoles.find(r => r.id === 'xmu_singer')
  assert.ok(xmuFoodie, 'global role is available in xmu')
  assert.equal(xmuFoodie.scope, 'global')
  assert.equal(xmuFoodie.schoolId, 'xmu')
  assert.equal(xmuFoodie.enabled, true)

  assert.ok(xmuSinger, 'xmu school role is available in xmu')
  assert.equal(xmuSinger.scope, 'school')
  assert.equal(xmuSinger.schoolId, 'xmu')
  assert.equal(xmuRoles.some(r => r.id === 'tj_painter'), false, 'tjarts role never leaks into xmu')

  // TJARTS overrides global_foodie (enabled: false) and has tj_painter
  const tjFoodie = tjRoles.find(r => r.id === 'global_foodie')
  const tjPainter = tjRoles.find(r => r.id === 'tj_painter')
  assert.equal(tjFoodie.enabled, false, 'school override can disable a global role locally')
  assert.ok(tjPainter)
  assert.equal(tjPainter.scope, 'school')
  assert.equal(tjRoles.some(r => r.id === 'xmu_singer'), false, 'xmu role never leaks into tjarts')
})

test('2. Multi-school auto-post, comment, and reply operate dynamically on non-tjarts school (e.g. xmu)', async () => {
  const db = createMemoryDb()
  const now = Date.UTC(2026, 9, 29, 3)
  const xmuSchool = {
    _id: 'xmu',
    schoolId: 'xmu',
    name: '厦门大学嘉庚学院',
    status: 'active',
    aiAutoPost: {
      enabled: true,
      dailyPostLimit: 5,
      dailyPostTarget: 3,
      roles: {
        xmu_boy: {
          name: '嘉庚学长',
          schoolId: 'xmu',
          major: '软件工程',
          voice: '简洁直接',
          enabled: true
        }
      }
    }
  }
  const globalRoles = {
    global_girl: {
      name: '全校通用学姐',
      major: '视觉传达',
      voice: '温柔耐心',
      enabled: true
    }
  }

  db.collections.set('schools', new Map([['xmu', xmuSchool]]))

  // 1) Auto-post in xmu using school-specific role xmu_boy
  const postRes = await autoPost.run({
    db,
    school: xmuSchool,
    globalRoles,
    mode: 'manual',
    requestId: 'req_xmu_post_1',
    roleId: 'xmu_boy',
    now,
    generate: async () => ({
      publish: true,
      text: '今天南区食堂二楼的卤面居然不用排队，推荐大家去试一下。',
      memorySummary: '推荐南区食堂卤面'
    }),
    checkText: async () => true
  })

  assert.equal(postRes.status, 'published')
  assert.equal(postRes.roleId, 'xmu_boy')
  const savedPost = db.collections.get('ss').get(postRes.postId)
  assert.equal(savedPost.schoolId, 'xmu')
  assert.equal(savedPost.authorId, 'ai:xmu:xmu_boy')
  assert.equal(savedPost.identityId, 'ai:xmu:xmu_boy')
  assert.equal(savedPost.ss_xx.schoolId, 'xmu')
  assert.equal(savedPost.ss_xx.lzid, 'ai:xmu:xmu_boy')

  // 2) AI comment in xmu using global role global_girl
  const commentRes = await aiComment.run({
    db,
    school: xmuSchool,
    globalRoles,
    mode: 'manual',
    requestId: 'req_xmu_comment_1',
    postId: postRes.postId,
    roleId: 'global_girl',
    now: now + 60000,
    generate: async () => ({
      publish: true,
      text: '南区二楼今天换新窗口了吗？中午去看看。'
    }),
    checkText: async () => true
  })

  assert.equal(commentRes.status, 'published')
  const savedComment = db.collections.get('post_comments').get(commentRes.commentId)
  assert.equal(savedComment.schoolId, 'xmu')
  assert.equal(savedComment.authorUserId, 'ai:xmu:global_girl')
  assert.equal(savedComment.aiRoleId, 'global_girl')

  // 3) AI author reply in xmu
  const replyRes = await aiReply.run({
    db,
    school: xmuSchool,
    globalRoles,
    mode: 'manual',
    requestId: 'req_xmu_reply_1',
    commentId: commentRes.commentId,
    now: now + 120000,
    generate: async () => ({
      reply: true,
      text: '对，就在最左边那个窗口。'
    }),
    checkText: async () => true
  })

  assert.equal(replyRes.status, 'published')
  const savedReply = db.collections.get('post_comments').get(replyRes.replyId)
  assert.equal(savedReply.schoolId, 'xmu')
  assert.equal(savedReply.authorUserId, 'ai:xmu:xmu_boy')
  assert.equal(savedReply.replyToTarget.publicAuthorId, 'ai:xmu:global_girl')
})

test('3. ai-operations page supports switching schools and saving global/school AI roles', async () => {
  const adminServicePath = path.resolve(__dirname, '../miniprogram/services/admin-service.js')
  const pagePath = path.resolve(__dirname, '../miniprogram/package-admin/pages/ai-operations/ai-operations.js')
  const calls = []
  let capturedPage = null

  const origLoad = Module._load
  const prevPage = global.Page
  const prevWx = global.wx

  global.Page = def => { capturedPage = def }
  global.wx = {
    showToast() {},
    showModal(opts) { if (opts && opts.success) opts.success({ confirm: true }) },
    navigateTo() {},
    stopPullDownRefresh() {}
  }

  Module._load = function (request, parent, isMain) {
    if (request === '../../../services/admin-service') {
      return {
        async getContextCached() { return { v2: { isHqAdmin: true } } },
        async aiAutoPost(action, data) {
          calls.push({ action, data })
          if (action === 'getConfig') {
            const sid = (data && data.schoolId) || 'tjarts'
            return {
              success: true,
              schoolId: sid,
              schoolName: sid === 'xmu' ? '厦门大学嘉庚学院' : '天津美术学院',
              schools: [
                { schoolId: 'tjarts', name: '天津美术学院', aiEnabled: true },
                { schoolId: 'xmu', name: '厦门大学嘉庚学院', aiEnabled: false }
              ],
              config: {
                schoolId: sid,
                enabled: sid === 'tjarts',
                dailyPostLimit: 8,
                dailyPostTarget: 5,
                activeStartHour: 9,
                activeEndHour: 23,
                roles: [
                  { id: 'amo', name: '阿墨', scope: 'global', enabled: true },
                  ...(sid === 'xmu' ? [{ id: 'xmu_only', name: '嘉庚学长', scope: 'school', enabled: true }] : [])
                ]
              }
            }
          }
          if (action === 'getOperationsStatus') {
            return { success: true, pending: 0, failed: [] }
          }
          if (action === 'saveRole' || action === 'toggleRole' || action === 'deleteRole') {
            return {
              success: true,
              config: {
                enabled: true,
                roles: [
                  { id: 'amo', name: '阿墨', scope: 'global', enabled: true },
                  { id: 'new_bot', name: '新机器人', scope: data.scope, enabled: true }
                ]
              }
            }
          }
          return { success: true }
        }
      }
    }
    return origLoad.apply(this, arguments)
  }

  delete require.cache[pagePath]
  try {
    require(pagePath)
    const instance = {
      ...capturedPage,
      data: JSON.parse(JSON.stringify(capturedPage.data)),
      setData(update) {
        for (const [k, v] of Object.entries(update)) {
          if (k.includes('.')) {
            const [p, c] = k.split('.')
            this.data[p] = { ...(this.data[p] || {}), [c]: v }
          } else {
            this.data[k] = v
          }
        }
      }
    }
    instance.data.isHq = true

    // Switch to 'xmu'
    instance.onSelectSchool({
      currentTarget: { dataset: { schoolId: 'xmu', schoolName: '厦门大学嘉庚学院' } }
    })
    await new Promise(r => setTimeout(r, 20))

    assert.equal(instance.data.selectedSchoolId, 'xmu')
    assert.equal(instance.data.selectedSchoolName, '厦门大学嘉庚学院')
    assert.equal(instance.data.aiRoles.length, 2)
    assert.equal(instance.data.aiRoles[1].id, 'xmu_only')
    assert.equal(instance.data.aiRoles[1].scope, 'school')

    // Create a school-specific role in 'xmu'
    instance.openNewRoleForm()
    instance.onRoleScopeSelect({ currentTarget: { dataset: { scope: 'school' } } })
    instance.onRoleFormInput({ currentTarget: { dataset: { key: 'id' } }, detail: { value: 'new_bot' } })
    instance.onRoleFormInput({ currentTarget: { dataset: { key: 'name' } }, detail: { value: '新机器人' } })
    await instance.submitRoleForm()

    const saveCall = calls.find(c => c.action === 'saveRole')
    assert.ok(saveCall)
    assert.equal(saveCall.data.schoolId, 'xmu')
    assert.equal(saveCall.data.scope, 'school')
    assert.equal(saveCall.data.role.id, 'new_bot')
    assert.equal(saveCall.data.role.name, '新机器人')
  } finally {
    Module._load = origLoad
    global.Page = prevPage
    global.wx = prevWx
    delete require.cache[pagePath]
  }
})
