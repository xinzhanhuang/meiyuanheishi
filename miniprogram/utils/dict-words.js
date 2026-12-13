/**
 * 本地精选开屏词典库（36 词：16 精选原词 + 20 意识代码先锋词）
 * 用于小程序冷启动首屏词典遮罩加载，零网络依赖
 */

const DICT_WORDS = [
  // 一、保留精选英文词（16 词）
  {
    word: 'abandon',
    phonetic: "/ə'bændən/",
    usphone: "/ə'bændən/",
    ukphone: "/ə'bændən/",
    trans: [{ pos: 'v.', cn: '放弃，遗弃' }, { pos: 'n.', cn: '放任，狂热' }],
    en: 'To let go completely, or give in to unrestrained feeling.'
  },
  {
    word: 'serendipity',
    phonetic: "/ˌserən'dɪpəti/",
    usphone: "/ˌserən'dɪpəti/",
    ukphone: "/ˌserən'dɪpəti/",
    trans: [{ pos: 'n.', cn: '意外发现美好事物的机缘，小确幸' }],
    en: 'The occurrence of finding valuable things by chance.'
  },
  {
    word: 'epiphany',
    phonetic: "/ɪ'pɪfəni/",
    usphone: "/ɪ'pɪfəni/",
    ukphone: "/ɪ'pɪfəni/",
    trans: [{ pos: 'n.', cn: '顿悟，灵光乍现' }],
    en: 'A sudden moment of clarity and striking realization.'
  },
  {
    word: 'resilience',
    phonetic: "/rɪ'zɪliəns/",
    usphone: "/rɪ'zɪljəns/",
    ukphone: "/rɪ'zɪliəns/",
    trans: [{ pos: 'n.', cn: '韧性，恢复力，适应力' }],
    en: 'The quiet strength to recover and grow through adversity.'
  },
  {
    word: 'luminous',
    phonetic: "/'luːmɪnəs/",
    usphone: "/'luːmɪnəs/",
    ukphone: "/'luːmɪnəs/",
    trans: [{ pos: 'adj.', cn: '发光的，明亮的，清楚明白的' }],
    en: 'Radiating soft light, clarity, or quiet brilliance.'
  },
  {
    word: 'silhouette',
    phonetic: "/ˌsɪlu'et/",
    usphone: "/ˌsɪlu'et/",
    ukphone: "/ˌsɪlu'et/",
    trans: [{ pos: 'n.', cn: '剪影，轮廓，黑影' }],
    en: 'A dark outline cast against a brighter background.'
  },
  {
    word: 'effervescent',
    phonetic: "/ˌefər'vesnt/",
    usphone: "/ˌefər'vesnt/",
    ukphone: "/ˌefə'vesnt/",
    trans: [{ pos: 'adj.', cn: '热情洋溢的，欢快活泼的；冒泡的' }],
    en: 'Vivacious, sparkling, and full of buoyant energy.'
  },
  {
    word: 'halcyon',
    phonetic: "/'hælsiən/",
    usphone: "/'hælsiən/",
    ukphone: "/'hælsiən/",
    trans: [{ pos: 'adj.', cn: '平静美好的，岁月静好的，幸福祥和的' }],
    en: 'Denoting a golden period of calm and quiet happiness.'
  },
  {
    word: 'transcend',
    phonetic: "/træn'send/",
    usphone: "/træn'send/",
    ukphone: "/træn'send/",
    trans: [{ pos: 'v.', cn: '超越，胜过，克服' }],
    en: 'To rise beyond ordinary limits and boundaries.'
  },
  {
    word: 'quintessential',
    phonetic: "/ˌkwɪntɪ'senʃl/",
    usphone: "/ˌkwɪntɪ'senʃl/",
    ukphone: "/ˌkwɪntɪ'senʃl/",
    trans: [{ pos: 'adj.', cn: '最典型的，最本质的，精髓的' }],
    en: 'Representing the purest, most typical essence of something.'
  },
  {
    word: 'radiance',
    phonetic: "/'reɪdiəns/",
    usphone: "/'reɪdiəns/",
    ukphone: "/'reɪdiəns/",
    trans: [{ pos: 'n.', cn: '容光焕发，光辉，灿烂' }],
    en: 'Warm light or joy glowing effortlessly from within.'
  },
  {
    word: 'zenith',
    phonetic: "/'ziːnɪθ/",
    usphone: "/'ziːnɪθ/",
    ukphone: "/'zenɪθ/",
    trans: [{ pos: 'n.', cn: '顶峰，鼎盛时期，顶点' }],
    en: 'The highest point reached in the sky or in one’s craft.'
  },
  {
    word: 'metaphor',
    phonetic: "/'metəfər/",
    usphone: "/'metəfɔːr/",
    ukphone: "/'metəfə(r)/",
    trans: [{ pos: 'n.', cn: '暗喻，象征' }],
    en: 'A figure of speech revealing hidden kinship between things.'
  },
  {
    word: 'authenticity',
    phonetic: "/ˌɔːθen'tɪsəti/",
    usphone: "/ˌɔːθen'tɪsəti/",
    ukphone: "/ˌɔːθen'tɪsəti/",
    trans: [{ pos: 'n.', cn: '真实性，真诚，正宗' }],
    en: 'The quality of being genuine and true to oneself.'
  },
  {
    word: 'jubilant',
    phonetic: "/'dʒuːbɪlənt/",
    usphone: "/'dʒuːbɪlənt/",
    ukphone: "/'dʒuːbɪlənt/",
    trans: [{ pos: 'adj.', cn: '欢欣鼓舞的，喜气洋洋的' }],
    en: 'Feeling or expressing triumphant, radiant joy.'
  },
  {
    word: 'harmony',
    phonetic: "/'hɑːrməni/",
    usphone: "/'hɑːrməni/",
    ukphone: "/'hɑːməni/",
    trans: [{ pos: 'n.', cn: '和睦，和谐，融洽' }],
    en: 'A pleasing balance where distinct notes belong together.'
  },

  // 二、意识代码先锋词（20 词）
  {
    word: 'wabi-sabi',
    phonetic: "/ˌwɑːbi 'sɑːbi/",
    usphone: "/ˌwɑːbi 'sɑːbi/",
    ukphone: "/ˌwɑːbi 'sɑːbi/",
    trans: [{ pos: 'n.', cn: '侘寂；在残缺、旧化与无常中看见安静的高级美' }],
    en: 'Finding quiet beauty in imperfection and impermanence.'
  },
  {
    word: 'cyberpunk',
    phonetic: "/'saɪbərpʌŋk/",
    usphone: "/'saɪbərpʌŋk/",
    ukphone: "/'saɪbəpʌŋk/",
    trans: [{ pos: 'n.', cn: '赛博朋克；高科技与低生活交织的霓虹反叛美学' }],
    en: 'High tech, low life; a neon-lit dystopian rebellion.'
  },
  {
    word: 'vaporwave',
    phonetic: "/'veɪpərweɪv/",
    usphone: "/'veɪpərweɪv/",
    ukphone: "/'veɪpəweɪv/",
    trans: [{ pos: 'n.', cn: '蒸汽波；石膏像、复古弹窗与粉蓝夕阳拼出的怀旧反讽' }],
    en: 'A surreal retro-digital aesthetic of 90s nostalgia.'
  },
  {
    word: 'glitch',
    phonetic: "/ɡlɪtʃ/",
    usphone: "/ɡlɪtʃ/",
    ukphone: "/ɡlɪtʃ/",
    trans: [{ pos: 'n.', cn: '故障美学；将像素撕裂与信号错乱视为视觉诗意' }],
    en: 'Visual poetry born from digital errors and distortion.'
  },
  {
    word: 'dreamcore',
    phonetic: "/'driːmkɔːr/",
    usphone: "/'driːmkɔːr/",
    ukphone: "/'driːmkɔː(r)/",
    trans: [{ pos: 'n.', cn: '梦核；低像素、空旷走廊与熟悉又陌生的梦境既视感' }],
    en: 'Surreal, nostalgic imagery evoking half-remembered dreams.'
  },
  {
    word: 'weirdcore',
    phonetic: "/'wɪrdkɔːr/",
    usphone: "/'wɪrdkɔːr/",
    ukphone: "/'wɪəkɔː(r)/",
    trans: [{ pos: 'n.', cn: '怪核；故意失真、反逻辑的互联网图像拼贴美学' }],
    en: 'Disorienting, lo-fi digital collages with eerie charm.'
  },
  {
    word: 'gothic',
    phonetic: "/'ɡɑːθɪk/",
    usphone: "/'ɡɑːθɪk/",
    ukphone: "/'ɡɒθɪk/",
    trans: [{ pos: 'adj.', cn: '哥特；黑色丝绒、尖顶建筑与冷峻浪漫的暗夜审美' }],
    en: 'Dark romanticism rooted in mystery and shadow.'
  },
  {
    word: 'steampunk',
    phonetic: "/'stiːmpʌŋk/",
    usphone: "/'stiːmpʌŋk/",
    ukphone: "/'stiːmpʌŋk/",
    trans: [{ pos: 'n.', cn: '蒸汽朋克；黄铜齿轮与维多利亚蒸汽机械的复古科幻' }],
    en: 'Retro-futuristic worlds powered by brass and steam.'
  },
  {
    word: 'biopunk',
    phonetic: "/'baɪoʊpʌŋk/",
    usphone: "/'baɪoʊpʌŋk/",
    ukphone: "/'baɪəʊpʌŋk/",
    trans: [{ pos: 'n.', cn: '生物朋克；基因、菌丝与生命形态边界的科幻美学' }],
    en: 'Speculative aesthetics exploring biology and organic tech.'
  },
  {
    word: 'camp',
    phonetic: "/kæmp/",
    usphone: "/kæmp/",
    ukphone: "/kæmp/",
    trans: [{ pos: 'n.', cn: '坎普风；极致浮夸与戏剧反讽，把“太过了”玩成高级幽默' }],
    en: 'Deliberate theatricality, irony, and playful excess.'
  },
  {
    word: 'flapper',
    phonetic: "/'flæpər/",
    usphone: "/'flæpər/",
    ukphone: "/'flæpə(r)/",
    trans: [{ pos: 'n.', cn: '摩登自由派；打破旧礼教的 1920 年代爵士灵魂' }],
    en: 'A free-spirited rebel of the Roaring Twenties.'
  },
  {
    word: 'slacker',
    phonetic: "/'slækər/",
    usphone: "/'slækər/",
    ukphone: "/'slækə(r)/",
    trans: [{ pos: 'n.', cn: '松弛观察者；反内卷、不被焦虑绑架的清醒派' }],
    en: 'Unhurried, unbothered, and quietly observant.'
  },
  {
    word: 'raver',
    phonetic: "/'reɪvər/",
    usphone: "/'reɪvər/",
    ukphone: "/'reɪvə(r)/",
    trans: [{ pos: 'n.', cn: '电子舞池灵魂；属于低频鼓点、闪光灯与凌晨现场' }],
    en: 'A nocturnal soul alive in basslines and strobe lights.'
  },
  {
    word: 'existentialism',
    phonetic: "/ˌeɡzɪ'stenʃəlɪzəm/",
    usphone: "/ˌeɡzɪ'stenʃəlɪzəm/",
    ukphone: "/ˌeɡzɪ'stenʃəlɪzəm/",
    trans: [{ pos: 'n.', cn: '存在主义；存在先于本质，人生意义由自己亲手书写' }],
    en: 'Existence precedes essence; you author your own meaning.'
  },
  {
    word: 'nihilism',
    phonetic: "/'naɪəlɪzəm/",
    usphone: "/'naɪəlɪzəm/",
    ukphone: "/'naɪəlɪzəm/",
    trans: [{ pos: 'n.', cn: '虚无主义；看透一切皆空后反而获得的轻盈自由' }],
    en: 'A quiet freedom found after letting go of fixed absolutes.'
  },
  {
    word: 'stoicism',
    phonetic: "/'stoʊɪsɪzəm/",
    usphone: "/'stoʊɪsɪzəm/",
    ukphone: "/'stəʊɪsɪzəm/",
    trans: [{ pos: 'n.', cn: '斯多葛主义；区分可控与不可控，外界风浪中内在如磐石' }],
    en: 'Inner calm through focusing only on what you can control.'
  },
  {
    word: 'panopticon',
    phonetic: "/pæ'nɑːptɪkɑːn/",
    usphone: "/pæ'nɑːptɪkɑːn/",
    ukphone: "/pæ'nɒptɪkən/",
    trans: [{ pos: 'n.', cn: '全景监狱；对无处不在的凝视与算法规训保持警觉' }],
    en: 'A reminder to stay awake under invisible observation.'
  },
  {
    word: 'spectacle',
    phonetic: "/'spektəkl/",
    usphone: "/'spektəkl/",
    ukphone: "/'spektəkl/",
    trans: [{ pos: 'n.', cn: '景观社会；警惕被滤镜与消费符号包装出来的虚假真实' }],
    en: 'A world where curated images replace lived reality.'
  },
  {
    word: 'psychedelic',
    phonetic: "/ˌsaɪkə'delɪk/",
    usphone: "/ˌsaɪkə'delɪk/",
    ukphone: "/ˌsaɪkə'delɪk/",
    trans: [{ pos: 'adj.', cn: '迷幻视觉；万花筒撞色与打破知觉边界的感官实验' }],
    en: 'Vivid, mind-bending patterns expanding sensory boundaries.'
  },
  {
    word: 'goblincore',
    phonetic: "/'ɡɑːblɪnkɔːr/",
    usphone: "/'ɡɑːblɪnkɔːr/",
    ukphone: "/'ɡɒblɪnkɔː(r)/",
    trans: [{ pos: 'n.', cn: '地精美学；迷恋苔藓、蘑菇与森林泥土的奇趣自然物' }],
    en: 'Celebrating moss, mushrooms, and overlooked forest treasures.'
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
