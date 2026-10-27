const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

// 全局模拟微信环境
global.wx = global.wx || {}
global.wx.showToast = () => {}
global.wx.showModal = () => {}
global.wx.getLaunchOptionsSync = () => ({ scene: 1001 })
global.wx.getWindowInfo = () => ({ windowHeight: 800, windowWidth: 375 })
global.wx.getSystemInfoSync = () => ({ windowHeight: 800, windowWidth: 375 })
global.wx.onKeyboardHeightChange = () => {}

const mockUser = {
  _id: 'user_doc_fav_1',
  userId: 'user_fav_1',
  userinfo: { username: '收藏测试员', userphoto: 'https://example.com/u.png', login: true }
}

global.getApp = () => ({
  userInfo: mockUser,
  ssinfo: { lovenb: 0, plnb: 0 },
  getCurrentSchoolId: () => 'school_tjarts',
  currentSchool: { schoolId: 'school_tjarts', name: '天津美院' }
})

// 内存数据库模拟
function createMockDb() {
  const data = {
    ss: {
      post_100: {
        _id: 'post_100',
        schoolId: 'school_tjarts',
        ss_xx: {
          nr: '这是一篇优质帖子',
          lzid: 'other_author',
          dianzanid: [],
          dianzannb: 0,
          Mazhu: [],
          huifunr: []
        }
      }
    },
    user_favorites: {}
  }

  const db = {
    command: {
      push: (val) => ({ $push: val }),
      pull: (val) => ({ $pull: val })
    },
    runTransaction: async (fn) => {
      const transaction = {
        collection: (name) => ({
          doc: (id) => ({
            get: async () => ({ data: data[name] && data[name][id] }),
            update: async ({ data: updates }) => {
              if (name === 'ss' && updates && updates['ss_xx.Mazhu']) {
                const op = updates['ss_xx.Mazhu']
                if (op.$push) data.ss[id].ss_xx.Mazhu.push(op.$push)
                if (op.$pull) data.ss[id].ss_xx.Mazhu = data.ss[id].ss_xx.Mazhu.filter(x => x !== op.$pull)
              }
            }
          })
        })
      }
      return fn(transaction)
    },
    collection: (name) => ({
      doc: (id) => ({
        get: async () => {
          if (name === 'schools') {
            return { data: { _id: id, id, status: 'active' } }
          }
          const docData = data[name] && data[name][id]
          if (!docData) throw new Error('NOT_FOUND')
          return { data: docData }
        },
        set: async ({ data: docData }) => {
          data[name] = data[name] || {}
          data[name][id] = docData
          return { _id: id }
        },
        remove: async () => {
          if (data[name]) delete data[name][id]
          return { removed: 1 }
        }
      }),
      where: (query) => ({
        field: function () { return this },
        limit: function () { return this },
        get: async () => {
          if (name === 'users') {
            return { data: [mockUser] }
          }
          if (name === 'schools') {
            return { data: [{ _id: 'school_tjarts', id: 'school_tjarts', status: 'active' }] }
          }
          return { data: [] }
        },
        remove: async () => {
          if (query._id && data[name]) {
            delete data[name][query._id]
          }
          return { removed: 1 }
        }
      })
    })

  }

  return { db, data }
}

// ========================================================
// 1. 云函数 getPublicContent.detail 返回真实 isFavorite
// ========================================================
test('getPublicContent.detail returns isFavorite accurately based on user_favorites', async () => {
  const { db, data } = createMockDb()
  const originalLoad = Module._load

  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init: () => {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => db,
        getWXContext: () => ({ OPENID: 'openid_tester' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const getPublicFile = require.resolve('../cloudfunctions/getPublicContent/index.js')
  delete require.cache[getPublicFile]
  const getPublicFn = require(getPublicFile)

  // 1.1 初始未收藏
  const res1 = await getPublicFn._private.detail({
    action: 'detail',
    collection: 'ss',
    contentId: 'post_100',
    schoolId: 'school_tjarts'
  }, 'openid_tester')

  assert.equal(res1.success, true)
  assert.equal(res1.post.isFavorite, false, '未收藏时 isFavorite 必须为 false')

  // 1.2 在 user_favorites 中写入收藏记录
  data.user_favorites['fav:user_fav_1:post_100'] = {
    _id: 'fav:user_fav_1:post_100',
    userId: 'user_fav_1',
    postId: 'post_100',
    schoolId: 'school_tjarts'
  }

  // 再次获取详情
  const res2 = await getPublicFn._private.detail({
    action: 'detail',
    collection: 'ss',
    contentId: 'post_100',
    schoolId: 'school_tjarts'
  }, 'openid_tester')

  assert.equal(res2.success, true)
  assert.equal(res2.post.isFavorite, true, '已收藏时 isFavorite 必须为 true')

  Module._load = originalLoad
})

// ========================================================
// 2. 详情页 plate2 收藏即时响应与快速连续点击
// ========================================================
test('plate2.shoucang: instant optimistic UI update, continuous clicking sync and rollback on error', async () => {
  const plate2Interactions = require('../miniprogram/utils/plate2-interactions')
  const postService = require('../miniprogram/services/post-service')

  let cloudFavCalls = 0
  let mockServerIsFav = false
  let shouldFail = false

  const originalToggleFavorite = postService.toggleFavorite
  postService.toggleFavorite = async ({ id, schoolId }) => {
    cloudFavCalls++
    if (shouldFail) {
      throw new Error('网络超时')
    }
    await new Promise(r => setTimeout(r, 20))
    mockServerIsFav = !mockServerIsFav
    return { success: true, isFavorite: mockServerIsFav }
  }

  const page = {
    ...plate2Interactions,
    data: {
      id: 'post_100',
      schoolId: 'school_tjarts',
      isFavorite: false
    },
    checkFullLogin: () => true,
    setData(updates, cb) {
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    }
  }

  // 2.1 第一次点击收藏：同步立即更新 UI 为 true
  page.shoucang()
  assert.equal(page.data.isFavorite, true, '点击后必须同步乐观更新为 true')
  assert.equal(postService.getPostState('post_100').isFavorite, true, '必须同步通知 postService 缓存')

  // 2.2 在请求未返回时快速再次点击（取消收藏）：同步立即更新 UI 为 false
  page.shoucang()
  assert.equal(page.data.isFavorite, false, '连击取消后必须同步乐观更新为 false')

  // 等待在途任务接续同步完成
  await new Promise(r => setTimeout(r, 60))
  assert.equal(page.data.isFavorite, false, '最终收敛状态与用户最后一次点击一致')

  // 2.3 异常回滚测试
  shouldFail = true
  page.shoucang()
  assert.equal(page.data.isFavorite, true, '点击时先乐观设置为 true')

  await new Promise(r => setTimeout(r, 40))
  assert.equal(page.data.isFavorite, false, '接口异常后必须正确回滚到点击前的 false')
  assert.equal(postService.getPostState('post_100').isFavorite, false, '缓存也必须回滚')

  postService.toggleFavorite = originalToggleFavorite
})

// ========================================================
// 3. 详情页 plate2 马住即时响应、连续点击与失败回滚
// ========================================================
test('plate2.mazhu: instant optimistic update, rapid click convergence and error rollback', async () => {
  const plate2Interactions = require('../miniprogram/utils/plate2-interactions')
  const postService = require('../miniprogram/services/post-service')

  let cloudMazhuCalls = 0
  let mockServerBookmarked = false
  let shouldFail = false

  const originalBookmarkPost = postService.bookmarkPost
  postService.bookmarkPost = async (id, schoolId) => {
    cloudMazhuCalls++
    if (shouldFail) {
      throw new Error('服务器繁忙')
    }
    await new Promise(r => setTimeout(r, 20))
    mockServerBookmarked = !mockServerBookmarked
    return { success: true, bookmarked: mockServerBookmarked }
  }

  const page = {
    ...plate2Interactions,
    data: {
      id: 'post_100',
      schoolId: 'school_tjarts',
      PDMazhu: false,
      ss_xx: { ss_xx: { lzid: 'other_author' } }
    },
    checkFullLogin: () => true,
    setData(updates, cb) {
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    }
  }

  // 3.1 第一次点击马住：同步立即更新 UI 为 true
  page.mazhu()
  assert.equal(page.data.PDMazhu, true, '点击马住后必须同步乐观更新为已马')
  assert.equal(postService.getPostState('post_100').bookmarked, true, '全局缓存必须同步')

  // 3.2 在网络未返回时连续点击（取消马住/弃坑）
  page.mazhu()
  assert.equal(page.data.PDMazhu, false, '连续点击弃坑必须同步乐观更新为 false')

  // 等待在途请求收敛
  await new Promise(r => setTimeout(r, 60))
  assert.equal(page.data.PDMazhu, false, '连击最终状态应为 false')

  // 3.3 失败回滚
  shouldFail = true
  page.mazhu()
  assert.equal(page.data.PDMazhu, true, '再次点击先乐观变 true')

  await new Promise(r => setTimeout(r, 40))
  assert.equal(page.data.PDMazhu, false, '网络异常后必须正确回滚为 false')

  postService.bookmarkPost = originalBookmarkPost
})

// ========================================================
// 4. 多页面状态同步 (首页、详情页、我的收藏)
// ========================================================
test('PostState synchronization across index, detail and favorites', () => {
  const postService = require('../miniprogram/services/post-service')
  postService.clearPostState()

  // 4.1 详情页收藏了 post_200
  postService.notifyPostState('post_200', { isFavorite: true, bookmarked: true })

  // 4.2 首页列表应用状态
  const homePosts = [
    { _id: 'post_200', isFavorite: false, bookmarked: false, love: false },
    { _id: 'post_201', isFavorite: false, bookmarked: false, love: false }
  ]
  const { changed, list } = postService.applyPostState(homePosts)
  assert.equal(changed, true)
  assert.equal(list[0].isFavorite, true, '首页 post_200 必须同步更新为已收藏')
  assert.equal(list[0].bookmarked, true, '首页 post_200 必须同步更新为已马住')
  assert.equal(list[1].isFavorite, false, '未修改的 post_201 保持不变')

  // 4.3 我的收藏列表中取消收藏 post_200
  postService.notifyPostState('post_200', { isFavorite: false })

  const { changed: changed2, list: list2 } = postService.applyPostState(list)
  assert.equal(changed2, true)
  assert.equal(list2[0].isFavorite, false, '首页 post_200 必须同步更新为未收藏')
})
