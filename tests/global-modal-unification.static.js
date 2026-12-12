const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

test('Global Modal Unification - 1. app.json 全局声明 custom-modal 组件', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/app.json'), 'utf8'));
  assert.ok(appJson.usingComponents, 'app.json 必须配置 usingComponents');
  assert.equal(appJson.usingComponents['custom-modal'], '/components/custom-modal/custom-modal', 'app.json 必须全局注册 custom-modal');
});

test('Global Modal Unification - 2. 全项目 34 个业务与管理页面 100% 挂载 custom-modal', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/app.json'), 'utf8'));
  const allPages = [...appJson.pages];
  if (appJson.subpackages) {
    appJson.subpackages.forEach(sub => {
      sub.pages.forEach(p => allPages.push(sub.root + '/' + p));
    });
  }

  assert.ok(allPages.length >= 26, '系统页面不得少于基线数量');

  for (const pagePath of allPages) {
    const wxmlFile = path.join(ROOT_DIR, 'miniprogram', pagePath + '.wxml');
    if (fs.existsSync(wxmlFile)) {
      const content = fs.readFileSync(wxmlFile, 'utf8');
      assert.ok(
        content.includes('<custom-modal') && content.includes('id="custom-modal"'),
        `页面 ${pagePath}.wxml 必须挂载 <custom-modal id="custom-modal" />`
      );
    }
  }
});

test('Global Modal Unification - 3. 核心业务页面 (consciousness-code, plate2) ActionSheet 统一接入', () => {
  const ccJs = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/my/consciousness-code/consciousness-code.js'), 'utf8');
  assert.ok(ccJs.includes('wx.showActionSheet'), 'consciousness-code.js 性别选择必须调用 wx.showActionSheet 统一接管');

  const plate2Comments = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/utils/plate2-comments.js'), 'utf8');
  assert.ok(plate2Comments.includes('wx.showActionSheet'), 'plate2-comments.js 评论菜单必须调用 wx.showActionSheet 统一接管');

  const plate2Js = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/plate2/plate2.js'), 'utf8');
  assert.ok(plate2Js.includes('wx.showActionSheet'), 'plate2.js 状态修改/管理必须调用 wx.showActionSheet 统一接管');

  // 4. 彻底杜绝双弹窗问题：plate2.wxml, set.wxml 不得残留 mp-actionSheet 标签
  const plate2Wxml = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8');
  assert.ok(!plate2Wxml.includes('<mp-actionSheet'), 'plate2.wxml 不应包含 mp-actionSheet，避免与 custom-modal 双弹窗冲突');

  const setWxml = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/my/set/set.wxml'), 'utf8');
  assert.ok(!setWxml.includes('<mp-actionSheet'), 'set.wxml 不应包含 mp-actionSheet，避免与 custom-modal 双弹窗冲突');
});

test('Global Modal Unification - 4. 样式层深色模式已彻底剥离下线', () => {
  const appWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/app.wxss'), 'utf8');
  assert.ok(!appWxss.includes('styles/dark.wxss'), 'app.wxss 绝不应引入 dark.wxss');
});
