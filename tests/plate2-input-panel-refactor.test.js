const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const inputPanel = require('../miniprogram/utils/plate2-input-panel');

test('结构检查：textarea 绑定组件级 bindkeyboardheightchange，lifecycle 不再注册全局键盘监听', () => {
  const wxml = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8');
  const lifecycle = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/utils/plate2-lifecycle.js'), 'utf8');

  assert.ok(
    wxml.includes('bindkeyboardheightchange="onCommentKeyboardHeightChange"'),
    'plate2.wxml 的 comment-real-input 必须绑定组件级 bindkeyboardheightchange'
  );
  assert.ok(
    wxml.includes('hold-keyboard="{{isInputExpanded && !showEmojiPanel}}"'),
    'hold-keyboard 必须随展开态动态开关，防止收起时与 wx.hideKeyboard 竞态导致输入框落下但键盘残留'
  );
  assert.ok(
    !lifecycle.includes('wx.onKeyboardHeightChange'),
    'plate2-lifecycle.js 必须彻底移除全局 wx.onKeyboardHeightChange'
  );
});

test('状态机原子性：closed <-> keyboard <-> emoji 转换字段始终一致', () => {
  let setDataCount = 0;
  const page = {
    data: {
      ...inputPanel.buildPanelState('closed'),
      lastKeyboardHeight: 280,
      wbnr: '',
      imgs: [],
      input: '留下你的评论吧',
      usedEmojiList: ['😂']
    },
    setData(patch, cb) {
      setDataCount++;
      Object.assign(this.data, patch);
      if (typeof cb === 'function') cb();
    }
  };

  // 1. 组件级键盘升起 -> keyboard 模式
  inputPanel.onCommentKeyboardHeightChange.call(page, { detail: { height: 312 } });
  assert.equal(page.data.inputPanelMode, 'keyboard');
  assert.equal(page.data.isInputExpanded, true);
  assert.equal(page.data.showKeyboardMask, true);
  assert.equal(page.data.showEmojiPanel, false);
  assert.equal(page.data.keyboardHeight, 312);
  assert.equal(page.data.lastKeyboardHeight, 312);
  assert.equal(setDataCount, 1);

  // 2. 同高度重复事件 -> 短路跳过
  inputPanel.onCommentKeyboardHeightChange.call(page, { detail: { height: 312 } });
  assert.equal(setDataCount, 1, '同高度不应触发重复 setData');

  // 3. 切到表情面板 -> emoji 模式
  inputPanel.toggleEmojiPanel.call(page);
  assert.equal(page.data.inputPanelMode, 'emoji');
  assert.equal(page.data.isInputExpanded, true);
  assert.equal(page.data.showKeyboardMask, true);
  assert.equal(page.data.showEmojiPanel, true);
  assert.equal(page.data.focus, false);
  assert.equal(page.data.keyboardHeight, 0);

  // 4. 表情面板再切回键盘 -> keyboard 模式
  inputPanel.toggleEmojiPanel.call(page);
  assert.equal(page.data.inputPanelMode, 'keyboard');
  assert.equal(page.data.showEmojiPanel, false);
  assert.equal(page.data.focus, true);

  // 5. 点击遮罩收起 -> closed 模式
  inputPanel.hideKeyboard.call(page);
  assert.equal(page.data.inputPanelMode, 'closed');
  assert.equal(page.data.isInputExpanded, false);
  assert.equal(page.data.showKeyboardMask, false);
  assert.equal(page.data.showEmojiPanel, false);
  assert.equal(page.data.focus, false);
  assert.equal(page.data.keyboardHeight, 0);
});
