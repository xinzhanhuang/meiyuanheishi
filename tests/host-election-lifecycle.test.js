const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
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

// 模拟数据库状态
let users = []
let roles = []
let elections = []
let votes = []
let logs = []
let currentOpenid = 'hq-openid'
let legacyGlids = []

const db = {
  command: {
    in: arr => ({ $in: arr }),
    and: (cond1, cond2) => ({ cond1, cond2 }),
    gte: val => val,
    lt: val => val
  },
  collection(name) {
    if (name === 'system') return { doc: () => ({ get: async () => ({ data: { system: { glids: legacyGlids } } }) }) }
    if (name === 'schools') return {
      where: () => ({ orderBy: () => ({ skip: () => ({ limit: () => ({ get: async () => ({ data: [{ _id: 'school-a', status: 'active' }] }) }) }) }) })
    }
    if (name === 'admin_logs') return {
      where: () => ({ orderBy: () => ({ limit: () => ({ get: async () => ({ data: logs }) }) }), limit: () => ({ get: async () => ({ data: logs }) }) }),
      add: async ({ data }) => { logs.push(data) }
    }
    if (name === 'admin_roles') return {
      where: query => ({
        orderBy: () => ({
          skip: () => ({ limit: () => ({ get: async () => ({ data: roles.filter(r => matches(r, query)) }) }) }),
          limit: () => ({ get: async () => ({ data: roles.filter(r => matches(r, query)) }) })
        }),
        limit: () => ({ get: async () => ({ data: roles.filter(r => matches(r, query)) }) })
      }),
      doc: id => ({
        get: async () => {
          const found = roles.find(r => r._id === id)
          return { data: found || null }
        },
        set: async ({ data }) => {
          const idx = roles.findIndex(r => r._id === id)
          const record = { _id: id, ...data }
          if (idx >= 0) roles[idx] = record
          else roles.push(record)
        },
        update: async ({ data }) => {
          const found = roles.find(r => r._id === id)
          if (found) Object.assign(found, data)
        }
      })
    }
    if (name === 'users') return {
      where: query => ({
        limit: () => ({ get: async () => ({ data: users.filter(u => matches(u, query)).slice(0, 1) }) })
      }),
      doc: id => ({
        get: async () => {
          const found = users.find(u => u._id === id || u.userId === id)
          return { data: found || null }
        }
      })
    }
    if (name === 'host_elections') return {
      where: query => ({
        orderBy: () => ({
          limit: () => ({ get: async () => ({ data: elections.filter(e => matches(e, query)) }) })
        }),
        limit: () => ({ get: async () => ({ data: elections.filter(e => matches(e, query)) }) })
      }),
      doc: id => ({
        get: async () => {
          const found = elections.find(e => e._id === id)
          return { data: found || null }
        },
        set: async ({ data }) => {
          const idx = elections.findIndex(e => e._id === id)
          const record = { _id: id, ...data }
          if (idx >= 0) elections[idx] = record
          else elections.push(record)
        },
        update: async ({ data }) => {
          const found = elections.find(e => e._id === id)
          if (found) Object.assign(found, data)
        }
      })
    }
    if (name === 'host_election_votes') return {
      where: query => ({
        count: async () => ({ total: votes.filter(v => matches(v, query)).length }),
        limit: () => ({ get: async () => ({ data: votes.filter(v => matches(v, query)) }) })
      }),
      doc: id => ({
        get: async () => {
          const found = votes.find(v => v._id === id)
          return { data: found || null }
        },
        set: async ({ data }) => {
          const idx = votes.findIndex(v => v._id === id)
          const record = { _id: id, ...data }
          if (idx >= 0) votes[idx] = record
          else votes.push(record)
        }
      })
    }
    throw new Error(`unexpected db collection: ${name}`)
  }
}

const mockCloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  getWXContext: () => ({ OPENID: currentOpenid }),
  database: () => db
}

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return mockCloud
  return originalLoad.call(this, request, parent, isMain)
}

const adminAction = require('../cloudfunctions/adminAction/index')

function seedElectionFixture() {
  users = [
    { _id: 'u-normal', userId: 'normal-user', _openid: 'normal-openid', registrationCompleted: true, schoolId: 'school-a' },
    { _id: 'u-big', userId: 'big-user', _openid: 'big-openid', registrationCompleted: true, schoolId: 'school-a' },
    { _id: 'u-hq', userId: 'hq-user', _openid: 'hq-openid', registrationCompleted: true, schoolId: 'school-a' },
    { _id: 'u-legacy', userId: 'legacy-user', _openid: 'legacy-openid', registrationCompleted: true, schoolId: 'school-a' }
  ]
  roles = [
    { _id: 'r-big', schemaVersion: 2, subjectIdType: 'userId', userId: 'big-user', role: 'big_host', active: true, schoolId: 'school-a' },
    { _id: 'r-hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'hq-user', role: 'hq_admin', active: true, schoolId: '*' }
  ]
  elections = [{ _id: 'elec-existing', schoolId: 'school-a', status: 'open', candidateUserIds: ['big-user'] }]
  votes = []
  logs = []
  legacyGlids = ['u-legacy']
}

test('P0-5 四个竞选 action 对所有身份统一关闭，伪造与重复请求不产生写入', async () => {
  seedElectionFixture()
  const actions = [
    { action: 'createHostElection', schoolId: 'school-a', candidateUserIds: ['big-user'] },
    { action: 'castHostElectionVote', electionId: 'elec-existing', candidateUserId: 'big-user' },
    { action: 'resolveHostElection', electionId: 'elec-existing', decision: 'appoint_candidate', winnerUserId: 'big-user', reason: '伪造决议' },
    { action: 'getPublicElection', schoolId: 'school-a' }
  ]
  const before = JSON.stringify({ roles, elections, votes, logs })
  for (const identity of ['', 'normal-openid', 'big-openid', 'hq-openid', 'legacy-openid']) {
    currentOpenid = identity
    for (const event of actions) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const result = await adminAction.main({ ...event, userId: 'hq-user', role: 'super_admin', schoolId: '*', requestId: 'same-request' })
        assert.equal(result.code, 'FEATURE_NOT_AVAILABLE', `${identity || 'anonymous'} ${event.action}`)
        assert.equal(result.success, false)
        assert.equal(JSON.stringify({ roles, elections, votes, logs }), before)
      }
    }
  }
})

test('P0-5 既有竞选记录保留原状，不读取为进行中或修改真实授权', async () => {
  seedElectionFixture()
  currentOpenid = 'hq-openid'
  const beforeRoles = JSON.stringify(roles)
  const beforeElection = JSON.stringify(elections)
  const result = await adminAction.main({ action: 'resolveHostElection', electionId: 'elec-existing',
    decision: 'appoint_candidate', winnerUserId: 'big-user', reason: '尝试决议' })
  assert.equal(result.code, 'FEATURE_NOT_AVAILABLE')
  assert.equal(JSON.stringify(roles), beforeRoles)
  assert.equal(JSON.stringify(elections), beforeElection)
  assert.equal(votes.length, 0)
  assert.equal(logs.length, 0)
})
