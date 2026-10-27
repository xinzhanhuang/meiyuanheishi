const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

test('黑市2.0: Comments V2 点赞错误诊断与安全日志验证', async (t) => {
  await t.test('1. cloud-call.js 在云函数返回 success: false 时完整保留 errCode, errMsg, result', async () => {
    const originalWx = global.wx
    global.wx = {
      cloud: {
        callFunction: async () => ({
          result: {
            success: false,
            errCode: 'LIKE_FAILED',
            errMsg: '点赞失败，请稍后重试',
            customExtra: 'extra_info'
          },
          requestID: 'req_test_123'
        })
      }
    }

    delete require.cache[require.resolve('../miniprogram/utils/cloud-call')]
    const { callCloudFunction, errorMessage } = require('../miniprogram/utils/cloud-call')

    let caughtErr = null
    try {
      await callCloudFunction('dianzan', { test: 1 })
    } catch (err) {
      caughtErr = err
    }

    assert.ok(caughtErr, '应抛出异常')
    assert.equal(caughtErr.errCode, 'LIKE_FAILED', 'errCode 必须完整保留')
    assert.equal(caughtErr.errMsg, '点赞失败，请稍后重试', 'errMsg 必须完整保留')
    assert.equal(caughtErr.code, 'LIKE_FAILED', 'code 必须保留')
    assert.ok(caughtErr.result, 'result 必须保留')
    assert.equal(caughtErr.result.success, false)
    assert.equal(caughtErr.result.customExtra, 'extra_info')
    assert.equal(caughtErr.requestId, 'req_test_123')

    // 友好 Toast 提示测试
    const friendlyMsg = errorMessage(caughtErr, '点赞失败，请重试')
    assert.equal(friendlyMsg, '点赞失败，请稍后重试', '友好提示应为 errMsg')

    global.wx = originalWx
  })

  await t.test('2. plate2-interactions.js 在点赞失败时通过 console.group/error 输出完整诊断信息且 Toast 友好', async () => {
    const originalGetApp = global.getApp
    const originalWx = global.wx
    const originalConsoleGroup = console.group
    const originalConsoleError = console.error
    const originalConsoleGroupEnd = console.groupEnd

    let groupCalled = false
    let groupEndCalled = false
    const errorLogs = []

    console.group = (title) => {
      groupCalled = true
      errorLogs.push({ type: 'group', title })
    }
    console.groupEnd = () => {
      groupEndCalled = true
      errorLogs.push({ type: 'groupEnd' })
    }
    console.error = (...args) => {
      errorLogs.push({ type: 'error', args })
    }

    const mockApp = {
      userInfo: {
        userId: 'user_diagnostic_1',
        _id: 'user_doc_diag_1',
        ban: false,
        userinfo: { username: '诊断同学', userphoto: '/avatar.png', login: true }
      },
      getCurrentSchoolId: () => 'tjarts'
    }
    global.getApp = () => mockApp

    let toastMessage = ''
    global.wx = {
      showToast: (opt) => { toastMessage = opt && opt.title },
      showModal: () => {},
      getLaunchOptionsSync: () => ({ scene: 1001 }),
      getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
      getWindowInfo: () => ({ windowHeight: 800, windowWidth: 375 }),
      onKeyboardHeightChange: () => {},
      cloud: {
        callFunction: async () => ({
          result: {
            success: false,
            errCode: 'LIKE_FAILED',
            errMsg: '点赞失败，请稍后重试'
          }
        })
      }
    }

    delete require.cache[require.resolve('../miniprogram/utils/cloud-call')]
    delete require.cache[require.resolve('../miniprogram/services/comment-service')]
    delete require.cache[require.resolve('../miniprogram/utils/plate2-interactions')]

    const plate2Interactions = require('../miniprogram/utils/plate2-interactions')

    const pageInstance = {
      _isPageUnloaded: false,
      _detailReadVersion: 1,
      commentStorageVersion: 2,
      checkFullLogin: () => true,
      data: {
        schoolId: 'tjarts',
        commentStorageVersion: 2,
        ss_xx: {
          _id: 'post_diag_1',
          schoolId: 'tjarts',
          ss_xx: {
            huifunr: [
              {
                commentId: 'comment_diag_1',
                pinglunID: 'comment_diag_1',
                plrid: 'user_author_1',
                wbnr: '测试诊断评论',
                pllove: false,
                pldianzannb: 0,
                schoolId: 'tjarts'
              }
            ]
          }
        }
      },
      setData: function (updates) {
        Object.assign(this.data, updates)
      }
    }
    Object.assign(pageInstance, plate2Interactions)

    // 触发点赞
    const mockEvent = {
      currentTarget: {
        dataset: {
          id: 'post_diag_1',
          plid: 'comment_diag_1',
          index0: 0,
          pllzid: 'user_author_1',
          plnr: '测试诊断评论'
        }
      }
    }

    await pageInstance.pldianzan(mockEvent)

    // 验证控制台日志输出
    assert.ok(groupCalled, '必须调用 console.group')
    assert.ok(groupEndCalled, '必须调用 console.groupEnd')

    const logText = errorLogs.map(l => JSON.stringify(l)).join('\n')
    assert.ok(logText.includes('[Comments V2 点赞失败]'), '必须包含 [Comments V2 点赞失败] 标识')
    assert.ok(logText.includes('post_diag_1'), '必须包含 postId')
    assert.ok(logText.includes('comment_diag_1'), '必须包含 commentId')
    assert.ok(logText.includes('tjarts'), '必须包含 schoolId')
    assert.ok(logText.includes('like'), '必须包含 action')
    assert.ok(logText.includes('LIKE_FAILED'), '必须包含 errCode')
    assert.ok(logText.includes('点赞失败，请稍后重试'), '必须包含 errMsg')

    // 验证敏感信息未被泄露
    assert.ok(!logText.includes('openid'), '控制台诊断中不应打印 openid 敏感标识')

    // 验证用户友好的 Toast 提示
    assert.equal(toastMessage, '点赞失败，请稍后重试', 'Toast 提示必须友好，不应包含堆栈或原始内部错误')

    // 还原环境
    console.group = originalConsoleGroup
    console.groupEnd = originalConsoleGroupEnd
    console.error = originalConsoleError
    global.getApp = originalGetApp
    global.wx = originalWx
  })

  await t.test('3. dianzan 云函数事务异常时记录服务端日志（包含 stage、errCode、stack）且不向外泄露内部堆栈', async () => {
    const originalConsoleError = console.error
    let serverLogCaptured = null
    console.error = (...args) => {
      if (args[0] && typeof args[0] === 'string' && args[0].includes('评论点赞事务异常')) {
        serverLogCaptured = args[1]
      }
    }

    // 模拟云函数环境
    const mockDbData = {
      ss: [{ _id: 'post_tx_1', schoolId: 'tjarts', status: 'active', moderationStatus: 'active' }],
      schools: [{ _id: 'tjarts', status: 'normal' }],
      users: [{ _id: 'user_doc_1', userId: 'user_u1', _openid: 'openid_user_1', currentSchoolId: 'tjarts', homeSchoolId: 'tjarts', dzmessage: [] }],
      post_comments: [{ _id: 'comm_tx_1', postId: 'post_tx_1', authorUserId: 'user_u2', status: 'normal', level: 1, schoolId: 'tjarts' }],
      comment_likes: []
    }

    const mockDb = {
      command: { inc: (n) => n },
      runTransaction: async (txHandler) => {
        const tx = {
          collection: (colName) => ({
            doc: (docId) => ({
              get: async () => {
                const found = (mockDbData[colName] || []).find(d => d._id === docId)
                return { data: found ? JSON.parse(JSON.stringify(found)) : null }
              },
              set: async () => {
                const err = new Error('[-501007 Cannot update _id field]')
                err.code = -501007
                err.errCode = -501007
                err.stack = 'Error: [-501007 Cannot update _id field]\n    at transaction.set'
                throw err
              },
              update: async () => ({ stats: { updated: 1 } }),
              remove: async () => ({ stats: { removed: 1 } })
            })
          })
        }
        return txHandler(tx)
      },
      collection: (colName) => ({
        doc: (docId) => ({
          get: async () => {
            const found = (mockDbData[colName] || []).find(d => d._id === docId)
            return { data: found ? JSON.parse(JSON.stringify(found)) : null }
          }
        }),
        where: (query) => ({
          get: async () => {
            if (colName === 'users') {
              const list = mockDbData.users.filter(u => !query._openid || u._openid === query._openid)
              return { data: list }
            }
            return { data: [] }
          },
          limit: () => ({
            get: async () => {
              if (colName === 'users') {
                const list = mockDbData.users.filter(u => !query._openid || u._openid === query._openid)
                return { data: list }
              }
              return { data: [] }
            }
          })
        })
      })
    }

    const originalLoad = Module._load
    Module._load = function (request, parent, isMain) {
      if (request === 'wx-server-sdk') {
        return {
          init() {},
          DYNAMIC_CURRENT_ENV: 'test',
          database: () => mockDb,
          getWXContext: () => ({ OPENID: 'openid_user_1', APPID: 'test-appid' })
        }
      }
      return originalLoad.call(this, request, parent, isMain)
    }

    const dianzanPath = path.resolve(__dirname, '../cloudfunctions/dianzan/index.js')
    delete require.cache[dianzanPath]
    const reloadedDianzan = require(dianzanPath)
    Module._load = originalLoad

    if (reloadedDianzan._private && reloadedDianzan._private._setTrustedConfig) {
      reloadedDianzan._private._setTrustedConfig({ commentsV2: true })
    }

    const event = {
      type: 'sspinglun',
      id: 'post_tx_1',
      postId: 'post_tx_1',
      commentId: 'comm_tx_1',
      schoolId: 'tjarts',
      action: 'like'
    }

    const context = {
      OPENID: 'openid_user_1',
      ENV: 'test-env'
    }

    const res = await reloadedDianzan.main(event, context)

    // 验证服务端日志
    assert.ok(serverLogCaptured, '必须捕获到服务端诊断日志')
    assert.equal(serverLogCaptured.stage, 'commit_like_set', '事务阶段必须记录为 commit_like_set')
    assert.equal(serverLogCaptured.errCode, -501007, '错误码必须记录')
    assert.ok(serverLogCaptured.errMsg.includes('-501007'), '错误消息必须记录')
    assert.ok(serverLogCaptured.stack.includes('[-501007 Cannot update _id field]'), '堆栈必须记录')

    // 验证返回给客户端的数据安全性
    assert.equal(res.success, false)
    assert.equal(res.errCode, 'LIKE_FAILED')
    assert.equal(res.errMsg, '点赞失败，请稍后重试')
    assert.equal(res.stack, undefined, '绝不将堆栈返回给客户端')
    assert.equal(res.detail, undefined, '绝不将内部数据库错误暴露给客户端')

    console.error = originalConsoleError
  })
})
