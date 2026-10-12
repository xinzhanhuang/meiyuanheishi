const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const users = [
  { _id: 'hq-doc', userId: 'hq-user', _openid: 'hq-openid' },
  { _id: 'small-doc-a', userId: 'small-user-a', _openid: 'small-openid-a', username: 'A校小主持' },
  { _id: 'small-doc-b', userId: 'small-user-b', _openid: 'small-openid-b', username: 'B校小主持' },
  { _id: 'big-doc-a', userId: 'big-user-a', _openid: 'big-openid-a', username: 'A校大主持' },
  { _id: 'big-doc-b', userId: 'big-user-b', _openid: 'big-openid-b', username: 'B校大主持' },
  { _id: 'revoked-doc', userId: 'revoked-user', _openid: 'revoked-openid' },
  { _id: 'author-doc', userId: 'author-user', _openid: 'author-openid', wenzhang: [{ id: 'post-a', weigui: false }], message: [] }
]

let roles = []
let logs = []
let posts = []
let suggestions = []
let openid = 'small-openid-a'

const command = {
  in: values => ({ in: values }),
  gt: value => ({ gt: value }),
  and: values => ({ and: values }),
  or: values => ({ or: values }),
  inc: val => val
}

function matches(row, query) {
  if (!query) return true
  if (query.and) return query.and.every(item => matches(row, item))
  if (query.or) return query.or.some(item => matches(row, item))
  return Object.entries(query).every(([key, value]) => {
    const actual = key.split('.').reduce((item, part) => item == null ? undefined : item[part], row)
    return value && value.in ? value.in.includes(actual) : value && value.gt !== undefined
      ? actual > value.gt : actual === value
  })
}

const db = {
  command,
  runTransaction: async fn => {
    const tx = {
      collection: name => {
        if (name === 'ss') return {
          doc: id => ({
            get: async () => ({ data: posts.find(p => p._id === id) || null }),
            update: async ({ data }) => {
              const p = posts.find(item => item._id === id)
              if (p) Object.assign(p, data)
            }
          })
        }
        if (name === 'users') return {
          where: query => ({
            limit: () => ({
              get: async () => ({ data: users.filter(u => matches(u, query)).slice(0, 1) })
            })
          }),
          doc: id => ({
            update: async ({ data }) => {
              const u = users.find(item => item._id === id)
              if (u) Object.assign(u, data)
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
      where: () => ({ orderBy: () => ({ skip: () => ({ limit: () => ({ get: async () => ({ data: [{ _id: 'A', status: 'active' }, { _id: 'B', status: 'active' }] }) }) }) }) })
    }
    if (name === 'admin_logs') return {
      add: async ({ data }) => { logs.push(data) }
    }
    if (name === 'users') return {
      where: query => ({ limit: () => ({ get: async () => ({ data: users.filter(u => matches(u, query)).slice(0, 1) }) }) }),
      doc: id => ({
        get: async () => ({ data: users.find(u => u._id === id) || null }),
        update: async ({ data }) => {
          const u = users.find(item => item._id === id)
          if (u) Object.assign(u, data)
        }
      })
    }
    if (name === 'user_notification_signals') return {
      doc: () => ({ update: async () => {} })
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
      add: async ({ data }) => {
        const _id = 'sug-' + (suggestions.length + 1)
        const row = { _id, ...data }
        suggestions.push(row)
        return { _id }
      },
      doc: id => ({
        get: async () => {
          const row = suggestions.find(s => s._id === id)
          if (!row) {
            const err = new Error('not found')
            err.code = 'DOCUMENT_NOT_FOUND'
            throw err
          }
          return { data: row }
        },
        update: async ({ data }) => {
          const row = suggestions.find(s => s._id === id)
          if (row) Object.assign(row, data)
        }
      }),
      where: query => {
        let offset = 0
        return {
          orderBy: () => ({
            skip: val => { offset = val; return { limit: size => ({ get: async () => ({ data: suggestions.filter(s => matches(s, query)).slice(offset, offset + size) }) }) } },
            limit: size => ({ get: async () => ({ data: suggestions.filter(s => matches(s, query)).slice(0, size) }) })
          }),
          limit: size => ({ get: async () => ({ data: suggestions.filter(s => matches(s, query)).slice(0, size) }) })
        }
      }
    }
    if (name === 'admin_roles') return {
      where: query => ({
        orderBy: () => ({
          skip: () => ({
            limit: () => ({
              get: async () => ({ data: roles.filter(r => matches(r, query)) })
            })
          })
        })
      })
    }
    throw new Error(`unexpected collection ${name}`)
  }
}

const cloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  database: () => db,
  getWXContext: () => ({ OPENID: openid })
}

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud
  return originalLoad.call(this, request, parent, isMain)
}
let admin
try {
  admin = require('../cloudfunctions/adminAction/index.js')
} finally {
  Module._load = originalLoad
}

test.beforeEach(() => {
  roles = [
    { _id: 'r-small-a', userId: 'small-user-a', role: 'small_host', schoolId: 'A', active: true, schemaVersion: 2, subjectIdType: 'userId' },
    { _id: 'r-small-b', userId: 'small-user-b', role: 'small_host', schoolId: 'B', active: true, schemaVersion: 2, subjectIdType: 'userId' },
    { _id: 'r-big-a', userId: 'big-user-a', role: 'big_host', schoolId: 'A', active: true, schemaVersion: 2, subjectIdType: 'userId' },
    { _id: 'r-big-b', userId: 'big-user-b', role: 'big_host', schoolId: 'B', active: true, schemaVersion: 2, subjectIdType: 'userId' },
    { _id: 'r-revoked', userId: 'revoked-user', role: 'small_host', schoolId: 'A', active: false, schemaVersion: 2, subjectIdType: 'userId' },
    { _id: 'r-hq', userId: 'hq-user', role: 'hq_admin', schoolId: '*', active: true, schemaVersion: 2, subjectIdType: 'userId' }
  ]
  posts = [
    {
      _id: 'post-a',
      schoolId: 'A',
      postType: 'ss',
      status: 'active',
      moderationStatus: 'active',
      time: 1700000000000,
      authorId: 'author-user',
      ss_xx: { nr: '测试帖子文本内容', username: '作者名字', userphoto: 'photo.jpg' }
    },
    {
      _id: 'post-a-hidden',
      schoolId: 'A',
      postType: 'ss',
      status: 'hidden',
      moderationStatus: 'hidden',
      time: 1700000000000,
      authorId: 'author-user',
      ss_xx: { nr: '已封禁的帖子' }
    }
  ]
  logs = []
  suggestions = []
  openid = 'small-openid-a'
})

test('P0-5 小主持提交本校建议成功，重复提交返回提示，跨校/已撤权/隐藏帖被拦截', async () => {
  // 1. A 校小主持提交 A 校帖子建议
  openid = 'small-openid-a'
  const res1 = await admin.main({ action: 'suggestHostPost', postId: 'post-a', schoolId: 'A', reason: '广告引流' })
  assert.equal(res1.success, true)
  assert.equal(res1.data.status, 'pending')
  assert.equal(suggestions.length, 1)
  assert.equal(suggestions[0].suggestedByUserId, 'small-user-a')
  assert.equal(suggestions[0].reason, '广告引流')
  assert.equal(logs.some(l => l.action === 'suggestHostPost'), true)

  // 2. 重复提交幂等返回
  const resDup = await admin.main({ action: 'suggestHostPost', postId: 'post-a', schoolId: 'A', reason: '再次提交' })
  assert.equal(resDup.success, true)
  assert.equal(resDup.data.duplicate, true)
  assert.equal(suggestions.length, 1)

  // 3. B 校小主持提交 A 校帖子建议 -> 拦截
  openid = 'small-openid-b'
  const resCross = await admin.main({ action: 'suggestHostPost', postId: 'post-a', schoolId: 'A', reason: '越权建议' })
  assert.equal(resCross.code, 'SCHOOL_SCOPE_DENIED')

  // 4. 已撤职小主持提交 -> 拦截
  openid = 'revoked-openid'
  const resRevoked = await admin.main({ action: 'suggestHostPost', postId: 'post-a', schoolId: 'A', reason: '撤职提交' })
  assert.equal(resRevoked.code, 'SCHOOL_SCOPE_DENIED')

  // 5. 针对已隐藏帖子提交 -> 拦截
  openid = 'small-openid-a'
  const resHidden = await admin.main({ action: 'suggestHostPost', postId: 'post-a-hidden', schoolId: 'A', reason: '已隐藏帖' })
  assert.equal(resHidden.code, 'INVALID_STATE')
})

test('P0-5 大主持可查看待办建议；小主持无权查看待办但可查自己的建议；跨校大主持被拦截', async () => {
  // 先由 A 校小主持提交一条建议
  suggestions.push({
    _id: 'sug-1',
    postId: 'post-a',
    schoolId: 'A',
    sourceType: 'small_host_suggestion',
    suggestedByUserId: 'small-user-a',
    suggestedByName: 'A校小主持',
    reason: '疑似广告',
    status: 'pending',
    postSummary: { nr: '原帖内容' },
    createdAt: 1700000001000
  })

  // 1. A 校大主持查询 A 校待办 -> 成功
  openid = 'big-openid-a'
  const resBigA = await admin.main({ action: 'listHostSuggestions', schoolId: 'A' })
  assert.equal(resBigA.success, true)
  assert.equal(resBigA.data.suggestions.length, 1)
  assert.equal(resBigA.data.suggestions[0]._id, 'sug-1')

  // 2. B 校大主持查询 A 校待办 -> 拦截
  openid = 'big-openid-b'
  const resBigB = await admin.main({ action: 'listHostSuggestions', schoolId: 'A' })
  assert.equal(resBigB.code, 'SCHOOL_SCOPE_DENIED')

  // 3. A 校小主持调用 listHostSuggestions -> 拦截
  openid = 'small-openid-a'
  const resSmallList = await admin.main({ action: 'listHostSuggestions', schoolId: 'A' })
  assert.equal(resSmallList.code, 'SCHOOL_SCOPE_DENIED')

  // 4. A 校小主持查询自己的建议记录 listMyHostSuggestions -> 成功
  const resMy = await admin.main({ action: 'listMyHostSuggestions', schoolId: 'A' })
  assert.equal(resMy.success, true)
  assert.equal(resMy.data.suggestions.length, 1)
  assert.equal(resMy.data.suggestions[0].suggestedByUserId, 'small-user-a')
})

test('P0-5 大主持裁决闭环：采纳后帖子隐藏且作者收到通知；忽略后帖子保持；HQ 兜底裁决', async () => {
  // 构造待处理建议
  suggestions.push({
    _id: 'sug-adopt',
    postId: 'post-a',
    schoolId: 'A',
    sourceType: 'small_host_suggestion',
    suggestedByUserId: 'small-user-a',
    reason: '严重广告违规',
    status: 'pending',
    createdAt: 1700000001000
  })

  // 1. 小主持尝试裁决 -> 拦截
  openid = 'small-openid-a'
  const resSmallResolve = await admin.main({
    action: 'resolveHostSuggestion',
    suggestionId: 'sug-adopt',
    decision: 'adopt',
    reviewReason: '小主持越权采纳'
  })
  assert.equal(resSmallResolve.code, 'SCHOOL_SCOPE_DENIED')

  // 2. A 校大主持裁决采纳 -> 成功
  openid = 'big-openid-a'
  const resAdopt = await admin.main({
    action: 'resolveHostSuggestion',
    suggestionId: 'sug-adopt',
    decision: 'adopt',
    reviewReason: '经核实确系广告'
  })
  assert.equal(resAdopt.success, true)
  assert.equal(resAdopt.data.status, 'adopted')
  assert.equal(suggestions[0].status, 'adopted')
  assert.equal(suggestions[0].decision, 'adopt')
  assert.equal(suggestions[0].reviewedByRole, 'big_host')

  // 验证帖子被隐藏
  const targetPost = posts.find(p => p._id === 'post-a')
  assert.equal(targetPost.status, 'hidden')
  assert.equal(targetPost.moderationStatus, 'hidden')
  assert.equal(targetPost.moderationReasonPublic, '经核实确系广告')

  // 验证作者 wenzhang 和 message
  const author = users.find(u => u.userId === 'author-user')
  assert.equal(author.wenzhang[0].weigui, true)
  assert.equal(author.message.some(m => m.type === 'post_moderation' && m.moderationAction === 'hidden'), true)

  // 3. 重复采纳同一建议 -> 幂等返回
  const resAdoptDup = await admin.main({
    action: 'resolveHostSuggestion',
    suggestionId: 'sug-adopt',
    decision: 'adopt'
  })
  assert.equal(resAdoptDup.success, true)
  assert.equal(resAdoptDup.data.duplicate, true)

  // 4. HQ 跨校兜底忽略另一条建议
  suggestions.push({
    _id: 'sug-ignore',
    postId: 'post-a',
    schoolId: 'A',
    sourceType: 'small_host_suggestion',
    suggestedByUserId: 'small-user-a',
    reason: '不实信息举报',
    status: 'pending',
    createdAt: 1700000002000
  })

  openid = 'hq-openid'
  const resIgnore = await admin.main({
    action: 'resolveHostSuggestion',
    suggestionId: 'sug-ignore',
    decision: 'ignore',
    reviewReason: '经核查属实，无需处理'
  })
  assert.equal(resIgnore.success, true)
  assert.equal(resIgnore.data.status, 'ignored')
  assert.equal(suggestions[1].status, 'ignored')
  assert.equal(suggestions[1].reviewedByRole, 'hq_admin')
})
