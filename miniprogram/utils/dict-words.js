/**
 * 本地精选四六级/考研高频词汇库 (约 35 词)
 * 用于小程序冷启动首屏背单词遮罩加载，体积约 2.5KB，零网络依赖
 */

const DICT_WORDS = [
  {
    word: 'abandon',
    phonetic: "/ə'bændən/",
    trans: [{ pos: 'v.', cn: '放弃，遗弃' }, { pos: 'n.', cn: '放任，狂热' }]
  },
  {
    word: 'serendipity',
    phonetic: "/ˌserən'dɪpəti/",
    trans: [{ pos: 'n.', cn: '意外发现美好事物的机缘，小确幸' }]
  },
  {
    word: 'epiphany',
    phonetic: "/ɪ'pɪfəni/",
    trans: [{ pos: 'n.', cn: '顿悟，灵光乍现' }]
  },
  {
    word: 'resilience',
    phonetic: "/rɪ'zɪliəns/",
    trans: [{ pos: 'n.', cn: '韧性，恢复力，适应力' }]
  },
  {
    word: 'luminous',
    phonetic: "/'luːmɪnəs/",
    trans: [{ pos: 'adj.', cn: '发光的，明亮的，清楚明白的' }]
  },
  {
    word: 'silhouette',
    phonetic: "/ˌsɪlu'et/",
    trans: [{ pos: 'n.', cn: '剪影，轮廓，黑影' }]
  },
  {
    word: 'solitude',
    phonetic: "/'sɑːlətuːd/",
    trans: [{ pos: 'n.', cn: '独处，清静，孤寂' }]
  },
  {
    word: 'perseverance',
    phonetic: "/ˌpɜːrsə'vɪrəns/",
    trans: [{ pos: 'n.', cn: '毅力，坚持不懈，百折不挠' }]
  },
  {
    word: 'effervescent',
    phonetic: "/ˌefər'vesnt/",
    trans: [{ pos: 'adj.', cn: '热情洋溢的，欢快活泼的；冒泡的' }]
  },
  {
    word: 'halcyon',
    phonetic: "/'hælsiən/",
    trans: [{ pos: 'adj.', cn: '平静美好的，岁月静好的，幸福祥和的' }]
  },
  {
    word: 'cherish',
    phonetic: "/'tʃerɪʃ/",
    trans: [{ pos: 'v.', cn: '珍爱，怀念，抱有(希望)' }]
  },
  {
    word: 'eloquent',
    phonetic: "/'eləkwənt/",
    trans: [{ pos: 'adj.', cn: '雄辩的，口才出众的，动人的' }]
  },
  {
    word: 'transcend',
    phonetic: "/træn'send/",
    trans: [{ pos: 'v.', cn: '超越，胜过，克服' }]
  },
  {
    word: 'quintessential',
    phonetic: "/ˌkwɪntɪ'senʃl/",
    trans: [{ pos: 'adj.', cn: '最典型的，最本质的，精髓的' }]
  },
  {
    word: 'ineffable',
    phonetic: "/ɪn'efəbl/",
    trans: [{ pos: 'adj.', cn: '妙不可言的，难以言表的美好' }]
  },
  {
    word: 'mellifluous',
    phonetic: "/me'lɪfluəs/",
    trans: [{ pos: 'adj.', cn: '悦耳的，动听的，流畅的' }]
  },
  {
    word: 'aurora',
    phonetic: "/ə'rɔːrə/",
    trans: [{ pos: 'n.', cn: '极光，曙光，朝霞' }]
  },
  {
    word: 'petrichor',
    phonetic: "/'petrɪkɔːr/",
    trans: [{ pos: 'n.', cn: '初雨后的泥土清香' }]
  },
  {
    word: 'sonder',
    phonetic: "/'sɑːndər/",
    trans: [{ pos: 'n.', cn: '意识到每个路人都有鲜活生动人生的瞬间' }]
  },
  {
    word: 'radiance',
    phonetic: "/'reɪdiəns/",
    trans: [{ pos: 'n.', cn: '容光焕发，光辉，灿烂' }]
  },
  {
    word: 'integrity',
    phonetic: "/ɪn'teɡrəti/",
    trans: [{ pos: 'n.', cn: '正直，诚实，完整' }]
  },
  {
    word: 'wanderlust',
    phonetic: "/'wɑːndərlʌst/",
    trans: [{ pos: 'n.', cn: '渴望旅行的热情，流浪癖' }]
  },
  {
    word: 'zenith',
    phonetic: "/'ziːnɪθ/",
    trans: [{ pos: 'n.', cn: '顶峰，鼎盛时期，顶点' }]
  },
  {
    word: 'metaphor',
    phonetic: "/'metəfər/",
    trans: [{ pos: 'n.', cn: '暗喻，象征' }]
  },
  {
    word: 'unwavering',
    phonetic: "/ʌn'weɪvərɪŋ/",
    trans: [{ pos: 'adj.', cn: '坚定不移的，不动摇的' }]
  },
  {
    word: 'authenticity',
    phonetic: "/ˌɔːθen'tɪsəti/",
    trans: [{ pos: 'n.', cn: '真实性，真诚，正宗' }]
  },
  {
    word: 'compassion',
    phonetic: "/kəm'pæʃn/",
    trans: [{ pos: 'n.', cn: '同情，怜悯，关爱' }]
  },
  {
    word: 'catalyst',
    phonetic: "/'kætəlɪst/",
    trans: [{ pos: 'n.', cn: '催化剂，促进因素' }]
  },
  {
    word: 'renaissance',
    phonetic: "/'renəsɑːns/",
    trans: [{ pos: 'n.', cn: '复兴，新生，文艺复兴' }]
  },
  {
    word: 'panorama',
    phonetic: "/ˌpænə'ræmə/",
    trans: [{ pos: 'n.', cn: '全景，全貌，概貌' }]
  },
  {
    word: 'jubilant',
    phonetic: "/'dʒuːbɪlənt/",
    trans: [{ pos: 'adj.', cn: '欢欣鼓舞的，喜气洋洋的' }]
  },
  {
    word: 'ethereal',
    phonetic: "/i'θɪriəl/",
    trans: [{ pos: 'adj.', cn: '超凡脱俗的，空灵唯美的，优雅的' }]
  },
  {
    word: 'vigorous',
    phonetic: "/'vɪɡərəs/",
    trans: [{ pos: 'adj.', cn: '充满活力的，精力充沛的，蓬勃的' }]
  },
  {
    word: 'harmony',
    phonetic: "/'hɑːrməni/",
    trans: [{ pos: 'n.', cn: '和睦，和谐，融洽' }]
  },
  {
    word: 'kaleidoscope',
    phonetic: "/kə'laɪdəskəʊp/",
    trans: [{ pos: 'n.', cn: '万花筒，千变万化，斑斓景致' }]
  }
]

/**
 * 随机获取一个单词
 * @param {string} [excludeWord] 可选，排除的当前单词，避免换一换时重复
 */
function getRandomWord(excludeWord) {
  let pool = DICT_WORDS
  if (excludeWord && DICT_WORDS.length > 1) {
    const filtered = DICT_WORDS.filter((item) => item.word !== excludeWord)
    if (filtered.length > 0) pool = filtered
  }
  const index = Math.floor(Math.random() * pool.length)
  return pool[index] || DICT_WORDS[0]
}

module.exports = {
  DICT_WORDS,
  getRandomWord
}
