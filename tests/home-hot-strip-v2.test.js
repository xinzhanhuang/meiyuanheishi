const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const indexWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxml'), 'utf8')
const indexWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxss'), 'utf8')
const rankImgDir = path.join(__dirname, '../miniprogram/images/rank')

test('1. Duoduo original hot card structure and slow smooth swiper properties', () => {
  assert.ok(indexWxml.includes('class="top-hot-card-wrap'), 'Should define top-hot-card-wrap class')
  assert.ok(indexWxml.includes('wx:if="{{ss_xx1 && ss_xx1.length > 0}}"'), 'Should conditionally render only when hot posts exist')
  assert.ok(indexWxml.includes('class="hot-list-wrap"'), 'Should define hot-list-wrap container')
  assert.ok(indexWxml.includes('class="hot-list-swiper'), 'Should have hot-list-swiper class')
  assert.ok(indexWxml.includes('vertical="true"'), 'Swiper must scroll vertically')
  assert.ok(indexWxml.includes('autoplay="{{ss_xx1.length > 1}}"'), 'Autoplay should activate only when more than 1 post')
  assert.ok(indexWxml.includes('circular="{{ss_xx1.length > 1}}"'), 'Circular loop should activate only when more than 1 post')
  assert.ok(indexWxml.includes('interval="3000"'), 'Swiper interval should be 3000ms')
  assert.ok(indexWxml.includes('duration="1000"'), 'Swiper duration should be 1000ms for slow smooth vertical scrolling')
})

test('2. Duoduo original left prominent orange-red badge with circular arrow and full card zuiretiezi navigation', () => {
  assert.ok(indexWxml.includes('class="top-hot-left-badge'), 'Should render prominent left badge')
  assert.ok(indexWxml.includes('全校热帖'), 'Should display 全校热帖 title')
  assert.ok(indexWxml.includes('top-hot-badge-arrow'), 'Should render circular arrow badge')
  assert.ok(indexWxml.includes('bindtap="zuiretiezi"'), 'Left badge must navigate to full hot list via zuiretiezi')
  assert.ok(indexWxml.includes('top-hot-card-wrap hot-strip-container" hidden="{{search}}" wx:if="{{ss_xx1 && ss_xx1.length > 0}}" bindtap="zuiretiezi"'), 'Whole hot card container should navigate to hot list')
})

test('3. Duoduo item ranking, 2-line content display and hot list interaction', () => {
  assert.ok(indexWxml.includes('catchtap="zuiretiezi"'), 'Clicking anywhere in items should navigate to zuiretiezi hot rank')
  assert.ok(indexWxml.includes('data-id="{{item0._id}}"'), 'Must pass post id')
  assert.ok(indexWxml.includes('item-hot-index'), 'Must format ranking numbers')
  assert.ok(indexWxml.includes('hot-item-content'), 'Must render post title')
  assert.ok(indexWxml.includes('hot-item-reading'), 'Must render reading/viewer count')
  assert.ok(indexWxml.includes('人阅读'), 'Must display 人阅读 matching screenshot')
  assert.ok(indexWxml.includes('hot-content-flow'), 'Must wrap title and ranking in continuous text flow')
  assert.ok(indexWxml.includes('formatHotPostTitle') || indexWxml.includes('getHotPostLine1'), 'Must use formatHotPostTitle or getHotPostLine1 to prevent text overlapping with reading count')
})

test('4. Duoduo WXSS styling specifications: red outline border, inline ranking and 2-line truncation', () => {
  assert.ok(indexWxss.includes('.top-hot-card-wrap'), 'Should style .top-hot-card-wrap')
  assert.ok(indexWxss.includes('border: 2rpx solid rgba(235, 65, 50,'), 'Card should have soft red outline border')
  assert.ok(indexWxss.includes('height: 120rpx'), 'Container height should be 120rpx matching duoduo')
  assert.ok(indexWxss.includes('width: 146rpx'), 'Left badge width should be 146rpx')
  assert.ok(indexWxss.includes('linear-gradient(135deg, #ff643b 0%, #eb4132 100%)'), 'Left badge must use duoduo warm orange-red gradient')
  assert.ok(indexWxss.includes('top-hot-badge-arrow'), 'Should style circular arrow badge')
  assert.ok(indexWxss.includes('item-hot-index'), 'Should style ranking numbers')
  assert.ok(indexWxss.includes('text-overflow: ellipsis'), 'Title should truncate with ellipsis')
  assert.ok(indexWxss.includes('-webkit-line-clamp: 2'), 'Title should display 2 lines')
  assert.ok(indexWxss.includes('.hot-item-reading'), 'Should style reading count')
})

test('5. Hot strip and publishing banner width alignment and non-overlapping layer verification', () => {
  // 1. 全校热帖卡片宽度与帖子严格对齐 (width: 96%)
  assert.match(indexWxss, /\.top-hot-card-wrap[^}]*width:\s*96%/s, '全校热帖必须使用与帖子卡片一致的 96% 宽度')

  // 2. 正在发布进度条宽度与帖子严格对齐 (width: 96%, left: 15rpx)
  assert.match(indexWxss, /\.publish-progress-card[^}]*width:\s*96%/s, '发布进度条必须使用与帖子卡片一致的 96% 宽度')
  assert.match(indexWxss, /\.publish-progress-card[^}]*left:\s*15rpx/s, '发布进度条左右对齐位置必须与帖子卡片一致')

  // 3. 发布进度条层级高于悬浮条，防止被遮挡 (z-index: 1001 > container 990)
  assert.match(indexWxss, /\.publish-progress-card[^}]*z-index:\s*1001/s, '发布进度条层级必须达到 1001 防止被悬浮条遮挡')

  // 4. 热帖小蓝条在发布卡片显示时主动避让
  assert.match(indexWxml, /hidden="\{\{!yincang\s*\|\|\s*publishBanner\.visible\}\}"/, '热帖小蓝条在正在发布帖子时必须主动避让不遮挡')
})
