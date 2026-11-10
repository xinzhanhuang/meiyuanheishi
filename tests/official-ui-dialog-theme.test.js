const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const themeService = require('../miniprogram/utils/theme');

test('自主浅色模式与官方 UI 组件弹窗适配测试', async (t) => {
  await t.test('1. app.json 不开启 darkmode: true，切断手机系统深色强行劫持', () => {
    const appJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'miniprogram/app.json'), 'utf8'));
    assert.ok(!appJson.darkmode, 'app.json 绝不应开启 darkmode: true，避免系统深色强行干扰');
  });

  await t.test('2. 全系统锁定浅色模式：WeUI CSS 变量强制显式覆盖为浅色，弹窗绝不变黑', () => {
    themeService.setAppearanceMode('light');
    assert.equal(themeService.isDarkMode(), false);
    assert.equal(themeService.getAppearanceMode(), 'light');

    const cssVars = themeService.getThemeCssVariables();
    assert.ok(cssVars.includes('--weui-BG-2: #ffffff;'), '浅色模式必须显式覆盖 --weui-BG-2 为 #ffffff 白色背景');
    assert.ok(cssVars.includes('--weui-FG-0: #111827;'), '浅色模式必须显式覆盖 --weui-FG-0 为清晰深色文本');
    assert.ok(cssVars.includes('--weui-DIALOG-LINE-COLOR: #e5e7eb;'), '浅色模式必须显式覆盖分割线');

    // 模拟应用到页面
    const mockPage = {
      setData(data) {
        this.data = Object.assign(this.data || {}, data);
      }
    };
    themeService.applyThemeToPage(mockPage);
    assert.equal(mockPage.data.isDark, false);
    assert.equal(mockPage.data.weuiTheme, 'light');
  });

  await t.test('3. 深色模式已剥离：任何 setAppearanceMode 尝试均安全收敛在浅色模式', () => {
    themeService.setAppearanceMode('dark');
    assert.equal(themeService.isDarkMode(), false, '深色模式下线后必须恒为 false');
    assert.equal(themeService.getAppearanceMode(), 'light', '外观模式必须恒为 light');

    const cssVars = themeService.getThemeCssVariables();
    assert.ok(cssVars.includes('--weui-BG-2: #ffffff;'), '必须保持浅色背景');

    const mockPage = {
      setData(data) {
        this.data = Object.assign(this.data || {}, data);
      }
    };
    themeService.applyThemeToPage(mockPage);
    assert.equal(mockPage.data.isDark, false);
    assert.equal(mockPage.data.weuiTheme, 'light');
  });

  await t.test('4. app.wxss 不加载 dark.wxss，释放包体积', () => {
    const appWxss = fs.readFileSync(path.join(projectRoot, 'miniprogram/app.wxss'), 'utf8');
    assert.ok(!appWxss.includes('styles/dark.wxss'), 'app.wxss 绝不应引入 dark.wxss');
  });

  await t.test('5. 关键页面 <page-meta> 属性声明完整', () => {
    const targetPages = [
      'miniprogram/pages/plate2/plate2.wxml',
      'miniprogram/pages/my/set/set.wxml',
      'miniprogram/pages/plate3/plate3.wxml',
      'miniprogram/pages/message/xiaoxi/xiaoxi.wxml',
      'miniprogram/package-post/pages/post/select-topic/select-topic.wxml'
    ];

    targetPages.forEach(p => {
      const content = fs.readFileSync(path.join(projectRoot, p), 'utf8');
      assert.ok(content.includes('<page-meta'), `${p} 必须包含 <page-meta> 属性声明`);
    });
  });
});
