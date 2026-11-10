const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const PLATE2_WXSS_PATH = path.join(ROOT_DIR, 'miniprogram/pages/plate2/plate2.wxss');
const PLATE2_JS_PATH = path.join(ROOT_DIR, 'miniprogram/pages/plate2/plate2.js');

if (typeof global.getApp !== 'function') {
  global.getApp = () => ({});
}

const lifecycleMethods = require('../miniprogram/utils/plate2-lifecycle');

test('帖子详情页顶部热帖条经典浅蓝锁定测试', (t) => {
  const plate2Wxss = fs.readFileSync(PLATE2_WXSS_PATH, 'utf8');
  assert.ok(
    plate2Wxss.includes('background: #f0f7ff;') || plate2Wxss.includes('background-color: #f0f7ff;'),
    '帖子详情顶部热帖条必须锁定为经典浅蓝 #f0f7ff，不随主题变色'
  );
  assert.ok(
    !plate2Wxss.includes('.detail-hot-strip-bar {\n  position: fixed;\n  top: 0;\n  left: 0;\n  right: 0;\n  width: 100%;\n  height: 80rpx;\n  background: var(--ui-primary-light'),
    '顶部热贴条不能随主题主色变量切换'
  );
});

test('点击评论回复时平滑滚动对齐输入框上方算法与生命周期联动测试', (t) => {
  const plate2Js = fs.readFileSync(PLATE2_JS_PATH, 'utf8');

  // 1. 验证关键方法与调用埋点
  assert.ok(plate2Js.includes('scrollToReplyTarget('), 'plate2.js 必须实现 scrollToReplyTarget 智能定位方法');
  assert.ok(plate2Js.includes('_pendingScrollReplyId'), 'huifu 触发时必须暂存待定位回复目标 _pendingScrollReplyId');
  assert.ok(plate2Js.includes('wx.pageScrollTo'), '必须通过原生 wx.pageScrollTo 驱动 GPU 平滑滚动');
  assert.ok(typeof lifecycleMethods.calculateReplyScrollTop === 'function', 'lifecycle 必须导出 calculateReplyScrollTop 算法');

  // 2. 验证遮挡场景计算：元素在被遮挡位置时，自动计算出距离输入框上方的安全滚动高度
  // 视口高 800, 键盘高 300, 展开面板高 56, 底部留白 14 -> visibleBottom = 800 - 300 - 56 - 14 = 430
  // 目标元素：当前视口内 top: 500, height: 60, bottom: 560
  // 当前 scrollTop: 200 -> 元素绝对底边 = 200 + 500 + 60 = 760
  // 目标 scrollTop = 760 - 430 = 330
  const targetScrollTop = lifecycleMethods.calculateReplyScrollTop({
    windowHeight: 800,
    keyboardHeight: 300,
    rect: { top: 500, bottom: 560, height: 60 },
    scrollTop: 200
  });

  assert.equal(targetScrollTop, 330, '被键盘/输入框遮挡时，平滑滚动目标高度必须计算为 330');

  // 3. 验证已处于可见区域时的零冗余滚动保护（防晃屏与保证极致流畅度）
  const noActionScroll = lifecycleMethods.calculateReplyScrollTop({
    windowHeight: 800,
    keyboardHeight: 300,
    rect: { top: 200, bottom: 260, height: 60 }, // 位于可视区域中央，未遮挡
    scrollTop: 200
  });

  assert.equal(noActionScroll, null, '目标评论本就处于可视区且未被遮挡时，返回 null 杜绝多余滚动');

  // 4. 验证超长评论对齐顶部热帖条安全避让线下方的保护
  const longCommentScroll = lifecycleMethods.calculateReplyScrollTop({
    windowHeight: 800,
    keyboardHeight: 300,
    rect: { top: 400, bottom: 850, height: 450 }, // 超长评论（450px > 430-45=385px）
    scrollTop: 100
  });

  // 元素绝对顶部 = 100 + 400 = 500, 避让 topSafeOffset: 45 -> target = 500 - 45 = 455
  assert.equal(longCommentScroll, 455, '超长评论必须以顶部对齐在安全避让线下方');
});

test('底部评论滚动受限解决：弹性延伸垫动态拉长可滑动距离测试', (t) => {
  const PLATE2_WXML_PATH = path.join(ROOT_DIR, 'miniprogram/pages/plate2/plate2.wxml');
  const plate2Wxml = fs.readFileSync(PLATE2_WXML_PATH, 'utf8');
  const plate2Wxss = fs.readFileSync(PLATE2_WXSS_PATH, 'utf8');

  assert.ok(
    plate2Wxml.includes('comment-scroll-bottom-padding'),
    'plate2.wxml 必须包含 comment-scroll-bottom-padding 底部弹性滚动安全垫'
  );
  assert.ok(
    plate2Wxml.includes('keyboardHeight + 200'),
    'comment-scroll-bottom-padding 必须在键盘升起或展开时动态提供至少键盘高度+200px的物理滚动补偿'
  );
  assert.ok(
    plate2Wxss.includes('.comment-scroll-bottom-padding'),
    'plate2.wxss 必须配置 .comment-scroll-bottom-padding 平滑高度过渡样式'
  );
});

test('文字中间插入表情包与光标精准定位测试', (t) => {
  const PLATE2_WXML_PATH = path.join(ROOT_DIR, 'miniprogram/pages/plate2/plate2.wxml');
  const plate2Wxml = fs.readFileSync(PLATE2_WXML_PATH, 'utf8');
  const plate2Js = fs.readFileSync(PLATE2_JS_PATH, 'utf8');
  const { insertEmojiAtCursor } = require('../miniprogram/utils/emoji-data');

  // 1. 验证 WXML 事件监听与 JS 方法定义
  assert.ok(
    plate2Wxml.includes('bindselectionchange="onCommentSelectionChange"'),
    '输入框必须监听 bindselectionchange 事件以实时捕获文字中间移动的光标'
  );
  assert.ok(
    plate2Js.includes('onCommentSelectionChange(e)'),
    'plate2.js 必须实现 onCommentSelectionChange 方法'
  );

  // 2. 模拟用户输入一段话并在文字中间插入表情包
  const text = '今天天气真好适合去散步';
  const cursorInMiddle = 4; // 光标点在“今天天气”后面（第4个字）
  const emoji = '☀️';

  const res = insertEmojiAtCursor(text, emoji, cursorInMiddle);
  assert.equal(res.text, '今天天气☀️真好适合去散步', '表情包必须精准插入在文字中间光标处，不得跑到文末');
  assert.equal(res.cursor, 4 + emoji.length, '光标必须更新到新插入的表情包后方');

  // 3. 模拟连续在当前位置再插入一个表情包
  const res2 = insertEmojiAtCursor(res.text, '🌈', res.cursor);
  assert.equal(res2.text, '今天天气☀️🌈真好适合去散步', '连续插入第二个表情包仍须保持在同一中间缝隙');

  // 4. 模拟选区替换：用户选中“适合”两个字并插入表情包
  const selectionStart = 4 + emoji.length + '🌈'.length + 2; // 指向“真好”之后、“适合”开始处
  const selectionEnd = selectionStart + 2; // 跨过“适合”
  const res3 = insertEmojiAtCursor(res2.text, '🚀', selectionStart, selectionEnd);
  assert.equal(res3.text, '今天天气☀️🌈真好🚀去散步', '用户划选文本后插入表情包必须替换选区');
});

test('朵朵 1:1 单底槽等高架构防飞顶防闪烁、第二行表情左右滑双向切换与右往左靠入场动效测试', (t) => {
  const plate2Js = fs.readFileSync(PLATE2_JS_PATH, 'utf8');
  const commonWxss = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/styles/common.wxss'), 'utf8');
  const plate2Wxml = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/pages/plate2/plate2.wxml'), 'utf8');
  const lifecycleJs = fs.readFileSync(path.join(ROOT_DIR, 'miniprogram/utils/plate2-lifecycle.js'), 'utf8');

  // 1. 验证单底槽等高架构：.input-panel 移除动态 bottom，仅由 .duo-panel-bottom-slot 在展开态恒定撑起 1 倍键盘高度，杜绝 2 倍飞顶
  assert.ok(
    !plate2Wxml.includes('style="bottom: {{(keyboardHeight > 0) ? keyboardHeight : 0}}px;"'),
    'input-panel 必须移除动态 bottom，防止与底部占位槽叠加成双倍高度导致输入框飞到屏幕顶部'
  );
  assert.ok(
    plate2Wxml.includes('class="duo-panel-bottom-slot" style="height:{{(keyboardHeight > 0 || focus || showEmojiPanel || showKeyboardMask) ? (keyboardHeight > 0 ? keyboardHeight : (lastKeyboardHeight || 280)) : 0}}px;"'),
    'duo-panel-bottom-slot 必须在整个展开态恒定支撑 1 倍键盘高度，确保键盘与表情面板切换时高度 0 变化'
  );

  // 2. 验证 1:1 朵朵 UsedEmoji 触摸保护与左右滑动双向切换键盘和表情面板
  assert.ok(plate2Wxml.includes('capture-bind:touchstart="onEmojiBarTouchStart"'), '表情横滑栏必须绑定 touchstart 触摸保护');
  assert.ok(plate2Wxml.includes('capture-bind:touchend="onEmojiBarTouchEnd"'), '表情横滑栏必须绑定 touchend 左右滑动切换');
  assert.ok(lifecycleJs.includes('_touchingEmojiBarTs'), 'onKeyboardHeightChange 必须保护触摸表情栏期间不收起输入框');

  const swiperChangePlate2Match = plate2Js.match(/onUsedEmojiSwiperChange\(e\)\s*\{([\s\S]*?)\n\s*\},/);
  assert.ok(swiperChangePlate2Match, 'plate2.js 必须实现 onUsedEmojiSwiperChange');
  const swiperChangeBody = swiperChangePlate2Match[1];
  assert.ok(swiperChangeBody.includes('showEmojiPanel: true'), '左滑到第2页必须切换打开表情面板');
  assert.ok(swiperChangeBody.includes('focus: true'), '右滑回第1页必须切换回软键盘');

  // 3. 验证 1:1 朵朵第二行功能栏抬起时右往左靠动效
  assert.ok(commonWxss.includes('duoOperateSlideLeft'), 'common.wxss 必须配置 duoOperateSlideLeft 操作栏右往左靠入场动效');
  assert.ok(commonWxss.includes('duoOperateItemExpand'), 'common.wxss 必须配置 duoOperateItemExpand 按钮宽度舒展动效');
  assert.ok(commonWxss.includes('duoToolbarSlideIn'), 'common.wxss 必须配置 duoToolbarSlideIn 入场动效');
});
