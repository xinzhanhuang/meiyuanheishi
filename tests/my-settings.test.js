const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');

test('设置页面: 路由与入口配置检查', () => {
  // 1. 验证 app.json 页面注册
  const appJsonPath = path.join(projectRoot, 'miniprogram/app.json');
  assert.ok(fs.existsSync(appJsonPath), 'app.json 必须存在');
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  assert.ok(appJson.pages.includes('pages/my/settings/settings'), 'pages/my/settings/settings 必须在 app.json 中注册');

  // 2. 验证 wd 个人中心入口跳转
  const wdWxmlPath = path.join(projectRoot, 'miniprogram/pages/my/wd/wd.wxml');
  assert.ok(fs.existsSync(wdWxmlPath), 'wd.wxml 必须存在');
  const wdWxml = fs.readFileSync(wdWxmlPath, 'utf8');
  assert.match(wdWxml, /settings\/settings/, 'wd.wxml 必须包含 settings 页面跳转');
});

test('设置页面: 功能完整性与朵朵对齐检查', () => {
  const baseDir = path.join(projectRoot, 'miniprogram/pages/my/settings');
  const wxmlPath = path.join(baseDir, 'settings.wxml');
  const wxssPath = path.join(baseDir, 'settings.wxss');
  const jsPath = path.join(baseDir, 'settings.js');
  const jsonPath = path.join(baseDir, 'settings.json');

  assert.ok(fs.existsSync(wxmlPath), 'wxml 文件必须存在');
  assert.ok(fs.existsSync(wxssPath), 'wxss 文件必须存在');
  assert.ok(fs.existsSync(jsPath), 'js 文件必须存在');
  assert.ok(fs.existsSync(jsonPath), 'json 文件必须存在');

  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const js = fs.readFileSync(jsPath, 'utf8');

  // 1. 主题颜色收敛
  assert.match(wxml, /主题颜色/, 'wxml 必须包含主题颜色配置');
  assert.match(wxml, /drawer-mask/, 'wxml 必须包含调色盘抽屉');
  assert.match(js, /openThemeDrawer/, 'js 必须支持打开调色盘');
  assert.match(js, /selectTheme/, 'js 必须支持切换主题颜色');

  // 2. 收到消息震动
  assert.match(wxml, /收到消息震动/, 'wxml 必须包含收到消息震动行');
  assert.match(js, /messageVibrate/, 'js 必须管理 messageVibrate 状态');
  assert.match(js, /onToggleMessageVibrate/, 'js 必须包含震动开关切换处理');

  // 3. 清理本地缓存
  assert.match(wxml, /清理本地缓存/, 'wxml 必须包含清理本地缓存行');
  assert.match(js, /handleClearStorage/, 'js 必须包含清理缓存事件');

  // 4. 版本信息与检查更新
  assert.match(wxml, /检查新版本/, 'wxml 必须包含检查更新');
  assert.match(js, /handleCheckUpdate/, 'js 必须实现检查更新机制');

  // 5. 注销账号与退出登录
  assert.match(wxml, /注销账号/, 'wxml 必须包含注销账号高危项');
  assert.match(wxml, /退出登录/, 'wxml 必须包含退出登录项');
  assert.match(js, /handleDeleteAccount/, 'js 必须实现注销账号二次合规弹窗');
  assert.match(js, /handleLogout/, 'js 必须实现退出登录逻辑');
});

test('ThemeService: 深色模式已剥离并锁定为纯正浅色模式', () => {
  const themeService = require('../miniprogram/utils/theme');
  assert.equal(typeof themeService.getAppearanceMode, 'function', '必须导出 getAppearanceMode');
  assert.equal(typeof themeService.setAppearanceMode, 'function', '必须导出 setAppearanceMode');
  assert.equal(typeof themeService.isDarkMode, 'function', '必须导出 isDarkMode');
  assert.equal(themeService.APPEARANCE_STORAGE_KEY, 'settingThemeType', '存储键名对齐 settingThemeType');

  // 测试 setAppearanceMode 安全锁定 light
  const mode = themeService.setAppearanceMode('dark');
  assert.equal(mode, 'light', '深色模式下线后 setAppearanceMode 恒定返回 light');
  assert.equal(themeService.getAppearanceMode(), 'light');
  assert.equal(themeService.isDarkMode(), false);

  // 验证浅色模式下的 CSS 变量注入
  const lightVars = themeService.getThemeCssVariables();
  assert.match(lightVars, /--color-background:\s*#EDEDED/i, '必须注入浅灰背景变量');
  assert.match(lightVars, /--color-card:\s*#ffffff/, '必须注入纯白浅色卡片变量');
});

test('设置功能闭环: 消息震动联动闭环检查', () => {
  const settingsJsPath = path.join(projectRoot, 'miniprogram/pages/my/settings/settings.js');
  const settingsJs = fs.readFileSync(settingsJsPath, 'utf8');

  // 验证对 wx.setStorageSync('messageVibrate', ...) 的读写
  assert.match(settingsJs, /wx\.setStorageSync\('messageVibrate'/, '必须将震动状态写入 storage');
  assert.match(settingsJs, /wx\.getStorageSync\('messageVibrate'\)/, '必须在初始化时读取 storage 中的震动状态');
});

test('设置功能闭环: 退出登录与注销清理会话闭环检查', () => {
  const settingsJsPath = path.join(projectRoot, 'miniprogram/pages/my/settings/settings.js');
  const settingsJs = fs.readFileSync(settingsJsPath, 'utf8');

  // 验证退出登录与注销均调用 app.clearCurrentUser
  assert.match(settingsJs, /app\.clearCurrentUser/, '退出登录或注销必须调用 app.clearCurrentUser() 彻底清理运行态会话');
  assert.match(settingsJs, /wx\.removeStorageSync\('userInfo'\)/, '必须清理本地存储中的 userInfo');
});

test('深色模式清理与样式规范: 样式表与页面挂载校验', () => {
  // 1. 验证 app.wxss 绝不加载 dark.wxss
  const appWxssPath = path.join(projectRoot, 'miniprogram/app.wxss');
  const appWxss = fs.readFileSync(appWxssPath, 'utf8');
  assert.ok(!appWxss.includes("styles/dark.wxss"), 'app.wxss 绝不应再引入 /styles/dark.wxss');

  // 2. 验证 app.json 不开启 darkmode: true
  const appJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'miniprogram/app.json'), 'utf8'));
  assert.ok(!appJson.darkmode, 'app.json 不应开启 darkmode: true');

  // 3. 验证 settings 页面分组卡片使用统一 .group-card 容器控制圆角
  const settingsWxml = fs.readFileSync(path.join(projectRoot, 'miniprogram/pages/my/settings/settings.wxml'), 'utf8');
  const settingsWxss = fs.readFileSync(path.join(projectRoot, 'miniprogram/pages/my/settings/settings.wxss'), 'utf8');
  assert.match(settingsWxml, /class="group-card"/, 'settings.wxml 每个分组必须使用 .group-card 包裹功能栏');
  assert.match(settingsWxss, /\.group-card\s*\{[\s\S]*?border-radius:\s*20rpx;[\s\S]*?overflow:\s*hidden;/, 'settings.wxss .group-card 必须统一设置 20rpx 圆角与 overflow: hidden');

  // 4. 验证 plate2 顶部热帖行条高度约束与更多按钮点击响应
  const plate2Wxss = fs.readFileSync(path.join(projectRoot, 'miniprogram/pages/plate2/plate2.wxss'), 'utf8');
  const plate2Wxml = fs.readFileSync(path.join(projectRoot, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8');
  assert.match(plate2Wxss, /\.broadcastList\s*\{[\s\S]*?height:\s*80rpx\s*!important;[\s\S]*?overflow:\s*hidden;/, 'plate2.wxss .broadcastList 必须约束 height: 80rpx 与 overflow: hidden，防止溢出遮挡下方按钮');
  assert.match(plate2Wxml, /class="post-top-more-btn"\s+catchtap="show"/, 'plate2.wxml 右上角更多按钮必须绑定 catchtap="show"');
});

test('ThemeService: 统一保持标准浅色与个性化主题色体系', () => {
  const settingsJs = fs.readFileSync(path.join(projectRoot, 'miniprogram/pages/my/settings/settings.js'), 'utf8');
  assert.ok(!settingsJs.includes('深色模式'), 'settings.js 必须已彻底下线深色模式选项');

  const themeService = require('../miniprogram/utils/theme');
  assert.equal(themeService.isDarkMode(), false, 'isDarkMode() 恒为 false');

  const defaultTheme = themeService.getThemeById('meiyuan_blue');
  assert.ok(defaultTheme.primary, '主题包含基础主色 primary');

  const lightCssVars = themeService.getThemeCssVariables(defaultTheme);
  assert.ok(lightCssVars.includes(`--color-primary: ${defaultTheme.primary};`), '浅色模式 CSS 变量必须注入主题主色');
});
