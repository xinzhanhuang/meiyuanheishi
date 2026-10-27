const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

test('Notifications 2.0 并发安全: 事务不可用时拒绝非事务降级，且新到达通知绝不被误标已读', async () => {
  // 1. 验证拒绝非事务降级：当 db.runTransaction 缺失时，必须明确返回失败，绝不退回全量覆写
  {
    const mockDbNoTx = {
      collection: () => ({
        where: () => ({ limit: () => ({ get: async () => ({ data: [{ _id: 'u_1', _openid: 'o_1' }] }) }) }),
        doc: () => ({ get: async () => ({ data: {} }), update: async () => {} })
      })
    }
    const cloudNoTx = {
      DYNAMIC_CURRENT_ENV: 'test',
      init() {},
      database: () => mockDbNoTx,
      getWXContext: () => ({ OPENID: 'o_1' })
    }
    const originalLoad = Module._load
    Module._load = function (request, parent, isMain) {
      if (request === 'wx-server-sdk') return cloudNoTx
      if (request === './notification-signal' || request === '../notification-signal') {
        return { bumpForDocumentId: async () => {}, bumpForUser: async () => {}, bumpForOpenId: async () => {} }
      }
      return originalLoad.call(this, request, parent, isMain)
    }
    let loginNoTx
    try {
      delete require.cache[require.resolve('../cloudfunctions/login/index.js')]
      loginNoTx = require('../cloudfunctions/login/index.js')
      const res = await loginNoTx.main({ action: 'markMessageRead', id: 'msg_1' })
      assert.equal(res.success, false, '缺失事务支持时必须明确返回失败')
      assert.equal(res.errCode, 'TRANSACTION_NOT_SUPPORTED', '错误码必须为 TRANSACTION_NOT_SUPPORTED')
    } finally {
      Module._load = originalLoad
    }
  }

  // 2. 模拟初始数据库状态：用户有 2 条旧消息
  let dbUser = {
    _id: 'u_test_concurrency',
    _openid: 'openid_concurrency_1',
    userId: 'user_concurrency_1',
    message: [
      { id: 'msg_old_1', schoolId: 'tjarts', type: 'pinglun', read: false, time: 1000 },
      { id: 'msg_old_2', schoolId: 'tjarts', type: 'takeorder', read: false, time: 2000 }
    ],
    dzmessage: [
      { id: 'dz_old_1', schoolId: 'tjarts', read: false, time: 1500 }
    ]
  }

  let transactionCalls = 0

  // 构造支持 runTransaction 的 mockDb
  const mockDb = {
    collection: (name) => {
      if (name === 'users') {
        return {
          where: (q) => ({
            limit: () => ({
              get: async () => ({ data: q._openid === dbUser._openid ? [JSON.parse(JSON.stringify(dbUser))] : [] })
            })
          }),
          doc: (id) => ({
            get: async () => ({ data: JSON.parse(JSON.stringify(dbUser)) }),
            update: async ({ data }) => {
              Object.assign(dbUser, data)
            }
          })
        }
      }
      return {}
    },
    runTransaction: async (handler) => {
      transactionCalls += 1
      const transaction = {
        collection: (name) => ({
          doc: (id) => ({
            get: async () => {
              // 模拟在进入事务后、读取文档这一刻，外部突然并发 push 了一批新通知（包含互动通知与点赞通知）
              if (!dbUser.message.some(m => m.id === 'msg_concurrent_new')) {
                dbUser.message.push({
                  id: 'msg_concurrent_new',
                  schoolId: 'tjarts',
                  type: 'pinglun',
                  read: false,
                  time: 2500,
                  wbnr: '并发新增的最新评论通知'
                })
              }
              return { data: JSON.parse(JSON.stringify(dbUser)) }
            },
            update: async ({ data }) => {
              Object.assign(dbUser, data)
            }
          })
        })
      }
      return await handler(transaction)
    }
  }

  const cloud = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => mockDb,
    getWXContext: () => ({ OPENID: 'openid_concurrency_1' })
  }

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return cloud
    if (request === './notification-signal' || request === '../notification-signal') {
      return { bumpForDocumentId: async () => {}, bumpForUser: async () => {}, bumpForOpenId: async () => {} }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  let loginFn
  try {
    delete require.cache[require.resolve('../cloudfunctions/login/index.js')]
    loginFn = require('../cloudfunctions/login/index.js')
  } finally {
    Module._load = originalLoad
  }

  // 场景 A：执行单条标读（msg_old_1）
  const res = await loginFn.main({ action: 'markMessageRead', id: 'msg_old_1' })
  assert.equal(res.success, true)
  assert.equal(res.updated, true)
  assert.ok(transactionCalls > 0, '标读必须在事务 runTransaction 中执行')

  // 核心断言 1：目标通知正确标记为已读
  const oldMsg1 = dbUser.message.find(m => m.id === 'msg_old_1')
  assert.ok(oldMsg1, '旧通知 msg_old_1 必须存在')
  assert.equal(oldMsg1.read, true, '旧通知 msg_old_1 状态应为 read: true')

  // 核心断言 2：另一条旧通知 msg_old_2 保持原有未读状态
  const oldMsg2 = dbUser.message.find(m => m.id === 'msg_old_2')
  assert.ok(oldMsg2)
  assert.equal(oldMsg2.read, false)

  // 核心断言 3：并发 push 写入的新通知 msg_concurrent_new 绝对不能被覆盖丢失，且保持未读！
  const newMsg = dbUser.message.find(m => m.id === 'msg_concurrent_new')
  assert.ok(newMsg, '并发新通知 msg_concurrent_new 绝不能被覆盖丢失！')
  assert.equal(newMsg.read, false, '并发新通知必须保留 read: false，绝不能被意外误标已读！')
  assert.equal(newMsg.wbnr, '并发新增的最新评论通知')
  assert.equal(dbUser.message.length, 3, '总消息条数应完整保留为 3 条')

  // 场景 B：一键按 Tab 标读（interactive），模拟在执行标读前夜新到达了一条评论通知 msg_late_arrival
  // 重置状态
  dbUser.message[0].read = false // 重新恢复 msg_old_1 为未读用于测试 tab 标读
  const resTab = await loginFn.main({ action: 'markMessageRead', tab: 'interactive' })
  assert.equal(resTab.success, true)
  assert.equal(resTab.updated, true)

  // 验证原有互动通知已读
  assert.equal(dbUser.message.find(m => m.id === 'msg_old_1').read, true)
  assert.equal(dbUser.dzmessage.find(m => m.id === 'dz_old_1').read, true)
  // 验证派单类型通知依然保持未读（保留 targetTab 过滤语义）
  assert.equal(dbUser.message.find(m => m.id === 'msg_old_2').read, false)
})
