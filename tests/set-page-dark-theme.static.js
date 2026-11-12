const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

test('Set Page Theme - 个人信息页规范卡片与单元格浅色样式', () => {
  const setWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/my/set/set.wxss'), 'utf8');
  const appWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/app.wxss'), 'utf8');

  // 验证基础卡片与单元格结构完整
  assert.ok(setWxss.includes('.duo-card-group'), 'set.wxss 必须包含卡片组');
  assert.ok(setWxss.includes('.duo-cell-item'), 'set.wxss 必须包含单元格');
  assert.ok(setWxss.includes('.duo-cell-label'), 'set.wxss 必须包含文字标签');

  // 验证深色样式表不被全局加载
  assert.ok(!appWxss.includes('styles/dark.wxss'), 'app.wxss 绝不应引入 dark.wxss');
});
