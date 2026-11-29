const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  EMOJI_LIST,
  getUsedEmojis,
  getUsedEmojiGroups,
  recordUsedEmoji,
  deleteLastCharOrEmoji,
  insertEmojiAtCursor,
  deleteAtCursor
} = require('../miniprogram/utils/emoji-data.js');

const root = path.join(__dirname, '..');

test('emoji-data correctly handles unicode emojis, 10-item 2-page used emoji history, and cursor-aware insert/backspace', () => {
  assert.ok(Array.isArray(EMOJI_LIST) && EMOJI_LIST.length >= 100, 'Emoji list should contain common emojis');
  assert.ok(EMOJI_LIST.includes('😂'));
  assert.ok(EMOJI_LIST.includes('👍'));

  const used = getUsedEmojis();
  assert.equal(used.length, 10, 'Third row used emoji bar should store 10 quick emojis across 2 pages');

  const groups = getUsedEmojiGroups(used);
  assert.equal(groups.length, 2, 'Used emojis should be split into 2 swiper pages');
  assert.equal(groups[0].length, 4, 'First swiper page has 4 emojis for Row 2 right side');
  assert.equal(groups[1].length, 4, 'Second swiper page has 4 emojis for Row 2 right side');

  const updated = recordUsedEmoji('🔥');
  assert.equal(updated[0], '🔥');
  assert.equal(updated.length, 10);

  // Test backspace with composite and single emojis
  assert.equal(deleteLastCharOrEmoji('hello😀'), 'hello');
  assert.equal(deleteLastCharOrEmoji('hello❤️‍🔥'), 'hello');
  assert.equal(deleteLastCharOrEmoji(''), '');

  // Test cursor-aware insert and delete
  const ins = insertEmojiAtCursor('hello world', '😂', 5);
  assert.equal(ins.text, 'hello😂 world');
  assert.equal(ins.cursor, 5 + '😂'.length);

  const del = deleteAtCursor('hello😂 world', 5 + '😂'.length);
  assert.equal(del.text, 'hello world');
  assert.equal(del.cursor, 5);
});

test('page wxss files do not contain legacy conflicting .input-panel row or input rules', () => {
  const plate2Wxss = fs.readFileSync(path.join(root, 'miniprogram/pages/plate2/plate2.wxss'), 'utf8');
  assert.ok(!plate2Wxss.includes('.input-panel input'), 'plate2.wxss must not override .input-panel input');
});

test('plate2 comment input bar adopts 1:1 duoduo 3-row console + swipe used-emoji bar + 5-col full emoji panel', () => {
  const content = fs.readFileSync(path.join(root, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8');

  // 1. Single permanent input/textarea element (prevents blur / keyboard dismiss / loop flicker)
  const inputMatches = content.match(/<(input|textarea)\s+class="comment-real-input"/g) || [];
  assert.equal(inputMatches.length, 1, 'There must be exactly one permanent input DOM node in plate2');

  // 2. Row 1: Main input row + internal media preview + send button
  assert.ok(content.includes('class="input-main-row"'));
  assert.ok(content.includes('class="duo-input-media-box"'));
  assert.ok(content.includes('class="console-send-btn'));

  // 3. Row 2: Function toolbar (left) + Quick used-emoji swiper bar (right, 2 pages of 4 + next-margin="52rpx")
  assert.ok(content.includes('class="console-toolbar-row"'));
  assert.ok(content.includes('class="console-tools-left"'));
  assert.ok(content.includes('class="console-toolbar-divider"'));
  assert.ok(content.includes('class="duo-flip-wrap'));
  assert.ok(content.includes('/images/icon/duo_icon_face.png'));
  assert.ok(content.includes('/images/icon/duo_icon_keyboard.png'));
  assert.ok(content.includes('/images/icon/duo_icon_image.png'));
  assert.ok(content.includes('class="duo-used-emoji-bar"'));
  assert.ok(content.includes('class="duo-used-emoji-swiper"'));
  assert.ok(content.includes('next-margin="52rpx"'));
  assert.ok(content.includes('bindchange="onUsedEmojiSwiperChange"'));

  // 4. Part 3: Full emoji panel with permanent bottom slot and floating delete button (prevents flicker on swipe)
  assert.ok(content.includes('class="duo-panel-bottom-slot"'));
  assert.ok(content.includes('class="duo-emoji-panel'));
  assert.ok(content.includes('emoji-panel-visible'));
  assert.ok(content.includes('class="emoji-floating-del'));
});

test('common.wxss defines 1:1 duoduo 3-row layout, 3D flip animation, elastic send button, 5-column grid (20%), and floating delete button', () => {
  const content = fs.readFileSync(path.join(root, 'miniprogram/styles/common.wxss'), 'utf8');

  assert.ok(content.includes('.input-field-wrapper.input-field-expanded'));
  assert.ok(content.includes('.console-send-btn::after'));
  assert.ok(content.includes('.duo-flip-wrap'));
  assert.ok(content.includes('.duo-input-media-item'));
  assert.ok(content.includes('.duo-used-emoji-bar'));
  assert.ok(content.includes('.duo-emoji-panel'));
  assert.ok(content.includes('width: 20%'));
  assert.ok(content.includes('.emoji-floating-del'));
  assert.ok(content.includes('.emoji-floating-del.disabled'));
});

test('plate2 openIdentitySheet dismisses keyboard, resets focus, hides emoji panel and keyboard mask', () => {
  const plate2Js = fs.readFileSync(path.join(root, 'miniprogram/pages/plate2/plate2.js'), 'utf8');

  assert.ok(plate2Js.includes('openIdentitySheet()'), 'plate2.js must have openIdentitySheet method');
  assert.ok(plate2Js.includes('wx.hideKeyboard()'), 'openIdentitySheet must call wx.hideKeyboard()');
  assert.ok(plate2Js.includes('isInputExpanded: false'), 'openIdentitySheet must collapse isInputExpanded');
  assert.ok(plate2Js.includes('focus: false'), 'openIdentitySheet must reset focus');
  assert.ok(plate2Js.includes('keyboardHeight: 0'), 'openIdentitySheet must reset keyboardHeight');
  assert.ok(plate2Js.includes('showEmojiPanel: false'), 'openIdentitySheet must hide emoji panel');
  assert.ok(plate2Js.includes('showKeyboardMask: false'), 'openIdentitySheet must hide keyboard mask');
});
