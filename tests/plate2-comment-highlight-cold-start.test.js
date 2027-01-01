const test = require('node:test')
const assert = require('node:assert/strict')

global.getApp = () => ({
  userInfo: {
    _id: 'u_tester_01',
    userId: 'u_tester_01',
    msgnb: 0,
    userinfo: { login: true, username: '测试小明', userphoto: '/images/avatar1.png' }
  },
  getCurrentSchoolId: () => 'tjarts',
  homeSchoolId: 'tjarts',
  ssinfo: { plnb: 10 }
})

let globalKeyboardListenerRegistered = false
global.wx = {
  cloud: {
    callFunction: async () => ({ result: { success: true } })
  },
  onKeyboardHeightChange: () => {
    globalKeyboardListenerRegistered = true
  },
  getStorageSync: () => 0,
  setStorageSync: () => {},
  hideKeyboard: () => {},
  getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
  getWindowInfo: () => ({ windowHeight: 800 })
}

let capturedPlate2 = null
const originalPage = global.Page
global.Page = (cfg) => { capturedPlate2 = cfg }
delete require.cache[require.resolve('../miniprogram/pages/plate2/plate2.js')]
require('../miniprogram/pages/plate2/plate2.js')
global.Page = originalPage

const plate2Lifecycle = require('../miniprogram/utils/plate2-lifecycle')

test('【真机冷启动竞态防御】点击评论回复首次拉起键盘时，目标评论高亮背景稳定保持不被 0 高度抹除', async () => {
  const dummyPage = {
    ...capturedPlate2,
    data: {
      ...capturedPlate2.data,
      focus: false,
      keyboardHeight: 0,
      showKeyboardMask: false,
      showEmojiPanel: false,
      activeReplyId: '',
      input: '留下你的评论吧',
      ss_xx: { ss_xx: { huifunr: [] } }
    },
    setData(updates, cb) {
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    },
    scrollToReplyTarget: function(targetId) {
      this._lastScrolledTarget = targetId
    }
  }

  // 执行 onLoad，确认不再注册全局 wx.onKeyboardHeightChange，而是由组件级 onCommentKeyboardHeightChange 承接
  plate2Lifecycle.onLoad.call(dummyPage, { id: 'test_post' })
  assert.equal(globalKeyboardListenerRegistered, false, '不应再注册全局 wx.onKeyboardHeightChange')
  assert.equal(typeof dummyPage.onCommentKeyboardHeightChange, 'function', '组件级 onCommentKeyboardHeightChange 必须存在')

  // 1. 用户点击一条主评论准备回复
  const mockComment = {
    commentId: 'c_target_123',
    nickname: '张三',
    plrid: 'user_123'
  }
  dummyPage.huifu({
    currentTarget: {
      dataset: {
        xx: mockComment,
        index: 0
      }
    }
  })

  // 验证 huifu 执行后状态
  assert.equal(dummyPage.data.activeReplyId, 'c_c_target_123', 'huifu 后 activeReplyId 必须被赋上目标 ID')
  assert.equal(dummyPage.data.focus, true, 'focus 必须为 true')
  assert.ok(dummyPage._replyTriggerTs > 0, '_replyTriggerTs 触发时间戳已记录')

  // 2. 模拟真机冷启动恶劣竞态：点击后 30ms，原生 textarea 派发了 { detail: { height: 0 } }
  dummyPage.onCommentKeyboardHeightChange({ detail: { height: 0 } })

  // 验证：30ms 内的 0 高度抖动必须被拦截，绝不能把高亮冲掉！
  assert.equal(dummyPage.data.activeReplyId, 'c_c_target_123', '真机冷启动 0 高度抖动时，activeReplyId 绝不能被抹除！')
  assert.equal(dummyPage.data.focus, true, 'focus 必须保持 true')

  // 3. 紧接着真机原生键盘完全升起，触发 onCommentInputFocus
  dummyPage.onCommentInputFocus({ detail: { height: 320 } })
  assert.equal(dummyPage.data.keyboardHeight, 320, '键盘高度成功记录')
  assert.equal(dummyPage.data.showKeyboardMask, true, '遮罩层显示')
  assert.equal(dummyPage.data.activeReplyId, 'c_c_target_123', '键盘完全升起后高亮背景依然完好')

  // 4. 模拟输入框聚焦时的状态自愈：假设极端情况下 activeReplyId 丢失，onCommentInputFocus 会自动自愈补齐
  dummyPage.data.activeReplyId = ''
  dummyPage._pendingScrollReplyId = 'c_c_target_123'
  dummyPage.onCommentInputFocus({ detail: { height: 320 } })
  assert.equal(dummyPage.data.activeReplyId, 'c_c_target_123', '状态自愈机制成功补齐 activeReplyId')

  // 5. 用户主动点击遮罩层收起键盘：hideKeyboard()
  dummyPage.hideKeyboard()
  assert.equal(dummyPage.data.focus, false, 'focus 恢复 false')
  assert.equal(dummyPage.data.keyboardHeight, 0, 'keyboardHeight 归 0')
  assert.equal(dummyPage.data.showKeyboardMask, false, '遮罩层收起')
  assert.equal(dummyPage.data.activeReplyId, '', '用户主动放弃回复时，高亮被正确清空')
})
