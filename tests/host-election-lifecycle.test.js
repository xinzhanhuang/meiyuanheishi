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

const db = {
  command: {
    in: arr => ({ $in: arr }),
    and: (cond1, cond2) => ({ cond1, cond2 }),
    gte: val => val,
    lt: val => val
  },
  collection(name) {
    if (name === 'system') return { doc: () => ({ get: async () => ({ data: { system: { glids: [] } } }) }) }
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

test('P2-1 HQ 发起大主持人竞选：校验候选人小主持资格、权限隔离', async () => {
  users = [
    { _id: 'u-hq', userId: 'user-hq', _openid: 'hq-openid', openid: 'hq-openid', registrationCompleted: true, schoolId: 'school-a' },
    { _id: 'u-candidate1', userId: 'c1', _openid: 'c1-openid', openid: 'c1-openid', registrationCompleted: true, schoolId: 'school-a' },
    { _id: 'u-candidate2', userId: 'c2', _openid: 'c2-openid', openid: 'c2-openid', registrationCompleted: true, schoolId: 'school-a' },
    { _id: 'u-nonhost', userId: 'c3-fake', _openid: 'c3-openid', openid: 'c3-openid', registrationCompleted: true, schoolId: 'school-a' }
  ]
  roles = [
    { _id: 'r-hq', schemaVersion: 2, subjectIdType: 'userId', userId: 'user-hq', role: 'hq_admin', active: true, schoolId: '*' },
    { _id: 'r-c1', schemaVersion: 2, subjectIdType: 'userId', userId: 'c1', role: 'small_host', active: true, schoolId: 'school-a' },
    { _id: 'r-c2', schemaVersion: 2, subjectIdType: 'userId', userId: 'c2', role: 'small_host', active: true, schoolId: 'school-a' }
  ]
  elections = []
  votes = []
  logs = []

  // 1. 含有非小主持候选人 -> CANDIDATE_NOT_QUALIFIED
  currentOpenid = 'hq-openid'
  const failRes = await adminAction.main({
    action: 'createHostElection',
    schoolId: 'school-a',
    title: '2026秋大主持竞选',
    candidateUserIds: ['c1', 'c3-fake']
  })
  assert.equal(failRes.code, 'CANDIDATE_NOT_QUALIFIED')

  // 2. 非 HQ 身份发起 -> PERMISSION_DENIED
  currentOpenid = 'c1-openid'
  const permRes = await adminAction.main({
    action: 'createHostElection',
    schoolId: 'school-a',
    title: '2026秋大主持竞选',
    candidateUserIds: ['c1', 'c2']
  })
  assert.equal(permRes.code, 'PERMISSION_DENIED')

  // 3. HQ 正式发起成功
  currentOpenid = 'hq-openid'
  const okRes = await adminAction.main({
    action: 'createHostElection',
    schoolId: 'school-a',
    title: '2026秋大主持竞选',
    candidateUserIds: ['c1', 'c2']
  })
  assert.equal(okRes.code, 'OK')
  assert.equal(okRes.data.status, 'open')
  assert.equal(elections.length, 1)
  assert.equal(elections[0].title, '2026秋大主持竞选')
})

test('P2-2 公开查询竞选：返回候选人信息、票数与个人投票状态', async () => {
  // 此时已有 1 场 open 竞选，无投票
  currentOpenid = 'c1-openid'
  const queryRes = await adminAction.main({
    action: 'getPublicElection',
    schoolId: 'school-a'
  })
  assert.equal(queryRes.code, 'OK')
  assert.ok(queryRes.data.election)
  assert.equal(queryRes.data.election.status, 'open')
  assert.equal(queryRes.data.election.candidates.length, 2)
  assert.equal(queryRes.data.election.hasVoted, false)
  assert.equal(queryRes.data.election.candidates[0].voteCount, 0)
})

test('P2-3 全校学生投票：未认证拦截、跨校拦截、一人一票防刷', async () => {
  const electionId = elections[0]._id
  users.push(
    { _id: 'u-unverified', userId: 'v-unv', _openid: 'unv-openid', openid: 'unv-openid', registrationCompleted: false, schoolId: 'school-a' },
    { _id: 'u-cross', userId: 'v-cross', _openid: 'cross-openid', openid: 'cross-openid', registrationCompleted: true, schoolId: 'school-b' },
    { _id: 'u-student1', userId: 'v-s1', _openid: 's1-openid', openid: 's1-openid', registrationCompleted: true, schoolId: 'school-a' }
  )

  // 1. 未认证学生投票 -> REGISTRATION_REQUIRED
  currentOpenid = 'unv-openid'
  const unvRes = await adminAction.main({
    action: 'castHostElectionVote',
    electionId,
    candidateUserId: 'c1'
  })
  assert.equal(unvRes.code, 'REGISTRATION_REQUIRED')

  // 2. 跨校学生投票 -> SCHOOL_SCOPE_DENIED
  currentOpenid = 'cross-openid'
  const crossRes = await adminAction.main({
    action: 'castHostElectionVote',
    electionId,
    candidateUserId: 'c1'
  })
  assert.equal(crossRes.code, 'SCHOOL_SCOPE_DENIED')

  // 3. 本校认证学生投票 -> 成功
  currentOpenid = 's1-openid'
  const voteRes = await adminAction.main({
    action: 'castHostElectionVote',
    electionId,
    candidateUserId: 'c1'
  })
  assert.equal(voteRes.code, 'OK')
  assert.equal(votes.length, 1)
  assert.equal(votes[0].candidateUserId, 'c1')

  // 4. 同一人再次投票 -> ALREADY_VOTED
  const dupRes = await adminAction.main({
    action: 'castHostElectionVote',
    electionId,
    candidateUserId: 'c2'
  })
  assert.equal(dupRes.code, 'ALREADY_VOTED')

  // 5. 再次查询，个人状态显示 hasVoted: true 且 candidate c1 得票为 1
  const queryAgain = await adminAction.main({
    action: 'getPublicElection',
    schoolId: 'school-a'
  })
  assert.equal(queryAgain.data.election.hasVoted, true)
  assert.equal(queryAgain.data.election.votedCandidateUserId, 'c1')
  const c1Info = queryAgain.data.election.candidates.find(c => c.userId === 'c1')
  assert.equal(c1Info.voteCount, 1)
})

test('P2-4 HQ 决议换届：原子更新角色、旧大主持退任、竞选关闭并写日志', async () => {
  const electionId = elections[0]._id

  // 预置旧大主持
  users.push({ _id: 'u-oldbig', userId: 'old-big', _openid: 'old-big-openid', openid: 'old-big-openid', registrationCompleted: true, schoolId: 'school-a' })
  roles.push({ _id: 'r-oldbig', schemaVersion: 2, subjectIdType: 'userId', userId: 'old-big', role: 'big_host', active: true, schoolId: 'school-a' })

  // 1. 非 HQ 决议 -> PERMISSION_DENIED
  currentOpenid = 'old-big-openid'
  const permRes = await adminAction.main({
    action: 'resolveHostElection',
    electionId,
    decision: 'appoint_candidate',
    winnerUserId: 'c1',
    reason: '得票领先且运营优异'
  })
  assert.equal(permRes.code, 'PERMISSION_DENIED')

  // 2. HQ 决议任命 c1 为新大主持
  currentOpenid = 'hq-openid'
  const resolveRes = await adminAction.main({
    action: 'resolveHostElection',
    electionId,
    decision: 'appoint_candidate',
    winnerUserId: 'c1',
    reason: '得票领先且运营优异'
  })
  assert.equal(resolveRes.code, 'OK')
  assert.equal(resolveRes.data.status, 'closed')
  assert.equal(resolveRes.data.winnerUserId, 'c1')

  // 3. 校验角色原子更新：c1 变为 big_host，旧大主持降为 small_host
  const activeC1Roles = roles.filter(r => r.userId === 'c1' && r.schoolId === 'school-a' && r.active === true)
  assert.equal(activeC1Roles.length, 1)
  assert.equal(activeC1Roles[0].role, 'big_host')

  const oldBigRole = roles.find(r => r.userId === 'old-big' && r.schoolId === 'school-a' && r.active === true)
  assert.ok(oldBigRole)
  assert.equal(oldBigRole.role, 'small_host')

  // 4. 校验竞选已关闭，且记录日志
  const currentEle = elections.find(e => e._id === electionId)
  assert.equal(currentEle.status, 'closed')
  assert.equal(currentEle.winnerUserId, 'c1')
  assert.equal(logs.some(l => l.action === 'resolveHostElection'), true)

  // 5. 竞选关闭后，学生再投票 -> INVALID_STATE
  currentOpenid = 'c2-openid'
  const lateVote = await adminAction.main({
    action: 'castHostElectionVote',
    electionId,
    candidateUserId: 'c2'
  })
  assert.equal(lateVote.code, 'INVALID_STATE')
})
