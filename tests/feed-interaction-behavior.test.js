// 通用信息流交互（utils/post-feed-interaction.js）行为测试
// 目的：点赞/收藏/马住的"乐观更新 + 连击收敛 + 失败回滚"只有一份实现，
// 这里直接对这份实现做行为验证，避免它退化成只靠源码字符串断言的模块。
const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const toasts = []
const likeCalls = []
const favoriteCalls = []
const bookmarkCalls = []

const userInfo = {
  userId: 'usr_me',
  ban: false,
  userinfo: { login: true, username: '我', userphoto: '/me.png' }
}

let likeImpl = async () => ({ success: true, liked: true })

const postServiceStub = {
  toggleLike: async data => {
    likeCalls.push(data)
    return likeImpl(data)
  },
  toggleFavorite: async data => {
    favoriteCalls.push(data)
    return { success: true, isFavorite: !data.__prev }
  },
  bookmarkPost: async (postId, schoolId) => {
    bookmarkCalls.push({ postId, schoolId })
    return { success: true, bookmarked: true }
  },
  notifyPostState: () => {}
}

const utilStub = {
  getPostSchoolId: item => (item && (item.schoolId || (item.ss_xx && item.ss_xx.schoolId))) || 'S1'
}

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === '../services/post-service') return postServiceStub
  if (request === '../services/admin-service') return {}
  if (request === './util') return utilStub
  return originalLoad.call(this, request, parent, isMain)
}

global.getApp = () => ({ userInfo, getCurrentSchoolId: () => 'S1' })
global.wx = {
  showToast: opts => toasts.push(opts),
  showModal: () => {},
  switchTab: () => {},
  getLaunchOptionsSync: () => ({ scene: 1001 })
}

const feedInteraction = require('../miniprogram/utils/post-feed-interaction')
Module._load = originalLoad

function makePost(patch = {}) {
  return Object.assign({
    _id: 'post_1',
    schoolId: 'S1',
    _openid: 'openid_author',
    love: false,
    isFavorite: false,
    bookmarked: false,
    ss_xx: { nr: '帖子内容', username: '作者', userphoto: '/author.png', lzid: 'usr_author', dianzannb: 0 }
  }, patch)
}

function makePage(list, options = {}) {
  const page = Object.assign({
    data: {
      ss_xx: list,
      homePinPost: options.homePinPost || null
    },
    setData(patch) {
      for (const [key, value] of Object.entries(patch)) {
        const match = key.match(/^([A-Za-z0-9_]+)\[(\d+)\]\.(.+)$/)
        if (match) {
          const [, listKey, idx, path] = match
          assignPath(page.data[listKey][Number(idx)], path, value)
        } else {
          assignPath(page.data, key, value)
        }
      }
    }
  }, feedInteraction.createFeedInteraction({ listKey: 'ss_xx' }))
  return page
}

function assignPath(target, path, value) {
  const parts = path.split('.')
  let cursor = target
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (cursor[parts[i]] == null) cursor[parts[i]] = {}
    cursor = cursor[parts[i]]
  }
  cursor[parts[parts.length - 1]] = value
}

function reset() {
  toasts.length = 0
  likeCalls.length = 0
  favoriteCalls.length = 0
  bookmarkCalls.length = 0
  likeImpl = async () => ({ success: true, liked: true })
}

test('点赞：乐观更新并在请求中携带通知所需资料', async () => {
  reset()
  const post = makePost()
  const page = makePage([post])

  await page.onPostLike({ detail: { item: post, index: 0 } })

  assert.equal(post.love, true, '应先乐观置为已赞')
  assert.equal(post.ss_xx.dianzannb, 1, '计数应同步 +1')
  assert.equal(likeCalls.length, 1)
  const payload = likeCalls[0]
  assert.equal(payload.id, 'post_1')
  assert.equal(payload.schoolId, 'S1')
  assert.equal(payload.name, '我', '通知需要点赞人昵称')
  assert.equal(payload.photo, '/me.png', '通知需要点赞人头像')
  assert.equal(payload.ywnr, '帖子内容', '通知需要被赞内容摘要')
  assert.equal(payload.lzid, 'openid_author')
  assert.equal(typeof payload.time, 'number')
})

test('点赞：在途中再次点击只发一次请求，收敛到最终状态', async () => {
  reset()
  const post = makePost()
  const page = makePage([post])

  let releaseFirst
  let likeCallCount = 0
  likeImpl = () => {
    likeCallCount += 1
    if (likeCallCount === 1) {
      return new Promise(resolve => { releaseFirst = () => resolve({ success: true, liked: true }) })
    }
    return Promise.resolve({ success: true, liked: false })
  }

  const first = page.onPostLike({ detail: { item: post, index: 0 } })
  // 第一次请求挂起时再点一次
  const second = page.onPostLike({ detail: { item: post, index: 0 } })
  assert.equal(post.love, false, '第二次点击应立刻翻转 UI')

  releaseFirst()
  await first
  await second
  // 等收敛循环结束
  await new Promise(resolve => setImmediate(resolve))

  assert.equal(likeCalls.length, 2, '第一次在途 + 收敛后补发一次，共 2 次，不应每次点击都打请求')
  assert.equal(post.love, false, '最终状态应回到用户最后一次期望的未点赞')
})

test('点赞：请求失败时回滚 UI 并提示', async () => {
  reset()
  const post = makePost()
  const page = makePage([post])
  likeImpl = async () => { throw new Error('网络超时') }

  await page.onPostLike({ detail: { item: post, index: 0 } })
  await new Promise(resolve => setImmediate(resolve))

  assert.equal(post.love, false, '失败后必须回滚为未点赞')
  assert.equal(post.ss_xx.dianzannb, 0, '计数必须回滚')
  assert.ok(toasts.some(t => String(t.title).includes('网络超时')), '应提示具体失败原因')
})

test('收藏：乐观更新 + 失败回滚', async () => {
  reset()
  const post = makePost()
  const page = makePage([post])

  await page.onPostFavorite({ detail: { item: post, index: 0 } })
  assert.equal(post.isFavorite, true)
  assert.equal(favoriteCalls.length, 1)
  assert.ok(toasts.some(t => t.title === '已收藏'))

  // 失败场景
  const failing = makePost({ _id: 'post_2', isFavorite: false })
  const page2 = makePage([failing])
  const originalToggle = postServiceStub.toggleFavorite
  postServiceStub.toggleFavorite = async () => ({ success: false, errMsg: '收藏失败' })
  await page2.onPostFavorite({ detail: { item: failing, index: 0 } })
  await new Promise(resolve => setImmediate(resolve))
  postServiceStub.toggleFavorite = originalToggle

  assert.equal(failing.isFavorite, false, '失败后应回滚')
})

test('马住：自己的帖子不发请求', async () => {
  reset()
  const post = makePost({ ss_xx: { nr: 'x', lzid: 'usr_me', dianzannb: 0 } })
  const page = makePage([post])

  await page.onPostMazhu({ detail: { item: post, index: 0 } })
  assert.equal(bookmarkCalls.length, 0, '自己的帖子不应发起马住请求')
  assert.ok(toasts.some(t => t.title === '自己的帖子无需马住'))
})

test('马住：他人帖子正常切换并提交', async () => {
  reset()
  const post = makePost()
  const page = makePage([post])

  await page.onPostMazhu({ detail: { item: post, index: 0 } })
  assert.equal(post.bookmarked, true)
  assert.equal(bookmarkCalls.length, 1)
  assert.ok(toasts.some(t => t.title === '已马'))
})
