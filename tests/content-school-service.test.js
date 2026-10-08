const test = require('node:test')
const assert = require('node:assert/strict')

const calls = []
global.getApp = () => ({ getCurrentSchoolId: () => 'tjarts' })
global.wx = { cloud: { callFunction({ name, data }) {
  calls.push({ name, data })
  return Promise.resolve({ result: { success: true } })
} } }

const comments = require('../miniprogram/services/comment-service')
const votes = require('../miniprogram/services/vote-service')

function reset() { calls.length = 0 }
function lastSchool() { return calls[calls.length - 1].data.schoolId }
async function rejectsMissing(promise) {
  await assert.rejects(promise, error => error.code === 'SCHOOL_MISSING' && error.errMsg === '内容学校无法确定')
}

test('current school comment and nearby comment preserve explicit content school', async () => {
  reset()
  await comments.publishComment({ id: 'post-a' }, false, 'A')
  await comments.publishNearbyComment({ id: 'nearby-a' }, false, 'A')
  assert.deepEqual(calls.map(call => call.name), ['fbpl', 'fbzbpj'])
  assert.deepEqual(calls.map(call => call.data.schoolId), ['A', 'A'])
  assert.equal(calls[0].data.pinglunnr.schoolId, 'A')
})

test('shared B-school post and B-school notification reply never use current tjarts', async () => {
  reset()
  await comments.publishComment({ id: 'shared-b', schoolId: 'A' }, false, 'B')
  await comments.publishComment({ id: 'reply-b', schoolId: 'B' }, true)
  await comments.publishNearbyComment({ id: 'nearby-b', schoolId: 'B' }, true)
  assert.deepEqual(calls.map(call => call.data.schoolId), ['B', 'B', 'B'])
  assert.equal(calls[0].data.pinglunnr.schoolId, 'B')
  assert.equal(calls[1].data.pinglunnr.schoolId, 'B')
})

test('comment deletion, comment like and nearby rating use content school', async () => {
  reset()
  await comments.deleteComment({ id: 'post-b', schoolId: 'B' })
  await comments.toggleLike({ id: 'post-b', schoolId: 'B' })
  await comments.rateNearbyPost('nearby-b', 5, 'B')
  assert.deepEqual(calls.map(call => call.name), ['delete', 'dianzan', 'fbzbpj'])
  assert.equal(calls[0].data._data.schoolId, 'B')
  assert.equal(calls[1].data.schoolId, 'B')
  assert.equal(lastSchool(), 'B')
})

test('normal and cross-school vote use the detail school for state and submission', async () => {
  reset()
  await votes.getVoteState('post-a', 'A')
  await votes.submitVote({ itemid: 'post-a', id: 'option-a', schoolId: 'A', voteNumber: 1 })
  await votes.getVoteState('post-b', 'B')
  await votes.submitVote({ itemid: 'post-b', id: 'option-b', schoolId: 'B', voteNumber: 1 })
  assert.deepEqual(calls.map(call => call.data.schoolId), ['A', 'A', 'B', 'B'])
  assert.equal(calls[1].data.actionVersion, 2)
  assert.equal(calls[3].data.actionVersion, 2)
})

test('missing school rejects locally even when App reports tjarts or school API is unavailable', async () => {
  reset()
  await rejectsMissing(comments.publishComment({ id: 'post' }, false))
  await rejectsMissing(comments.publishNearbyComment({ id: 'nearby' }, false))
  await rejectsMissing(comments.rateNearbyPost('nearby', 5))
  await rejectsMissing(comments.deleteComment({ id: 'post' }))
  await rejectsMissing(comments.toggleLike({ id: 'post', schoolId: '  ' }))
  await rejectsMissing(votes.getVoteState('post'))
  await rejectsMissing(votes.submitVote({ itemid: 'post', id: 'option' }))
  global.getApp = () => { throw new Error('App school API unavailable') }
  await rejectsMissing(comments.publishComment({ id: 'post' }, false))
  await rejectsMissing(votes.submitVote({ itemid: 'post', id: 'option' }))
  assert.equal(calls.length, 0)
})
