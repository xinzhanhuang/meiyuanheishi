const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

test('Comments V2 评论点赞全链路与异常防护测试', async (t) => {
  // -------------------------------------------------------------------------
  // 第一部分：云函数 dianzan/index.js 的 V2 点赞核心与容错测试
  // -------------------------------------------------------------------------
  await t.test('云函数端：V2 评论点赞、取消、幂等与严格 SDK 兼容', async (ct) => {
    const postCommentsTable = {
      c_root_1: {
        _id: 'c_root_1',
        postId: 'post_100',
        schoolId: 'tjarts',
        authorUserId: 'user_author_1',
        level: 1,
        content: '一级评论内容',
        status: 'normal',
        likeCount: 5
      },
      c_sub_1: {
        _id: 'c_sub_1',
        postId: 'post_100',
        rootCommentId: 'c_root_1',
        schoolId: 'tjarts',
        authorUserId: 'user_author_2',
        level: 2,
        content: '二级评论内容',
        status: 'normal',
        likeCount: 0
      },
      c_deleted: {
        _id: 'c_deleted',
        postId: 'post_100',
        schoolId: 'tjarts',
        authorUserId: 'user_author_3',
        level: 1,
        content: '已删除评论',
        status: 'deleted_by_user',
        likeCount: 0
      }
    }

    const ssTable = {
      post_100: {
        _id: 'post_100',
        schoolId: 'tjarts',
        ss_xx: {
          lzid: 'user_lz',
          schoolId: 'tjarts',
          dianzannb: 10,
          dianzanid: [],
          huifunr: [
            {
              pinglunID: 'legacy_c_1',
              wbnr: '老帖评论',
              pldianzannb: 3,
              dianzhanID: ['user_other'],
              plrid: 'user_author_9'
            }
          ]
        }
      }
    }

    const commentLikesTable = {}
    const usersTable = {
      doc_actor_1: {
        _id: 'doc_actor_1',
        _openid: 'openid_actor_1',
        userId: 'actor_user_1',
        userinfo: { username: '点赞人小张', userphoto: '/avatar.png' }
      }
    }

    // 模拟云数据库，并严格执行“doc.set({ data }) 中禁止含有 _id 属性”的微信真实 SDK 铁律
    const mockDb = {
      command: {
        push: (val) => ({ type: 'push', val }),
        pull: (val) => ({ type: 'pull', val }),
        inc: (delta) => ({ type: 'inc', val: delta })
      },
      collection: (colName) => ({
        where: (query) => ({
          limit: () => ({
            get: async () => {
              if (colName === 'users' && query._openid) {
                const found = Object.values(usersTable).filter(u => u._openid === query._openid)
                return { data: found }
              }
              if (colName === 'user_restrictions') {
                return { data: [] }
              }
              return { data: [] }
            }
          })
        }),
        doc: (id) => ({
          get: async () => {
            if (colName === 'ss') {
              if (!ssTable[id]) throw Object.assign(new Error('document not exists'), { errCode: -502001 })
              return { data: JSON.parse(JSON.stringify(ssTable[id])) }
            }
            if (colName === 'post_comments') {
              if (!postCommentsTable[id]) throw Object.assign(new Error('document not exists'), { errCode: -502001 })
              return { data: JSON.parse(JSON.stringify(postCommentsTable[id])) }
            }
            if (colName === 'comment_likes') {
              if (!commentLikesTable[id]) throw Object.assign(new Error('document not exists'), { errCode: -502001 })
              return { data: JSON.parse(JSON.stringify(commentLikesTable[id])) }
            }
            if (colName === 'users') {
              return { data: usersTable[id] }
            }
            throw Object.assign(new Error('document not exists'), { errCode: -502001 })
          },
          set: async ({ data }) => {
            // 真实微信云开发 CloudBase 规范：在 doc(id).set({ data }) 中，data 不得包含 _id
            if (data && data._id !== undefined) {
              throw Object.assign(new Error('[-501007 不能更新_id的值]'), { errCode: -501007 })
            }
            if (colName === 'comment_likes') {
              commentLikesTable[id] = Object.assign({ _id: id }, data)
              return { success: true }
            }
          },
          update: async ({ data }) => {
            if (colName === 'post_comments' && postCommentsTable[id]) {
              if (data && data.likeCount && data.likeCount.type === 'inc') {
                postCommentsTable[id].likeCount = Math.max(0, postCommentsTable[id].likeCount + data.likeCount.val)
              }
            }
            if (colName === 'ss' && ssTable[id]) {
              Object.keys(data).forEach(k => {
                const match = k.match(/^ss_xx\.huifunr\.(\d+)\.(\w+)$/)
                if (match) {
                  const idx = Number(match[1])
                  const prop = match[2]
                  const op = data[k]
                  if (op && op.type === 'inc') {
                    ssTable[id].ss_xx.huifunr[idx][prop] += op.val
                  } else if (op && op.type === 'push') {
                    if (!ssTable[id].ss_xx.huifunr[idx][prop].includes(op.val)) {
                      ssTable[id].ss_xx.huifunr[idx][prop].push(op.val)
                    }
                  } else if (op && op.type === 'pull') {
                    ssTable[id].ss_xx.huifunr[idx][prop] = ssTable[id].ss_xx.huifunr[idx][prop].filter(x => x !== op.val)
                  }
                }
              })
            }
            return { success: true }
          },
          remove: async () => {
            if (colName === 'comment_likes') {
              delete commentLikesTable[id]
              return { success: true }
            }
          }
        })
      }),
      runTransaction: async (fn) => {
        return fn(mockDb)
      }
    }

    const mockCloud = {
      init() {},
      DYNAMIC_CURRENT_ENV: 'test',
      database: () => mockDb,
      getWXContext: () => ({ OPENID: 'openid_actor_1' })
    }

    const originalLoad = Module._load
    Module._load = function (request, parent, isMain) {
      if (request === 'wx-server-sdk') return mockCloud
      if (request === './notification-signal') {
        return { bumpForDocumentId: async () => {}, bumpForOpenId: async () => {} }
      }
      return originalLoad.call(this, request, parent, isMain)
    }

    const dianzanPath = path.resolve(__dirname, '../cloudfunctions/dianzan/index.js')
    delete require.cache[dianzanPath]
    let dianzan
    try {
      dianzan = require(dianzanPath)
    } finally {
      Module._load = originalLoad
    }

    // 1. 一级评论首次点赞成功（验证 _id 剥离，不触发 -501007）
    await ct.test('一级评论首次点赞：_id 剥离成功写入 comment_likes 且 post_comments.likeCount +1', async () => {
      const res = await dianzan.main({
        type: 'sspinglun',
        postId: 'post_100',
        commentId: 'c_root_1',
        schoolId: 'tjarts',
        action: 'like'
      })
      assert.equal(res.success, true)
      assert.equal(res.liked, true)
      assert.equal(postCommentsTable.c_root_1.likeCount, 6)
      assert.ok(commentLikesTable['actor_user_1_c_root_1'])
      assert.equal(commentLikesTable['actor_user_1_c_root_1'].commentId, 'c_root_1')
    })

    // 2. 一级评论重复点赞幂等性
    await ct.test('重复点赞：保持 liked=true 且 idempotent=true，赞数不递增', async () => {
      const res = await dianzan.main({
        type: 'sspinglun',
        postId: 'post_100',
        commentId: 'c_root_1',
        schoolId: 'tjarts',
        action: 'like'
      })
      assert.equal(res.success, true)
      assert.equal(res.liked, true)
      assert.equal(postCommentsTable.c_root_1.likeCount, 6) // 不重复自增
    })

    // 3. 一级评论取消点赞
    await ct.test('一级评论取消点赞：清除 comment_likes 记录且 post_comments.likeCount -1', async () => {
      const res = await dianzan.main({
        type: 'sspinglun',
        postId: 'post_100',
        commentId: 'c_root_1',
        schoolId: 'tjarts',
        action: 'unlike'
      })
      assert.equal(res.success, true)
      assert.equal(res.liked, false)
      assert.equal(postCommentsTable.c_root_1.likeCount, 5)
      assert.equal(commentLikesTable['actor_user_1_c_root_1'], undefined)
    })

    // 4. 二级评论点赞与取消
    await ct.test('二级评论点赞与取消点赞完整闭环', async () => {
      // 点赞
      const likeRes = await dianzan.main({
        type: 'sspinglun',
        postId: 'post_100',
        commentId: 'c_sub_1',
        schoolId: 'tjarts',
        action: 'like'
      })
      assert.equal(likeRes.success, true)
      assert.equal(likeRes.liked, true)
      assert.equal(postCommentsTable.c_sub_1.likeCount, 1)

      // 取消点赞
      const unlikeRes = await dianzan.main({
        type: 'sspinglun',
        postId: 'post_100',
        commentId: 'c_sub_1',
        schoolId: 'tjarts',
        action: 'unlike'
      })
      assert.equal(unlikeRes.success, true)
      assert.equal(unlikeRes.liked, false)
      assert.equal(postCommentsTable.c_sub_1.likeCount, 0)
    })

    // 5. 已删除评论禁止点赞
    await ct.test('已删除评论点赞被拦截返回 COMMENT_UNAVAILABLE', async () => {
      const res = await dianzan.main({
        type: 'sspinglun',
        postId: 'post_100',
        commentId: 'c_deleted',
        schoolId: 'tjarts',
        action: 'like'
      })
      assert.equal(res.success, false)
      assert.equal(res.errCode, 'COMMENT_UNAVAILABLE')
    })

    // 6. 黑市 2.0 完全停用旧版内嵌评论，未迁移的评论严格返回 COMMENT_NOT_FOUND，不写入 ss.ss_xx.huifunr
    await ct.test('未迁移/不存在于 post_comments 的旧评论点赞被拦截返回 COMMENT_NOT_FOUND，不写入 ss 集合', async () => {
      const res = await dianzan.main({
        type: 'sspinglun',
        postId: 'post_100',
        commentId: 'legacy_c_1',
        schoolId: 'tjarts',
        action: 'like'
      })
      assert.equal(res.success, false)
      assert.equal(res.errCode, 'COMMENT_NOT_FOUND')
      assert.equal(ssTable.post_100.ss_xx.huifunr[0].pldianzannb, 3)
      assert.equal(ssTable.post_100.ss_xx.huifunr[0].dianzhanID.includes('actor_user_1'), false)
    })
  })

  // -------------------------------------------------------------------------
  // 第二部分：前端 plate2-interactions.js 界面更新、二级评论支持与异常回滚
  // -------------------------------------------------------------------------
  await t.test('前端页面端：一级/二级评论点赞、状态隔离与失败回滚', async (pt) => {
    const originalGetApp = global.getApp
    const originalWx = global.wx

    const mockApp = {
      userInfo: {
        userId: 'actor_user_1',
        _id: 'doc_actor_1',
        ban: false,
        userinfo: { username: '测试用户', userphoto: '/avatar.png', login: true }
      },
      getCurrentSchoolId: () => 'tjarts',
      globalData: { schoolId: 'tjarts' }
    }
    global.getApp = () => mockApp

    let toastText = ''
    global.wx = {
      showToast: (opts) => { toastText = opts && opts.title },
      getLaunchOptionsSync: () => ({ scene: 1001 }),
      getSystemInfoSync: () => ({ windowHeight: 800 }),
      cloud: {
        callFunction: async () => ({ result: { success: true } })
      }
    }

    const plate2Interactions = require('../miniprogram/utils/plate2-interactions')
    const commentService = require('../miniprogram/services/comment-service')

    function createMockPage() {
      const pageData = {
        id: 'post_100',
        schoolId: 'tjarts',
        commentStorageVersion: 2,
        ss_xx: {
          _id: 'post_100',
          schoolId: 'tjarts',
          ss_xx: {
            huifunr: [
              {
                commentId: 'c_root_1',
                pinglunID: 'c_root_1',
                wbnr: '根评论内容',
                pldianzannb: 10,
                pllove: false,
                dianzhanID: [],
                huifu: [
                  {
                    commentId: 'c_sub_1',
                    pinglunID: 'c_sub_1',
                    wbnr: '二级回复内容',
                    pldianzannb: 2,
                    pllove: false,
                    dianzhanID: []
                  }
                ]
              }
            ]
          }
        }
      }

      return {
        data: JSON.parse(JSON.stringify(pageData)),
        commentStorageVersion: 2,
        checkFullLogin() { return true },
        setData(updates, cb) {
          Object.assign(this.data, updates)
          // 解析路径更新并同步到深层嵌套数据结构
          Object.keys(updates).forEach(key => {
            const rootMatch = key.match(/^ss_xx\.ss_xx\.huifunr\[(\d+)\]\.(\w+)$/)
            if (rootMatch) {
              const rIdx = Number(rootMatch[1])
              const prop = rootMatch[2]
              if (this.data.ss_xx.ss_xx.huifunr[rIdx]) {
                this.data.ss_xx.ss_xx.huifunr[rIdx][prop] = updates[key]
              }
            }
            const subMatch = key.match(/^ss_xx\.ss_xx\.huifunr\[(\d+)\]\.huifu\[(\d+)\]\.(\w+)$/)
            if (subMatch) {
              const rIdx = Number(subMatch[1])
              const sIdx = Number(subMatch[2])
              const prop = subMatch[3]
              if (this.data.ss_xx.ss_xx.huifunr[rIdx] && this.data.ss_xx.ss_xx.huifunr[rIdx].huifu[sIdx]) {
                this.data.ss_xx.ss_xx.huifunr[rIdx].huifu[sIdx][prop] = updates[key]
              }
            }
          })
          if (cb) cb()
        },
        ...plate2Interactions
      }
    }

    // 1. 一级评论成功点赞
    await pt.test('一级评论点赞：乐观 +1 并对齐服务器提交', async () => {
      commentService.clearCommentState()
      const page = createMockPage()
      const origToggleLikeV2 = commentService.toggleLikeV2
      let calledPayload = null
      commentService.toggleLikeV2 = async (params) => {
        calledPayload = params
        return { success: true, liked: true }
      }

      try {
        await page.pldianzan({
          currentTarget: {
            dataset: { id: 'post_100', plid: 'c_root_1', index0: 0 }
          }
        })
        assert.equal(calledPayload.postId, 'post_100')
        assert.equal(calledPayload.commentId, 'c_root_1')
        assert.equal(calledPayload.action, 'like')
        assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, true)
        assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pldianzannb, 11)
      } finally {
        commentService.toggleLikeV2 = origToggleLikeV2
      }
    })

    // 2. 二级评论成功点赞（关键验证：二级评论点赞绝不污染一级评论数据）
    await pt.test('二级评论点赞：精准更新二级评论 pllove 与赞数，根评论赞数保持不变', async () => {
      commentService.clearCommentState()
      const page = createMockPage()
      const origToggleLikeV2 = commentService.toggleLikeV2
      let calledPayload = null
      commentService.toggleLikeV2 = async (params) => {
        calledPayload = params
        return { success: true, liked: true }
      }

      try {
        await page.pldianzan({
          currentTarget: {
            dataset: { id: 'post_100', plid: 'c_sub_1' }
          }
        })
        assert.equal(calledPayload.postId, 'post_100')
        assert.equal(calledPayload.commentId, 'c_sub_1')
        assert.equal(calledPayload.action, 'like')
        // 二级评论更新
        assert.equal(page.data.ss_xx.ss_xx.huifunr[0].huifu[0].pllove, true)
        assert.equal(page.data.ss_xx.ss_xx.huifunr[0].huifu[0].pldianzannb, 3)
        // 一级评论赞数必须不受影响！
        assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, false)
        assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pldianzannb, 10)
      } finally {
        commentService.toggleLikeV2 = origToggleLikeV2
      }
    })

    // 3. 网络异常失败回滚测试（一级评论）
    await pt.test('网络失败回滚：一级评论点赞失败后恢复原赞数并 Toast 提示', async () => {
      commentService.clearCommentState()
      const page = createMockPage()
      const origToggleLikeV2 = commentService.toggleLikeV2
      commentService.toggleLikeV2 = async () => {
        const error = new Error('网络连接超时')
        error.code = 'NETWORK_ERROR'
        throw error
      }

      try {
        toastText = ''
        await page.pldianzan({
          currentTarget: {
            dataset: { id: 'post_100', plid: 'c_root_1', index0: 0 }
          }
        })
        // 回滚验证
        assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pllove, false)
        assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pldianzannb, 10)
        assert.ok(toastText.includes('网络连接超时') || toastText.includes('点赞失败'))
      } finally {
        commentService.toggleLikeV2 = origToggleLikeV2
      }
    })

    // 4. 网络异常失败回滚测试（二级评论）
    await pt.test('网络失败回滚：二级评论点赞失败后精准回滚二级评论', async () => {
      commentService.clearCommentState()
      const page = createMockPage()
      const origToggleLikeV2 = commentService.toggleLikeV2
      commentService.toggleLikeV2 = async () => {
        const error = new Error('云函数调用失败')
        error.code = 'CLOUD_FUNCTION_FAILED'
        throw error
      }

      try {
        toastText = ''
        await page.pldianzan({
          currentTarget: {
            dataset: { id: 'post_100', plid: 'c_sub_1' }
          }
        })
        // 回滚验证
        assert.equal(page.data.ss_xx.ss_xx.huifunr[0].huifu[0].pllove, false)
        assert.equal(page.data.ss_xx.ss_xx.huifunr[0].huifu[0].pldianzannb, 2)
        assert.equal(page.data.ss_xx.ss_xx.huifunr[0].pldianzannb, 10)
        assert.ok(toastText.includes('失败'))
      } finally {
        commentService.toggleLikeV2 = origToggleLikeV2
      }
    })

    // 清理全局
    global.getApp = originalGetApp
    global.wx = originalWx
  })
})
