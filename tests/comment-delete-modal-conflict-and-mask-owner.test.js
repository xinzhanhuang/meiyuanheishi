const test = require('node:test')
const assert = require('node:assert/strict')

test('custom-modal session protection prevents actionSheet close from hiding newly opened modal', async () => {
  // 模拟 Component 构造
  let componentDef = null
  const originalComponent = global.Component
  global.Component = (def) => { componentDef = def }
  delete require.cache[require.resolve('../miniprogram/components/custom-modal/custom-modal.js')]
  require('../miniprogram/components/custom-modal/custom-modal.js')
  global.Component = originalComponent

  assert.ok(componentDef, 'custom-modal Component definition should be loaded')

  const state = { ...componentDef.data }
  const inst = {
    data: state,
    setData(update, cb) {
      Object.assign(this.data, update)
      if (typeof cb === 'function') cb()
    },
    triggerEvent() {},
    ...componentDef.methods
  }

  // 1. 打开 ActionSheet
  inst.openActionSheet({ itemList: ['删除'] })
  assert.equal(inst.data.visible, true)
  assert.equal(inst.data.mode, 'actionSheet')

  // 2. 用户点击选项 -> 触发 select -> close
  inst.onSelectSheetItem({ currentTarget: { dataset: { index: 0 } } })
  assert.equal(inst.data.animateShow, false, 'ActionSheet should start closing animation')

  // 3. 回调中立即打开 Modal (模拟删除二次确认弹窗)
  inst.openModal({ title: '提示💡', content: '删除后无法恢复！' })
  assert.equal(inst.data.visible, true, 'Modal must set visible = true')
  assert.equal(inst.data.mode, 'modal')

  // 4. 等待 250ms (超过原 ActionSheet 220ms 的关闭延迟)
  await new Promise(r => setTimeout(r, 260))

  // 5. 验证 Modal 仍然保持 visible = true，绝未被 ActionSheet 的旧 close 定时器顶掉！
  assert.equal(inst.data.visible, true, 'Modal must remain visible = true and not be closed by ActionSheet close timer')
  assert.equal(inst.data.mode, 'modal')
})

test('mask author comment can be identified and deleted without permission denial', async () => {
  const app = {
    userInfo: {
      userId: 'user_main_123',
      masks: [
        { identityId: 'mask_abc', maskId: 'mask_abc', name: '马甲壹号' }
      ]
    }
  }
  global.getApp = () => app

  const plate2Comments = require('../miniprogram/utils/plate2-comments.js')

  let modalShown = false
  let modalTitle = ''
  let modalContent = ''

  const page = {
    data: {
      ss_xx: { ss_xx: { lzid: 'other_post_owner' } },
      schoolId: 'tjarts'
    },
    commentStorageVersion: 2,
    setData(update) { Object.assign(this.data, update) },
    ...plate2Comments
  }

  // 模拟 plate2.js 的 changanshanchu 逻辑
  page.changanshanchu = async function(e) {
    const _id = app.userInfo && app.userInfo.userId
    const pdwb = e.currentTarget.dataset.id1 !== undefined ? e.currentTarget.dataset.id1 : e.currentTarget.dataset.id0
    const authorUserId = e.currentTarget.dataset.authorUserId
    const commentIdentityId = e.currentTarget.dataset.identityId
    const masks = (app.userInfo && Array.isArray(app.userInfo.masks)) ? app.userInfo.masks : []

    const isCommentOwner = Boolean(
      (_id && (pdwb === _id || authorUserId === _id || commentIdentityId === _id)) ||
      (masks.length > 0 && masks.some(m => m && (
        m.identityId === pdwb || m.maskId === pdwb ||
        m.identityId === commentIdentityId || m.maskId === commentIdentityId ||
        m.identityId === authorUserId || m.maskId === authorUserId
      )))
    )

    if (!isCommentOwner) {
      throw new Error('PERMISSION_DENIED_ERROR')
    }

    modalShown = true
    modalTitle = '提示💡'
    modalContent = '删除后无法恢复！'
  }

  // 针对马甲评论打开菜单：
  const maskCommentItem = {
    commentId: 'comment_mask_999',
    plrid: 'mask_abc',
    identityId: 'mask_abc',
    isMask: true,
    wbnr: '这是用马甲发表的评论'
  }

  let capturedGroups = []
  global.wx = {
    showActionSheet: (opts) => {
      capturedGroups = opts.itemList
    }
  }

  page.showCommentMenu({
    currentTarget: {
      dataset: {
        item: maskCommentItem,
        type: 'main',
        index0: 0
      }
    }
  })

  // 验证马甲所有者在他人帖子里也会出现“删除”选项
  assert.ok(capturedGroups.includes('删除'), 'Action sheet should offer "删除" for mask author')

  // 模拟点击删除
  page.handleMenuDelete()

  // 验证顺利触发确认弹窗，无权限报错阻断
  assert.equal(modalShown, true, 'Confirm modal should be shown')
  assert.equal(modalTitle, '提示💡')
  assert.equal(modalContent, '删除后无法恢复！')
})
