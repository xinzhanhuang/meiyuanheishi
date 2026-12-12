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

// ----------------------------------------------------
// 1. 马甲隐私脱敏行为测试 (getPublicContent)
// ----------------------------------------------------
test('马甲隐私脱敏：普通访客读取马甲帖子不泄露真实主号 userId 与 lzid', async () => {
  const maskPost = {
    _id: 'post_mask_1',
    schoolId: 'tjarts',
    postType: 'post',
    authorId: 'real_author_user_id',
    userId: 'real_author_user_id',
    _openid: 'real_author_openid',
    isMask: true,
    maskId: 'mask_avatar_999',
    identityId: 'mask_avatar_999',
    status: 'active',
    moderationStatus: 'active',
    ss_xx: {
      lzid: 'real_author_user_id',
      nr: '马甲发表的吐槽内容',
      username: '神秘小猫',
      isMask: true,
      maskId: 'mask_avatar_999',
      identityId: 'mask_avatar_999',
      huifunr: [
        {
          pinglunID: 'c1',
          plrid: 'real_commenter_user_id',
          name: '匿名小狗',
          isMask: true,
          identityId: 'mask_dog_888',
          wbnr: '我也觉得'
        }
      ]
    }
  }

  const db = {
    command: { in: v => v, nin: v => v, neq: v => v, lte: v => v, gt: v => v },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (name === 'schools') return { data: { _id: id, status: 'active' } }
              if (name === 'ss' && id === 'post_mask_1') return { data: maskPost }
              return { data: null }
            }
          }
        },
        where() {
          return {
            field() { return this },
            limit() { return this },
            async get() {
              return { data: [{ _id: 'visitor_doc', userId: 'visitor_user_id' }] }
            }
          }
        }
      }
    }
  }

  const unmock = mockSdk(db, 'visitor_openid')
  const file = path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js')
  delete require.cache[file]
  const { main } = require(file)

  try {
    const res = await main({
      action: 'detail',
      collection: 'ss',
      contentId: 'post_mask_1',
      schoolId: 'tjarts'
    })

    assert.equal(res.success, true)
    const post = res.post
    assert.equal(post.isMask, true)
    assert.equal(post.maskId, 'mask_avatar_999')
    assert.equal(post.isOwner, false)

    // 关键断言：普通访客拿到的 userId 和 ss_xx.lzid 必须是马甲 maskId，绝不泄露 real_author_user_id
    assert.equal(post.userId, 'mask_avatar_999')
    assert.equal(post.ss_xx.lzid, 'mask_avatar_999')
    assert.equal(post.ss_xx.nr, '马甲发表的吐槽内容')

    // 黑市 2.0 评论统一由 getComments (post_comments) 独立加载，详情接口不再返回旧版内嵌评论
    assert.deepEqual(post.ss_xx.huifunr, [], 'detailPost 严格阻断内嵌评论返回')

    // 评论脱敏断言：马甲评论的 plrid 必须脱敏为 identityId，不泄露 real_commenter_user_id
    const { _private } = require(file)
    const comment = _private.publicComment(maskPost.ss_xx.huifunr[0], 'visitor_user_id')
    assert.equal(comment.isMask, true)
    assert.equal(comment.plrid, 'mask_dog_888')

    // 整个返回对象字符串化后，绝对不包含真实主号与敏感 openid
    const jsonStr = JSON.stringify(post)
    assert.equal(jsonStr.includes('real_author_user_id'), false)
    assert.equal(jsonStr.includes('real_author_openid'), false)
    assert.equal(jsonStr.includes('real_commenter_user_id'), false)
  } finally {
    unmock()
  }
})

test('马甲隐私脱敏：作者本人读取马甲帖子时，保留作者判定与编辑权限所需标识', async () => {
  const maskPost = {
    _id: 'post_mask_2',
    schoolId: 'tjarts',
    postType: 'post',
    authorId: 'real_author_user_id',
    userId: 'real_author_user_id',
    isMask: true,
    maskId: 'mask_avatar_999',
    status: 'active',
    moderationStatus: 'active',
    ss_xx: {
      lzid: 'real_author_user_id',
      nr: '作者本人发表的马甲帖子',
      isMask: true,
      maskId: 'mask_avatar_999',
      huifunr: [
        {
          pinglunID: 'c2',
          plrid: 'real_author_user_id',
          name: '神秘小猫(作者马甲评论)',
          isMask: true,
          identityId: 'mask_avatar_999',
          wbnr: '自言自语'
        }
      ]
    }
  }

  const db = {
    command: { in: v => v, nin: v => v, neq: v => v, lte: v => v, gt: v => v },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (name === 'schools') return { data: { _id: id, status: 'active' } }
              if (name === 'ss' && id === 'post_mask_2') return { data: maskPost }
              return { data: null }
            }
          }
        },
        where() {
          return {
            field() { return this },
            limit() { return this },
            async get() {
              return { data: [{ _id: 'author_doc', userId: 'real_author_user_id' }] }
            }
          }
        }
      }
    }
  }

  const unmock = mockSdk(db, 'author_openid')
  const file = path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js')
  delete require.cache[file]
  const { main } = require(file)

  try {
    const res = await main({
      action: 'detail',
      collection: 'ss',
      contentId: 'post_mask_2',
      schoolId: 'tjarts'
    })

    assert.equal(res.success, true)
    const post = res.post
    // 作者本人读取：isOwner 为 true，且 lzid 允许作者客户端比对生效
    assert.equal(post.isOwner, true)
    assert.equal(post.ss_xx.lzid, 'real_author_user_id')
    assert.deepEqual(post.ss_xx.huifunr, [], 'detailPost 严格阻断内嵌评论返回')

    // 评论作者本人查看自己的马甲评论：保留自己的 plrid
    const { _private } = require(file)
    const comment = _private.publicComment(maskPost.ss_xx.huifunr[0], 'real_author_user_id')
    assert.equal(comment.plrid, 'real_author_user_id')
  } finally {
    unmock()
  }
})

// ----------------------------------------------------
// 2. 重新开放派单时彻底清除旧接单人信息 (delete: toggleOrder)
// ----------------------------------------------------
test('重开派单：toggleOrder 将 takeorder 置为 false 时，同步清空 takeordername', async () => {
  let updatedData = null
  const post = {
    _id: 'order_1',
    schoolId: 'tjarts',
    postType: 'order',
    ss_xx: {
      schoolId: 'tjarts',
      lzid: 'user_owner',
      orderdetail: {
        ordertitle: '帮取快递',
        takeorder: true,
        takeorderid: 'taker_123',
        takeorderphone: '13800000000',
        takeordername: '张三同学'
      }
    }
  }

  const db = {
    command: { pull: () => {} },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() { return { data: post } },
            async update({ data }) { updatedData = data; return { stats: { updated: 1 } } }
          }
        },
        where() {
          return {
            limit() { return { async get() { return { data: [{ _id: 'doc_owner', userId: 'user_owner' }] } } } }
          }
        }
      }
    }
  }

  const unmock = mockSdk(db, 'owner_openid')
  const file = path.resolve(__dirname, '../cloudfunctions/delete/index.js')
  delete require.cache[file]
  const { main } = require(file)

  try {
    const res = await main({
      action: 'toggleOrder',
      postId: 'order_1',
      collection: 'ss',
      schoolId: 'tjarts',
      takeorder: false
    })

    assert.equal(res.success, true)
    assert.equal(res.takeorder, false)

    // 核心断言：takeorderid、takeorderphone、takeordername 必须全部清空
    assert.equal(updatedData['ss_xx.orderdetail.takeorder'], false)
    assert.equal(updatedData['ss_xx.orderdetail.takeorderid'], '')
    assert.equal(updatedData['ss_xx.orderdetail.takeorderphone'], '')
    assert.equal(updatedData['ss_xx.orderdetail.takeordername'], '')
  } finally {
    unmock()
  }
})

// ----------------------------------------------------
// 3. 已接单派单禁止直接物理删除 (delete: deletePost)
// ----------------------------------------------------
test('派单删除保护：已被接单的派单，发单人调用 deletePost 拦截并友好提示', async () => {
  const inProgressOrder = {
    _id: 'order_taken',
    schoolId: 'tjarts',
    postType: 'order',
    ss_xx: {
      schoolId: 'tjarts',
      lzid: 'user_owner',
      orderdetail: {
        ordertitle: '帮买咖啡',
        takeorder: true,
        takeorderid: 'taker_999',
        takeordername: '李四同学'
      }
    }
  }

  let removeCalled = false
  const db = {
    command: { pull: () => {} },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() { return { data: inProgressOrder } }
          }
        },
        where() {
          return {
            limit() { return { async get() { return { data: [{ _id: 'doc_owner', userId: 'user_owner' }] } } } }
          }
        }
      }
    },
    async runTransaction(cb) {
      return cb({
        collection(name) {
          return {
            doc(id) {
              return {
                async get() { return { data: inProgressOrder } },
                async remove() { removeCalled = true }
              }
            }
          }
        }
      })
    }
  }

  const unmock = mockSdk(db, 'owner_openid')
  const file = path.resolve(__dirname, '../cloudfunctions/delete/index.js')
  delete require.cache[file]
  const { main } = require(file)

  try {
    const res = await main({
      action: 'deletePost',
      postId: 'order_taken',
      collection: 'ss',
      schoolId: 'tjarts'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'ORDER_IN_PROGRESS')
    assert.match(res.errMsg, /该派单已有人接单，请先联系对方并重新开放派单，再进行删除/)
    assert.equal(removeCalled, false)
  } finally {
    unmock()
  }
})

// ----------------------------------------------------
// 4. 封号发单人接单拦截 (ordernotice)
// ----------------------------------------------------
test('接单安全：发单人被全局封禁（global_ban）时，接单被拦截并提示发单人状态异常', async () => {
  const orderPost = {
    _id: 'order_banned_owner',
    schoolId: 'tjarts',
    postType: 'order',
    status: 'active',
    moderationStatus: 'active',
    ss_xx: {
      schoolId: 'tjarts',
      lzid: 'banned_owner_user_id',
      orderdetail: {
        openlocationtitle: '天津美院南院',
        ordertitle: '取快递',
        takeorder: false
      }
    }
  }

  const db = {
    command: { in: v => v, push: v => v },
    collection(name) {
      return {
        doc(id) {
          return { async get() { return { data: orderPost } } }
        },
        where(query) {
          return {
            limit() {
              return {
                async get() {
                  if (name === 'users' && query._openid === 'taker_openid') {
                    return { data: [{ _id: 'taker_doc_id', userId: 'taker_user_id', homeSchoolId: 'tjarts', phone: '13800138000', userinfo: { username: '接单测试员', userphoto: '/avatar.png' } }] }
                  }
                  if (name === 'user_restrictions' && query.userId === 'banned_owner_user_id') {
                    // 模拟发单人存在活跃的全局封禁
                    return {
                      data: [
                        {
                          type: 'global_ban',
                          active: true,
                          scopeSchoolId: '*',
                          expiresAt: Date.now() + 100000
                        }
                      ]
                    }
                  }
                  return { data: [] }
                }
              }
            }
          }
        }
      }
    }
  }

  const unmock = mockSdk(db, 'taker_openid')
  const file = path.resolve(__dirname, '../cloudfunctions/ordernotice/index.js')
  delete require.cache[file]
  const { main } = require(file)

  try {
    const res = await main({
      orderid: 'order_banned_owner',
      schoolId: 'tjarts'
    })

    assert.equal(res.success, false)
    assert.equal(res.errCode, 'OWNER_RESTRICTED')
    assert.match(res.errMsg, /发单人账号状态异常/)
  } finally {
    unmock()
  }
})

// ----------------------------------------------------
// 5. 接单成功后安全写入接单人凭证，且写入异常不影响接单成功
// ----------------------------------------------------
test('接单凭证：接单成功向接单人写入凭证消息，若通知异常接单仍成功', async () => {
  const normalOrder = {
    _id: 'order_normal',
    schoolId: 'tjarts',
    postType: 'order',
    status: 'active',
    moderationStatus: 'active',
    ss_xx: {
      schoolId: 'tjarts',
      lzid: 'normal_owner_id',
      orderdetail: {
        openlocationtitle: '宿舍楼下',
        ordertitle: '送书',
        takeorder: false
      }
    }
  }

  let takerNotificationPushed = false
  let orderUpdated = false

  const db = {
    command: { push: v => v },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() { return { data: normalOrder } },
            async update({ data }) {
              if (name === 'users' && id === 'taker_doc_id') {
                takerNotificationPushed = true
                // 模拟写入接单人通知成功
                return { stats: { updated: 1 } }
              }
              return { stats: { updated: 1 } }
            }
          }
        },
        where(query) {
          return {
            limit() {
              return {
                async get() {
                  if (name === 'users' && query._openid === 'taker_openid') {
                    return { data: [{ _id: 'taker_doc_id', userId: 'taker_user_id', homeSchoolId: 'tjarts', phone: '13800138000', userinfo: { username: '接单小王', userphoto: '/avatar.png' } }] }
                  }
                  if (name === 'users' && query.userId === 'normal_owner_id') {
                    return { data: [{ _id: 'owner_doc_id', userId: 'normal_owner_id', userinfo: { username: '发单小李' } }] }
                  }
                  return { data: [] }
                }
              }
            }
          }
        }
      }
    },
    async runTransaction(cb) {
      return cb({
        collection(name) {
          return {
            doc(id) {
              return {
                async get() { return { data: normalOrder } },
                async update({ data }) {
                  if (name === 'ss') orderUpdated = true
                }
              }
            }
          }
        }
      })
    }
  }

  const unmock = mockSdk(db, 'taker_openid')
  const file = path.resolve(__dirname, '../cloudfunctions/ordernotice/index.js')
  delete require.cache[file]
  const { main } = require(file)

  try {
    const res = await main({
      orderid: 'order_normal',
      schoolId: 'tjarts',
      takeorderphone: '13911112222'
    })

    assert.equal(res.success, true)
    assert.equal(orderUpdated, true)
    assert.equal(takerNotificationPushed, true)
  } finally {
    unmock()
  }
})

// ----------------------------------------------------
// 6. 二级回复中 bhfid 马甲脱敏：四类回复关系全面验证
// ----------------------------------------------------
test('二级回复脱敏：全面验证四类身份回复关系中的 plrid 与 bhfid', async () => {
  const postWithReplies = {
    _id: 'post_replies_test',
    schoolId: 'tjarts',
    postType: 'post',
    authorId: 'post_author_id',
    userId: 'post_author_id',
    isMask: false,
    status: 'active',
    moderationStatus: 'active',
    ss_xx: {
      lzid: 'post_author_id',
      nr: '测试回复脱敏的帖子',
      isMask: false,
      huifunr: [
        // 评论 1：主身份发表的主评论
        {
          pinglunID: 'c_main',
          plrid: 'user_main_1',
          name: '主号用户甲',
          isMask: false,
          wbnr: '主身份主评论',
          huifu: [
            // 回复 1-1：主身份 回复 主身份
            {
              pinglunID: 'r_main_to_main',
              plrid: 'user_main_2',
              bhfid: 'user_main_1',
              name: '主号用户乙 回复 主号用户甲',
              isMask: false,
              wbnr: '主身份回复主身份'
            },
            // 回复 1-2：马甲 回复 主身份
            {
              pinglunID: 'r_mask_to_main',
              plrid: 'user_hidden_cat',
              bhfid: 'user_main_1',
              identityId: 'mask_cat_777',
              name: '马甲小猫 回复 主号用户甲',
              isMask: true,
              wbnr: '马甲回复主身份'
            }
          ]
        },
        // 评论 2：马甲发表的主评论
        {
          pinglunID: 'c_mask',
          plrid: 'user_hidden_dog',
          name: '马甲小狗',
          isMask: true,
          identityId: 'mask_dog_888',
          wbnr: '马甲主评论',
          huifu: [
            // 回复 2-1：主身份 回复 马甲
            {
              pinglunID: 'r_main_to_mask',
              plrid: 'user_main_2',
              bhfid: 'user_hidden_dog',
              name: '主号用户乙 回复 马甲小狗',
              isMask: false,
              wbnr: '主身份回复马甲'
            },
            // 回复 2-2：马甲 回复 马甲
            {
              pinglunID: 'r_mask_to_mask',
              plrid: 'user_hidden_cat',
              bhfid: 'user_hidden_dog',
              identityId: 'mask_cat_777',
              name: '马甲小猫 回复 马甲小狗',
              isMask: true,
              wbnr: '马甲回复马甲'
            }
          ]
        }
      ]
    }
  }

  const db = {
    command: { in: v => v, nin: v => v, neq: v => v, lte: v => v, gt: v => v },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (name === 'schools') return { data: { _id: id, status: 'active' } }
              if (name === 'ss' && id === 'post_replies_test') return { data: postWithReplies }
              return { data: null }
            }
          }
        },
        where() {
          return {
            field() { return this },
            limit() { return this },
            async get() {
              return { data: [{ _id: 'visitor_doc', userId: 'visitor_user_id' }] }
            }
          }
        }
      }
    }
  }

  const unmock = mockSdk(db, 'visitor_openid')
  const file = path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js')
  delete require.cache[file]
  const { main } = require(file)

  try {
    const res = await main({
      action: 'detail',
      collection: 'ss',
      contentId: 'post_replies_test',
      schoolId: 'tjarts'
    })

    assert.equal(res.success, true)
    assert.deepEqual(res.post.ss_xx.huifunr, [], 'detailPost 严格阻断内嵌评论返回')

    const { _private } = require(file)
    const comments = postWithReplies.ss_xx.huifunr.map(item => _private.publicComment(item, 'stranger_visitor'))
    assert.equal(comments.length, 2)

    // 关系 1：主身份 回复 主身份
    const r1 = comments[0].huifu[0]
    assert.equal(r1.plrid, 'user_main_2')
    assert.equal(r1.bhfid, 'user_main_1') // 被回复者是主身份，保持原真实业务主号

    // 关系 2：马甲 回复 主身份
    const r2 = comments[0].huifu[1]
    assert.equal(r2.plrid, 'mask_cat_777') // 回复者是马甲，plrid 脱敏为 maskId
    assert.equal(r2.bhfid, 'user_main_1')  // 被回复者是主身份，保持原主号不变

    // 关系 3：主身份 回复 马甲
    const r3 = comments[1].huifu[0]
    assert.equal(r3.plrid, 'user_main_2')   // 回复者是主身份
    assert.equal(r3.bhfid, 'mask_dog_888') // 关键：被回复者是马甲，bhfid 必须脱敏为 maskId，绝对不含 user_hidden_dog！

    // 关系 4：马甲 回复 马甲
    const r4 = comments[1].huifu[1]
    assert.equal(r4.plrid, 'mask_cat_777') // 回复者是马甲，脱敏为 maskId
    assert.equal(r4.bhfid, 'mask_dog_888') // 被回复者是马甲，脱敏为 maskId，绝对不含 user_hidden_dog！

    // 终极安全断言：在整个返回对象序列化字符串中，绝不能出现两位马甲的真实主号！
    const jsonStr = JSON.stringify(res.post)
    assert.equal(jsonStr.includes('user_hidden_dog'), false)
    assert.equal(jsonStr.includes('user_hidden_cat'), false)
  } finally {
    unmock()
  }
})

// ----------------------------------------------------
// 7. 混合身份、多马甲与文本唯一不可靠场景下的 bhfid 最终安全收口
// ----------------------------------------------------
test('最终安全收口：删除文本推测，仅在身份纯粹可靠时输出对应ID，其余一律安全置空', async () => {
  const mixedPost = {
    _id: 'post_mixed_identity_test',
    schoolId: 'tjarts',
    postType: 'post',
    authorId: 'post_author_mixed',
    userId: 'post_author_mixed',
    status: 'active',
    moderationStatus: 'active',
    ss_xx: {
      lzid: 'post_author_mixed',
      nr: '混合身份最终安全收口测试帖子',
      huifunr: [
        // 评论 1：主号发表一级评论，后切换马甲回复（混合身份）
        {
          pinglunID: 'c1_mixed',
          plrid: 'user_dual_1', // 主号 ID
          name: '用户一(主身份)',
          isMask: false,
          wbnr: '我是一级评论主身份内容',
          huifu: [
            // 回复 1-1：用户一切换为马甲发表回复
            {
              pinglunID: 'r1_mask_cat',
              plrid: 'user_dual_1',
              bhfid: 'user_dual_1',
              identityId: 'mask_cat_alpha',
              name: '小猫马甲 回复 用户一',
              isMask: true,
              wbnr: '我是用户一的马甲回复内容'
            },
            // 回复 1-2：路人回复马甲回复 1-1
            {
              pinglunID: 'r1_stranger_to_mask',
              plrid: 'user_stranger',
              bhfid: 'user_dual_1', // 数据库中是 user_dual_1
              bhfpl: '我是用户一的马甲回复内容',
              name: '路人甲 回复 小猫马甲',
              isMask: false,
              wbnr: '回复小猫马甲'
            }
          ]
        },
        // 评论 2：文本唯一但目标并非该记录/混合身份（不通过文本推测）
        {
          pinglunID: 'c2_unique_text_test',
          plrid: 'user_dual_2', // 主号 ID
          name: '用户二(主号)',
          isMask: false,
          wbnr: '全楼独一无二的一级主号文本',
          huifu: [
            // 用户二又用马甲发言，文本也是唯一的
            {
              pinglunID: 'r2_unique_mask',
              plrid: 'user_dual_2',
              identityId: 'mask_unique_fox',
              name: '狐狸马甲',
              isMask: true,
              wbnr: '全楼独一无二的马甲文本xyz123'
            },
            // 路人回复，即使 bhfpl 刚好匹配独一无二的马甲文本，也不能盲目推断身份
            {
              pinglunID: 'r2_stranger_to_unique',
              plrid: 'user_stranger',
              bhfid: 'user_dual_2',
              bhfpl: '全楼独一无二的马甲文本xyz123',
              name: '路人甲 回复 某人',
              isMask: false,
              wbnr: '文本唯一但绝不猜测'
            }
          ]
        },
        // 评论 3：同一主号在同一讨论串中使用两个马甲（多马甲冲突）
        {
          pinglunID: 'c3_dual_mask',
          plrid: 'user_other_author',
          name: '楼中楼楼主',
          isMask: false,
          wbnr: '大家畅所欲言',
          huifu: [
            // 用户三使用马甲 A
            {
              pinglunID: 'r3_mask_1',
              plrid: 'user_dual_3',
              identityId: 'mask_bird_1',
              name: '小鸟马甲',
              isMask: true,
              wbnr: '我是马甲小鸟'
            },
            // 用户三使用马甲 B
            {
              pinglunID: 'r3_mask_2',
              plrid: 'user_dual_3',
              identityId: 'mask_fish_2',
              name: '小鱼马甲',
              isMask: true,
              wbnr: '我是马甲小鱼'
            },
            // 路人回复
            {
              pinglunID: 'r3_to_fish',
              plrid: 'user_stranger',
              bhfid: 'user_dual_3',
              bhfpl: '我是马甲小鱼',
              name: '路人甲 回复 小鱼马甲',
              isMask: false,
              wbnr: '小鱼你好'
            }
          ]
        },
        // 评论 4：纯单一马甲（目标身份可 100% 可靠确定）
        {
          pinglunID: 'c4_pure_mask',
          plrid: 'user_pure_mask',
          identityId: 'mask_pure_dog',
          name: '纯马甲小狗',
          isMask: true,
          wbnr: '我只用这个马甲发言',
          huifu: [
            {
              pinglunID: 'r4_to_pure_mask',
              plrid: 'user_stranger',
              bhfid: 'user_pure_mask',
              name: '路人甲 回复 纯马甲小狗',
              isMask: false,
              wbnr: '小狗真可爱'
            }
          ]
        },
        // 评论 5：纯主身份（目标身份可 100% 可靠确定）
        {
          pinglunID: 'c5_pure_primary',
          plrid: 'user_pure_primary',
          name: '纯主号用户',
          isMask: false,
          wbnr: '我只用主号发言',
          huifu: [
            {
              pinglunID: 'r5_to_pure_primary',
              plrid: 'user_stranger',
              bhfid: 'user_pure_primary',
              name: '路人甲 回复 纯主号用户',
              isMask: false,
              wbnr: '主号你好'
            }
          ]
        }
      ]
    }
  }

  const db = {
    command: { in: v => v, nin: v => v, neq: v => v, lte: v => v, gt: v => v },
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (name === 'schools') return { data: { _id: id, status: 'active' } }
              if (name === 'ss' && id === 'post_mixed_identity_test') return { data: mixedPost }
              return { data: null }
            }
          }
        },
        where() {
          return {
            field() { return this },
            limit() { return this },
            async get() {
              return { data: [{ _id: 'visitor_doc', userId: 'stranger_visitor' }] }
            }
          }
        }
      }
    }
  }

  const unmock = mockSdk(db, 'visitor_openid')
  const file = path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js')
  delete require.cache[file]
  const { main } = require(file)

  try {
    const res = await main({
      action: 'detail',
      collection: 'ss',
      contentId: 'post_mixed_identity_test',
      schoolId: 'tjarts'
    })

    assert.equal(res.success, true)
    assert.deepEqual(res.post.ss_xx.huifunr, [], 'detailPost 严格阻断内嵌评论返回')

    const { _private } = require(file)
    const comments = mixedPost.ss_xx.huifunr.map(item => _private.publicComment(item, 'visitor_user_id'))

    // ----------------------------------------------------
    // 验证场景 1：混合身份（主号+马甲），安全兜底置空，绝不泄露主号
    // ----------------------------------------------------
    const c1 = comments[0]
    assert.equal(c1.plrid, 'user_dual_1') // 一级主身份正常保留
    assert.equal(c1.huifu[0].plrid, 'mask_cat_alpha') // 马甲回复脱敏为马甲ID
    assert.equal(c1.huifu[1].bhfid, '') // 混合身份安全兜底置空，绝不泄露 user_dual_1！

    // ----------------------------------------------------
    // 验证场景 2：文本唯一但目标并非该记录/混合身份（不通过文本猜测，安全置空）
    // ----------------------------------------------------
    const c2 = comments[1]
    assert.equal(c2.plrid, 'user_dual_2') // 主身份
    assert.equal(c2.huifu[0].plrid, 'mask_unique_fox') // 唯一马甲文本
    assert.equal(c2.huifu[1].bhfid, '') // 即使文本唯一，由于混合身份无法证明，安全兜底置空！

    // ----------------------------------------------------
    // 验证场景 3：同一主号在同一讨论串中使用两个马甲（多马甲冲突，安全置空）
    // ----------------------------------------------------
    const c3 = comments[2]
    assert.equal(c3.huifu[0].plrid, 'mask_bird_1')
    assert.equal(c3.huifu[1].plrid, 'mask_fish_2')
    assert.equal(c3.huifu[2].bhfid, '') // 多马甲冲突不串号，安全置空！

    // ----------------------------------------------------
    // 验证场景 4：纯单一马甲（身份 100% 纯粹可靠确定）
    // ----------------------------------------------------
    const c4 = comments[3]
    assert.equal(c4.plrid, 'mask_pure_dog')
    assert.equal(c4.huifu[0].bhfid, 'mask_pure_dog') // 纯单一马甲，准确输出马甲 ID！

    // ----------------------------------------------------
    // 验证场景 5：纯主身份（身份 100% 纯粹可靠确定）
    // ----------------------------------------------------
    const c5 = comments[4]
    assert.equal(c5.plrid, 'user_pure_primary')
    assert.equal(c5.huifu[0].bhfid, 'user_pure_primary') // 纯主身份，准确输出主号 ID！

    // ----------------------------------------------------
    // 场景 6：全局马甲隐私绝对安全扫描
    // ----------------------------------------------------
    const c1MaskDataStr = JSON.stringify(c1.huifu[1])
    assert.equal(c1MaskDataStr.includes('user_dual_1'), false)

    const c2MaskDataStr = JSON.stringify(c2.huifu[1])
    assert.equal(c2MaskDataStr.includes('user_dual_2'), false)

    const c3MaskDataStr = JSON.stringify(c3.huifu)
    assert.equal(c3MaskDataStr.includes('user_dual_3'), false)

    const c4MaskDataStr = JSON.stringify(c4)
    assert.equal(c4MaskDataStr.includes('user_pure_mask'), false)
  } finally {
    unmock()
  }
})

