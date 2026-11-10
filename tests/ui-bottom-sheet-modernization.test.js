const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const COMMON_PATH = path.join(ROOT_DIR, 'miniprogram/styles/common.wxss');

test('UI Design System V1 - 半屏抽屉统一规范与舒适动效检查', (t) => {
  assert.ok(fs.existsSync(COMMON_PATH), 'common.wxss 必须存在');
  const content = fs.readFileSync(COMMON_PATH, 'utf8');

  // 1. 核心标准抽屉类名
  const requiredClasses = [
    '.ui-sheet-mask',
    '.ui-sheet-panel',
    '.ui-sheet-handle',
    '.ui-sheet-header',
    '.ui-sheet-title',
    '.ui-sheet-close',
    '.ui-sheet-body',
    '.ui-sheet-footer',
    '.ui-sheet-btn-confirm',
    '.ui-sheet-btn-cancel'
  ];
  for (const cls of requiredClasses) {
    assert.ok(content.includes(cls), `common.wxss 应包含标准抽屉规范: ${cls}`);
  }

  // 2. 舒适物理动效曲线与关键帧检查
  assert.ok(content.includes('uiSheetSlideIn'), '必须包含滑出关键帧 uiSheetSlideIn');
  assert.ok(content.includes('uiSheetSlideOut'), '必须包含划下关键帧 uiSheetSlideOut');
  assert.ok(content.includes('cubic-bezier(0.16, 1, 0.3, 1)'), '滑出必须使用原生阻尼弹性曲线');
  assert.ok(content.includes('cubic-bezier(0.4, 0, 0.2, 1)'), '划下必须使用果断下沉缓动曲线');

  // 3. 全局业务弹窗统一圆角覆盖 (36rpx)
  assert.ok(content.includes('.identity-sheet-dialog'), '必须覆盖马甲弹窗 .identity-sheet-dialog');
  assert.ok(content.includes('.more-operate-panel'), '必须覆盖更多操作 .more-operate-panel');
  assert.ok(content.includes('.report-dialog-panel'), '必须覆盖举报抽屉 .report-dialog-panel');
  assert.ok(content.includes('.weui-half-screen-dialog'), '必须覆盖WeUI老弹窗 .weui-half-screen-dialog');
  assert.ok(content.includes('border-top-left-radius: 36rpx'), '必须统一36rpx大圆角');

  // 4. 自动伪元素指示条把手注入
  assert.ok(content.includes('.identity-sheet-dialog::before'), '必须为马甲弹窗注入把手伪元素');
  assert.ok(content.includes('.more-operate-panel::before'), '必须为操作弹窗注入把手伪元素');

  // 5. WeUI 派单老弹窗升级验证
  assert.ok(content.includes('.weui-half-screen-dialog__slide-icon'), '必须升级 WeUI 顶部把手尺寸');
  assert.ok(content.includes('.weui-half-screen-dialog__hd .weui-btn_primary'), '必须升级 WeUI 原生绿色按钮为现代质感按钮');
  assert.ok(content.includes('.weui-animate_slide-up'), '必须升级 WeUI 升起动画');
  assert.ok(content.includes('.weui-animate_slide-down'), '必须升级 WeUI 下沉动画');
  // 6. 遮罩层规范检查（禁用背景模糊，像素级对齐微信原生 rgba(0,0,0,0.5)）
  assert.ok(content.includes('backdrop-filter: none !important'), '遮罩层必须显式禁用 backdrop-filter 模糊');
  assert.ok(content.includes('rgba(0, 0, 0, 0.5)'), '遮罩层必须统一为微信官方标准 rgba(0, 0, 0, 0.5)');
});
