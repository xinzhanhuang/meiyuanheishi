const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const THEME_JS_PATH = path.join(ROOT_DIR, 'miniprogram/utils/theme.js');
const THEME_BEHAVIOR_PATH = path.join(ROOT_DIR, 'miniprogram/utils/theme-behavior.js');
const SET_WXML_PATH = path.join(ROOT_DIR, 'miniprogram/pages/my/set/set.wxml');
const SET_JS_PATH = path.join(ROOT_DIR, 'miniprogram/pages/my/set/set.js');
const PLATE2_WXSS_PATH = path.join(ROOT_DIR, 'miniprogram/pages/plate2/plate2.wxss');
const POSTS_WXSS_PATH = path.join(ROOT_DIR, 'miniprogram/styles/posts.wxss');
const TABS_WXSS_PATH = path.join(ROOT_DIR, 'miniprogram/zujian/Tabs/Tabs.wxss');

test('Theme Color System - 核心服务与色卡定义规范', (t) => {
  assert.ok(fs.existsSync(THEME_JS_PATH), 'theme.js 核心服务必须存在');
  const themeService = require('../miniprogram/utils/theme');

  // 1. 预设色卡完整性
  assert.ok(Array.isArray(themeService.PRESET_THEMES), 'PRESET_THEMES 必须为数组');
  assert.equal(themeService.PRESET_THEMES.length, 30, '必须提供全部 30 款朵朵同款精选预设主题');

  const presetIds = themeService.PRESET_THEMES.map(p => p.id);
  assert.ok(presetIds.includes('meiyuan_blue'), '必须包含默认梅院蓝');
  assert.ok(presetIds.includes('duoduo_pink'), '必须包含朵朵初恋粉');
  assert.ok(presetIds.includes('sunset_orange'), '必须包含活力橙');
  assert.ok(presetIds.includes('mint_green'), '必须包含薄荷绿');
  assert.ok(presetIds.includes('dark_gold'), '必须包含暗金黑');
  assert.ok(presetIds.includes('theme_icecream'), '必须包含清凉一夏');
  assert.ok(presetIds.includes('theme_sushi'), '必须包含爱吃寿司');
  assert.ok(presetIds.includes('theme_break'), '必须包含岁岁平安');
  assert.ok(presetIds.includes('theme_simple_warm'), '必须包含极简暖');
  assert.ok(presetIds.includes('theme_simple_cold'), '必须包含极简冷');

  // 2. 每个色卡必须具备完备的字段
  for (const preset of themeService.PRESET_THEMES) {
    assert.ok(preset.id, '主题必须有 id');
    assert.ok(preset.name, '主题必须有 name');
    assert.ok(preset.primary && preset.primary.startsWith('#'), '主题 primary 必须为合法 HEX 色值');
    assert.ok(preset.primaryLight, '主题必须有浅色底 primaryLight');
    assert.ok(preset.tabSelected, '主题必须有 tabSelected');
    assert.ok(preset.navBg, '主题必须有 navBg');
    assert.ok(['black', 'white'].includes(preset.navText), '主题 navText 必须为 black 或 white');
  }

  // 3. 兜底回退机制
  const fallback = themeService.getThemeById('unknown_invalid_id');
  assert.equal(fallback.id, 'meiyuan_blue', '非法 ID 查询必须安全回退至默认梅院蓝');

  const pink = themeService.getThemeById('duoduo_pink');
  assert.equal(pink.name, '初恋粉', '正确根据 ID 获取主题');
});

test('Theme Color System - CSS 变量生成与 Storage 读写切换', (t) => {
  const themeService = require('../miniprogram/utils/theme');

  // Mock 全局 wx
  const storageMap = {};
  let lastTabBarStyle = null;
  let lastNavBarColor = null;
  const lastTabBarItems = {};

  global.wx = {
    getStorageSync(key) {
      return storageMap[key];
    },
    setStorageSync(key, val) {
      storageMap[key] = val;
    },
    setTabBarStyle(options) {
      lastTabBarStyle = options;
    },
    setTabBarItem(options) {
      lastTabBarItems[options.index] = options;
    },
    setNavigationBarColor(options) {
      lastNavBarColor = options;
    }
  };

  // 1. 生成 CSS 变量
  const cssVars = themeService.getThemeCssVariables(themeService.getThemeById('duoduo_pink'));
  assert.ok(cssVars.includes('--color-primary: #ec7a77'), 'CSS 变量必须包含 --color-primary');
  assert.ok(cssVars.includes('--ui-primary: #ec7a77'), 'CSS 变量必须包含 --ui-primary');
  assert.ok(cssVars.includes('--ui-primary-light: #fdf2f2'), 'CSS 变量必须包含 --ui-primary-light');

  // 2. 初始读取默认主题
  const initialTheme = themeService.getCurrentTheme();
  assert.equal(initialTheme.id, 'meiyuan_blue', '默认在无缓存时应返回梅院蓝');

  // 3. 订阅与切换主题
  let notifiedTheme = null;
  const unsubscribe = themeService.subscribeThemeChange((newTheme) => {
    notifiedTheme = newTheme;
  });

  const switched = themeService.setTheme('duoduo_pink');
  assert.equal(switched.id, 'duoduo_pink');
  assert.equal(storageMap[themeService.THEME_STORAGE_KEY], 'duoduo_pink', '主题 ID 应写入 storage');
  assert.equal(notifiedTheme && notifiedTheme.id, 'duoduo_pink', '订阅者必须收到主题切换通知');
  assert.equal(lastTabBarStyle && lastTabBarStyle.selectedColor, '#ec7a77', 'TabBar 选中色必须动态调用');
  assert.equal(lastNavBarColor && lastNavBarColor.backgroundColor, '#ec7a77', '原生导航栏色彩必须联动');

  // 4. 验证 TabBar 3个图标（首页/消息/我的）跟随主题色联动切换为粉色
  assert.equal(lastTabBarItems[0] && lastTabBarItems[0].selectedIconPath, 'images/tabBar/tab_btn_alumni_pink.png', '首页高亮图标必须切换为粉色');
  assert.equal(lastTabBarItems[1] && lastTabBarItems[1].selectedIconPath, 'images/tabBar/tab_btn_message_pink.png', '消息高亮图标必须切换为粉色');
  assert.equal(lastTabBarItems[2] && lastTabBarItems[2].selectedIconPath, 'images/tabBar/tab_btn_my_pink.png', '我的高亮图标必须切换为粉色');

  // 5. 切换到活力橙验证图标随之变为橙色
  unsubscribe();
  themeService.setTheme('sunset_orange');
  assert.equal(lastTabBarItems[0] && lastTabBarItems[0].selectedIconPath, 'images/tabBar/tab_btn_alumni_orange.png', '首页高亮图标必须切换为橙色');
  assert.equal(lastTabBarItems[1] && lastTabBarItems[1].selectedIconPath, 'images/tabBar/tab_btn_message_orange.png', '消息高亮图标必须切换为橙色');
  assert.equal(lastTabBarItems[2] && lastTabBarItems[2].selectedIconPath, 'images/tabBar/tab_btn_my_orange.png', '我的高亮图标必须切换为橙色');
  assert.equal(notifiedTheme.id, 'duoduo_pink', '取消订阅后不应再触发旧监听');

  // 6. 切换到新增的“清凉一夏”与“爱吃寿司”验证全链路无缝
  themeService.setTheme('theme_icecream');
  assert.equal(lastTabBarItems[0] && lastTabBarItems[0].selectedIconPath, 'images/tabBar/tab_btn_alumni_icecream.png');
  assert.equal(lastNavBarColor && lastNavBarColor.backgroundColor, '#5eb7e8');

  themeService.setTheme('theme_sushi');
  assert.equal(lastTabBarItems[2] && lastTabBarItems[2].selectedIconPath, 'images/tabBar/tab_btn_my_sushi.png');
  assert.equal(lastNavBarColor && lastNavBarColor.backgroundColor, '#2a366b');

  // 清理 mock
  delete global.wx;
});

test('Theme Color System - 关键页面与组件样式联动检查', (t) => {
  // 1. 设置页 (pages/my/settings/settings) 提供主题切换入口，个人信息页 (pages/my/set/set) 已移除重复外观主题栏且开关跟随主题色
  const settingsWxml = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/my/settings/settings.wxml'), 'utf8');
  assert.ok(settingsWxml.includes('openThemeDrawer'), '设置页必须包含外观主题入口');
  assert.ok(settingsWxml.includes('showThemeDrawer'), '设置页必须包含主题切换弹窗/抽屉');

  const setWxml = fs.readFileSync(SET_WXML_PATH, 'utf8');
  assert.ok(!setWxml.includes('openThemeModal'), '个人信息页已移除重复的外观主题入口');
  assert.ok(!setWxml.includes('#5a85ea'), '个人信息页开关不再写死蓝色 #5a85ea，跟随主题色');

  const setJs = fs.readFileSync(SET_JS_PATH, 'utf8');
  assert.ok(setJs.includes('selectTheme'), '设置页 JS 必须包含 selectTheme 方法');

  // 2. 吸顶热帖条（plate2.wxss）保持经典浅蓝色不变色 & 板块标签恢复经典蓝色不变色
  const plate2Wxss = fs.readFileSync(PLATE2_WXSS_PATH, 'utf8');
  assert.match(plate2Wxss, /\.detail-hot-strip-bar\s*\{[\s\S]*?background:\s*#f0f7ff;/, '帖子详情热帖通栏背景必须保持经典浅蓝 #f0f7ff 不变');
  assert.match(plate2Wxss, /\.topic-tag\s*\{[\s\S]*?background-color:\s*#d8ecff/, '帖子详情板块标签保持经典蓝色底色不变');
  assert.match(plate2Wxss, /\.topic-tag\s*\{[\s\S]*?color:\s*rgb\(94,\s*118,\s*255\)/, '帖子详情板块标签保持经典蓝色文字');

  // 3. 首页帖子卡片分类标签（posts.wxss）保持经典蓝色不变色
  const postsWxss = fs.readFileSync(POSTS_WXSS_PATH, 'utf8');
  assert.match(postsWxss, /\.topic-tag\s*\{[\s\S]*?background-color:\s*#d8ecff/, '首页分类板块标签保持经典蓝色底色不变');
  assert.match(postsWxss, /\.topic-tag\s*\{[\s\S]*?color:\s*rgb\(94,\s*118,\s*255\)/, '首页分类板块标签保持经典蓝色文字');

  // 4. 发帖按钮随主题色联动
  const indexWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/index/index.wxss'), 'utf8');
  const postWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/package-post/pages/post/post.wxss'), 'utf8');
  assert.match(indexWxss, /\.moveview\s*\{[\s\S]*?var\(--color-primary/, '首页悬浮发帖按钮必须联动主题主色');
  assert.match(postWxss, /\.duo-large-publish-btn\s*\{[\s\S]*?var\(--ui-primary/, '发帖页面主发布按钮必须联动主题主色');
  assert.match(postWxss, /\.submitsend\s*\{[\s\S]*?var\(--color-primary/, '派单提交按钮必须联动主题主色');

  // 5. 8 个核心页面顶部导航栏主题联动覆盖检查
  const targetPages = [
    { file: 'miniprogram/pages/plate4/plate4.js', name: 'plate4 (校内搜索)' },
    { file: 'miniprogram/pages/search-result/search-result.js', name: 'search-result (搜索结果)' },
    { file: 'miniprogram/pages/zuiretiezi/zuiretiezi.js', name: 'zuiretiezi (黑市热榜)' },
    { file: 'miniprogram/pages/index/index.js', name: 'index (首页)' },
    { file: 'miniprogram/pages/message/xiaoxi/xiaoxi.js', name: 'xiaoxi (消息详情)' },
    { file: 'miniprogram/pages/my/about/about.js', name: 'about (关于黑市)' },
    { file: 'miniprogram/package-post/pages/post/post.js', name: 'post (发布页面)' },
    { file: 'miniprogram/pages/plate3/plate3.js', name: 'plate3 (我的发布)' }
  ];

  for (const item of targetPages) {
    const content = fs.readFileSync(path.join(ROOT_DIR, item.file), 'utf8');
    assert.ok(
      content.includes('applyNavigationBarColor') || content.includes('applyThemeToPage'),
      `${item.name} 页面必须在 onShow 中接入导航栏主题色彩联动`
    );
  }
});
