const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const TOKENS_PATH = path.join(ROOT_DIR, 'miniprogram/styles/tokens.wxss');
const COMMON_PATH = path.join(ROOT_DIR, 'miniprogram/styles/common.wxss');
const APP_WXSS_PATH = path.join(ROOT_DIR, 'miniprogram/app.wxss');

test('UI Design System V1 - tokens.wxss 规范检查', (t) => {
  assert.ok(fs.existsSync(TOKENS_PATH), 'tokens.wxss 必须存在');
  const content = fs.readFileSync(TOKENS_PATH, 'utf8');

  // 1. 挂载在 page 根选择器
  assert.match(content, /page\s*\{/, '必须将 CSS 变量挂载在 page 选择器下');

  // 2. 核心色彩变量
  const requiredColors = [
    '--ui-primary',
    '--ui-primary-hover',
    '--ui-primary-light',
    '--ui-accent',
    '--ui-success',
    '--ui-warning',
    '--ui-danger',
  ];
  for (const token of requiredColors) {
    assert.ok(content.includes(token), `tokens.wxss 应包含色彩变量: ${token}`);
  }

  // 3. 背景与表面变量
  const requiredSurfaces = [
    '--ui-bg-page',
    '--ui-bg-card',
    '--ui-bg-input',
    '--ui-mask',
  ];
  for (const token of requiredSurfaces) {
    assert.ok(content.includes(token), `tokens.wxss 应包含表面变量: ${token}`);
  }

  // 4. 文字与边框
  const requiredTypography = [
    '--ui-text-title',
    '--ui-text-main',
    '--ui-text-secondary',
    '--ui-text-muted',
    '--ui-border',
  ];
  for (const token of requiredTypography) {
    assert.ok(content.includes(token), `tokens.wxss 应包含文字/边框变量: ${token}`);
  }

  // 5. 间距、字号、圆角、高度与层级
  const requiredMetrics = [
    '--ui-space-sm',
    '--ui-space-md',
    '--ui-font-base',
    '--ui-font-md',
    '--ui-radius-md',
    '--ui-radius-lg',
    '--ui-height-md',
    '--ui-z-mask',
    '--ui-z-dialog',
  ];
  for (const token of requiredMetrics) {
    assert.ok(content.includes(token), `tokens.wxss 应包含度量变量: ${token}`);
  }
});

test('UI Design System V1 - common.wxss 基础公共类检查', (t) => {
  assert.ok(fs.existsSync(COMMON_PATH), 'common.wxss 必须存在');
  const content = fs.readFileSync(COMMON_PATH, 'utf8');

  // 1. 核心类名全部以 ui- 前缀开头，防止冲突
  const requiredClasses = [
    '.ui-btn',
    '.ui-btn-primary',
    '.ui-btn-secondary',
    '.ui-btn-danger',
    '.ui-btn-sm',
    '.ui-btn-md',
    '.ui-btn-lg',
    '.ui-input',
    '.ui-textarea',
    '.ui-mask',
    '.ui-dialog',
    '.ui-dialog-title',
    '.ui-dialog-body',
    '.ui-dialog-footer',
    '.ui-sheet',
    '.ui-sheet-header',
    '.ui-sheet-body',
    '.ui-ellipsis-1',
    '.ui-ellipsis-2',
    '.ui-ellipsis-4',
    '.ui-safe-bottom',
  ];
  for (const cls of requiredClasses) {
    assert.ok(content.includes(cls), `common.wxss 必须提供类名: ${cls}`);
  }

  // 2. 微信原生 WXSS 语法规范：不应包含非法的大括号嵌套（除标准伪类与媒体查询外）
  assert.ok(!content.includes('& {'), 'common.wxss 不得包含预编译器非法语法');
});

test('UI Design System V1 - app.wxss 集成与历史兼容', (t) => {
  assert.ok(fs.existsSync(APP_WXSS_PATH), 'app.wxss 必须存在');
  const content = fs.readFileSync(APP_WXSS_PATH, 'utf8');

  // 1. 确认已正确 import
  assert.match(content, /@import\s+['"]\/styles\/tokens\.wxss['"];/, 'app.wxss 必须导入 tokens.wxss');
  assert.match(content, /@import\s+['"]\/styles\/common\.wxss['"];/, 'app.wxss 必须导入 common.wxss');

  // 2. 确认保留原有历史 CSS 变量与已有历史类名
  const legacyVariables = [
    '--color-primary',
    '--color-user',
    '--color-card',
    '--color-background',
    '--color-border',
  ];
  for (const token of legacyVariables) {
    assert.ok(content.includes(token), `app.wxss 必须完整保留历史变量: ${token}`);
  }

  const legacyClasses = ['.bankuai1', '.bankuaiimg', '.wai23'];
  for (const cls of legacyClasses) {
    assert.ok(content.includes(cls), `app.wxss 必须完整保留历史类名: ${cls}`);
  }
});
