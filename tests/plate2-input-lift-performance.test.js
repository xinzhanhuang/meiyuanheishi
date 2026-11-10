const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const EMOJI_DATA_PATH = path.join(ROOT_DIR, 'miniprogram/utils/emoji-data.js');
const PLATE2_JS_PATH = path.join(ROOT_DIR, 'miniprogram/pages/plate2/plate2.js');
const PLATE2_LIFECYCLE_PATH = path.join(ROOT_DIR, 'miniprogram/utils/plate2-lifecycle.js');
const COMMON_WXSS_PATH = path.join(ROOT_DIR, 'miniprogram/styles/common.wxss');

test('Input Lift Perf 1 - emoji-data 内存级缓存与零阻塞 I/O 检查', (t) => {
  const emojiData = require('../miniprogram/utils/emoji-data.js');
  let getStorageCount = 0;

  global.wx = {
    getStorageSync(key) {
      getStorageCount++;
      return ['😂', '🥺', '😭', '🤣'];
    },
    setStorageSync() {}
  };

  // 1. 首次获取
  const list1 = emojiData.getUsedEmojis();
  assert.ok(Array.isArray(list1) && list1.length > 0, '首次获取返回有效列表');

  // 2. 第二次获取：必须命中内存缓存，零磁盘 I/O
  const callCountBefore = getStorageCount;
  const list2 = emojiData.getUsedEmojis();
  assert.deepEqual(list1, list2, '二次读取数据保持一致');
  assert.equal(getStorageCount, callCountBefore, '二次读取必须命中内存缓存，不再调用 getStorageSync');

  // 3. 记录新使用表情：内存缓存同步更新
  const updated = emojiData.recordUsedEmoji('🔥');
  assert.equal(updated[0], '🔥', '新表情置于首位');
  const list3 = emojiData.getUsedEmojis();
  assert.equal(list3[0], '🔥', '后续读取直接返回已更新的内存缓存');

  delete global.wx;
});

test('Input Lift Perf 2 - onCommentInputFocus 聚焦防抖与状态去重检查', (t) => {
  const plate2Source = fs.readFileSync(PLATE2_JS_PATH, 'utf8');

  // 1. 验证已包含性能优化去重判断
  assert.ok(plate2Source.includes('isAlreadyExpanded'), 'onCommentInputFocus 应包含 isAlreadyExpanded 状态判断');
  assert.ok(!plate2Source.includes('chatListHeight: app.globalData.sysHeight'), 'setChatListHeight 内部不应再触发无用 chatListHeight 的 setData');

  // 2. 模拟 Page 实例运行 onCommentInputFocus
  const emojiData = require('../miniprogram/utils/emoji-data.js');
  let setDataCalls = [];
  const fakePage = {
    _switchingToKeyboardTs: 0,
    data: {
      focus: false,
      showKeyboardMask: false,
      showEmojiPanel: false,
      keyboardHeight: 0,
      usedEmojiList: []
    },
    setData(patch) {
      setDataCalls.push(patch);
      Object.assign(this.data, patch);
    }
  };

  // 提取 onCommentInputFocus 方法
  const match = plate2Source.match(/onCommentInputFocus\(e\)\s*\{([\s\S]*?)\n\s*\},/);
  assert.ok(match, '必须提取到 onCommentInputFocus 方法');
  const fnBody = match[1];
  const onCommentInputFocus = new Function('e', 'getUsedEmojis', 'getUsedEmojiGroups', fnBody);

  // 首次聚焦（拉起键盘）：触发 1 次 setData
  onCommentInputFocus.call(fakePage, { detail: { height: 300 } }, emojiData.getUsedEmojis, emojiData.getUsedEmojiGroups);
  assert.equal(setDataCalls.length, 1, '首次聚焦正常触发 1 次 setData');
  assert.equal(fakePage.data.focus, true);
  assert.equal(fakePage.data.keyboardHeight, 300);

  // 处于同一状态下重复调用聚焦：直接短路跳过，不触发多余 setData
  onCommentInputFocus.call(fakePage, { detail: { height: 300 } }, emojiData.getUsedEmojis, emojiData.getUsedEmojiGroups);
  assert.equal(setDataCalls.length, 1, '同一高度与焦点重复调用时必须短路跳过，不产生多余跨线程传输');
});

test('Input Lift Perf 3 - 键盘生命周期 onKeyboardHeightChange 剔除冗余更新', (t) => {
  const lifecycleSource = fs.readFileSync(PLATE2_LIFECYCLE_PATH, 'utf8');

  // 1. 确认 onKeyboardHeightChange 内部已剔除 setChatListHeight 调用
  assert.ok(!lifecycleSource.includes('kkkk'), '生产环境已清理调试日志输出');
  assert.ok(lifecycleSource.includes('setTimeout'), 'Storage 写入已降级为异步延后存储，避开关键动画帧');

  // 2. 确认含有高度短路拦截
  assert.ok(lifecycleSource.includes('this.data.keyboardHeight === nextH'), '键盘高度回调必须包含同高防抖短路保护');
});

test('Input Lift Perf 4 - CSS 硬件加速与重排（Reflow）性能优化', (t) => {
  const commonWxss = fs.readFileSync(COMMON_WXSS_PATH, 'utf8');

  // 1. 底部输入面板必须开启 GPU 合成加速
  assert.ok(commonWxss.includes('will-change: transform;'), 'input-panel 必须声明 will-change 开启独立合成层');
  assert.ok(commonWxss.includes('transform: translateZ(0);'), 'input-panel 必须声明 transform: translateZ(0) 硬件加速');

  // 2. 核心包裹器不应包含 height 相关的过渡动画（防止键盘弹起时剧烈布局抖动）
  assert.ok(!commonWxss.includes('transition: height 0.2s linear;'), 'input-field-wrapper 必须移除无效且引起卡顿的 transition: height');
});
