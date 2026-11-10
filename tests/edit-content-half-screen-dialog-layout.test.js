const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('plate2 edit dialog must have bottom full-width button and no header/title/down-arrow', () => {
  const content = fs.readFileSync(path.join(root, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8');

  // 1. slide-icon exists as direct handle
  assert.match(content, /<view class="weui-half-screen-dialog[^"]*">\s*<!-- 顶部居中指示把手/);
  assert.ok(content.includes('weui-half-screen-dialog__slide-icon'));

  // 2. No small title "修改内容"
  assert.ok(!content.includes('<strong class="weui-half-screen-dialog__title">修改内容</strong>'));

  // 3. No top down-arrow icon in dialog
  assert.ok(!content.includes('weui-icon-slide-down'));

  // 4. No old header flex block
  assert.ok(!content.includes('weui-half-screen-dialog__hd'));

  // 5. Must have bottom footer with full-width submit button
  assert.ok(content.includes('edit-dialog-footer'));
  assert.ok(content.includes('edit-btn-submit'));
  assert.match(content, /<button class="edit-btn-submit"[^>]*>完成<\/button>/);

  // 6. Compact body without extra padding
  assert.ok(content.includes('style="padding: 0; height: auto; flex: none;"'));
});

test('common.wxss must define centered slide-icon and bottom full-width submit button styles', () => {
  const content = fs.readFileSync(path.join(root, 'miniprogram/styles/common.wxss'), 'utf8');

  assert.ok(content.includes('.weui-half-screen-dialog__slide-icon'));
  assert.ok(content.includes('position: relative !important'));
  assert.ok(content.includes('.edit-dialog-footer'));
  assert.ok(content.includes('.edit-btn-submit'));
  assert.ok(content.includes('width: 100% !important'));
  assert.ok(content.includes('border-radius: var(--ui-btn-radius-lg, 16rpx) !important') || content.includes('border-radius: 16rpx !important'));
  assert.ok(content.includes('min-height: auto !important'));
  assert.ok(content.includes('flex: initial !important'));
  assert.ok(content.includes('padding-top: 24rpx !important'));
});
