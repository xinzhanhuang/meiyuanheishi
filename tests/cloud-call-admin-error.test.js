const test = require('node:test')
const assert = require('node:assert/strict')
const { callCloudFunction } = require('../miniprogram/utils/cloud-call')

test('adminAction server code and message survive the client wrapper', async () => {
  global.wx = { cloud: { callFunction: async () => ({
    requestID: 'request-1', result: { success: false, code: 'SCHOOL_SCOPE_DENIED', message: '无权访问管理上下文' }
  }) } }
  await assert.rejects(callCloudFunction('adminAction', { action: 'getContext' }), error => {
    assert.equal(error.code, 'SCHOOL_SCOPE_DENIED')
    assert.equal(error.message, '无权访问管理上下文')
    assert.equal(error.requestId, 'request-1')
    return true
  })
  delete global.wx
})

test('older errCode and errMsg responses remain readable', async () => {
  global.wx = { cloud: { callFunction: async () => ({
    requestID: 'request-2', result: { success: false, errCode: 'PERMISSION_DENIED', errMsg: '无权执行' }
  }) } }
  await assert.rejects(callCloudFunction('adminAction', { action: 'getContext' }), error => {
    assert.equal(error.code, 'PERMISSION_DENIED')
    assert.equal(error.message, '无权执行')
    return true
  })
  delete global.wx
})

test('primitive boolean true returned by cloud function resolves successfully without TypeError', async () => {
  global.wx = { cloud: { callFunction: async () => ({
    requestID: 'request-boolean-true', result: true
  }) } }
  const res = await callCloudFunction('fbpl', { pinglunnr: {}, pd: [] })
  assert.equal(res, true)
  delete global.wx
})

