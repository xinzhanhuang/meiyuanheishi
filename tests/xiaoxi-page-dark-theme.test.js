const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

test('Xiaoxi Page Theme - 消息中心二级页纯正浅色通透且 dark.wxss 已剥离下线', () => {
  const xiaoxiWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/message/xiaoxi/xiaoxi.wxss'), 'utf8');
  const appWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/app.wxss'), 'utf8');

  // 1. xiaoxi.wxss 中 page 与 xiaoxi-page 必须设置 min-height: 100vh，避免空状态露底断层
  assert.ok(xiaoxiWxss.includes('.xiaoxi-page') && xiaoxiWxss.includes('min-height: 100vh'), 'xiaoxi-page 必须撑满全屏 min-height: 100vh');
  assert.ok(xiaoxiWxss.includes('page') && xiaoxiWxss.includes('min-height: 100vh'), 'page 必须确保 min-height: 100vh');

  // 2. app.wxss 中必须彻底移除 dark.wxss 的引入
  assert.ok(!appWxss.includes("styles/dark.wxss"), 'app.wxss 绝不应再引入 dark.wxss');
});
