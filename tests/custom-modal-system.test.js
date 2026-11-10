const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const uiModal = require('../miniprogram/utils/ui-modal');
const themeService = require('../miniprogram/utils/theme');

test('全局统一自定义弹窗系统 (custom-modal & ui-modal) 验证', async (t) => {
  await t.test('1. ui-modal 统一服务提供完整接口并具备全局代理能力', () => {
    assert.equal(typeof uiModal.showModal, 'function', '必须导出 showModal');
    assert.equal(typeof uiModal.showActionSheet, 'function', '必须导出 showActionSheet');
    assert.equal(typeof uiModal.showDrawer, 'function', '必须导出 showDrawer');
    assert.equal(typeof uiModal.installGlobalModalProxy, 'function', '必须导出 installGlobalModalProxy');

    // 测试全局安装拦截
    uiModal.installGlobalModalProxy();
    assert.ok(global.wx && typeof global.wx.showModal === 'function', 'wx.showModal 必须被全局代理挂载');
    assert.ok(global.wx && typeof global.wx.showActionSheet === 'function', 'wx.showActionSheet 必须被全局代理挂载');
  });

  await t.test('2. 当当前活跃页面挂载 custom-modal 组件时：优先由自定义组件接管展示', async () => {
    let modalCalled = false;
    let modalOptions = null;

    const mockModalComp = {
      openModal(opts) {
        modalCalled = true;
        modalOptions = opts;
        return Promise.resolve({ confirm: true, cancel: false });
      }
    };

    const mockPage = {
      selectComponent(selector) {
        if (selector === '#custom-modal') return mockModalComp;
        return null;
      }
    };

    global.getCurrentPages = () => [mockPage];

    let callbackFired = false;
    const res = await uiModal.showModal({
      title: '清理缓存',
      content: '是否继续？',
      confirmText: '清理',
      confirmColor: '#DC2626',
      success(r) {
        callbackFired = true;
        assert.equal(r.confirm, true);
      }
    });

    assert.equal(modalCalled, true, '必须驱动页面的 custom-modal 组件');
    assert.equal(modalOptions.title, '清理缓存');
    assert.equal(callbackFired, true, '必须触发 success 回调');
    assert.equal(res.confirm, true, 'Promise 必须解析 confirm: true');
  });

  await t.test('3. 底部操作菜单 (ActionSheet) 同样走统一组件接管', async () => {
    let sheetCalled = false;
    const mockModalComp = {
      openActionSheet(opts) {
        sheetCalled = true;
        return Promise.resolve({ tapIndex: 2 });
      }
    };

    const mockPage = {
      selectComponent(selector) {
        if (selector === '#custom-modal') return mockModalComp;
        return null;
      }
    };

    global.getCurrentPages = () => [mockPage];

    const res = await uiModal.showActionSheet({
      itemList: ['全部公开', '半年可见', '三个月可见', '三天可见', '仅自己可见']
    });

    assert.equal(sheetCalled, true);
    assert.equal(res.tapIndex, 2);
  });

  await t.test('4. custom-modal.wxss 包含完整的深色模式（居中对话框、操作菜单、半屏抽屉）样式规范', () => {
    const wxss = fs.readFileSync(path.join(projectRoot, 'miniprogram/components/custom-modal/custom-modal.wxss'), 'utf8');
    assert.ok(wxss.includes('.custom-modal-root.theme-dark .custom-dialog-card'), '必须包含居中对话框深色背景');
    assert.ok(wxss.includes('.custom-modal-root.theme-dark .custom-actionsheet-panel'), '必须包含底部操作菜单深色背景');
    assert.ok(wxss.includes('.custom-modal-root.theme-dark .custom-drawer-panel'), '必须包含半屏抽屉深色背景');
    assert.ok(wxss.includes('#1e1f24'), '深色背景必须统一使用 #1e1f24');
    assert.ok(wxss.includes('#2b2c33'), '深色边框必须统一使用 #2b2c33');
    assert.ok(wxss.includes('#f3f4f6'), '深色文字必须统一使用 #f3f4f6');
  });

  await t.test('5. 核心业务页面均已成功配置 custom-modal 组件声明与模板节点', () => {
    const checkPages = [
      'miniprogram/pages/my/settings/settings',
      'miniprogram/pages/user-home/user-home',
      'miniprogram/pages/index/index',
      'miniprogram/pages/plate2/plate2'
    ];

    checkPages.forEach(p => {
      const json = JSON.parse(fs.readFileSync(path.join(projectRoot, `${p}.json`), 'utf8'));
      assert.ok(json.usingComponents && json.usingComponents['custom-modal'], `${p}.json 必须注册 custom-modal 组件`);

      const wxml = fs.readFileSync(path.join(projectRoot, `${p}.wxml`), 'utf8');
      assert.ok(wxml.includes('<custom-modal id="custom-modal"'), `${p}.wxml 必须挂载 <custom-modal id="custom-modal" />`);
    });
  });
});
