const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

function mockSdk(db, openid = 'test-openid') {
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init() {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => db,
        getWXContext: () => ({ OPENID: openid }),
        deleteFile: async () => ({ fileList: [] })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  return () => { Module._load = originalLoad }
}

function loadDelete() {
  const file = path.resolve(__dirname, '../cloudfunctions/delete/index.js')
  delete require.cache[file]
  return require(file).main
}

// ----------------------------------------------------
// 1. delete 云函数身份收敛：缺少 actor.userId 直接拦截
// ----------------------------------------------------
test('delete 云函数身份收敛：当用户缺少 actor.userId 时，返回 USER_ID_MISSING 拦截操作', async () => {
  const db = {
    command: { pull: () => {} },
    collection(name) {
      if (name === 'users') {
        return {
          where() {
            return {
              limit() {
                // 用户只有 _openid 和 _id，缺少 2.0 永久业务主键 userId
                return { async get() { return { data: [{ _id: 'doc_legacy_no_userid', _openid: 'legacy_openid' }] } } }
              }
            }
          }
        }
      }
      if (name === 'system') {
        return {
          doc() { return { async get() { return { data: { system: { glids: [] } } } } } }
        }
      }
      return {}
    }
  }

  const unmock = mockSdk(db, 'legacy_openid')
  const main = loadDelete()
  try {
    const res = await main({
      action: 'deletePost',
      postId: 'post_1',
      collection: 'ss',
      schoolId: 'tjarts'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'USER_ID_MISSING')
  } finally {
    unmock()
  }
})

// ----------------------------------------------------
// 2. delete 云函数封禁校验：仅通过 actor.userId 查询 user_restrictions
// ----------------------------------------------------
test('delete 云函数封禁校验：actor.userId 匹配有效 global_ban 时，拦截并返回 ACCOUNT_RESTRICTED', async () => {
  const db = {
    command: { pull: () => {} },
    collection(name) {
      if (name === 'users') {
        return {
          where() {
            return {
              limit() {
                return { async get() { return { data: [{ _id: 'doc_user_banned', userId: 'usr_banned_123', _openid: 'banned_openid' }] } } }
              }
            }
          }
        }
      }
      if (name === 'system') {
        return {
          doc() { return { async get() { return { data: { system: { glids: [] } } } } } }
        }
      }
      if (name === 'user_restrictions') {
        return {
          where(query) {
            // 验证查询条件使用了稳定的 userId
            assert.equal(query.userId, 'usr_banned_123')
            return {
              limit() {
                return {
                  async get() {
                    return {
                      data: [
                        {
                          userId: 'usr_banned_123',
                          active: true,
                          type: 'global_ban',
                          scopeSchoolId: '*',
                          expiresAt: Date.now() + 1000000
                        }
                      ]
                    }
                  }
                }
              }
            }
          }
        }
      }
      return {}
    }
  }

  const unmock = mockSdk(db, 'banned_openid')
  const main = loadDelete()
  try {
    const res = await main({
      action: 'deletePost',
      postId: 'post_1',
      collection: 'ss',
      schoolId: 'tjarts'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'ACCOUNT_RESTRICTED')
  } finally {
    unmock()
  }
})

// ----------------------------------------------------
// 3. delete 云函数摆脱 actor._id 回退：限制表中若仅有 doc._id，不会错伤合规 userId
// ----------------------------------------------------
test('delete 云函数摆脱 actor._id 回退：限制表中若仅命中旧 _id，查询 userId 无限制则正常放行', async () => {
  const postDoc = {
    _id: 'post_valid_1',
    schoolId: 'tjarts',
    ss_xx: {
      schoolId: 'tjarts',
      lzid: 'usr_good_456',
      nr: '普通帖子内容'
    }
  }

  let removedPost = false
  let pulledAuthorArticle = false

  const db = {
    command: {
      pull: () => ({ pulled: true }),
      eq: v => v
    },
    collection(name) {
      if (name === 'users') {
        return {
          where(query) {
            return {
              limit() {
                if (query._openid) {
                  return { async get() { return { data: [{ _id: 'doc_mismatched_id', userId: 'usr_good_456', _openid: 'good_openid' }] } } }
                }
                if (query.userId) {
                  return { async get() { return { data: [{ _id: 'doc_mismatched_id', userId: 'usr_good_456' }] } } }
                }
                return { async get() { return { data: [] } } }
              }
            }
          }
        }
      }
      if (name === 'system') {
        return {
          doc() { return { async get() { return { data: { system: { glids: [] } } } } } }
        }
      }
      if (name === 'user_restrictions') {
        return {
          where(query) {
            // 查询的是 userId，不会查 _id
            assert.equal(query.userId, 'usr_good_456')
            return {
              limit() {
                return { async get() { return { data: [] } } }
              }
            }
          }
        }
      }
      if (name === 'ss') {
        return {
          doc(id) {
            return { async get() { return { data: postDoc } } }
          }
        }
      }
      return {}
    },
    async runTransaction(cb) {
      return cb({
        collection(colName) {
          return {
            doc(id) {
              return {
                async get() { return { data: postDoc } },
                async remove() { removedPost = true },
                async update({ data }) {
                  if (data.updatedAt) pulledAuthorArticle = true
                }
              }
            }
          }
        }
      })
    }
  }

  const unmock = mockSdk(db, 'good_openid')
  const main = loadDelete()
  try {
    const res = await main({
      action: 'deletePost',
      postId: 'post_valid_1',
      collection: 'ss',
      schoolId: 'tjarts'
    })

    assert.equal(res.success, true)
    assert.equal(removedPost, true)
    assert.equal(pulledAuthorArticle, true)
  } finally {
    unmock()
  }
})
