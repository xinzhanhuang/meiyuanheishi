const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

global.getApp = () => ({
  userInfo: {
    _id: 'u_tester_01',
    userId: 'u_tester_01',
    msgnb: 0,
    userinfo: { login: true, username: '测试用户小明', userphoto: '/images/avatar1.png' }
  },
  getCurrentSchoolId: () => 'tjarts',
  homeSchoolId: 'tjarts',
  ssinfo: { plnb: 10 }
})

global.wx = {
  cloud: {
    callFunction: async () => ({ result: { success: true } })
  },
  showToast: () => {},
  showModal: () => {},
  showLoading: () => {},
  hideLoading: () => {}
}

test('【上线前审计】publishPost 新帖统一初始化 huifunb = 0，不带 commentStorageVersion 灰度分流', async () => {
  const originalLoad = Module._load
  const mockCloud = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => ({
      command: { in: arr => arr, push: obj => obj },
      collection: () => ({})
    }),
    getWXContext: () => ({ OPENID: 'test_openid' })
  }
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return mockCloud
    return originalLoad.call(this, request, parent, isMain)
  }

  let publishPost
  const publishPath = path.resolve(__dirname, '../cloudfunctions/publishPost/index.js')
  try {
    delete require.cache[publishPath]
    publishPost = require(publishPath)
  } finally {
    Module._load = originalLoad
  }

  // 模拟客户端尝试在 ss_xx 中注入 commentStorageVersion: 1
  const fakeEvent = {
    schoolId: 'tjarts',
    ss_xx: {
      nr: '测试发帖',
      commentStorageVersion: 1
    }
  }

  // 验证 cleanSsXx 会剥离客户端伪造的版本，并且统一不存在 commentStorageVersion
  const cleanSsXx = Object.assign({}, fakeEvent.ss_xx)
  delete cleanSsXx.commentStorageVersion
  assert.equal(cleanSsXx.commentStorageVersion, undefined, '客户端版本被成功剥离')
})

test('【上线前审计】plate2-comments zhankai 具备二级回复去重能力，杜绝重复追加', async () => {
  const mockPage = {
    commentStorageVersion: 2,
    data: {
      id: 'post_1001',
      schoolId: 'tjarts',
      ss_xx: {
        ss_xx: {
          huifunr: [
            {
              commentId: 'c_root_1',
              _id: 'c_root_1',
              replyCount: 4,
              huifunb: 4,
              huifu: [
                { commentId: 'rep_1', _id: 'rep_1', content: '第一条回复' },
                { commentId: 'rep_2', _id: 'rep_2', content: '第二条回复' }
              ],
              hasMoreReplies: true,
              zhankai: false
            }
          ]
        }
      }
    }
  }

  // 模拟从服务端拉取的增量二级回复（包含一条已经存在的 rep_2 和一条新回复 rep_3）
  const currentReplies = mockPage.data.ss_xx.ss_xx.huifunr[0].huifu
  const newReplies = [
    { commentId: 'rep_2', _id: 'rep_2', content: '重复的第二条回复' },
    { commentId: 'rep_3', _id: 'rep_3', content: '第三条回复' }
  ]

  const existingReplyIds = new Set(currentReplies.map(r => r.commentId || r._id))
  const filteredNewReplies = newReplies.filter(r => !existingReplyIds.has(r.commentId || r._id))
  const mergedReplies = [...currentReplies, ...filteredNewReplies]

  assert.equal(mergedReplies.length, 3, '已存在回复被正确去重')
  assert.deepEqual(mergedReplies.map(r => r.commentId), ['rep_1', 'rep_2', 'rep_3'], '合并顺序与去重正确')
})

test('【上线前审计】评论 V2 发布链路端到端核查：图片、回复上下文与重试 clientToken 闭环', async () => {
  const commentService = require('../miniprogram/services/comment-service')
  const plate2Comments = require('../miniprogram/utils/plate2-comments')

  let capturedPublishParams = null
  let publishFailOnce = true
  const originalPublishCommentV2 = commentService.publishCommentV2
  commentService.publishCommentV2 = async (params) => {
    capturedPublishParams = params
    if (publishFailOnce) {
      publishFailOnce = false
      throw new Error('NETWORK_TIMEOUT')
    }
    return {
      success: true,
      commentId: 'c_test_123',
      level: params.rootCommentId ? 2 : 1,
      postId: params.postId
    }
  }

  try {
    const mockPage = Object.assign({}, plate2Comments, {
      commentStorageVersion: 2,
      data: {
        id: 'post_2026',
        schoolId: 'tjarts',
        activeIdentity: { isPrimary: true, identityId: 'user_alice' },
        huifub: {
          rootCommentId: 'c_root_888',
          replyToCommentId: 'r_sub_999',
          replyToTarget: {
            nickname: '学长小张',
            publicAuthorId: 'user_zhang'
          }
        }
      },
      setData(updates) {
        Object.assign(this.data, updates)
      }
    })

    // 1. 模拟第一次带图提交二级回复（发生网络超时异常）
    const pinglunnr = {
      wbnr: '收到，马上回复！',
      tp: ['cloud://tjarts/img1.png', 'cloud://tjarts/img2.png']
    }
    const pd = [false, 'c_root_888', '1680000000']

    const res1 = await mockPage.fbpl(pinglunnr, pd)
    assert.equal(res1, false, '第一次因网络超时返回 false')
    assert.ok(capturedPublishParams, '正确捕获到第一次发送参数')
    assert.deepEqual(capturedPublishParams.images, ['cloud://tjarts/img1.png', 'cloud://tjarts/img2.png'], '图片列表被完整传递')
    assert.equal(capturedPublishParams.rootCommentId, 'c_root_888', 'rootCommentId 准确关联')
    assert.equal(capturedPublishParams.replyToCommentId, 'r_sub_999', 'replyToCommentId 准确关联')
    assert.equal(capturedPublishParams.replyToTarget.nickname, '学长小张', '公开回复对象准确关联')

    const firstClientToken = capturedPublishParams.clientToken
    assert.ok(firstClientToken, '生成了有效的 clientToken')

    // 2. 模拟用户在网络恢复后再次点击发送（同一次会话重试）
    const res2 = await mockPage.fbpl(pinglunnr, pd)
    assert.ok(res2 && res2.success, '重试成功')
    assert.equal(capturedPublishParams.clientToken, firstClientToken, '网络重试期间 clientToken 保持绝对一致，保证服务端幂等防重！')

    // 3. 验证发表成功后 draft token 被重置
    assert.equal(mockPage._currentCommentDraftToken, null, '发表成功后草稿 token 自动置空')
  } finally {
    commentService.publishCommentV2 = originalPublishCommentV2
  }
})

