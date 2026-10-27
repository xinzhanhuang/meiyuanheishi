const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const messageService = require('../miniprogram/services/message-service')
const utils = require('../miniprogram/utils/util')

test('Notifications 2.0: 点赞消息与评论消息无缝融合入 interactive 互动流', () => {
  const user = {
    message: [
      { id: 'm1', schoolId: 'tjarts', type: 'pinglun', time: 1000, name: '小王', wbnr: '评论1' },
      { id: 'm2', schoolId: 'tjarts', type: 'huifu', time: 3000, name: '小李', wbnr: '回复1' }
    ],
    dzmessage: [
      { id: 'dz1', schoolId: 'tjarts', time: 2000, name: '小张', ywnr: '原帖内容' }
    ]
  }

  const result = messageService.getVisibleUserMessages(user, {})
  assert.equal(result.categorized.interactive.length, 3)

  const types = result.categorized.interactive.map(m => m.type)
  assert.ok(types.includes('dianzan'))
  assert.ok(types.includes('pinglun'))
  assert.ok(types.includes('huifu'))

  // 排序后点赞应排在中间（时间 3000 -> 2000 -> 1000）
  const sorted = messageService.sortByTimeDesc(result.categorized.interactive)
  assert.deepEqual(sorted.map(m => m.id), ['m2', 'dz1', 'm1'])
})

test('Notifications 2.0: 派单全生命周期状态通知正确归入 order 分类', () => {
  const mixed = [
    { id: 'o1', type: 'takeorder', time: 1000 },
    { id: 'o2', type: 'order_reopened', time: 1100 },
    { id: 'o3', type: 'order_completed', time: 1200 },
    { id: 'o4', type: 'order_canceled', time: 1300 },
    { id: 'o5', type: 'huifu', isorder: true, time: 1400 },
    { id: 's1', type: 'post_moderation', time: 1500 },
    { id: 'i1', type: 'pinglun', time: 1600 }
  ]

  const categorized = messageService.categorizeMessages(mixed)
  assert.equal(categorized.order.length, 5)
  assert.deepEqual(categorized.order.map(m => m.id), ['o1', 'o2', 'o3', 'o4', 'o5'])
  assert.equal(categorized.system.length, 1)
  assert.equal(categorized.interactive.length, 1)
})

test('Notifications 2.0: 已读状态标读不丢失历史消息，并精准递减未读红点', () => {
  const user = {
    message: [
      { id: 'm1', schoolId: 'tjarts', type: 'pinglun', time: 1000, read: false },
      { id: 'm2', schoolId: 'tjarts', type: 'takeorder', time: 2000, read: false },
      { id: 'm3', schoolId: 'tjarts', type: 'announcement', time: 3000, read: false }
    ],
    dzmessage: [
      { id: 'dz1', schoolId: 'tjarts', time: 4000, read: false }
    ]
  }

  // 1. 初始状态：全部未读
  let visible = messageService.getVisibleUserMessages(user, {})
  assert.equal(visible.categorized.unreadCounts.interactive, 2) // m1 + dz1
  assert.equal(visible.categorized.unreadCounts.order, 1) // m2
  assert.equal(visible.categorized.unreadCounts.system, 1) // m3
  assert.equal(visible.categorized.totalUnread, 4)

  // 2. 标读单条点赞消息
  const changed1 = messageService.markMessageLocallyRead(user, 'dz1')
  assert.equal(changed1, true)
  assert.equal(user.dzmessage[0].read, true)

  visible = messageService.getVisibleUserMessages(user, {})
  assert.equal(visible.categorized.unreadCounts.interactive, 1) // 仅剩 m1
  assert.equal(visible.categorized.totalUnread, 3)
  // 历史消息依然存在于列表中
  assert.equal(visible.categorized.interactive.length, 2)

  // 3. 一键标读当前 interactive 分类
  const changed2 = messageService.markAllMessagesLocallyRead(user, 'interactive')
  assert.equal(changed2, true)
  assert.equal(user.message[0].read, true) // m1 变为已读

  visible = messageService.getVisibleUserMessages(user, {})
  assert.equal(visible.categorized.unreadCounts.interactive, 0)
  assert.equal(visible.categorized.unreadCounts.order, 1)
  assert.equal(visible.categorized.totalUnread, 2)
})

test('Notifications 2.0: cloudfunctions/login 支持 markMessageRead 云端状态持久化', async () => {
  let dbUsers = [{
    _id: 'u_test_1',
    _openid: 'openid_test_1',
    userId: 'user_1',
    message: [
      { id: 'msg_a', schoolId: 'tjarts', type: 'pinglun', read: false },
      { id: 'msg_b', schoolId: 'tjarts', type: 'takeorder', read: false }
    ],
    dzmessage: [
      { id: 'dz_a', schoolId: 'tjarts', read: false }
    ]
  }]

  const mockDb = {
    runTransaction: async (handler) => handler(mockDb),
    collection: (name) => {
      if (name === 'users') {
        return {
          where: (q) => ({
            limit: () => ({
              get: async () => ({ data: dbUsers.filter(u => u._openid === q._openid) })
            })
          }),
          doc: (id) => ({
            get: async () => ({ data: dbUsers.find(u => u._id === id) }),
            update: async ({ data }) => {
              const u = dbUsers.find(user => user._id === id)
              if (u) Object.assign(u, data)
            }
          })
        }
      }
      return {}
    }
  }

  const cloud = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => mockDb,
    getWXContext: () => ({ OPENID: 'openid_test_1' })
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

  // 1. 标读单条消息 msg_a
  const res1 = await loginFn.main({ action: 'markMessageRead', id: 'msg_a' })
  assert.equal(res1.success, true)
  assert.equal(res1.updated, true)
  assert.equal(dbUsers[0].message[0].read, true)
  assert.equal(dbUsers[0].message[1].read, false)

  // 2. 标读点赞消息 dz_a
  const res2 = await loginFn.main({ action: 'markMessageRead', id: 'dz_a' })
  assert.equal(res2.success, true)
  assert.equal(dbUsers[0].dzmessage[0].read, true)

  // 3. 全量标读剩余消息
  const res3 = await loginFn.main({ action: 'markMessageRead', tab: 'all' })
  assert.equal(res3.success, true)
  assert.equal(dbUsers[0].message[1].read, true)
})

test('Notifications 2.0: 精准定位工具 jumpToComment 兼容多种时间与ID格式', () => {
  const dummyPage = {
    data: {
      ss_xx: {
        ss_xx: {
          huifunr: [
            {
              pinglunID: 'comment_100',
              time: 1700000000000,
              wbnr: '主评论一',
              huifu: [
                {
                  pinglunID: 'reply_201',
                  time: 1700000001000,
                  wbnr: '子回复一'
                }
              ]
            }
          ]
        }
      }
    },
    hasJumpedToComment: false,
    setData(updates, cb) {
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    }
  }

  // 1. 通过子评论 pinglunID 定位
  utils.jumpToComment(dummyPage, 'reply_201')
  assert.equal(dummyPage.hasJumpedToComment, true)
  assert.equal(dummyPage.data.activeReplyId, 'sub-comment-0-0')

  // 2. 重置并测试时间戳容错匹配主评论
  dummyPage.hasJumpedToComment = false
  dummyPage.data.activeReplyId = ''
  utils.jumpToComment(dummyPage, '1700000000000')
  assert.equal(dummyPage.hasJumpedToComment, true)
  assert.equal(dummyPage.data.activeReplyId, 'comment-content-0')
})
