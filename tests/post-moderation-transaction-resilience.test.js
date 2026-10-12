const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

function matches(doc, query) {
  if (!doc || !query) return false
  for (const [key, expected] of Object.entries(query)) {
    if (expected && typeof expected === 'object' && expected.$in) {
      if (!expected.$in.includes(doc[key])) return false
      continue
    }
    if (doc[key] !== expected) return false
  }
  return true
}

let users = []
let posts = []
let appeals = []
let suggestions = []
let logs = []
let openid = 'big-openid-1'
let failUserUpdate = false

const db = {
  command: {
    in: arr => ({ $in: arr }),
    nin: arr => ({ $nin: arr }),
    gt: val => ({ $gt: val }),
    inc: val => ({ $inc: val })
  },
  runTransaction: async fn => {
    const tx = {
      collection(name) {
        if (name === 'ss') return {
          doc: id => ({
            get: async () => {
              const p = posts.find(item => item._id === id)
              return { data: p || null }
            },
            update: async ({ data }) => {
              const p = posts.find(item => item._id === id)
              if (p) Object.assign(p, data)
            }
          })
        }
        if (name === 'appeals') return {
          doc: id => ({
            update: async ({ data }) => {
              const a = appeals.find(item => item._id === id)
              if (a) Object.assign(a, data)
            }
          })
        }
        if (name === 'admin_logs') return {
          add: async ({ data }) => { logs.push(data) }
        }
        throw new Error(`tx unexpected ${name}`)
      }
    }
    return fn(tx)
  },
  collection(name) {
    if (name === 'system') return { doc: () => ({ get: async () => ({ data: { system: { glids: [] } } }) }) }
    if (name === 'schools') return {
      where: () => ({ orderBy: () => ({ skip: () => ({ limit: () => ({ get: async () => ({ data: [{ _id: 'A', status: 'active' }] }) }) }) }) })
    }
    if (name === 'admin_logs') return {
      where: query => ({
        orderBy: () => ({ limit: size => ({ get: async () => ({ data: logs.filter(l => matches(l, query)).slice(0, size) }) }) }),
        limit: size => ({ get: async () => ({ data: logs.filter(l => matches(l, query)).slice(0, size) }) })
      }),
      add: async ({ data }) => { logs.push(data) }
    }
    if (name === 'users') return {
      where: query => ({ limit: () => ({ get: async () => ({ data: users.filter(u => matches(u, query)).slice(0, 1) }) }) }),
      doc: id => ({
        get: async () => ({ data: users.find(u => u._id === id) || null }),
        update: async ({ data }) => {
          if (failUserUpdate) {
            throw new Error('DOCUMENT_SIZE_EXCEEDED_MOCK_ERROR: users document is too large')
          }
          const u = users.find(item => item._id === id)
          if (u) Object.assign(u, data)
        }
      })
    }
    if (name === 'user_notification_signals') return {
      doc: () => ({
        update: async () => {
          if (failUserUpdate) {
            throw new Error('SIGNAL_COLLECTION_UNAVAILABLE_MOCK_ERROR')
          }
        }
      })
    }
    if (name === 'ss') return {
      doc: id => ({
        get: async () => ({ data: posts.find(p => p._id === id) || null }),
        update: async ({ data }) => {
          const p = posts.find(item => item._id === id)
          if (p) Object.assign(p, data)
        }
      })
    }
    if (name === 'moderation_suggestions') return {
      doc: id => ({
        get: async () => ({ data: suggestions.find(s => s._id === id) || null }),
        update: async ({ data }) => {
          const s = suggestions.find(item => item._id === id)
          if (s) Object.assign(s, data)
        }
      })
    }
    if (name === 'appeals') return {
      doc: id => ({
        get: async () => ({ data: appeals.find(a => a._id === id) || null }),
        update: async ({ data }) => {
          const a = appeals.find(item => item._id === id)
          if (a) Object.assign(a, data)
        }
      })
    }
    if (name === 'admin_roles') return {
      where: query => ({
        orderBy: () => ({
          skip: () => ({
            limit: () => ({
              get: async () => ({
                data: [
                  {
                    _id: 'host-1',
                    schemaVersion: 2,
                    subjectIdType: 'userId',
                    userId: 'big-user-1',
                    schoolId: 'A',
                    role: 'big_host',
                    active: true
                  }
                ].filter(r => matches(r, query))
              })
            })
          })
        })
      })
    }
    throw new Error(`unexpected db collection: ${name}`)
  }
}

const mockCloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  getWXContext: () => ({ OPENID: openid }),
  database: () => db
}

const Module = require('node:module')
const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return mockCloud
  return originalLoad.call(this, request, parent, isMain)
}
let admin
try {
  delete require.cache[require.resolve('../cloudfunctions/adminAction/index.js')]
  admin = require('../cloudfunctions/adminAction/index.js')
} finally {
  Module._load = originalLoad
}

test.beforeEach(() => {
  users = [
    {
      _id: 'user-big-1',
      userId: 'big-user-1',
      _openid: 'big-openid-1',
      schoolId: 'A',
      userinfo: { username: 'A校大主持' },
      wenzhang: [],
      message: []
    },
    {
      _id: 'user-author-1',
      userId: 'author-user-1',
      _openid: 'author-openid-1',
      schoolId: 'A',
      userinfo: { username: '作者' },
      wenzhang: [{ id: 'post-1', weigui: false, moderationStatus: 'active' }],
      message: []
    }
  ]
  posts = [
    {
      _id: 'post-1',
      schoolId: 'A',
      postType: 'ss',
      status: 'active',
      moderationStatus: 'active',
      time: 1700000000000,
      authorId: 'author-user-1',
      ss_xx: { nr: '测试帖子内容', username: '作者' }
    }
  ]
  appeals = []
  suggestions = []
  logs = []
  openid = 'big-openid-1'
  failUserUpdate = false
})

test('P0-7 当作者文档超限或更新失败时，大主持隐藏帖子主事务不回滚，帖子状态成功更新', async () => {
  // 模拟作者文档过大导致更新报错
  failUserUpdate = true

  const res = await admin.main({
    action: 'hideHostPost',
    postId: 'post-1',
    schoolId: 'A',
    reason: '违规推广信息'
  })

  // 1. 业务调用依然成功
  assert.equal(res.success, true)
  assert.equal(res.data.moderationStatus, 'hidden')

  // 2. 帖子真实状态已成为 hidden
  const post = posts.find(p => p._id === 'post-1')
  assert.equal(post.status, 'hidden')
  assert.equal(post.moderationStatus, 'hidden')
  assert.equal(post.moderationReasonPublic, '违规推广信息')

  // 3. 审计日志已正常记录
  assert.equal(logs.length, 1)
  assert.equal(logs[0].action, 'hideHostPost')
  assert.equal(logs[0].target.postId, 'post-1')
})

test('P0-7 作者用户不存在（注销/缺失）时，隐藏与恢复操作正常成功', async () => {
  // 帖子作者指向不存在的用户
  posts[0].authorId = 'non-existent-user'

  // 隐藏帖子
  const hideRes = await admin.main({
    action: 'hideHostPost',
    postId: 'post-1',
    schoolId: 'A',
    reason: '无主帖子处理'
  })
  assert.equal(hideRes.success, true)
  assert.equal(posts[0].status, 'hidden')

  // 恢复帖子
  const restoreRes = await admin.main({
    action: 'restoreHostPost',
    postId: 'post-1',
    schoolId: 'A',
    reason: '误封恢复'
  })
  assert.equal(restoreRes.success, true)
  assert.equal(posts[0].status, 'active')
})

test('P0-7 作者文档正常时，主事务与冗余展示均同步，通知事件键查重生效', async () => {
  failUserUpdate = false

  // 1. 首次隐藏
  const res = await admin.main({
    action: 'hideHostPost',
    postId: 'post-1',
    schoolId: 'A',
    reason: '正常隐藏测试'
  })
  assert.equal(res.success, true)

  const author = users.find(u => u.userId === 'author-user-1')
  assert.equal(author.wenzhang[0].weigui, true)
  assert.equal(author.wenzhang[0].moderationStatus, 'hidden')
  assert.equal(author.message.length, 1)
  assert.equal(author.message[0].id, 'mod:post-1:hideHostPost')

  // 2. 恢复帖子
  const restoreRes = await admin.main({
    action: 'restoreHostPost',
    postId: 'post-1',
    schoolId: 'A',
    reason: '恢复测试'
  })
  assert.equal(restoreRes.success, true)
  assert.equal(author.wenzhang[0].weigui, false)
  assert.equal(author.wenzhang[0].moderationStatus, 'active')
  assert.equal(author.message.some(m => m.id === 'mod:post-1:restoreHostPost'), true)
})
