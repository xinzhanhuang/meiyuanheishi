const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

test('Unused Code and Config Cleanup - 1. app.json 注册页面文件完整且组件注册有引用', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/app.json'), 'utf8'));
  const allPages = [...appJson.pages];
  if (appJson.subpackages) {
    appJson.subpackages.forEach(sub => sub.pages.forEach(p => allPages.push(sub.root + '/' + p)));
  }

  const missingFiles = [];
  let unusedCount = 0;
  const unusedList = [];

  allPages.forEach(p => {
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      if (!fs.existsSync(path.join(ROOT_DIR, 'miniprogram', p + '.' + ext))) {
        missingFiles.push(`${p}.${ext}`);
      }
    }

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

  assert.deepEqual(missingFiles, [], `app.json 注册的页面必须包含完整页面文件: ${JSON.stringify(missingFiles)}`);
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
  assert.equal(indexJson.usingComponents['post-more-modal'], '/components/post-more-modal/post-more-modal',
    'index.json 必须注册统一的 post-more-modal 组件');

  const searchWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/search-result/search-result.wxss'), 'utf8');
  const summaryMatches = searchWxss.match(/\.summary-text\s*\{/g) || [];
  assert.equal(summaryMatches.length, 1, 'search-result.wxss 中 .summary-text 冗余重复声明已精简');
});

test('Unused Code and Config Cleanup - 4. plate1 不保留被覆盖的空生命周期函数', () => {
  const plate1 = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/plate1/plate1.js'), 'utf8');
  const pullDownRefreshDeclarations = plate1.match(/\bonPullDownRefresh\s*:/g) || [];

  assert.equal(pullDownRefreshDeclarations.length, 1, 'plate1 只保留实际执行刷新的 onPullDownRefresh');
  assert.doesNotMatch(plate1, /\bonHide\s*:\s*function\s*\(\)\s*\{\s*\}/, 'plate1 不保留空 onHide');
  assert.doesNotMatch(plate1, /\bonUnload\s*:\s*function\s*\(\)\s*\{\s*\}/, 'plate1 不保留空 onUnload');
});

test('Unused Code and Config Cleanup - 5. 发布页不保留空 onReady 占位', () => {
  const publishPage = ['miniprogram/package-post/pages/post/post.js','miniprogram/package-post/utils/post-submit-flow.js','miniprogram/package-post/utils/post-image-flow.js'].map(rel => fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8')).join('\n');
  assert.doesNotMatch(publishPage, /\bonReady\s*:\s*function\s*\(\)\s*\{\s*\}/, '发布页不保留空 onReady');
});

test('Unused Code and Config Cleanup - 6. plate3 移除已下线的申诉按钮样式', () => {
  const plate3Wxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/plate3/plate3.wxss'), 'utf8');
  assert.doesNotMatch(plate3Wxss, /\.(appeal-action-box|appeal-btn|appeal-status-tag|appeal-pending|appeal-approved|appeal-rejected)\s*\{/,
    'plate3 不保留模板已移除的申诉按钮与状态样式');
});

test('Unused Code and Config Cleanup - 7. 首页移除旧推荐卡片与未使用热帖类', () => {
  const indexWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/index/index.wxss'), 'utf8');
  const indexSource = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/index/index.js'), 'utf8') +
    fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/index/index.wxml'), 'utf8');

  for (const className of ['recommend-top-itemshijian2', 'top-rank', 'hot-strip-text']) {
    assert.equal(indexSource.includes(className), false, `首页模板和脚本不应依赖旧类 ${className}`);
    assert.equal(indexWxss.includes(`.${className}`), false, `首页样式不应保留旧类 ${className}`);
  }
});

test('Unused Code and Config Cleanup - 8. 我的页面移除已下线资料卡与九宫格样式', () => {
  const wdWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/my/wd/wd.wxss'), 'utf8');
  const retiredClasses = [
    'wd-mbti-pill', 'wd-hometown-pill', 'wd-hometown-icon', 'school-pill', 'school-home-pill',
    'school-pill-tag', 'pill-hover', 'campus-auth-badge', 'badge-verified', 'badge-pending',
    'badge-rejected', 'badge-unverified', 'msg-grid', 'msg-cell', 'msg-icon-box', 'msg-icon-img',
    'msg-name', 'msg-badge', 'menu-emoji', 'menu-subtip'
  ];

  for (const className of retiredClasses) {
    assert.equal(wdWxss.includes(`.${className}`), false, `wd.wxss 不应保留未使用类 ${className}`);
  }
});

test('Unused Code and Config Cleanup - 9. 清理设置页、审核弹窗与发布页废弃样式', () => {
  const settingsWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/my/settings/settings.wxss'), 'utf8');
  const moderationWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/components/post-moderation-modal/post-moderation-modal.wxss'), 'utf8');
  const postWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/package-post/pages/post/post.wxss'), 'utf8');

  assert.equal(settingsWxss.includes('.cell-picker'), false, '设置页不保留未使用的 picker 样式');
  assert.equal(moderationWxss.includes('.tier-freeze'), false, '审核弹窗不保留未使用的冻结状态类');
  assert.equal(postWxss.includes('.vote-btn-wrapper'), false, '发布页不保留未使用的投票按钮容器类');
  assert.equal(postWxss.includes('.vote-text'), false, '发布页不保留投票组件内部文本样式');
});

test('Unused Code and Config Cleanup - 10. 学校详情页不保留旧申请弹窗样式', () => {
  const schoolHomeWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/school-home/school-home.wxss'), 'utf8');
  assert.equal(schoolHomeWxss.includes('.apply-modal-box'), false, '学校详情页使用申请底部面板，不保留旧弹窗容器样式');
  assert.equal(schoolHomeWxss.includes('.announcement-badge.hq_admin'), false, '不保留没有调用方的总部公告徽标选择器');
});

test('Unused Code and Config Cleanup - 11. 设置页引入的用户服务均有实际调用', () => {
  const settingsJs = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/my/settings/settings.js'), 'utf8');
  if (settingsJs.includes("require('../../../services/user-service')")) {
    assert.equal(settingsJs.includes('userService.'), true, '设置页引入 userService 后必须有实际调用');
  }
});

test('Unused Code and Config Cleanup - 12. 管理中心不保留未使用的封禁请求状态样式', () => {
  const adminWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/package-admin/pages/admin-governance/admin-governance.wxss'), 'utf8');
  for (const className of ['ban-status-pending', 'ban-status-approved', 'ban-status-rejected']) {
    assert.equal(adminWxss.includes(`.${className}`), false, `管理中心样式不应保留未使用的 ${className}`);
  }
});

test('Unused Code and Config Cleanup - 13. 板块页不声明未使用的数据访问命令', () => {
  const plate1 = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/plate1/plate1.js'), 'utf8');
  assert.doesNotMatch(plate1, /\b(?:const|let|var)\s+command\s*=\s*postListService\.command/, 'plate1 不保留未使用的 command 变量');
});

test('Unused Code and Config Cleanup - 14. 用户主页移除只记录日志的成功回调', () => {
  const userHomeJs = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/user-home/user-home.js'), 'utf8');
  const userHomeWxml = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/user-home/user-home.wxml'), 'utf8');
  assert.equal(userHomeJs.includes('onUserRestrictionSuccess'), false, '用户页不保留无实际动作的成功回调');
  assert.equal(userHomeWxml.includes('bind:success="onUserRestrictionSuccess"'), false, '用户页不绑定纯日志回调');
});

test('Unused Code and Config Cleanup - 15. 我的页面移除未接入的旧跳转方法', () => {
  const wdJs = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/my/wd/wd.js'), 'utf8');
  const wdWxml = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/my/wd/wd.wxml'), 'utf8');
  const identityJs = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/user-home/user-home.js'), 'utf8');
  const identityWxml = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/user-home/user-home.wxml'), 'utf8');
  assert.equal(wdJs.includes('goAppeal()'), false, '我的页面不保留未接入的旧申诉跳转方法');
  assert.equal(wdJs.includes('toSchoolSelector()'), false, '我的页面不保留未接入的学校选择跳转方法');
  assert.equal(wdJs.includes('toMaskManagement()'), false, '我的页面不重复实现未接入的马甲管理入口');
  assert.ok(identityJs.includes('toMaskManagement:'), '马甲管理能力保留在实际使用它的个人主页');
  assert.ok(identityWxml.includes('bindtap="toMaskManagement"'), '个人主页模板仍连接马甲管理入口');
  assert.ok(wdJs.includes('toSchoolHome()'), '保留兼容约定中的学校主页跳转方法');
  assert.equal(wdWxml.includes('toSchoolSelector'), false, '我的页面模板不提供旧学校选择入口');
});

test('Unused Code and Config Cleanup - 16. 发帖流程工具归属发帖分包', () => {
  for (const name of ['post-image-flow.js', 'post-submit-flow.js']) {
    assert.equal(fs.existsSync(path.join(ROOT_DIR, 'miniprogram/utils', name)), false, `${name} 不应留在主包`)
    assert.ok(fs.existsSync(path.join(ROOT_DIR, 'miniprogram/package-post/utils', name)), `${name} 应位于发帖分包`)
  }
})
