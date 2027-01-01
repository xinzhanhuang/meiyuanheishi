const placeholderModule = require('./plate2-comment-placeholder') || {};
const emojiData = require('./emoji-data.js') || {};

const getRandomCommentPlaceholder = typeof placeholderModule.getRandomCommentPlaceholder === 'function'
  ? placeholderModule.getRandomCommentPlaceholder
  : () => '留下你的评论吧';

const getUsedEmojis = typeof emojiData.getUsedEmojis === 'function'
  ? emojiData.getUsedEmojis
  : () => ['😂', '🥺', '😭', '🤣', '😍', '👍', '🔥', '❤️', '🙏', '🥳'];

const getUsedEmojiGroups = typeof emojiData.getUsedEmojiGroups === 'function'
  ? emojiData.getUsedEmojiGroups
  : (list) => {
      const src = Array.isArray(list) && list.length >= 10
        ? list.slice(0, 10)
        : ['😂', '🥺', '😭', '🤣', '😍', '👍', '🔥', '❤️', '🙏', '🥳'];
      return [src.slice(0, 5), src.slice(5, 10)];
    };

const recordUsedEmoji = typeof emojiData.recordUsedEmoji === 'function'
  ? emojiData.recordUsedEmoji
  : () => [];

const insertEmojiAtCursor = typeof emojiData.insertEmojiAtCursor === 'function'
  ? emojiData.insertEmojiAtCursor
  : (text, emoji) => ({ text: (text || '') + (emoji || ''), cursor: ((text || '') + (emoji || '')).length });

const deleteAtCursor = typeof emojiData.deleteAtCursor === 'function'
  ? emojiData.deleteAtCursor
  : (text) => {
      const next = (text || '').slice(0, -1);
      return { text: next, cursor: next.length };
    };

function hideNativeKeyboard() {
  if (typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
    try { wx.hideKeyboard(); } catch (_) {}
  }
}

function persistKeyboardHeightAsync(nextH) {
  if (!(nextH >= 180 && nextH <= 500)) return;
  setTimeout(() => {
    try {
      if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
        wx.setStorageSync('duo_keyboard_height', nextH);
      }
    } catch (_) {}
  }, 300);
}

/**
 * 底部评论输入面板唯一状态构造器：
 * 保证 inputPanelMode ('closed' | 'keyboard' | 'emoji') 与所有 WXML 渲染字段严格原子一致，
 * 杜绝各处分散 setData 产生的非法中间态。
 */
function buildPanelState(mode, extra) {
  let base;
  if (mode === 'keyboard') {
    base = {
      inputPanelMode: 'keyboard',
      isInputExpanded: true,
      focus: true,
      keyboardwidth: true,
      showEmojiPanel: false,
      showKeyboardMask: true,
      usedEmojiCurrent: 0
    };
  } else if (mode === 'emoji') {
    base = {
      inputPanelMode: 'emoji',
      isInputExpanded: true,
      focus: false,
      keyboardHeight: 0,
      keyboardwidth: false,
      showEmojiPanel: true,
      showKeyboardMask: true,
      usedEmojiCurrent: 1
    };
  } else {
    base = {
      inputPanelMode: 'closed',
      isInputExpanded: false,
      focus: false,
      keyboardHeight: 0,
      keyboardwidth: false,
      showEmojiPanel: false,
      showKeyboardMask: false,
      usedEmojiCurrent: 0
    };
  }
  return extra ? Object.assign(base, extra) : base;
}

function consumePendingReplyScroll(page, kbHeight, deferTick) {
  if (!page || !page._pendingScrollReplyId) return;
  const targetScrollId = page._pendingScrollReplyId;
  page._pendingScrollReplyId = null;
  if (page._pendingScrollTimer) {
    clearTimeout(page._pendingScrollTimer);
    page._pendingScrollTimer = null;
  }
  if (typeof page.scrollToReplyTarget !== 'function') return;
  const nextKbH = kbHeight || page.data.keyboardHeight || page.data.lastKeyboardHeight;
  if (!deferTick) {
    page.scrollToReplyTarget(targetScrollId, nextKbH);
    return;
  }
  if (typeof wx !== 'undefined' && typeof wx.nextTick === 'function') {
    wx.nextTick(() => page.scrollToReplyTarget(targetScrollId, nextKbH));
  } else {
    setTimeout(() => page.scrollToReplyTarget(targetScrollId, nextKbH), 16);
  }
}

module.exports = {
  buildPanelState,

  // 点击键盘遮罩，收起键盘与表情面板
  hideKeyboard() {
    this._pendingScrollReplyId = null;
    this._commentInputLineCount = 1;
    hideNativeKeyboard();
    const list = getUsedEmojis();
    const groups = getUsedEmojiGroups(list);
    const hasContent = Boolean(
      (this.data.wbnr && this.data.wbnr.trim().length > 0) ||
      (Array.isArray(this.data.imgs) && this.data.imgs.length > 0)
    );

    // 若输入框无草稿且处于回复状态，同步清空回复上下文与高亮
    // 在 setData 回调（hold-keyboard 已释放为 false 后）再兜底调用一次 wx.hideKeyboard，杜绝“输入框落下但键盘还在”
    const afterCollapse = () => hideNativeKeyboard();
    if (!hasContent && this.data.input && this.data.input.includes('回复')) {
      this.setData(buildPanelState('closed', {
        usedEmojiList: list,
        usedEmojiGroups: groups,
        input: getRandomCommentPlaceholder(),
        xx: null,
        huifub: null,
        index: null,
        activeReplyId: ''
      }), afterCollapse);
    } else {
      this.setData(buildPanelState('closed', {
        usedEmojiList: list,
        usedEmojiGroups: groups
      }), afterCollapse);
    }
  },

  // 评论输入框组件级键盘高度监听（仅响应当前 <textarea>，天然隔离外部弹窗与转发页，无需任何黑名单）
  onCommentKeyboardHeightChange(e) {
    const rawHeight = e && (e.detail ? e.detail.height : e.height);
    const nextH = Number(rawHeight) || 0;

    if (nextH > 0) {
      const isAlreadyAligned =
        this.data.isInputExpanded &&
        this.data.keyboardHeight === nextH &&
        this.data.showKeyboardMask &&
        !this.data.showEmojiPanel;

      if (isAlreadyAligned) {
        consumePendingReplyScroll(this, nextH, false);
        return;
      }

      const nextState = buildPanelState('keyboard', {
        keyboardHeight: nextH,
        lastKeyboardHeight: nextH
      });
      if (this._pendingScrollReplyId && !this.data.activeReplyId) {
        nextState.activeReplyId = this._pendingScrollReplyId;
      }
      this.setData(nextState, () => consumePendingReplyScroll(this, nextH, false));
      persistKeyboardHeightAsync(nextH);
      return;
    }

    // 1. 回复拉起 600ms 保护期内，忽略真机冷启动时的初始 0 高度抖动，防止抹除高亮
    if (Date.now() - (this._replyTriggerTs || 0) < 600) {
      return;
    }
    // 2. 表情面板模式、刚切回键盘或正在触碰表情栏时，忽略键盘收起二次重排
    if (
      this.data.showEmojiPanel ||
      (Date.now() - (this._switchingToKeyboardTs || 0) < 500) ||
      (Date.now() - (this._touchingEmojiBarTs || 0) < 800)
    ) {
      if (this.data.keyboardHeight !== 0) {
        this.setData({ keyboardHeight: 0, keyboardwidth: false });
      }
      return;
    }
    // 3. 处于展开遮罩态或输入框仍聚焦时，键盘偶发 0 高度（换行/切输入法）仅归零高度，不折叠面板或清高亮
    if ((this.data.isInputExpanded && this.data.showKeyboardMask) || this.data.focus) {
      if (this.data.keyboardHeight !== 0) {
        this.setData({ keyboardHeight: 0, keyboardwidth: false });
      }
      return;
    }
    // 4. 已处于收起态，直接跳过
    if (this.data.keyboardHeight === 0 && !this.data.showKeyboardMask) {
      return;
    }

    this.setData(buildPanelState('closed', {
      activeReplyId: ''
    }));
  },

  // 输入框聚焦（合并防抖 + 内存缓存，避免首次升起密集 setData 卡顿）
  onCommentInputFocus(e) {
    this._switchingToKeyboardTs = Date.now();
    const kbH = Number(e && e.detail && e.detail.height) || 0;
    const isAlreadyExpanded = this.data.focus && this.data.showKeyboardMask && !this.data.showEmojiPanel;
    const needsHighlightSelfHeal = Boolean(this._pendingScrollReplyId && !this.data.activeReplyId);

    if (isAlreadyExpanded && (kbH === 0 || this.data.keyboardHeight === kbH)) {
      if (needsHighlightSelfHeal) {
        this.setData({ activeReplyId: this._pendingScrollReplyId });
      }
      consumePendingReplyScroll(this, kbH, true);
      return;
    }

    const wasClosed = !this.data.showKeyboardMask && !this.data.showEmojiPanel && !(this.data.keyboardHeight > 0);
    const nextState = buildPanelState('keyboard');
    if (kbH > 0) {
      nextState.keyboardHeight = kbH;
      nextState.lastKeyboardHeight = kbH;
      persistKeyboardHeightAsync(kbH);
    }
    if (this._pendingScrollReplyId && !this.data.activeReplyId) {
      nextState.activeReplyId = this._pendingScrollReplyId;
    }
    if (wasClosed && (!this.data.usedEmojiList || this.data.usedEmojiList.length === 0)) {
      const list = getUsedEmojis();
      nextState.usedEmojiList = list;
      nextState.usedEmojiGroups = getUsedEmojiGroups(list);
    }
    this.setData(nextState, () => consumePendingReplyScroll(this, kbH, true));
  },

  // 记录输入框失焦时的光标位置（不关闭展开态，避免反复开闭死循环）
  onCommentInputBlur(e) {
    const update = { focus: false };
    if (e && e.detail && typeof e.detail.cursor === 'number') {
      update.currentCursor = e.detail.cursor;
      this.data.currentCursor = e.detail.cursor;
      this.data.currentSelectionEnd = e.detail.cursor;
    }
    this.setData(update);
  },

  // 监听输入框行数变化（最多自适应撑高 4 行）
  onCommentLineChange(e) {
    const lineCount = (e && e.detail && typeof e.detail.lineCount === 'number') ? e.detail.lineCount : 1;
    this._commentInputLineCount = Math.min(lineCount, 4);
  },

  // 实时捕获光标/选区变化，确保表情插入在准确光标位置
  onCommentSelectionChange(e) {
    if (e && e.detail && typeof e.detail.selectionStart === 'number') {
      const start = e.detail.selectionStart;
      const end = typeof e.detail.selectionEnd === 'number' ? e.detail.selectionEnd : start;
      this.data.currentCursor = start;
      this.data.currentSelectionEnd = end;
    }
  },

  // 预览输入框内已选评论图片
  previewSelectedCommentImg() {
    const imgs = this.data.imgs || [];
    if (!imgs.length) return;
    wx.previewImage({
      current: imgs[0],
      urls: imgs
    });
  },

  // 切换键盘与表情面板（单底槽等高切换，0 高度跳动）
  toggleEmojiPanel() {
    if (this.data.showEmojiPanel) {
      this._switchingToKeyboardTs = Date.now();
      this.setData(buildPanelState('keyboard'));
      return;
    }
    this._touchingEmojiBarTs = Date.now();
    hideNativeKeyboard();
    const wasClosed = !this.data.showKeyboardMask && !this.data.focus && !(this.data.keyboardHeight > 0);
    const nextState = buildPanelState('emoji');
    if (wasClosed) {
      const list = getUsedEmojis();
      nextState.usedEmojiList = list;
      nextState.usedEmojiGroups = getUsedEmojiGroups(list);
    }
    this.setData(nextState);
  },

  // 常用表情栏触摸手势捕获：防止触碰瞬间软键盘失焦关掉输入框，支持左右滑切换面板
  onEmojiBarTouchStart(e) {
    this._touchingEmojiBarTs = Date.now();
    const touch = (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]);
    this._emojiTouchStartX = touch && typeof touch.pageX === 'number' ? touch.pageX : 0;
    this._emojiTouchDx = 0;
  },

  onEmojiBarTouchMove(e) {
    this._touchingEmojiBarTs = Date.now();
    const touch = (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]);
    if (touch && typeof touch.pageX === 'number' && typeof this._emojiTouchStartX === 'number') {
      this._emojiTouchDx = touch.pageX - this._emojiTouchStartX;
    }
  },

  onEmojiBarTouchEnd() {
    this._touchingEmojiBarTs = Date.now();
    const dx = Number(this._emojiTouchDx) || 0;
    this._emojiTouchStartX = 0;
    this._emojiTouchDx = 0;
    const min = 5;
    if (dx < -min) {
      hideNativeKeyboard();
      this.setData(buildPanelState('emoji'));
    } else if (dx > min) {
      this._switchingToKeyboardTs = Date.now();
      this.setData(buildPanelState('keyboard'));
    }
  },

  // 常用表情栏横滑翻页：左滑到第 2 页打开表情面板，右滑回第 1 页切回软键盘
  onUsedEmojiSwiperChange(e) {
    if (!e || !e.detail) return;
    if (e.detail.source && e.detail.source !== 'touch') return;
    this._touchingEmojiBarTs = Date.now();
    const current = typeof e.detail.current === 'number' ? e.detail.current : 0;
    if (current === 1) {
      hideNativeKeyboard();
      this.setData(buildPanelState('emoji'));
    } else if (current === 0) {
      this._switchingToKeyboardTs = Date.now();
      this.setData(buildPanelState('keyboard'));
    }
  },

  // 按光标位置插入 Emoji 并持久化最近常用表情
  onSelectEmoji(e) {
    const emoji = e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.emoji : '';
    if (!emoji) return;
    const currentText = this.data.wbnr || '';
    const cursor = (typeof this.data.currentCursor === 'number' && this.data.currentCursor >= 0)
      ? this.data.currentCursor
      : currentText.length;
    const endCursor = (typeof this.data.currentSelectionEnd === 'number' && this.data.currentSelectionEnd >= cursor)
      ? this.data.currentSelectionEnd
      : cursor;
    const { text: nextText, cursor: nextCursor } = insertEmojiAtCursor(currentText, emoji, cursor, endCursor);
    recordUsedEmoji(emoji);
    this.data.currentCursor = nextCursor;
    this.data.currentSelectionEnd = nextCursor;
    this.setData({
      wbnr: nextText,
      currentCursor: nextCursor
    });
  },

  // 退格删除光标前的一个字符或 Emoji
  onDeleteEmoji() {
    const currentText = this.data.wbnr || '';
    if (!currentText) return;
    const cursor = (typeof this.data.currentCursor === 'number' && this.data.currentCursor >= 0)
      ? this.data.currentCursor
      : currentText.length;
    const { text: updatedText, cursor: nextCursor } = deleteAtCursor(currentText, cursor);
    this.data.currentCursor = nextCursor;
    this.data.currentSelectionEnd = nextCursor;
    this.setData({
      wbnr: updatedText,
      currentCursor: nextCursor
    });
  }
};
