const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')

const mockApp = {
  userInfo: { userId: 'user_me', _id: 'doc_me', userinfo: { login: true }, ban: false },
  currentSchool: { id: 'tjarts' },
  getCurrentSchoolId: () => 'tjarts',
  ssinfo: {}
}
let toasts = []
global.getApp = () => mockApp
global.wx = {
  showToast: ({ title }) => { toasts.push(title) },
  showModal: () => {},
  switchTab: () => {},
  getLaunchOptionsSync: () => ({ scene: 1001 }),
  cloud: { database: () => ({ command: {}, collection: () => ({}) }) }
}

function loadIndexPage() {
  let def = null
  const origPage = global.Page
  global.Page = cfg => { def = cfg }
  try {
    delete require.cache[require.resolve('../miniprogram/pages/index/index.js')]
    require('../miniprogram/pages/index/index.js')
  } finally {
    global.Page = origPage
  }
  return def
}

function createPage(def, posts, pin) {
  const page = Object.assign({}, def)
  page.data = { ss_xx: posts, homePinPost: pin || null }
  page.setData = function (patch) {
    Object.keys(patch).forEach(key => {
      const m = key.match(/^ss_xx\[(\d+)\]\.(\w+)$/)
      const p = key.match(/^homePinPost\.(\w+)$/)
      if (m) this.data.ss_xx[Number(m[1])][m[2]] = patch[key]
      else if (p) this.data.homePinPost[p[1]] = patch[key]
      else this.data[key] = patch[key]
    })
  }
  return page
}

const wait = ms => new Promise(r => setTimeout(r, ms))

test('首页左下角「转发」改为「马住」专项测试', async (t) => {
  await t.test('1. post-item 支持 leftAction="mazhu" 并使用马住图标且与昵称左对齐', () => {
    const wxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxml'), 'utf8')
    const wxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxss'), 'utf8')
    assert.match(wxml, /wx:if=['"]\{\{leftAction === 'mazhu'\}\}['"]/)
    assert.match(wxml, /catchtap=['"]onMazhuTap['"]/)
    assert.match(wxml, /\/images\/icon\/mazhu\.png/)
    assert.match(wxml, /\/images\/icon\/mazhu1\.png/)
    assert.ok(fs.existsSync(path.resolve(__dirname, '../miniprogram/images/icon/mazhu.png')))
    assert.ok(fs.existsSync(path.resolve(__dirname, '../miniprogram/images/icon/mazhu1.png')))
    assert.match(wxss, /\.B24\s*\{\s*padding-left:\s*0;\s*\}/, '底部操作栏 B24 左内边距必须清零以对齐昵称')
    assert.match(wxss, /\.B24\s*>\s*\.action-bar:first-child\s+\.action-item\s*\{\s*padding-left:\s*0;\s*\}/, '左下角马住按钮左内边距必须清零以与昵称左边缘垂直对齐')
  })

  await t.test('2. 首页 post-item 使用马住（置顶已升级为单行多置顶条）', () => {
    const wxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/index/index.wxml'), 'utf8')
    assert.equal((wxml.match(/leftAction="mazhu"/g) || []).length, 1, '普通 Feed 应使用马住')
    assert.equal((wxml.match(/bind:mazhu="onPostMazhu"/g) || []).length, 1)
    assert.ok(wxml.includes('home-pin-list'), '首页置顶区应使用单行多置顶条')
    assert.ok(!/leftAction="share"/.test(wxml), '首页不再使用左下角转发')
  })

  const postService = require('../miniprogram/services/post-service')
  const def = loadIndexPage()

  await t.test('3. 点击马住：乐观更新、调用 bookmarkPost、同步全局状态', async () => {
    postService.clearPostState()
    const calls = []
    const orig = postService.bookmarkPost
    let server = false
    postService.bookmarkPost = async (id, schoolId) => { calls.push({ id, schoolId }); await wait(10); server = !server; return { success: true, bookmarked: server } }

    const post = { _id: 'p1', schoolId: 'tjarts', ss_xx: { lzid: 'other' } }
    const page = createPage(def, [post])
    toasts = []
    page.onPostMazhu({ detail: { item: post, index: 0 } })
    assert.equal(page.data.ss_xx[0].bookmarked, true, '必须立即乐观显示已马')
    assert.equal(page.data.ss_xx[0].isMazhu, true)
    assert.equal(toasts[0], '已马')
    await wait(30)
    assert.deepEqual(calls, [{ id: 'p1', schoolId: 'tjarts' }])
    assert.equal(postService.getPostState('p1').bookmarked, true)
    postService.bookmarkPost = orig
  })

  await t.test('4. 快速连点两次：最终收敛为未马住且仅按需调用接口', async () => {
    postService.clearPostState()
    let calls = 0
    let server = false
    const orig = postService.bookmarkPost
    postService.bookmarkPost = async () => { calls++; await wait(10); server = !server; return { success: true, bookmarked: server } }

    const post = { _id: 'p2', schoolId: 'tjarts', ss_xx: { lzid: 'other' } }
    const page = createPage(def, [post])
    page.onPostMazhu({ detail: { item: post, index: 0 } })
    page.onPostMazhu({ detail: { item: post, index: 0 } })
    assert.equal(page.data.ss_xx[0].bookmarked, false)
    await wait(60)
    assert.equal(page.data.ss_xx[0].bookmarked, false, '最终状态与最后一次点击一致')
    assert.equal(server, false, '服务端状态与界面一致')
    assert.equal(calls, 2)
    postService.bookmarkPost = orig
  })

  await t.test('5. 接口失败回滚', async () => {
    postService.clearPostState()
    const orig = postService.bookmarkPost
    postService.bookmarkPost = async () => { throw new Error('网络错误') }
    const post = { _id: 'p3', schoolId: 'tjarts', ss_xx: { lzid: 'other' } }
    const page = createPage(def, [post])
    page.onPostMazhu({ detail: { item: post, index: 0 } })
    assert.equal(page.data.ss_xx[0].bookmarked, true)
    await wait(20)
    assert.equal(page.data.ss_xx[0].bookmarked, false, '失败后必须回滚')
    assert.equal(postService.getPostState('p3').bookmarked, false)
    postService.bookmarkPost = orig
  })

  await t.test('6. 自己的帖子不可马住；置顶帖(index=-1)可马住', async () => {
    postService.clearPostState()
    const orig = postService.bookmarkPost
    let calls = 0
    postService.bookmarkPost = async () => { calls++; return { success: true, bookmarked: true } }

    const mine = { _id: 'p4', schoolId: 'tjarts', ss_xx: { lzid: 'user_me' } }
    const page = createPage(def, [mine])
    toasts = []
    page.onPostMazhu({ detail: { item: mine, index: 0 } })
    assert.equal(toasts[0], '自己的帖子无需马住')
    assert.ok(!page.data.ss_xx[0].bookmarked)

    const pin = { _id: 'p5', schoolId: 'tjarts', ss_xx: { lzid: 'other' } }
    const page2 = createPage(def, [], pin)
    page2.onPostMazhu({ detail: { item: pin, index: -1 } })
    assert.equal(page2.data.homePinPost.bookmarked, true)
    await wait(10)
    assert.equal(calls, 1)
    postService.bookmarkPost = orig
  })

  await t.test('7. 详情页马住后返回首页，applyPostState 同步 isMazhu', () => {
    postService.clearPostState()
    postService.notifyPostState('p6', { bookmarked: true })
    const { changed, list } = postService.applyPostState([{ _id: 'p6', bookmarked: false }])
    assert.equal(changed, true)
    assert.equal(list[0].bookmarked, true)
    assert.equal(list[0].isMazhu, true)
  })
})
