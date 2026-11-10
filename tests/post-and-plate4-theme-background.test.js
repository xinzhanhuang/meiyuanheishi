const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

test('Post & Plate4 Theme Background - 1. plate4 搜索分类大组标头结构完整', () => {
  const plate4Wxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/plate4/plate4.wxss'), 'utf8');

  // plate4.wxss 中包含 group-title 样式
  assert.ok(plate4Wxss.includes('.group-title'), 'plate4.wxss 必须包含 group-title 适配');
  assert.ok(plate4Wxss.includes('.group-title-arrow'), 'plate4.wxss 必须包含箭头折角适配');
});

test('Post & Plate4 Theme Background - 2. package-post 发帖页面画布平滑一体', () => {
  const postWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/package-post/pages/post/post.wxss'), 'utf8');

  // 必须对输入框和画布做统一色值平滑处理
  assert.ok(postWxss.includes('.duo-post-topic-bar'), 'post.wxss 必须包含话题条适配');
  assert.ok(postWxss.includes('.duo-post-textarea'), 'post.wxss 必须包含输入框适配');
});
