const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('Loading2.gif: all bottom loading blocks must have strict conditional rendering', () => {
  const indexWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/index/index.wxml'), 'utf8')
  // 首页底部加载块必须带 wx:if 条件，且条件需覆盖"触底加载"与"首屏加载"两种状态
  const indexLoadingTag = (indexWxml.match(/<view class="bottom-loading"[^>]*>/) || [''])[0]
  assert.match(indexLoadingTag, /wx:if=/, 'Index page bottom loading must be conditionally rendered')
  assert.match(indexLoadingTag, /jiazaizhong/, 'Index page bottom loading must be gated by jiazaizhong')
  assert.match(indexLoadingTag, /isPostsLoading/, 'Index page bottom loading must be gated by isPostsLoading')

  const plate1Wxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/plate1/plate1.wxml'), 'utf8')
  assert.ok(plate1Wxml.includes('wx:if="{{isLoadingMore && !kong}}"'), 'Plate1 bottom loading must be conditionally rendered')
})

test('Loading2.gif: all loading images strictly unified to delicate 36rpx dimensions', () => {
  const postsWxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/styles/posts.wxss'), 'utf8')
  assert.ok(postsWxss.includes('width: 36rpx;'), 'Common posts.wxss bottom-loading-img width must be 36rpx')
  assert.ok(postsWxss.includes('height: 36rpx;'), 'Common posts.wxss bottom-loading-img height must be 36rpx')

  const indexWxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/index/index.wxss'), 'utf8')
  assert.ok(indexWxss.includes('width: 36rpx;'), 'Index loading-img width must be 36rpx')
  assert.ok(indexWxss.includes('height: 36rpx;'), 'Index loading-img height must be 36rpx')

  const plate2Wxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.wxss'), 'utf8')
  assert.ok(plate2Wxss.includes('width: 36rpx;'), 'Plate2 loading-img width must be 36rpx')
  assert.ok(plate2Wxss.includes('height: 36rpx;'), 'Plate2 loading-img height must be 36rpx')

  const zuireWxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/zuiretiezi/zuiretiezi.wxss'), 'utf8')
  assert.ok(zuireWxss.includes('width: 36rpx;'), 'Zuiretiezi loading-img width must be 36rpx')
  assert.ok(zuireWxss.includes('height: 36rpx;'), 'Zuiretiezi loading-img height must be 36rpx')

  const userHomeWxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxss'), 'utf8')
  assert.ok(userHomeWxss.includes('width: 36rpx;'), 'User-home loading-img width must be 36rpx')
  assert.ok(userHomeWxss.includes('height: 36rpx;'), 'User-home loading-img height must be 36rpx')

  const searchWxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/search-result/search-result.wxss'), 'utf8')
  assert.ok(searchWxss.includes('width: 36rpx;'), 'Search-result loading-img width must be 36rpx')
  assert.ok(searchWxss.includes('height: 36rpx;'), 'Search-result loading-img height must be 36rpx')
})

test('Loading2.gif: plate2 comments loading uses loading2.gif and removes text', () => {
  const plate2Wxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
  assert.ok(!plate2Wxml.includes('评论加载中...'), 'Plate2 comments loading text must be removed')
  assert.ok(plate2Wxml.includes('comment-loading-img'), 'Plate2 comments loading must use comment-loading-img')
  assert.ok(plate2Wxml.includes('src="/images/loading2.gif"'), 'Plate2 comments loading must reference loading2.gif')

  const plate2Wxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.wxss'), 'utf8')
  assert.ok(plate2Wxss.includes('.comment-loading-img'), 'Plate2 must define .comment-loading-img style')
  assert.ok(plate2Wxss.includes('width: 36rpx;'), 'Plate2 comment-loading-img must match 36rpx')
})

test('Loading2.gif: 首页加载帖子时展示加载图标动图', () => {
  const indexWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/index/index.wxml'), 'utf8')
  const indexJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/index/index.js'), 'utf8')

  assert.ok(indexWxml.includes('class="home-posts-loading"'), '首页帖子容器必须包含 home-posts-loading 动图区块')
  assert.ok(indexWxml.includes('wx:if="{{isPostsLoading && ss_xx.length === 0}}"'), '加载帖子且列表为空时必须展示加载动图')
  assert.match(indexJs, /isPostsLoading:\s*true/, '首页初始化与刷新时必须激活 isPostsLoading')
})
