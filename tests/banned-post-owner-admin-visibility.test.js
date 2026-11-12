const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const getPublicContentSource = fs.readFileSync(path.join(__dirname, '../cloudfunctions/getPublicContent/index.js'), 'utf8')
const sharedAuth = require('../cloudfunctions/getPublicContent/lib/auth')
const sharedPostSocial = require('../cloudfunctions/getPublicContent/lib/post-social')
const auditDetailJsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/audit-detail/audit-detail.js'), 'utf8')

function createCloudSandbox(dbData, openid) {
  const db = {
    command: {
      nin: arr => ({ $nin: arr }),
      neq: val => ({ $ne: val }),
      in: arr => ({ $in: arr }),
      gt: val => ({ $gt: val }),
      lte: val => ({ $lte: val }),
      eq: val => ({ $eq: val })
    },
    collection: name => {
      const rows = dbData[name] || []
      return {
        doc: id => ({
          get: async () => {
            const found = rows.find(r => r._id === id || r.id === id)
            if (!found) throw new Error('DOC_NOT_FOUND')
            return { data: found }
          }
        }),
        where: query => ({
          limit: () => ({
            get: async () => {
              const matched = rows.filter(r => {
                for (const k of Object.keys(query)) {
                  if (query[k] && typeof query[k] === 'object' && query[k].$in) {
                    if (!query[k].$in.includes(r[k])) return false
                  } else if (r[k] !== query[k]) {
                    return false
                  }
                }
                return true
              })
              return { data: matched }
            }
          }),
          field: () => ({
            limit: () => ({
              get: async () => {
                const matched = rows.filter(r => r._openid === query._openid)
                return { data: matched }
              }
            })
          })
        })
      }
    }
  }

  const cloud = {
    init() {},
    DYNAMIC_CURRENT_ENV: 'test',
    database: () => db,
    getWXContext: () => ({ OPENID: openid })
  }

  const mod = { exports: {} }
  vm.runInNewContext(getPublicContentSource, {
    require: name => {
      if (name === 'wx-server-sdk') return cloud
      // 云函数共享模块（scripts/cloud-shared/auth.js 同步产物）
      if (name === './lib/auth') return sharedAuth
      if (name === './lib/post-social') return sharedPostSocial
      return {}
    },
    exports: mod.exports,
    module: mod,
    console: { log() {}, warn() {}, error() {} }
  })

  return { mainHandler: mod.exports.main }
}

test('1. Banned post visibility: strangers are rejected with CONTENT_NOT_FOUND', async () => {
  const bannedPost = {
    _id: 'banned-post-1',
    schoolId: 'S1',
    status: 'hidden',
    moderationStatus: 'hidden',
    moderationReason: '发布不当广告被管理员隐藏',
    userId: 'author-user-id',
    _openid: 'author-openid',
    ss_xx: {
      nr: '这是被封禁的帖子内容',
      tp: ['img1.png'],
      lzid: 'author-user-id',
      _openid: 'author-openid',
      jubao: [[], 0]
    }
  }

  const dbData = {
    schools: [{ id: 'S1', status: 'active' }],
    users: [
      { _id: 'u-stranger', userId: 'stranger-user-id', _openid: 'stranger-openid' }
    ],
    admin_roles: [],
    ss: [bannedPost]
  }

  const { mainHandler } = createCloudSandbox(dbData, 'stranger-openid')
  const res = await mainHandler({
    action: 'detail',
    collection: 'ss',
    contentId: 'banned-post-1',
    schoolId: 'S1'
  }, { OPENID: 'stranger-openid' })

  // 普通访客访问被封禁的帖子，严格拦截 CONTENT_NOT_FOUND，对外不可见
  assert.equal(res.success, false)
  assert.equal(res.errCode, 'CONTENT_NOT_FOUND')
})

test('2. Banned post visibility: author can view their own banned post with isModeratedHidden flag', async () => {
  const bannedPost = {
    _id: 'banned-post-1',
    schoolId: 'S1',
    status: 'hidden',
    moderationStatus: 'hidden',
    moderationReason: '发布不当广告被管理员隐藏',
    userId: 'author-user-id',
    _openid: 'author-openid',
    ss_xx: {
      nr: '这是被封禁的帖子内容',
      tp: ['img1.png'],
      lzid: 'author-user-id',
      _openid: 'author-openid',
      jubao: [[], 0]
    }
  }

  const dbData = {
    schools: [{ id: 'S1', status: 'active' }],
    users: [
      { _id: 'u-author', userId: 'author-user-id', _openid: 'author-openid' }
    ],
    admin_roles: [],
    ss: [bannedPost]
  }

  const { mainHandler } = createCloudSandbox(dbData, 'author-openid')
  const res = await mainHandler({
    action: 'detail',
    collection: 'ss',
    contentId: 'banned-post-1',
    schoolId: 'S1'
  }, { OPENID: 'author-openid' })

  // 作者本人访问被封禁的帖子，允许放行，且附带 isModeratedHidden 标记
  assert.equal(res.success, true)
  assert.ok(res.post)
  assert.equal(res.post._id, 'banned-post-1')
  assert.equal(res.post.ss_xx.nr, '这是被封禁的帖子内容')
  assert.equal(res.post.isModeratedHidden, true)
  assert.equal(res.post.moderationReason, '发布不当广告被管理员隐藏')
})

test('3. Banned post visibility: school admin can view banned post for moderation review', async () => {
  const bannedPost = {
    _id: 'banned-post-1',
    schoolId: 'S1',
    status: 'hidden',
    moderationStatus: 'hidden',
    moderationReason: '发布不当广告被管理员隐藏',
    userId: 'author-user-id',
    _openid: 'author-openid',
    ss_xx: {
      nr: '这是被封禁的帖子内容',
      tp: ['img1.png'],
      lzid: 'author-user-id',
      _openid: 'author-openid',
      jubao: [[], 0]
    }
  }

  const dbData = {
    schools: [{ id: 'S1', status: 'active' }],
    users: [
      { _id: 'u-admin', userId: 'admin-user-id', _openid: 'admin-openid' }
    ],
    admin_roles: [
      { userId: 'admin-user-id', role: 'big_host', schoolId: 'S1', active: true }
    ],
    ss: [bannedPost]
  }

  const { mainHandler } = createCloudSandbox(dbData, 'admin-openid')
  const res = await mainHandler({
    action: 'detail',
    collection: 'ss',
    contentId: 'banned-post-1',
    schoolId: 'S1'
  }, { OPENID: 'admin-openid' })

  // 管理员访问被封禁的帖子，允许放行查阅
  assert.equal(res.success, true)
  assert.ok(res.post)
  assert.equal(res.post._id, 'banned-post-1')
  assert.equal(res.post.isModeratedHidden, true)
})

test('3b. 过期/撤销/未生效的主持人授权不再能查看隐藏帖（P1 鉴权口径回归）', async () => {
  const bannedPost = {
    _id: 'banned-post-1',
    schoolId: 'S1',
    status: 'hidden',
    moderationStatus: 'hidden',
    moderationReason: '发布不当广告被管理员隐藏',
    userId: 'author-user-id',
    _openid: 'author-openid',
    ss_xx: {
      nr: '这是被封禁的帖子内容',
      tp: ['img1.png'],
      lzid: 'author-user-id',
      _openid: 'author-openid',
      jubao: [[], 0]
    }
  }

  const base = {
    schools: [{ id: 'S1', status: 'active' }],
    users: [{ _id: 'u-admin', userId: 'admin-user-id', _openid: 'admin-openid' }],
    ss: [bannedPost]
  }
  const query = { action: 'detail', collection: 'ss', contentId: 'banned-post-1', schoolId: 'S1' }
  const now = Date.now()

  async function detailWith(grant) {
    const { mainHandler } = createCloudSandbox(Object.assign({}, base, { admin_roles: [grant] }), 'admin-openid')
    return mainHandler(query, { OPENID: 'admin-openid' })
  }

  // 1) 已过期
  const expired = await detailWith({
    userId: 'admin-user-id', role: 'big_host', schoolId: 'S1', active: true,
    schemaVersion: 2, subjectIdType: 'userId', expiresAt: now - 60 * 1000
  })
  assert.equal(expired.success, false, '过期授权必须被拒绝')
  assert.equal(expired.errCode, 'CONTENT_NOT_FOUND')

  // 2) 已撤销（active 未及时置 false 的历史数据）
  const revoked = await detailWith({
    userId: 'admin-user-id', role: 'big_host', schoolId: 'S1', active: true,
    schemaVersion: 2, subjectIdType: 'userId', revokedAt: now - 60 * 1000
  })
  assert.equal(revoked.success, false, '已撤销授权必须被拒绝')

  // 3) 尚未生效
  const future = await detailWith({
    userId: 'admin-user-id', role: 'big_host', schoolId: 'S1', active: true,
    schemaVersion: 2, subjectIdType: 'userId', startsAt: now + 60 * 1000
  })
  assert.equal(future.success, false, '未生效授权必须被拒绝')

  // 4) 已过期的 legacy 记录（无 schemaVersion）同样拒绝
  const legacyExpired = await detailWith({
    userId: 'admin-user-id', role: 'big_host', schoolId: 'S1', active: true, expiresAt: now - 60 * 1000
  })
  assert.equal(legacyExpired.success, false, 'legacy 过期授权必须被拒绝')

  // 5) 有效 legacy 记录保持兼容放行
  const legacyActive = await detailWith({
    userId: 'admin-user-id', role: 'big_host', schoolId: 'S1', active: true
  })
  assert.equal(legacyActive.success, true, '有效 legacy 授权应保持兼容')
  assert.equal(legacyActive.post.isModeratedHidden, true)
})

test('4. Audit detail page: tapping post info card navigates to plate2 post detail', () => {
  let page
  const navigations = []
  vm.runInNewContext(auditDetailJsSource, {
    Page: def => { page = def },
    getApp: () => ({
      getCurrentSchoolId: () => 'S1'
    }),
    require: () => ({}),
    wx: {
      navigateTo: opt => navigations.push(opt.url)
    },
    console: { log() {}, warn() {}, error() {} }
  })

  page.data = { postId: 'post-100', schoolId: 'S1' }
  page.navigateToPostDetail()

  assert.equal(navigations.length, 1)
  assert.match(navigations[0], /\/pages\/plate2\/plate2\?id=post-100/)
})

test('5. getComments: banned post comments are inaccessible to strangers, but accessible (read-only) to owner and admin', async () => {
  const getCommentsSource = fs.readFileSync(path.join(__dirname, '../cloudfunctions/getComments/index.js'), 'utf8')
  const commentsSharedAuth = require('../cloudfunctions/getComments/lib/auth')
  const commentsSharedIdentity = require('../cloudfunctions/getComments/lib/identity')

  function createCommentsSandbox(dbData, openid) {
    const db = {
      command: {
        in: arr => ({ $in: arr }),
        gt: val => ({ $gt: val }),
        lte: val => ({ $lte: val }),
        or: (...args) => ({ $or: args }),
        and: (...args) => ({ $and: args })
      },
      collection: name => {
        const rows = dbData[name] || []
        return {
          doc: id => ({
            get: async () => {
              const found = rows.find(r => r._id === id || r.id === id)
              if (!found) throw new Error('DOC_NOT_FOUND')
              return { data: found }
            }
          }),
          where: query => ({
            orderBy: () => ({
              orderBy: () => ({
                limit: () => ({
                  get: async () => ({ data: [] })
                })
              }),
              limit: () => ({
                get: async () => ({ data: [] })
              })
            }),
            limit: () => ({
              get: async () => {
                const matched = rows.filter(r => {
                  for (const k of Object.keys(query)) {
                    if (query[k] && typeof query[k] === 'object' && query[k].$in) {
                      if (!query[k].$in.includes(r[k])) return false
                    } else if (r[k] !== query[k]) {
                      return false
                    }
                  }
                  return true
                })
                return { data: matched }
              }
            })
          })
        }
      }
    }

    const cloud = {
      init() {},
      DYNAMIC_CURRENT_ENV: 'test',
      database: () => db,
      getWXContext: () => ({ OPENID: openid })
    }

    const mod = { exports: {} }
    vm.runInNewContext(getCommentsSource, {
      require: name => {
        if (name === 'wx-server-sdk') return cloud
        if (name === './lib/auth') return commentsSharedAuth
        if (name === './lib/identity') return commentsSharedIdentity
        if (name === './lib/post-social') return sharedPostSocial
        return {}
      },
      exports: mod.exports,
      module: mod,
      console: { log() {}, warn() {}, error() {} }
    })

    return { mainHandler: mod.exports.main }
  }

  const bannedPost = {
    _id: 'banned-post-1',
    schoolId: 'S1',
    status: 'hidden',
    moderationStatus: 'hidden',
    userId: 'author-user-id',
    _openid: 'author-openid',
    ss_xx: {
      nr: '违规帖子',
      lzid: 'author-user-id',
      _openid: 'author-openid'
    }
  }

  const baseDb = {
    schools: [{ _id: 'S1', status: 'active' }],
    users: [
      { _id: 'u-author', userId: 'author-user-id', _openid: 'author-openid' },
      { _id: 'u-stranger', userId: 'stranger-id', _openid: 'stranger-openid' },
      { _id: 'u-admin', userId: 'admin-user-id', _openid: 'admin-openid' }
    ],
    admin_roles: [
      { userId: 'admin-user-id', role: 'big_host', schoolId: 'S1', active: true }
    ],
    ss: [bannedPost],
    post_comments: [],
    comment_likes: []
  }

  // 1. 陌生人拉取 -> 必须拦截
  const strangerSandbox = createCommentsSandbox(baseDb, 'stranger-openid')
  const strangerRes = await strangerSandbox.mainHandler({
    postId: 'banned-post-1',
    schoolId: 'S1'
  })
  assert.equal(strangerRes.success, false)
  assert.equal(strangerRes.errCode, 'POST_UNAVAILABLE')

  // 2. 作者本人拉取 -> 放行且正常返回
  const authorSandbox = createCommentsSandbox(baseDb, 'author-openid')
  const authorRes = await authorSandbox.mainHandler({
    postId: 'banned-post-1',
    schoolId: 'S1'
  })
  assert.equal(authorRes.success, true)
  assert.equal(Array.isArray(authorRes.comments), true)

  // 3. 管理员拉取 -> 放行且正常返回
  const adminSandbox = createCommentsSandbox(baseDb, 'admin-openid')
  const adminRes = await adminSandbox.mainHandler({
    postId: 'banned-post-1',
    schoolId: 'S1'
  })
  assert.equal(adminRes.success, true)
  assert.equal(Array.isArray(adminRes.comments), true)
})

test('6. Plate2 disables all actions on hidden posts: more menu, share, like, mazhu, collect, comment, reply, take-order', async () => {
  const plate2JsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.js'), 'utf8')
  const toasts = []
  global.getApp = () => ({
    userInfo: { userId: 'u-1', login: true },
    ssinfo: { nr: '测试隐藏帖', tp: ['img.png'] },
    getCurrentSchoolId: () => 'S1'
  })
  global.wx = {
    showToast: opt => toasts.push(opt.title),
    getLaunchOptionsSync: () => ({ scene: 1001 }),
    hideShareMenu: () => {}
  }
  const interactionMethods = require('../miniprogram/utils/plate2-interactions')
  const shareMethods = require('../miniprogram/utils/plate2-share')
  const commentMethods = require('../miniprogram/utils/plate2-comments')

  let pageDef
  vm.runInNewContext(plate2JsSource, {
    Page: def => { pageDef = def },
    getApp: global.getApp,
    require: name => {
      if (name.includes('plate2-interactions')) return interactionMethods
      if (name.includes('plate2-share')) return shareMethods
      if (name.includes('plate2-comments')) return commentMethods
      if (name.includes('plate2-comment-send')) return require('../miniprogram/utils/plate2-comment-send')
      if (name.includes('plate2-comment-manage')) return require('../miniprogram/utils/plate2-comment-manage')
      if (name.includes('plate2-comment-recovery')) return require('../miniprogram/utils/plate2-comment-recovery')
      return {}
    },
    wx: global.wx,
    console: { log() {}, warn() {}, error() {} }
  })

  const page = {
    ...pageDef,
    data: {
      id: 'post-100',
      schoolId: 'S1',
      ss_xx: {
        _id: 'post-100',
        isModeratedHidden: true,
        ss_xx: {
          lzid: 'u-1',
          nr: '违规隐藏帖内容',
          sharenb: 0,
          dianzannb: 0,
          huifunr: []
        }
      },
      show: false,
      isModeratedHidden: true
    },
    setData(update) {
      Object.assign(this.data, update)
    },
    checkFullLogin() { return true }
  }

  // 1. 隐藏帖判断
  assert.equal(page.isPostModeratedHidden(), true)

  // 2. 点击更多操作 -> 拦截并 toast 提示
  page.show()
  assert.equal(page.data.show, false)
  assert.ok(toasts.includes('该内容已被处理隐藏，不支持更多操作'))

  // 3. 点击点赞 -> 拦截并 toast 提示
  await page.dianzan()
  assert.ok(toasts.includes('该内容已被处理隐藏，暂不支持点赞'))

  // 4. 点击马住 -> 拦截并 toast 提示
  await page.mazhu()
  assert.ok(toasts.includes('该内容已被处理隐藏，暂不支持马住'))

  // 5. 点击收藏 -> 拦截并 toast 提示
  await page.shoucang()
  assert.ok(toasts.includes('该内容已被处理隐藏，暂不支持收藏'))

  // 6. 点击评论点赞 -> 拦截并 toast 提示
  await page.pldianzan({ currentTarget: { dataset: { id: 'post-100', plid: 'c-1' } } })
  assert.ok(toasts.includes('该内容已被处理隐藏，暂不支持点赞'))

  // 7. 发送评论 -> 拦截并 toast 提示
  await page.fasong()
  assert.ok(toasts.includes('该内容已被处理隐藏，暂不支持发表评论'))

  // 8. 接单 -> 拦截并 toast 提示
  page.kaishixuanze()
  assert.ok(toasts.includes('该内容已被处理隐藏，无法接单'))

  // 9. 分享 -> 阻止泄露受限帖子
  const shareAppRes = page.onShareAppMessage()
  assert.equal(shareAppRes.title, '该内容已不可被他人查看')
  const shareTimeRes = page.onShareTimeline()
  assert.equal(shareTimeRes.title, '该内容已不可被他人查看')

  // 10. 评论操作菜单 -> 仅保留复制
  page.showCommentMenu({
    currentTarget: {
      dataset: {
        item: { plrid: 'u-2', wbnr: '评论文字', commentId: 'c-1' },
        type: 'main'
      }
    }
  })
  assert.equal(page.data.groups.length, 1)
  assert.equal(page.data.groups[0].value, 'copy')
})


