/**
 * 评论输入框随机占位文案库 (对齐朵朵 getRandomPlaceholder 机制)
 */
const RANDOM_COMMENT_PLACEHOLDERS = [
  "随手一回，造福大家",
  "发言前请三思哟",
  "真挚的发言会得到大家的点赞",
  "喜欢但心口难开，换马甲马上hi",
  "网上兼职刷单刷信誉都是诈骗",
  "网上贷款先交钱，都是诈骗",
  "未知链接不点击，陌生来电不轻信",
  "个人信息不透露，转账汇款多核实"
];

const DEFAULT_FALLBACK_PLACEHOLDER = "留下你的评论吧";

/**
 * 随机获取一条评论占位提示语
 * @param {string} [exclude] 可选：避免连续两次抽中同一条
 * @returns {string}
 */
function getRandomCommentPlaceholder(exclude) {
  const pool = exclude && RANDOM_COMMENT_PLACEHOLDERS.length > 1
    ? RANDOM_COMMENT_PLACEHOLDERS.filter(item => item !== exclude)
    : RANDOM_COMMENT_PLACEHOLDERS;
  const index = Math.floor(Math.random() * pool.length);
  return pool[index] || DEFAULT_FALLBACK_PLACEHOLDER;
}

/**
 * 判断输入框当前的 placeholder 是否属于默认一级评论占位语（非回复状态）
 * @param {string} input 
 * @returns {boolean}
 */
function isDefaultCommentPlaceholder(input) {
  if (!input) return true;
  if (input.startsWith('回复') || input.includes('回复 @') || input.includes('回复:')) return false;
  if (input === DEFAULT_FALLBACK_PLACEHOLDER) return true;
  return RANDOM_COMMENT_PLACEHOLDERS.includes(input);
}

module.exports = {
  RANDOM_COMMENT_PLACEHOLDERS,
  DEFAULT_FALLBACK_PLACEHOLDER,
  getRandomCommentPlaceholder,
  isDefaultCommentPlaceholder
};
