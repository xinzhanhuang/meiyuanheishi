const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const indexWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxml'), 'utf8')
const indexWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxss'), 'utf8')
const postItemWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-item/post-item.wxml'), 'utf8')
const postItemWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-item/post-item.wxss'), 'utf8')
const postsWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/styles/posts.wxss'), 'utf8')
const plate2Wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxss'), 'utf8')

test('1. index.wxml provides search fallback placeholder when hotsearckeys is empty', () => {
  assert.ok(indexWxml.includes('search-default-text'), 'Should have search-default-text class for empty hotsearckeys')
  assert.ok(indexWxml.includes('🔍 搜索'), 'Should display default search placeholder')
  assert.ok(indexWxml.includes('!hotsearckeys || hotsearckeys.length === 0'), 'Should check if hotsearckeys is empty')
})

test('2. index.wxml conditionally renders banner and implements duoduo 1:1 hot posts card', () => {
  assert.ok(
    indexWxml.includes('wx:if="{{bannerList1 && (bannerList1[2] || bannerList1[3])}}"'),
    'Should only render recommend-top-itemshijian1 banner when banner 2 or 3 exists'
  )
  assert.ok(
    indexWxml.includes('top-hot-card-wrap') && indexWxml.includes('hot-list-wrap'),
    'Should implement duoduo top hot card wrapper with hot list wrap'
  )
  assert.ok(
    indexWxml.includes('top-hot-left-badge') && indexWxml.includes('zuiretiezi'),
    'Should render prominent left badge with zuiretiezi navigation'
  )
  assert.ok(
    indexWxml.includes('item-hot-index') && indexWxml.includes('xiangqing'),
    'Should format item ranking and bind xiangqing detail navigation'
  )
})

test('3. index.wxml conditionally renders broadcastbox and removes obsolete black strip', () => {
  assert.ok(
    indexWxml.includes('wx:if="{{bannerList1 && bannerList1.length > 4}}"'),
    'Should only render broadcastbox when broadcast messages exist'
  )
  assert.ok(!indexWxml.includes('<text>00</text>'), 'Obsolete 00 placeholder text should be removed')
  assert.ok(!indexWxss.includes('background-color: rgb(0, 0, 0)'), 'Black bar background should be replaced')
  assert.ok(indexWxss.includes('background-color: #f0f4fa'), 'Modern announcement box background should be used')
})

test('4. current hot posts card keeps the light card style without obsolete recommendation styles', () => {
  assert.ok(
    !indexWxss.includes('rgb(255, 168, 153)'),
    'Heavy high-saturation red background should be removed'
  )
  assert.ok(
    indexWxss.includes('.top-hot-card-wrap') && indexWxss.includes('background-color: #ffffff;'),
    'Current hot card should use the light card surface'
  )
  assert.ok(
    indexWxss.includes('width: 96% !important;'),
    'Current hot card width should align with the post card width'
  )
  assert.ok(
    !indexWxss.includes('.recommend-top-itemshijian2'),
    'Obsolete recommendation card styles should be removed'
  )
})

test('5. post-item renders tag text inside post-sub-tag without empty container', () => {
  assert.ok(
    postItemWxml.includes('<text class="post-sub-tag-hash">#</text>{{tItem}}'),
    'Tag text should be rendered inside post-sub-tag'
  )
})

test('6. action-bar and floating button use brand primary color with refined spacing', () => {
  assert.ok(postsWxss.includes('gap: 6rpx'), 'action-bar should have comfortable gap')
  assert.ok(indexWxss.includes('background: var(--color-primary, #384f8f);'), 'Floating button should use flat brand blue')
})

test('7. post-item header order (name, gender, school tag, and time below nickname without dot) and favorite at former time position', () => {
  assert.ok(postItemWxml.includes('author-info-col'), 'Should contain author-info-col container')
  assert.ok(postItemWxml.includes('author-time-sub'), 'Should contain author-time-sub below nickname row')
  assert.ok(!postItemWxml.includes('· {{tools.timeChn.when(item.ss_xx.firsttime || item.time)}}'), 'Post author time should not have a leading dot')
  assert.ok(postItemWxml.includes('<text>{{tools.timeChn.when(item.ss_xx.firsttime || item.time)}}</text>'), 'Post author time should be rendered directly without dot')
  assert.ok(postItemWxss.includes('75rpx'), 'Avatar size should match post detail (75rpx)')
  assert.ok(postItemWxss.includes('#576B94'), 'Nickname color should match Duoduo (#576B94)')
  assert.ok(postItemWxss.includes('border-radius: 20rpx'), 'School tag should use Duoduo pill capsule radius')
  assert.ok(postItemWxss.includes('font-size: 18rpx'), 'School tag should use Duoduo compact tag font size (18rpx)')
  assert.ok(postItemWxss.includes('author-time-sub'), 'Sub time styling should be defined')
  assert.ok(postItemWxml.includes('onFavoriteTap'), 'Former time position must now contain favorite action')
  assert.ok(postItemWxml.includes('icon_collect_no.png'), 'Must contain favorite default icon')
  assert.ok(postItemWxml.includes('icon_collect_on.png'), 'Must contain favorite active icon')
})

test('8. post-item comments preview has avatar, nickname and time on line 1, and content on line 2', () => {
  const getPublicContentJs = fs.readFileSync(path.join(__dirname, '../cloudfunctions/getPublicContent/index.js'), 'utf8')
  assert.ok(postItemWxml.includes('comment-avatar'), 'Comment preview should render avatar')
  assert.ok(postItemWxml.includes('comment-header-row'), 'Comment preview should render header row for nickname and time')
  assert.ok(postItemWxml.includes('comment-time'), 'Comment preview should render comment time')
  assert.ok(postItemWxml.includes('item1.time || item1.firsttime || item1.riqi || item1.createdAt'), 'Comment time should support full field fallback')
  assert.ok(postItemWxml.includes('comment-body-row'), 'Comment preview should render body row on line 2')
  assert.ok(postItemWxss.includes('.comment-avatar'), 'Comment avatar styles should be defined')
  assert.ok(postItemWxss.includes('.comment-header-row'), 'Comment header row styles should be defined')
  assert.ok(postItemWxss.includes('.comment-body-row'), 'Comment body row styles should be defined')
  assert.ok(getPublicContentJs.includes("'photo', 'time', 'firsttime', 'riqi', 'createdAt'"), 'commentPreview whitelist must include time fallback fields')
})

test('9. post-item comment section background matches plate2 sub-reply container background', () => {
  const plate2Match = plate2Wxss.match(/\.zhankai\s*\{[\s\S]*?background-color:\s*([^;]+);/)
  assert.ok(plate2Match, 'plate2.wxss .zhankai must have background-color')
  const plate2Bg = plate2Match[1].trim()

  const postItemMatch = postItemWxss.match(/\.zhankai\s*\{[\s\S]*?background-color:\s*([^;]+);/)
  assert.ok(postItemMatch, 'post-item.wxss .zhankai must have background-color')
  const postItemBg = postItemMatch[1].trim()

  assert.equal(postItemBg, plate2Bg, '主页帖子评论区背景色应与详情页评论回复区一致 (#ebebeb)')
})

test('10. post-item avatar matches detail page size (75rpx) and headers are top-aligned', () => {
  // 1. 头像大小为 75rpx
  assert.ok(postItemWxss.includes('width: 75rpx'), 'post-item avatar width should be 75rpx')
  assert.ok(postItemWxss.includes('height: 75rpx'), 'post-item avatar height should be 75rpx')
  assert.ok(plate2Wxss.includes('width: 75rpx'), 'plate2 post avatar width should be 75rpx')

  // 2. 主页帖子用户头像与昵称顶部平齐
  assert.ok(postItemWxss.includes('justify-content: flex-start'), 'post-item author-info-col should align to flex-start')
  assert.ok(!postItemWxss.includes('min-height: 82rpx'), 'post-item author-info-col should not have min-height 82rpx')

  // 3. 详情页一级评论头像与昵称顶部平齐
  assert.ok(plate2Wxss.includes('align-items: flex-start'), 'plate2 name-row should align to flex-start')
})

test('11. double-tap home tab scrolls to top, and floating button shows only + when scrolling down and + with search when scrolling up', () => {
  // 1. WXML 悬浮胶囊使用 search_fab.png 并绑定 zhankaisearch，由 showSearchFab 控制
  assert.ok(indexWxml.includes('src="/images/search_fab.png"'), 'Floating button should use /images/search_fab.png')
  assert.ok(indexWxml.includes('bindtap="zhankaisearch"'), 'Floating search icon should bind zhankaisearch')
  assert.ok(indexWxml.includes('hidden="{{!showSearchFab}}"'), 'Floating search icon visibility should be controlled by showSearchFab')
  assert.ok(fs.existsSync(path.join(__dirname, '../miniprogram/images/search_fab.png')), 'search_fab.png asset must exist')

  // 2. 加载 index.js 验证 onPageScroll 与 onTabItemTap 行为
  let indexDef = null
  const origPage = global.Page
  const origGetApp = global.getApp
  const origWx = global.wx
  let scrolledToTopCount = 0

  global.getApp = () => ({ userInfo: { userinfo: {} }, currentSchool: { id: 'tjarts' }, getCurrentSchoolId: () => 'tjarts' })
  global.wx = {
    vibrateShort: () => {},
    pageScrollTo: ({ scrollTop }) => { if (scrollTop === 0) scrolledToTopCount++ },
    cloud: { database: () => ({ command: {}, collection: () => ({}) }) }
  }
  global.Page = (cfg) => { indexDef = cfg }

  try {
    delete require.cache[require.resolve('../miniprogram/pages/index/index.js')]
    require('../miniprogram/pages/index/index.js')
  } finally {
    global.Page = origPage
    global.getApp = origGetApp
    global.wx = origWx
  }

  const page = Object.assign({}, indexDef, {
    data: Object.assign({}, indexDef.data),
    setData(patch) { Object.assign(this.data, patch) }
  })

  // 刚进页面：默认展开 + 号和搜索放大镜 (showSearchFab = true)
  assert.equal(page.data.showSearchFab, true, '刚进页面时默认展开 + 号和搜索放大镜')

  // 往下滑：变成一个 + 号 (showSearchFab = false)
  page.onPageScroll({ scrollTop: 150 })
  assert.equal(page.data.showSearchFab, false, '往下滑到 150 时变成单个加号')
  page.onPageScroll({ scrollTop: 400 })
  assert.equal(page.data.showSearchFab, false, '继续往下滑到 400 时保持单个加号')
  assert.equal(page.data.yincang, true, '超过 210 时热帖小蓝条状态正常更新')

  // 再往上滑：又展开为 + 号和搜索放大镜 (showSearchFab = true)
  page.onPageScroll({ scrollTop: 320 })
  assert.equal(page.data.showSearchFab, true, '往上滑动时重新展开加号和放大镜搜索图标')

  // 再次往下滑：收起为单个 + 号
  page.onPageScroll({ scrollTop: 360 })
  assert.equal(page.data.showSearchFab, false, '再次往下滑时变成单个加号')

  // 双击首页图标回到顶部验证（回顶后同时恢复展开，且无新帖红点时不触发刷新）
  let shuaxinCalled = false
  page.shuaxin = () => { shuaxinCalled = true }
  global.wx = Object.assign({}, origWx, {
    vibrateShort: () => {},
    pageScrollTo: ({ scrollTop }) => { if (scrollTop === 0) scrolledToTopCount++ }
  })
  try {
    page.onTabItemTap({})
    assert.equal(scrolledToTopCount, 0, '单击首页图标不触发回到顶部')
    page.onTabItemTap({})
    assert.equal(scrolledToTopCount, 1, '双击首页图标立即回到页面顶部')
    assert.equal(shuaxinCalled, false, '无红点时双击只回到顶部，不触发刷新')
    assert.equal(page.data.showSearchFab, true, '回到顶部后恢复展开状态')
  } finally {
    global.wx = origWx
  }
})
