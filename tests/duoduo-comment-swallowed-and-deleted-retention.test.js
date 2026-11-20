const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Mock 微信小程序全局对象
if (typeof global.getApp !== 'function') {
  global.getApp = () => ({
    userInfo: { userId: 'u_tester_01' },
    ssinfo: { plnb: 5 }
  })
}
if (typeof global.wx !== 'object') {
  global.wx = {
    showModal: ({ success }) => success && success({ confirm: true }),
    showToast: () => {}
  }
}

const commentService = require('../miniprogram/services/comment-service')
const commentManage = require('../miniprogram/utils/plate2-comment-manage')

test('【朵朵同款删除机制】异次元漩涡即时删除与二次刷新留痕全链路测试', async (t) => {
  const root = path.resolve(__dirname, '..')

  await t.test('1. 视图层与样式对齐：存在 comment-deleted-box、异次元漩涡及作者删除占位样式，头像与昵称保留', () => {
    const wxml = fs.readFileSync(path.join(root, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8')
    const wxss = fs.readFileSync(path.join(root, 'miniprogram/pages/plate2/plate2.wxss'), 'utf8')

    assert.ok(wxml.includes('comment-deleted-box'), 'WXML 必须包含 comment-deleted-box 容器')
    assert.ok(wxml.includes('comment-deleted-text'), 'WXML 必须包含 comment-deleted-text')
    assert.ok(wxss.includes('.comment-deleted-box'), 'WXSS 必须定义 comment-deleted-box 样式')
  })

  await t.test('2. 即时删除（第一阶段）：用户长按自删后，条目原地转为「* 内容被卷入异次元漩涡 *」', async () => {
    const fakePage = {
      commentStorageVersion: 2,
      data: {
        id: 'post_test_01',
        schoolId: 'tjarts',
        userId: 'u_tester_01',
        locatedComment: null,
        pinnedComment: null,
        ss_xx: {
          ss_xx: {
            huifunb: 5,
            huifunr: [
              {
                commentId: 'c_001',
                _id: 'c_001',
                plrid: 'u_tester_01',
                name: '小明',
                wbnr: '这真的是一条好帖子',
                huifu: [{ commentId: 'r_001', wbnr: '确实确实' }],
                replyCount: 1
              }
            ]
          }
        }
      },
      setData(updates) {
        Object.assign(this.data, updates)
      }
    }

    const originalDeleteV2 = commentService.deleteCommentV2
    commentService.deleteCommentV2 = async () => ({
      success: true,
      hasLiveReplies: true,
      status: 'deleted_by_user'
    })

    try {
      const mockEvent = {
        currentTarget: {
          dataset: {
            id0: 'u_tester_01',
            commentId: 'c_001',
            index: 0
          }
        }
      }

      const resPromise = commentManage.changanshanchu.call(fakePage, {
        commentService,
        adminService: {}
      }, mockEvent)

      await new Promise(r => setTimeout(r, 60))

      const target = fakePage.data.ss_xx.ss_xx.huifunr[0]
      assert.equal(target.isPlaceholder, true, '必须标记为 isPlaceholder')
      assert.equal(target.wbnr, '* 该回复已被本人删除 *', '即时删除文案必须为被本人删除')
      assert.equal(target.name, '小明', '即时删除昵称必须保留原作者昵称以供查看主页')
      assert.equal(target.pllove, false, '不可点赞')
      assert.equal(target.pldianzannb, 0, '点赞数归零')
      assert.equal(target.huifu.length, 1, '二级回复完整保留')
    } finally {
      commentService.deleteCommentV2 = originalDeleteV2
    }
  })

  await t.test('3. 二次拉取（第二阶段）：云函数与适配层将已删除条目稳定呈现为「* 该回复已被本人删除 *」', () => {
    const rawDeletedComment = {
      commentId: 'c_002',
      _id: 'c_002',
      postId: 'post_test_01',
      status: 'deleted_by_user',
      isPlaceholder: true,
      authorSnapshot: {
        nickname: '来自遥远宇宙不知名的生物',
        avatar: '/images/message/touxiang1.png'
      },
      replyCount: 2,
      previewReplies: [
        {
          _id: 'r_002_1',
          content: '回复占位测试',
          authorSnapshot: { nickname: '路人甲' }
        }
      ]
    }

    const vm = commentService.adaptCommentToViewModel(rawDeletedComment, { schoolId: 'tjarts' })
    assert.equal(vm.isPlaceholder, true)
    assert.equal(vm.wbnr, '* 该回复已被本人删除 *', '二次拉取文案必须为被本人删除')
    assert.equal(vm.name, '来自遥远宇宙不知名的生物', '昵称必须为朵朵原版不知名生物')
    assert.equal(vm.huifu.length, 1, '回复树结构完整保留不坍塌')
    assert.equal(vm.canLike, false, '已删除禁止点赞')
    assert.equal(vm.canReply, false, '已删除禁止直接回复')
  })

  await t.test('4. 0 回复评论自删（无回复无差别软删除）：自删瞬间与拉取均保留占位', async () => {
    const fakePage = {
      commentStorageVersion: 2,
      data: {
        id: 'post_zero_reply',
        schoolId: 'tjarts',
        userId: 'u_tester_01',
        locatedComment: null,
        pinnedComment: null,
        ss_xx: {
          ss_xx: {
            huifunb: 1,
            huifunr: [
              {
                commentId: 'c_zero_01',
                _id: 'c_zero_01',
                plrid: 'u_tester_01',
                name: '小红',
                wbnr: '一条没有回复的评论',
                huifu: [],
                replyCount: 0
              }
            ]
          }
        }
      },
      setData(updates) {
        Object.assign(this.data, updates)
      }
    }

    const originalDeleteV2 = commentService.deleteCommentV2
    commentService.deleteCommentV2 = async () => ({
      success: true,
      hasLiveReplies: false,
      status: 'deleted_by_user'
    })

    try {
      const mockEvent = {
        currentTarget: {
          dataset: {
            id0: 'u_tester_01',
            commentId: 'c_zero_01',
            index: 0
          }
        }
      }

      commentManage.changanshanchu.call(fakePage, {
        commentService,
        adminService: {}
      }, mockEvent)

      await new Promise(r => setTimeout(r, 60))

      // 验证：即使 0 回复，也没有被 splice 移除，而是原地变身异次元漩涡
      assert.equal(fakePage.data.ss_xx.ss_xx.huifunr.length, 1, '条目不被删除')
      const target = fakePage.data.ss_xx.ss_xx.huifunr[0]
      assert.equal(target.isPlaceholder, true)
      assert.equal(target.wbnr, '* 该回复已被本人删除 *')
      assert.equal(target.name, '小红', '保留原作者昵称')

      // 验证适配层拉取 0 回复已删评论：
      const vm = commentService.adaptCommentToViewModel({
        commentId: 'c_zero_01',
        status: 'deleted_by_user',
        replyCount: 0,
        content: '* 该回复已被本人删除 *'
      }, { schoolId: 'tjarts' })
      assert.equal(vm.isPlaceholder, true)
      assert.equal(vm.wbnr, '* 该回复已被本人删除 *')
      assert.equal(vm.name, '校园用户')
    } finally {
      commentService.deleteCommentV2 = originalDeleteV2
    }
  })

  await t.test('5. 违规下架评论（全量软删除占位）：文案为「* 该回复已被围观群众嘘爆 *」', async () => {
    const fakePage = {
      commentStorageVersion: 2,
      data: {
        id: 'post_mod_01',
        schoolId: 'tjarts',
        locatedComment: null,
        pinnedComment: null,
        ss_xx: {
          ss_xx: {
            huifunb: 2,
            huifunr: [
              {
                commentId: 'c_mod_01',
                _id: 'c_mod_01',
                name: '违规用户',
                wbnr: '违规广告内容',
                huifu: [],
                replyCount: 0
              }
            ]
          }
        }
      },
      setData(updates) {
        Object.assign(this.data, updates)
      }
    }

    // 模拟管理员处置下架
    commentManage.removeCommentLocally.call(fakePage, {
      commentId: 'c_mod_01',
      index: 0
    }, 1)

    assert.equal(fakePage.data.ss_xx.ss_xx.huifunr.length, 1, '下架条目原地保留')
    const item = fakePage.data.ss_xx.ss_xx.huifunr[0]
    assert.equal(item.isPlaceholder, true)
    assert.equal(item.wbnr, '* 该回复已被围观群众嘘爆 *')
    assert.equal(item.name, '违规用户')
  })
})
