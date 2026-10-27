const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

test('Comments V2 点赞回归测试: 兼容真实 wx-server-sdk 错误格式', async (t) => {
  const dianzanPath = path.resolve(__dirname, '../cloudfunctions/dianzan/index.js')

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init() {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => ({
          command: { inc: (n) => ({ $type: 'inc', value: n }) },
          runTransaction: async (fn) => fn({}),
          collection: () => ({ doc: () => ({ get: async () => ({ data: null }) }) })
        }),
        getWXContext: () => ({ OPENID: 'openid_user_1', APPID: 'test-appid' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  delete require.cache[dianzanPath]
  const dianzanModule = require(dianzanPath)
  Module._load = originalLoad
  const isDocNotFoundError = dianzanModule._private.isDocNotFoundError

  await t.test('0. isDocNotFoundError 针对各类型异常的判定边界', () => {
    // 兼容真实 SDK 格式
    const realSdkErr = new Error('document.get:fail document with _id user_1_comm_1 does not exist')
    realSdkErr.errMsg = 'document.get:fail document with _id user_1_comm_1 does not exist'
    realSdkErr.errCode = -1
    assert.equal(isDocNotFoundError(realSdkErr), true, '必须能识别真实 wx-server-sdk 抛出的 does not exist')

    assert.equal(isDocNotFoundError({ errMsg: 'document not exists' }), true, '兼容 document not exists')
    assert.equal(isDocNotFoundError({ errMsg: 'document not found' }), true, '兼容 document not found')
    assert.equal(isDocNotFoundError({ errCode: -502001 }), true, '兼容 -502001 数字错误码')
    assert.equal(isDocNotFoundError({ code: '-502001' }), true, '兼容 -502001 字符串错误码')

    // 严禁误判集合不存在
    assert.equal(isDocNotFoundError({ errMsg: 'collection not exists' }), false, '严禁误判 collection not exists')
    assert.equal(isDocNotFoundError({ errMsg: 'collection not found' }), false, '严禁误判 collection not found')
    assert.equal(isDocNotFoundError({ errMsg: 'collection.get:fail collection not exists', errCode: -502005 }), false, '严禁误判 -502005')

    // 严禁误判权限异常
    assert.equal(isDocNotFoundError({ errMsg: 'permission denied' }), false, '严禁误判 permission denied')
    assert.equal(isDocNotFoundError({ errMsg: 'not authorized', errCode: -502003 }), false, '严禁误判 -502003')

    // 严禁泛化误判其他 not found
    assert.equal(isDocNotFoundError({ errMsg: 'user not found' }), false, '严禁将 user not found 误判为文档不存在')
    assert.equal(isDocNotFoundError({ errMsg: 'route not found' }), false, '严禁将 route not found 误判为文档不存在')
    assert.equal(isDocNotFoundError({ errMsg: 'transaction conflict' }), false, '严禁将事务冲突误判为文档不存在')
  })

  function createMockEnv(customDbHandlers = {}) {
    const mockDbData = {
      ss: [{ _id: 'post_1', schoolId: 'tjarts', status: 'active', moderationStatus: 'active' }],
      schools: [{ _id: 'tjarts', status: 'normal' }],
      users: [
        { _id: 'user_doc_1', userId: 'user_1', _openid: 'openid_user_1', currentSchoolId: 'tjarts', homeSchoolId: 'tjarts', dzmessage: [] },
        { _id: 'user_doc_2', userId: 'user_2', _openid: 'openid_user_2', currentSchoolId: 'tjarts', homeSchoolId: 'tjarts', dzmessage: [] }
      ],
      post_comments: [
        { _id: 'comm_1', postId: 'post_1', authorUserId: 'user_2', status: 'normal', level: 1, schoolId: 'tjarts', likeCount: 0 }
      ],
      comment_likes: []
    }

    const mockDb = {
      command: {
        inc: (n) => ({ $type: 'inc', value: n })
      },
      runTransaction: async (txHandler) => {
        const tx = {
          collection: (colName) => {
            if (customDbHandlers.txCollection) {
              const customCol = customDbHandlers.txCollection(colName, mockDbData)
              if (customCol) return customCol
            }
            return {
              doc: (docId) => {
                if (customDbHandlers.txDoc) {
                  const customDoc = customDbHandlers.txDoc(colName, docId, mockDbData)
                  if (customDoc) return customDoc
                }
                return {
                  get: async () => {
                    if (colName === 'comment_likes') {
                      const found = mockDbData.comment_likes.find(d => d._id === docId)
                      if (!found) {
                        const notFoundErr = new Error(`document.get:fail document with _id ${docId} does not exist`)
                        notFoundErr.errCode = -1
                        notFoundErr.errMsg = `document.get:fail document with _id ${docId} does not exist`
                        throw notFoundErr
                      }
                      return { data: JSON.parse(JSON.stringify(found)) }
                    }
                    if (colName === 'post_comments') {
                      const found = mockDbData.post_comments.find(d => d._id === docId)
                      if (!found) {
                        const notFoundErr = new Error(`document.get:fail document with _id ${docId} does not exist`)
                        notFoundErr.errCode = -1
                        notFoundErr.errMsg = `document.get:fail document with _id ${docId} does not exist`
                        throw notFoundErr
                      }
                      return { data: JSON.parse(JSON.stringify(found)) }
                    }
                    const found = (mockDbData[colName] || []).find(d => d._id === docId)
                    return { data: found ? JSON.parse(JSON.stringify(found)) : null }
                  },
                  set: async ({ data }) => {
                    const idx = mockDbData.comment_likes.findIndex(d => d._id === docId)
                    const record = Object.assign({ _id: docId }, data)
                    if (idx >= 0) mockDbData.comment_likes[idx] = record
                    else mockDbData.comment_likes.push(record)
                    return { stats: { created: 1 } }
                  },
                  update: async ({ data }) => {
                    if (colName === 'post_comments') {
                      const comment = mockDbData.post_comments.find(d => d._id === docId)
                      if (comment && data.likeCount && data.likeCount.$type === 'inc') {
                        comment.likeCount += data.likeCount.value
                      }
                    }
                    return { stats: { updated: 1 } }
                  },
                  remove: async () => {
                    const idx = mockDbData.comment_likes.findIndex(d => d._id === docId)
                    if (idx >= 0) mockDbData.comment_likes.splice(idx, 1)
                    return { stats: { removed: 1 } }
                  }
                }
              }
            }
          }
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
              const list = mockDbData.users.filter(u => (!query._openid || u._openid === query._openid) && (!query.userId || u.userId === query.userId))
              return { data: list }
            }
            return { data: [] }
          },
          limit: () => ({
            get: async () => {
              if (colName === 'users') {
                const list = mockDbData.users.filter(u => (!query._openid || u._openid === query._openid) && (!query.userId || u.userId === query.userId))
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

    delete require.cache[dianzanPath]
    const api = require(dianzanPath)
    Module._load = originalLoad

    return { api, mockDbData }
  }

  await t.test('1. 首次点赞，点赞记录不存在时能平稳点赞成功', async () => {
    const { api, mockDbData } = createMockEnv()
    const res = await api.main({
      type: 'sspinglun',
      id: 'post_1',
      commentId: 'comm_1',
      schoolId: 'tjarts',
      action: 'like'
    }, { OPENID: 'openid_user_1' })

    assert.equal(res.success, true, '首次点赞必须成功')
    assert.equal(res.liked, true, '应标记为已点赞')
    assert.equal(mockDbData.comment_likes.length, 1, '应写入一条点赞记录')
    assert.equal(mockDbData.comment_likes[0]._id, 'user_1_comm_1')
    assert.equal(mockDbData.post_comments[0].likeCount, 1, 'likeCount 递增为 1')
  })

  await t.test('2. 已点赞后取消点赞', async () => {
    const { api, mockDbData } = createMockEnv()
    // 预置已点赞数据
    mockDbData.comment_likes.push({
      _id: 'user_1_comm_1',
      userId: 'user_1',
      commentId: 'comm_1',
      postId: 'post_1',
      schoolId: 'tjarts'
    })
    mockDbData.post_comments[0].likeCount = 1

    const res = await api.main({
      type: 'sspinglun',
      id: 'post_1',
      commentId: 'comm_1',
      schoolId: 'tjarts',
      action: 'unlike'
    }, { OPENID: 'openid_user_1' })

    assert.equal(res.success, true, '取消点赞必须成功')
    assert.equal(res.liked, false, '应标记为未点赞')
    assert.equal(mockDbData.comment_likes.length, 0, '点赞记录应被移除')
    assert.equal(mockDbData.post_comments[0].likeCount, 0, 'likeCount 递减为 0')
  })

  await t.test('3. 评论不存在，返回 COMMENT_NOT_FOUND', async () => {
    const { api } = createMockEnv()
    const res = await api.main({
      type: 'sspinglun',
      id: 'post_1',
      commentId: 'comm_not_exist',
      schoolId: 'tjarts',
      action: 'like'
    }, { OPENID: 'openid_user_1' })

    assert.equal(res.success, false, '评论不存在必须失败')
    assert.equal(res.errCode, 'COMMENT_NOT_FOUND', '返回标准错误码 COMMENT_NOT_FOUND')
  })

  await t.test('4. 集合不存在，返回 COLLECTION_NOT_FOUND', async () => {
    const { api } = createMockEnv({
      txCollection: (colName) => {
        if (colName === 'comment_likes') {
          return {
            doc: () => ({
              get: async () => {
                const colErr = new Error('collection.get:fail collection not exists')
                colErr.errCode = -502005
                colErr.errMsg = 'collection.get:fail collection not exists'
                throw colErr
              }
            })
          }
        }
      }
    })

    const res = await api.main({
      type: 'sspinglun',
      id: 'post_1',
      commentId: 'comm_1',
      schoolId: 'tjarts',
      action: 'like'
    }, { OPENID: 'openid_user_1' })

    assert.equal(res.success, false, '集合不存在必须失败')
    assert.equal(res.errCode, 'COLLECTION_NOT_FOUND', '必须准确返回 COLLECTION_NOT_FOUND')
  })

  await t.test('5. 数据库权限错误，返回 LIKE_FAILED 并不被误判为文档不存在', async () => {
    const { api } = createMockEnv({
      txDoc: (colName, docId) => {
        if (colName === 'comment_likes') {
          return {
            get: async () => {
              const permErr = new Error('permission denied')
              permErr.errCode = -502003
              permErr.errMsg = 'permission denied'
              throw permErr
            }
          }
        }
      }
    })

    const res = await api.main({
      type: 'sspinglun',
      id: 'post_1',
      commentId: 'comm_1',
      schoolId: 'tjarts',
      action: 'like'
    }, { OPENID: 'openid_user_1' })

    assert.equal(res.success, false, '权限错误必须失败')
    assert.equal(res.errCode, 'LIKE_FAILED', '权限错误必须进入 LIKE_FAILED')
  })

  await t.test('6. 其他事务异常（如写冲突），返回 LIKE_FAILED', async () => {
    const { api } = createMockEnv({
      txDoc: (colName, docId) => {
        if (colName === 'comment_likes') {
          return {
            get: async () => {
              const err = new Error('document with _id xxx does not exist')
              err.errCode = -1
              throw err
            },
            set: async () => {
              const conflictErr = new Error('transaction write conflict')
              conflictErr.errCode = -501000
              throw conflictErr
            }
          }
        }
      }
    })

    const res = await api.main({
      type: 'sspinglun',
      id: 'post_1',
      commentId: 'comm_1',
      schoolId: 'tjarts',
      action: 'like'
    }, { OPENID: 'openid_user_1' })

    assert.equal(res.success, false, '写冲突必须失败')
    assert.equal(res.errCode, 'LIKE_FAILED', '事务异常返回 LIKE_FAILED')
  })
})
