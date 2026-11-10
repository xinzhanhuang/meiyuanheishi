const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

test('Comment Menu Double Modal Fix - 彻底根除长按评论双弹窗', () => {
  const plate2Wxml = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8');
  assert.ok(!plate2Wxml.includes('<mp-actionSheet'), 'plate2.wxml 不得残留 mp-actionSheet 标签');

  const setWxml = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/my/set/set.wxml'), 'utf8');
  assert.ok(!setWxml.includes('<mp-actionSheet'), 'set.wxml 不得残留 mp-actionSheet 标签');

  const plate2Comments = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/utils/plate2-comments.js'), 'utf8');
  assert.ok(plate2Comments.includes('wx.showActionSheet'), 'plate2-comments.js 必须调用 wx.showActionSheet');
});

test('Scroll Ad Distinct Background - 滚动广告与通知条背景色区分', () => {
  const indexWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/index/index.wxss'), 'utf8');

  // 1. broadcastbox 校园通知/跑马灯广播条基础样式
  assert.ok(indexWxss.includes('.broadcastbox'), 'index.wxss 需定义 broadcastbox');

  // 2. container1 列表流轮播广告背景色彻底移除 #b9b9b9 土灰底色
  assert.ok(!indexWxss.includes('background-color: #b9b9b9'), 'index.wxss 必须移除 container1 的 #b9b9b9 土灰底色');
  assert.ok(indexWxss.includes('.container1') && indexWxss.includes('border-radius: 16rpx'), 'container1 必须具备卡片圆角');

  // 3. 广告角标与指示点属性
  const indexWxml = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/index/index.wxml'), 'utf8');
  assert.ok(indexWxml.includes('ad-badge'), 'index.wxml 需带有广告标识角标');
});
