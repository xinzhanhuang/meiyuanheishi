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

  delete require.cache[require.resolve('../miniprogram/utils/plate2-comments.js')]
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
})

test('other users comment must show Report and Admin Moderate Delete for big_host / hq_admin', async () => {
  const app = {
    userInfo: {
      userId: 'admin_user_888',
      masks: [
        // 用户名下有马甲，但字段可能部分为空（测试严格防 undefined 穿透）
        { name: '测试小号', maskId: 'mask_xyz' }
      ]
    }
  }
  global.getApp = () => app

  delete require.cache[require.resolve('../miniprogram/utils/plate2-comments.js')]
  const plate2Comments = require('../miniprogram/utils/plate2-comments.js')

  // 模拟他人评论（无 mask，普通用户发布）
  const otherCommentItem = {
    commentId: 'c_other_111',
    plrid: 'other_author_999',
    authorUserId: 'other_author_999',
    wbnr: '这是一条别人发的评论'
  }

  let capturedGroups = []
  global.wx = {
    showActionSheet: (opts) => {
      capturedGroups = opts.itemList
    }
  }

  // 场景 A：普通用户长按他人评论 -> 必须有【举报】
  const normalUserPage = {
    data: {
      ss_xx: { ss_xx: { lzid: 'third_post_owner' } },
      schoolId: 'tjarts',
      hostModerationRole: ''
    },
    setData(update) { Object.assign(this.data, update) },
    ...plate2Comments
  }

  normalUserPage.showCommentMenu({
    currentTarget: {
      dataset: {
        item: otherCommentItem,
        type: 'main',
        index0: 0
      }
    }
  })

  assert.ok(capturedGroups.includes('举报'), 'Others comment must show "举报" for normal user')
  assert.ok(!capturedGroups.includes('删除'), 'Normal user cannot delete others comment')
  assert.ok(!capturedGroups.includes('违规删除'), 'Normal user cannot moderate delete')

  // 场景 B：大主持/管理员长按他人评论 -> 必须有【举报】与【违规删除】
  capturedGroups = []
  const adminPage = {
    data: {
      ss_xx: { ss_xx: { lzid: 'third_post_owner' } },
      schoolId: 'tjarts',
      hostModerationRole: 'big_host'
    },
    setData(update) { Object.assign(this.data, update) },
    ...plate2Comments
  }

  adminPage.showCommentMenu({
    currentTarget: {
      dataset: {
        item: otherCommentItem,
        type: 'main',
        index0: 0
      }
    }
  })

  assert.ok(capturedGroups.includes('举报'), 'Others comment must show "举报" for admin')
  assert.ok(capturedGroups.includes('违规删除'), 'Others comment must show "违规删除" for admin')
  assert.ok(capturedGroups.includes('禁言该用户'), 'Others comment must show "禁言该用户" for big_host')
})
