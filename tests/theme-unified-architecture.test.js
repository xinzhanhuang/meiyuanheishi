const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');

test('Theme Unified Architecture - 1. 源头 CSS 变量体系对齐 (tokens.wxss & getThemeCssVariables)', () => {
  const tokensWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/styles/tokens.wxss'), 'utf8');
  const appWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/app.wxss'), 'utf8');
  const themeService = require('../miniprogram/utils/theme');

  // 1. tokens.wxss 必须同时定义 --ui-* 与 --color-* 核心语义变量
  const requiredTokens = [
    '--ui-bg-page',
    '--ui-bg-card',
    '--ui-bg-input',
    '--ui-text-title',
    '--ui-text-main',
    '--ui-text-secondary',
    '--ui-text-muted',
    '--ui-border',
    '--color-bg',
    '--color-background',
    '--color-card',
    '--color-sub-bg',
    '--color-text-title',
    '--color-text',
    '--color-text-secondary',
    '--color-text-muted',
    '--color-border'
  ];
  for (const token of requiredTokens) {
    assert.ok(tokensWxss.includes(token), `tokens.wxss 必须包含核心语义变量 ${token}`);
  }

  assert.ok(appWxss.includes('--color-bg:'), 'app.wxss 必须包含 --color-bg');
  assert.ok(appWxss.includes('--color-sub-bg:'), 'app.wxss 必须包含 --color-sub-bg');

  // 2. getThemeCssVariables 必须输出 --color-* 与 --ui-* 核心语义变量，穿透所有自定义组件
  const storageMap = {};
  global.wx = {
    getStorageSync: (k) => storageMap[k],
    setStorageSync: (k, v) => { storageMap[k] = v; },
    setTabBarStyle() {},
    setTabBarItem() {},
    setNavigationBarColor() {}
  };

  const cssVars = themeService.getThemeCssVariables();
  for (const token of requiredTokens) {
    assert.ok(cssVars.includes(`${token}:`), `CSS 变量必须输出 ${token}`);
  }

  assert.equal(themeService.isDarkMode(), false, '系统锁定纯粹浅色模式');
  delete global.wx;
});

test('Theme Unified Architecture - 2. 全局 Page 生命周期自动注入 (installGlobalPageThemeHook)', () => {
  const themeService = require('../miniprogram/utils/theme');
  const storageMap = { [themeService.APPEARANCE_STORAGE_KEY]: 'dark' };

  global.wx = {
    getStorageSync: (k) => storageMap[k],
    setStorageSync: (k, v) => { storageMap[k] = v; },
    setTabBarStyle() {},
    setTabBarItem() {},
    setNavigationBarColor() {}
  };

  themeService.setAppearanceMode('dark');

  let capturedConfig = null;
  global.Page = function (cfg) {
    capturedConfig = cfg;
  };

  themeService.installGlobalPageThemeHook();
  assert.equal(global.Page.__themeHookInstalled, true, '全局 Page Hook 必须标记已安装');

  let customOnLoadCalled = false;
  let customOnShowCalled = false;

  // 模拟一个未手动编写 applyThemeToPage 的页面
  global.Page({
    data: {},
    onLoad(opts) {
      customOnLoadCalled = opts && opts.fromTest === true;
    },
    onShow() {
      customOnShowCalled = true;
    }
  });

  const pageInstance = {
    data: {},
    setData(patch) {
      Object.assign(this.data, patch);
    }
  };

  capturedConfig.onLoad.call(pageInstance, { fromTest: true });
  assert.equal(customOnLoadCalled, true, '页面原有的 onLoad 逻辑必须正常执行');
  assert.equal(pageInstance.data.isDark, false, '全局 Hook 必须在 onLoad 自动注入 isDark=false');
  assert.ok(pageInstance.data.themeStyle.includes('--color-card: #ffffff'), '全局 Hook 必须在 onLoad 自动注入标准浅色 themeStyle');

  capturedConfig.onShow.call(pageInstance);
  assert.equal(customOnShowCalled, true, '页面原有的 onShow 逻辑必须正常执行');
  assert.equal(pageInstance.data.isDark, false, '全局 Hook 必须在 onShow 保持浅色 isDark=false');

  delete global.Page;
  delete global.wx;
});

test('Theme Unified Architecture - 3. 自定义组件 Shadow DOM 跨边界 CSS 变量穿透', () => {
  const postItemWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/components/post-item/post-item.wxss'), 'utf8');
  const postsWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/styles/posts.wxss'), 'utf8');
  const voteBoxWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/components/vote-box/vote-box.wxss'), 'utf8');

  // 1. post-item 评论区与派单详情使用 CSS 变量穿透
  assert.ok(postItemWxss.includes('var(--color-sub-bg'), 'post-item.wxss 评论区/子块必须接入 --color-sub-bg 变量');
  assert.ok(postsWxss.includes('var(--color-sub-bg'), 'posts.wxss 列表评论框必须接入 --color-sub-bg 变量');

  // 2. vote-box 投票组件根容器变量映射到全局语义变量
  assert.ok(voteBoxWxss.includes('--bg-2: var(--color-sub-bg'), 'vote-box.wxss 必须将 --bg-2 映射到全局 --color-sub-bg');
  assert.ok(voteBoxWxss.includes('--bg-3: var(--color-card'), 'vote-box.wxss 必须将 --bg-3 映射到全局 --color-card');
  assert.ok(voteBoxWxss.includes('--color-text-base: var(--color-text-title'), 'vote-box.wxss 必须将 --color-text-base 映射到全局 --color-text-title');

  // 3. post-more-modal 更多操作弹窗自定义组件使用全局语义变量穿透 Shadow DOM
  const postMoreModalWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/components/post-more-modal/post-more-modal.wxss'), 'utf8');
  assert.ok(postMoreModalWxss.includes('var(--color-card'), 'post-more-modal.wxss 面板必须使用 --color-card 变量');
  assert.ok(postMoreModalWxss.includes('var(--color-sub-bg'), 'post-more-modal.wxss 操作卡片必须使用 --color-sub-bg 变量');
});

test('Theme Unified Architecture - 4. 核心业务页面 <page-meta> 与 theme-dark 闭合检查', () => {
  const corePages = [
    'miniprogram/pages/index/index.wxml',
    'miniprogram/pages/plate1/plate1.wxml',
    'miniprogram/pages/plate2/plate2.wxml',
    'miniprogram/pages/plate3/plate3.wxml',
    'miniprogram/pages/plate4/plate4.wxml',
    'miniprogram/pages/search-result/search-result.wxml',
    'miniprogram/pages/zuiretiezi/zuiretiezi.wxml',
    'miniprogram/package-post/pages/post/post.wxml',
    'miniprogram/package-post/pages/post/select-topic/select-topic.wxml',
    'miniprogram/package-post/pages/post/audit-detail/audit-detail.wxml',
    'miniprogram/pages/school-selector/school-selector.wxml',
    'miniprogram/pages/school-home/school-home.wxml',
    'miniprogram/pages/school-petition/school-petition.wxml',
    'miniprogram/pages/message/index/index.wxml',
    'miniprogram/pages/message/xiaoxi/xiaoxi.wxml',
    'miniprogram/pages/my/wd/wd.wxml',
    'miniprogram/pages/my/set/set.wxml',
    'miniprogram/pages/my/about/about.wxml',
    'miniprogram/pages/my/community-guidelines/community-guidelines.wxml',
    'miniprogram/pages/my/campus-auth/campus-auth.wxml',
    'miniprogram/pages/my/appeal/appeal.wxml',
    'miniprogram/pages/user-home/user-home.wxml',
    'miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'
  ];

  for (const relPath of corePages) {
    const wxml = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
    assert.ok(wxml.includes('<page-meta') && wxml.includes('themeStyle'), `${relPath} 必须挂载 <page-meta page-style="{{themeStyle}}" />`);
    assert.ok(wxml.includes('theme-dark'), `${relPath} 必须绑定 theme-dark 类名`);
  }
});

test('Theme Unified Architecture - 5. 深色模式样式已彻底剥离下线', () => {
  const appWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/app.wxss'), 'utf8');
  assert.ok(!appWxss.includes('styles/dark.wxss'), 'app.wxss 绝不应再引入 dark.wxss');
});
