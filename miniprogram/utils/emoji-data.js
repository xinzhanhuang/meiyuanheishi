/**
 * 苹果原生风格 Emoji 数据集 & 朵朵 1:1 常用表情控制器
 */
const EMOJI_LIST = [
  // 经典脸部表情 (每行5个，对齐朵朵 faceList 142x142 网格)
  '😂', '🤣', '🥺', '😭', '😍',
  '🥰', '😘', '😊', '😁', '😆',
  '😅', '🙂', '🙃', '😉', '😇',
  '🤩', '😋', '😛', '😜', '🤪',
  '😝', '🤑', '🤗', '🫣', '🤫',
  '🫢', '🫡', '🤨', '🧐', '🤓',
  '😎', '🥸', '🥳', '😏', '😒',
  '😞', '😔', '😟', '😕', '🙁',
  '😣', '😖', '😫', '😩', '😢',
  '😮‍💨', '😤', '😠', '😡', '🤬',
  '🤯', '😳', '🥵', '🥶', '😱',
  '😨', '😰', '😥', '😓', '🤔',
  '🫠', '🤐', '🤢', '🤮', '🤧',
  '😷', '🤒', '🤕', '🥱', '😴',
  '🤤', '😵', '😵‍💫', '🤠', '🤡',
  // 鬼怪与手势互动
  '💩', '👻', '💀', '👽', '🤖',
  '👍', '👎', '👏', '🙌', '🫶',
  '🤝', '🙏', '✌️', '👌', '🤌',
  '🤏', '🤞', '🤟', '🤘', '🤙',
  '👈', '👉', '👆', '👇', '☝️',
  '✋', '👋', '💪', '👊', '✊',
  // 爱心与校园生活氛围
  '❤️', '🧡', '💛', '💚', '💙',
  '💜', '🖤', '🤍', '💔', '❤️‍🔥',
  '💕', '💞', '💓', '💗', '💖',
  '✨', '🌟', '💥', '🔥', '💯',
  '💢', '💤', '🎉', '🎊', '🎈',
  '☕️', '🧋', '🍺', '🍻', '🍰'
];

// 第三行默认展示的 10 个高频快捷表情 (1:1 朵朵 usedEmojiHelper MAX=10，分2页每页5个)
const DEFAULT_USED_EMOJIS = ['😂', '🥺', '😭', '🤣', '😍', '👍', '🔥', '🙏', '🥳', '❤️'];
const MAX_USED_EMOJIS = 10;
const STORAGE_KEY = 'duo_used_emoji_list_v1';
let _memoryUsedEmojis = null;

/**
 * 获取第三行快捷栏的 10 个常用表情 (内存缓存优先，绝不在触控关键帧阻塞 Storage I/O)
 */
function getUsedEmojis() {
  if (Array.isArray(_memoryUsedEmojis) && _memoryUsedEmojis.length > 0) {
    return _memoryUsedEmojis;
  }
  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      const cached = wx.getStorageSync(STORAGE_KEY);
      if (Array.isArray(cached) && cached.length > 0) {
        const merged = [...cached];
        for (const def of DEFAULT_USED_EMOJIS) {
          if (merged.length >= MAX_USED_EMOJIS) break;
          if (!merged.includes(def)) merged.push(def);
        }
        _memoryUsedEmojis = merged.slice(0, MAX_USED_EMOJIS);
        return _memoryUsedEmojis;
      }
    }
  } catch (e) {}
  _memoryUsedEmojis = DEFAULT_USED_EMOJIS.slice(0, MAX_USED_EMOJIS);
  return _memoryUsedEmojis;
}

/**
 * 将常用表情按每页 4 个拆分为 2 组 (适配第二行右侧横滑区：每页4个 + next-margin 露出第5个半边)
 * @param {string[]} [list]
 * @returns {string[][]}
 */
function getUsedEmojiGroups(list) {
  const source = Array.isArray(list) && list.length >= 8 ? list : getUsedEmojis();
  return [source.slice(0, 4), source.slice(4, 8)];
}

/**
 * 记录刚使用的表情并更新前 10 个常用表情
 * @param {string} emoji 
 * @returns {string[]} 最新前10个常用表情
 */
function recordUsedEmoji(emoji) {
  if (!emoji) return getUsedEmojis();
  const current = getUsedEmojis();
  const next = [emoji, ...current.filter(item => item !== emoji)].slice(0, MAX_USED_EMOJIS);
  _memoryUsedEmojis = next;
  try {
    if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
      wx.setStorageSync(STORAGE_KEY, next);
    }
  } catch (e) {}
  return next;
}

/**
 * 在指定光标位置插入 Emoji (对齐朵朵 DuoInput.addEmoji，支持选区替换或光标处插入)
 * @param {string} text
 * @param {string} emoji
 * @param {number} [cursor]
 * @param {number} [endCursor]
 * @returns {{ value: string, cursor: number, text: string }}
 */
function insertEmojiAtCursor(text, emoji, cursor, endCursor) {
  const safeText = typeof text === 'string' ? text : '';
  if (!emoji) return { text: safeText, value: safeText, cursor: safeText.length };
  const start = (typeof cursor === 'number' && cursor >= 0 && cursor <= safeText.length)
    ? cursor
    : safeText.length;
  const end = (typeof endCursor === 'number' && endCursor >= start && endCursor <= safeText.length)
    ? endCursor
    : start;
  const before = safeText.slice(0, start);
  const after = safeText.slice(end);
  const next = before + emoji + after;
  return {
    text: next,
    value: next,
    cursor: start + emoji.length
  };
}

/**
 * 辅助方法：删除末尾的一个字符或一个Emoji（包含复合Emoji与变体）
 * @param {string} text 
 * @returns {string}
 */
function deleteLastCharOrEmoji(text) {
  if (!text || typeof text !== 'string') return '';
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });
    const segments = Array.from(segmenter.segment(text));
    if (segments.length === 0) return '';
    segments.pop();
    return segments.map(s => s.segment).join('');
  }
  const chars = Array.from(text);
  if (chars.length === 0) return '';
  chars.pop();
  return chars.join('');
}

/**
 * 按光标位置退格删除一个字符或 Emoji
 * @param {string} text
 * @param {number} [cursor]
 * @returns {{ value: string, cursor: number }}
 */
function deleteAtCursor(text, cursor) {
  const safeText = typeof text === 'string' ? text : '';
  if (!safeText) return { text: '', value: '', cursor: 0 };
  const pos = (typeof cursor === 'number' && cursor >= 0 && cursor <= safeText.length)
    ? cursor
    : safeText.length;
  if (pos === 0) return { text: safeText, value: safeText, cursor: 0 };
  const before = safeText.slice(0, pos);
  const after = safeText.slice(pos);
  const nextBefore = deleteLastCharOrEmoji(before);
  const next = nextBefore + after;
  return {
    text: next,
    value: next,
    cursor: nextBefore.length
  };
}

module.exports = {
  EMOJI_LIST,
  DEFAULT_USED_EMOJIS,
  getUsedEmojis,
  getUsedEmojiGroups,
  recordUsedEmoji,
  insertEmojiAtCursor,
  deleteLastCharOrEmoji,
  deleteAtCursor
};
