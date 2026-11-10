const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

test('Unused Code and Config Cleanup - 1. 34 个页面 JSON usingComponents 零冗余注册', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/app.json'), 'utf8'));
  const allPages = [...appJson.pages];
  if (appJson.subpackages) {
    appJson.subpackages.forEach(sub => sub.pages.forEach(p => allPages.push(sub.root + '/' + p)));
  }

  let unusedCount = 0;
  const unusedList = [];

  allPages.forEach(p => {
    const jsonPath = path.join(ROOT_DIR, 'miniprogram', p + '.json');
    const wxmlPath = path.join(ROOT_DIR, 'miniprogram', p + '.wxml');
    if (fs.existsSync(jsonPath) && fs.existsSync(wxmlPath)) {
      try {
        const json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        const uComp = json.usingComponents || {};
        const wxml = fs.readFileSync(wxmlPath, 'utf8');
        for (const compName of Object.keys(uComp)) {
          if (!wxml.includes('<' + compName) && !wxml.includes('< ' + compName)) {
            unusedCount++;
            unusedList.push({ page: p, compName });
          }
        }
      } catch (_) {}
    }
  });

  assert.equal(unusedCount, 0, `全部页面中不得存在未使用的 usingComponents 注册: ${JSON.stringify(unusedList)}`);
});

test('Unused Code and Config Cleanup - 2. plate2 彻底移除 WeUI 冗余注册', () => {
  const plate2Json = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/plate2/plate2.json'), 'utf8'));

  const weuiKeys = ['mp-actionSheet', 'mp-icon', 'mp-form', 'mp-cells', 'mp-cell', 'mp-half-screen-dialog'];
  weuiKeys.forEach(key => {
    assert.equal(plate2Json.usingComponents && plate2Json.usingComponents[key], undefined, `plate2.json 不应包含 ${key}`);
  });
});

test('Unused Code and Config Cleanup - 3. 样式去重与模板死注释精简', () => {
  const indexJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/index/index.json'), 'utf8'));
  assert.equal(indexJson.usingComponents['post-more-modal'], undefined, 'index.json 中旧死组件注册已清理');

  const searchWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/search-result/search-result.wxss'), 'utf8');
  const summaryMatches = searchWxss.match(/\.summary-text\s*\{/g) || [];
  assert.equal(summaryMatches.length, 1, 'search-result.wxss 中 .summary-text 冗余重复声明已精简');
});
