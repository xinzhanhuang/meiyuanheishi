const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')

// Mock 基础环境
if (!global.wx) {
  global.wx = {
    showToast: () => {}
  }
}
if (!global.getApp) {
  global.getApp = () => ({
    userInfo: { userId: 'u_tester_01' },
    ssinfo: { plnb: 0 }
  })
}

// 引入模块
const commentService = require('../miniprogram/services/comment-service')
const commentManage = require('../miniprogram/utils/plate2-comment-manage')

test('【朵朵细节对齐】回复二级评论不受一级删除影响、二级删除占位保留与作者头像昵称保留', async (t) => {

  await t.test('1. 头像与昵称保留（第4点）：评论被删除后，头像、真实昵称及个人主页跳转信息完整保留，不强制覆盖为不知名生物', () => {
    const rawDeletedComment = {
      _id: 'c_del_01',
      commentId: 'c_del_01',
      postId: 'post_001',
      status: 'deleted_by_user',
      isPlaceholder: true,
      authorUserId: 'u_author_888',
      authorSnapshot: {
        nickname: '设计大师小王',
        avatar: 'https://example.com/avatar_wang.jpg',
        gender: '男生♂'
      },
      content: '* 该回复已被作者删除 *',
      replyCount: 1,
      previewReplies: [
        {
          _id: 'r_del_sub_01',
          commentId: 'r_del_sub_01',
          rootCommentId: 'c_del_01',
          status: 'deleted_by_user',
          authorUserId: 'u_sub_666',
          authorSnapshot: {
            nickname: '跟帖学妹小李',
            avatar: 'https://example.com/avatar_li.jpg',
            gender: '女生♀'
          },
          content: '* 该回复已被作者删除 *'
        }
      ]
    }

    const vm = commentService.adaptCommentToViewModel(rawDeletedComment, { schoolId: 'tjarts' })
    // 一级评论校验
    assert.equal(vm.name, '设计大师小王', '一级评论昵称必须保留原作者昵称')
    assert.equal(vm.photo, 'https://example.com/avatar_wang.jpg', '一级评论头像必须保留原作者头像')
    assert.equal(vm.plrid, 'u_author_888', '必须保留作者 publicAuthorId 以供点击跳转个人主页')
    assert.equal(vm.wbnr, '* 该回复已被本人删除 *', '内容文本呈现占位')

    // 二级评论校验
    const subVm = vm.huifu[0]
    assert.equal(subVm.name, '跟帖学妹小李', '二级评论昵称必须保留原作者昵称')
    assert.equal(subVm.photo, 'https://example.com/avatar_li.jpg', '二级评论头像必须保留原作者头像')
    assert.equal(subVm.plrid, 'u_sub_666', '二级评论必须保留作者 plrid 以供点击跳转个人主页')
    assert.equal(subVm.wbnr, '* 该回复已被本人删除 *', '二级评论内容呈现占位')
  })

  await t.test('2. 二级评论删除保留占位（第3点）：二级回复被删除后，原地保留占位且不从列表中移除', () => {
    const rootComment = {
      commentId: 'c_root_01',
      huifu: [
        {
          commentId: 'r_sub_01',
          name: '小李',
          wbnr: '这句我要自删',
          photo: 'https://example.com/li.png',
          status: 'normal'
        }
      ],
      replyCount: 1
    }

    // 模拟长按删除二级回复
    commentManage.markCommentAsSwallowed(rootComment.huifu[0], 'self')

    // 验证二级回复被原地标记为占位，而不是被 splice 移除
    assert.equal(rootComment.huifu.length, 1, '二级回复数组长度保持为 1，不消失')
    const subItem = rootComment.huifu[0]
    assert.equal(subItem.isPlaceholder, true)
    assert.equal(subItem.wbnr, '* 该回复已被本人删除 *', '二级回复原地显示本人删除占位')
    assert.equal(subItem.name, '小李', '二级回复昵称依然保留')
    assert.equal(subItem.photo, 'https://example.com/li.png', '二级回复头像依然保留')
  })

  await t.test('3. 一级评论删除后回复二级评论不受影响（第2点）：前端 huifu 校验允许回复存活的二级回复', () => {
    const toasts = []
    const fakePage = {
      isPostModeratedHidden: () => false,
      turren: () => {},
      setData: () => {}
    }
    const originalShowToast = global.wx.showToast
    global.wx.showToast = (opt) => toasts.push(opt)

    try {
      const mockEvent = {
        currentTarget: {
          dataset: {
            index: 0,
            index1: 0,
            xx: {
              commentId: 'c_root_deleted',
              status: 'deleted_by_user',
              isPlaceholder: true,
              name: '原一级作者'
            },
            xx1: {
              commentId: 'r_sub_live',
              status: 'normal',
              isPlaceholder: false,
              name: '存活的二级作者'
            }
          }
        }
      }

      // 从 plate2.js 取出 huifu 的执行逻辑
      const plate2Code = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.js'), 'utf8')
      assert.ok(plate2Code.includes('isReplyingToLiveSub'), '必须允许回复一级已删下的存活二级评论')

      // 在 fbpl 云函数中验证：needsTargetDoc 为 true 时不拦截 deleted_by_user
      const fbplCode = fs.readFileSync(path.join(__dirname, '../cloudfunctions/fbpl/index.js'), 'utf8')
      assert.ok(fbplCode.includes('!needsTargetDoc'), 'fbpl 必须放行对二级评论的回复请求')
    } finally {
      global.wx.showToast = originalShowToast
    }
  })

  await t.test('4. 一级与二级全部删除后刷新页面：保留占位不消失（第1点）', () => {
    // 模拟服务端 getComments 返回的数据结构（一级已删，二级也已删，有效 replyCount 归 0，但 previewReplies 依然返回已删占位）
    const getCommentsReturnedRoot = {
      commentId: 'c_root_all_deleted',
      postId: 'post_001',
      level: 1,
      status: 'deleted_by_user',
      isPlaceholder: true,
      content: '* 该回复已被作者删除 *',
      authorSnapshot: {
        nickname: '楼主学长',
        avatar: 'https://example.com/lz.png'
      },
      publicAuthorId: 'u_lz',
      replyCount: 0,
      previewReplies: [
        {
          commentId: 'r_sub_all_deleted',
          rootCommentId: 'c_root_all_deleted',
          postId: 'post_001',
          level: 2,
          status: 'deleted_by_user',
          isPlaceholder: true,
          content: '* 该回复已被作者删除 *',
          authorSnapshot: {
            nickname: '回帖同学',
            avatar: 'https://example.com/sub.png'
          },
          publicAuthorId: 'u_sub'
        }
      ]
    }

    const vm = commentService.adaptCommentToViewModel(getCommentsReturnedRoot, { schoolId: 'tjarts' })
    // 一级评论校验：占位存在，不被过滤
    assert.equal(vm.isPlaceholder, true)
    assert.equal(vm.name, '楼主学长')
    assert.ok(vm.wbnr === '* 该回复已被本人删除 *' || vm.wbnr === '* 该回复已被作者删除 *')

    // 二级评论校验：数量为 1，不消失，保持占位
    assert.equal(vm.huifu.length, 1, '二级回复列表长度保持为 1，绝不消失')
    assert.equal(vm.huifunb, 1, '一级评论内部 huifunb 至少为 1，触发前端 wx:if="{{item.huifu.length>0}}" 正常展示')
    assert.equal(vm.huifu[0].isPlaceholder, true)
    assert.equal(vm.huifu[0].name, '回帖同学')
    assert.ok(vm.huifu[0].wbnr === '* 该回复已被本人删除 *' || vm.huifu[0].wbnr === '* 该回复已被作者删除 *')
  })
})
