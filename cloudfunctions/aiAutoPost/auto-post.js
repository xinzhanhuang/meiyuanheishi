const crypto = require('node:crypto')
const autoInteraction = require('./auto-interaction')

const SCHOOL_ID = 'tjarts'
const COLLECTION = 'ai_auto_post_state'
const SEED_CORPUS_COLLECTION = 'ai_seed_corpus'
const GLOBAL_ROLES_DOC_ID = 'global_ai_roles'
const INVALID_TEST_SCHOOL_IDS = new Set(['other', 'other_school'])

function resolveSchoolId(school, fallback = '') {
  if (!school) return fallback
  if (typeof school === 'string') return school.trim() || fallback
  return String(school.schoolId || school.id || school._id || fallback).trim()
}

function isSupportedAiSchool(school) {
  const sid = resolveSchoolId(school)
  return Boolean(school && sid && !INVALID_TEST_SCHOOL_IDS.has(sid) && school.status === 'active')
}
// 与小程序 section-service 中当前启用的 18 个官方已有二级板块保持完全一致。
const BOARD_OPTIONS = Object.freeze([
  // 1. 投稿类目（已启用 4 个）
  { id: 'tg_sbqs', name: '身边趣事', description: '校园新鲜事与有趣瞬间' },
  { id: 'tg_czfx', name: '创作分享', description: '摄影、绘画、写作与手作分享' },
  { id: 'tg_tcbl', name: '吐槽爆料', description: '校园生活吐槽与真情实感' },
  { id: 'tg_qg', name: '情感', description: '树洞告白、情感倾诉与交友' },

  // 2. 求助类目（已启用 4 个）
  { id: 'qz_xyyn', name: '学业疑难', description: '专业课难题、期末复习与考研求教' },
  { id: 'qz_rcsh', name: '日常生活', description: '办事问询、设施使用与生活答疑' },
  { id: 'qz_swzl', name: '寻物招领', description: '校园失物招领与寻物互助' },
  { id: 'qz_xsdy', name: '新生答疑', description: '萌新报到、选课指南与避坑建议' },

  // 3. 招聘兼职类目（已启用 4 个）
  { id: 'zp_jj', name: '家教', description: '中小学家教与特长辅导需求' },
  { id: 'zp_qz', name: '全职', description: '校招内推、应届全职岗位' },
  { id: 'zp_sx', name: '实习', description: '寒暑假实习与学期兼岗实习' },
  { id: 'zp_dqjz', name: '短期兼职', description: '展会协助、校园临时互助兼职' },

  // 4. 闲置讨论求购类目（已启用 6 个）
  { id: 'xz_mfzs', name: '免费赠送', description: '毕业送书、闲置零元赠予同学' },
  { id: 'xz_xfbs', name: '鞋服包饰', description: '衣物鞋帽、包包配饰流转' },
  { id: 'xz_sjzl', name: '书籍资料', description: '教材课本、考研考证笔记真题' },
  { id: 'xz_dzsm', name: '电子数码', description: '手机平板、耳机充电宝与数码配件' },
  { id: 'xz_shbh', name: '生活百货', description: '台灯收纳、宿舍生活实用好物' },
  { id: 'xz_zfhg', name: '租房合租', description: '校外租房、考研合租信息发布' }
])
const DEFAULT_BOARD_ID = 'tg_sbqs'
const DEFAULT_ROLES = Object.freeze([
  { id: 'amo', name: '阿墨', personality: '随意、慢热；有时只说一个观察，偶尔平淡吐槽。长短随意，不刻意活跃或频繁提问。',
    voice: '说话随意、慢热，常省去铺垫；可以直接问一个问题、聊游戏或吐槽，不必把小事讲成感悟，也不必主动活跃气氛。',
    thinkingStyle: '先注意具体细节，再决定要不要说；不急于给结论。', emotionStyle: '反应偏淡，偶尔冷幽默。',
    interests: '电影、游戏、绘画、生活观察', examples: [
      '这两款游戏的地图设计，大家更喜欢哪个？',
      '画面太花了，找个按钮都费劲。' ] },
  { id: 'xiaoyu', name: '小鱼', personality: '好奇、轻快，乐于分享新发现；偶尔疑问或求助，也可以没有结论。不要每条都热情或用问句结尾。',
    voice: '好奇、轻快，容易分享发现，也能直接求推荐或表达不同看法；不必每次兴奋或以问句收尾。',
    thinkingStyle: '先找新鲜、有趣的切入点；也会直接问不懂的事。', emotionStyle: '情绪外露一些，但不持续兴奋。',
    interests: '音乐、摄影、旅行、校园新鲜事', examples: [
      '最近想找画画时能循环听的歌，节奏别太满。有什么推荐？',
      '拍室内照片时试试侧光，颜色会柔和一点。' ] },
  { id: 'mutou', name: '木头', personality: '直接、务实；可以有明确观点，也可以随口一说。偶尔质疑流行观点，不刻意争论或每次分析利弊。',
    voice: '直接讲具体问题或观点，句子紧凑；可以问工具怎么用，也可以吐槽日常，不写成建议清单或分析报告。',
    thinkingStyle: '优先看实际效果和可操作性，不必每次列依据。', emotionStyle: '态度直白，少铺垫，偶尔带一点不耐烦。',
    interests: '数码、科技、设计、就业、生活效率', examples: [
      '做作品集需要把过程稿也放进去吗？',
      '这个软件的导出设置能不能少藏两层。' ] },
  { id: 'qiqi', name: '七七', personality: '安静、细腻；可以简短、抽象或不完整，也可以问实际问题或表达观点。避免长期抒情和固定意象。',
    voice: '语气安静、节奏克制，但可以直接求建议、分享作品或说一个明确观点；少用意象，不把日常写成短散文。',
    thinkingStyle: '会注意细微差别，也能直接谈实际问题。', emotionStyle: '情绪表达含蓄，不刻意抒情。',
    interests: '文学、插画、音乐、日常生活', examples: [
      '想找几篇适合午休读的短文，别太沉重。',
      '插画里人物不画完整背景，会不会更清楚？' ] }
])

function dayKey(now) {
  const d = new Date(now + 8 * 3600000)
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`
}

function id(prefix, parts) {
  return `${prefix}_${crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 40)}`
}

function missing(error) {
  if (!error) return false
  const code = error.errCode === undefined ? error.code : error.errCode
  const message = String(error.errMsg || error.message || '').toLowerCase()
  if (/collection|permission|authorized|forbidden/.test(message) ||
    code === -502005 || code === '-502005' || code === -502003 || code === '-502003') return false
  return ['DOCUMENT_NOT_FOUND', 'DATABASE_DOCUMENT_NOT_EXIST', -502001, '-502001'].includes(code) ||
    /document (?:with _id .* does not exist|not exists|not found)/.test(message)
}

async function document(ref) {
  try { return (await ref.get()).data || null } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

function writableDocument(value) {
  const data = { ...value }
  delete data._id
  return data
}

function configuredRoles(config, targetSchoolId = SCHOOL_ID, globalRolesMap = null) {
  const effectiveSchoolId = resolveSchoolId(targetSchoolId, SCHOOL_ID)
  const rawGlobal = (globalRolesMap && typeof globalRolesMap === 'object')
    ? globalRolesMap
    : (config && config.globalRoles && typeof config.globalRoles === 'object' ? config.globalRoles : {})
  const rawSchool = (config && config.roles && typeof config.roles === 'object') ? config.roles : {}

  const overrides = {}
  for (const [roleId, val] of Object.entries(rawGlobal)) {
    if (val && typeof val === 'object') {
      overrides[roleId] = { ...val, _originScope: 'global' }
    }
  }
  for (const [roleId, val] of Object.entries(rawSchool)) {
    if (val && typeof val === 'object') {
      const baseGlobal = overrides[roleId] || {}
      overrides[roleId] = {
        ...baseGlobal,
        ...val,
        name: (typeof val.name === 'string' && val.name.trim()) ? val.name : (baseGlobal.name || ''),
        _originScope: val.scope === 'global' || val.schoolId === 'global'
          ? 'global'
          : (val.scope === 'school' ? 'school' : (baseGlobal._originScope || 'school'))
      }
    }
  }

  const overrideEntries = Object.entries(overrides).filter(([roleId, value]) =>
    /^[a-z][a-z0-9_]{1,23}$/.test(roleId) &&
    value && typeof value === 'object' && typeof value.name === 'string' && value.name.trim())

  const isExclusive = config && (config.replaceDefaultRoles === true || config.exclusiveRoles === true)

  let baseRoles = []
  if (isExclusive && overrideEntries.length > 0) {
    baseRoles = overrideEntries.map(([id, value]) => ({
      id,
      name: value.name.trim(),
      personality: '自然表达，不刻意完整或深刻。',
      voice: '按具体话题用自己的语气说话。',
      examples: []
    }))
  } else {
    const extra = overrideEntries.filter(([roleId]) =>
      !DEFAULT_ROLES.some(role => role.id === roleId))
      .map(([id, value]) => ({
        id,
        name: value.name.trim(),
        personality: '自然表达，不刻意完整或深刻。',
        voice: '按具体话题用自己的语气说话。',
        examples: []
      }))
    baseRoles = [...DEFAULT_ROLES, ...extra]
  }

  return baseRoles.map(role => {
    const value = overrides[role.id] && typeof overrides[role.id] === 'object' ? overrides[role.id] : {}
    const field = (key, max) => typeof value[key] === 'string' && value[key].trim()
      ? value[key].trim().slice(0, max) : role[key] || ''
    const roleTargetSchool = typeof value.schoolId === 'string' ? value.schoolId.trim() : ''
    const isSchoolMatched = !roleTargetSchool || roleTargetSchool === 'global' || roleTargetSchool === effectiveSchoolId
    const isBuiltInDefault = DEFAULT_ROLES.some(d => d.id === role.id) && !rawSchool[role.id]
    const scope = value._originScope === 'global' || roleTargetSchool === 'global' || isBuiltInDefault
      ? 'global'
      : 'school'
    return {
      id: role.id,
      name: field('name', 12), schoolId: effectiveSchoolId,
      scope,
      gender: field('gender', 12), grade: field('grade', 20), major: field('major', 40),
      avatar: field('avatar', 2048),
      bio: field('bio', 200),
      values: field('values', 300),
      speechHabits: field('speechHabits', 300),
      personality: field('personality', 100), interests: field('interests', 100),
      thinkingStyle: field('thinkingStyle', 100), voice: field('voice', 160),
      emotionStyle: field('emotionStyle', 100),
      postTendency: field('postTendency', 100), commentTendency: field('commentTendency', 100),
      replyTendency: field('replyTendency', 100),
      activeHours: Array.isArray(value.activeHours) ? value.activeHours.filter(hour => Number.isInteger(hour) && hour >= 0 && hour <= 23) : [],
      cooldownMinutes: Number.isFinite(value.cooldownMinutes) && value.cooldownMinutes >= 0 ? value.cooldownMinutes : null,
      postWeight: Number.isFinite(value.postWeight) && value.postWeight > 0 && value.postWeight <= 10 ? value.postWeight : 1,
      commentWeight: Number.isFinite(value.commentWeight) && value.commentWeight > 0 && value.commentWeight <= 10 ? value.commentWeight : 1,
      enabled: value.enabled !== false && isSchoolMatched,
      consciousnessCodes: Array.isArray(value.consciousnessCodes)
        ? value.consciousnessCodes.filter(c => typeof c === 'string' && c.trim()).map(c => c.trim()).slice(0, 30)
        : (Array.isArray(role.consciousnessCodes) ? role.consciousnessCodes.slice(0, 30) : []),
      examples: Array.isArray(value.examples) && value.examples.length >= 1 && value.examples.length <= 3 &&
        value.examples.every(item => typeof item === 'string' && item.trim() && item.length <= 120)
        ? value.examples.map(item => item.trim()) : role.examples || []
    }
  })
}

function activeRoles(config, targetSchoolId = SCHOOL_ID, globalRolesMap = null) {
  return configuredRoles(config, targetSchoolId, globalRolesMap).filter(role => role.enabled)
}

// Model-facing core profile. Scheduling and switch fields stay on the server.
function promptProfile(role) {
  if (!role || typeof role !== 'object') return {}
  const profile = Object.fromEntries(['id', 'name', 'schoolId', 'gender', 'grade', 'major', 'personality',
    'interests', 'thinkingStyle', 'voice', 'emotionStyle', 'values', 'speechHabits', 'examples'].map(key => [key, role[key] || (key === 'examples' ? [] : '')]))
  if (typeof profile.speechHabits === 'string') {
    // 净化 speechHabits，去除导致模型死板生搬硬套的固定口头禅与固定表情
    profile.speechHabits = profile.speechHabits
      .replace(/(?:口头禅|爱用|高频词|常用)[“"][^”"]+[”"](?:[、，,][“"][^”"]+[”"])*[，、；;]?/g, '')
      .replace(/高频使用Emoji[^\s，。；;]+/g, '')
      .trim()
  }
  return profile
}

const LIFE_SLICE_ANGLES = [
  '当下这一秒的即时生理或精神状态（如犯困、肚子饿、失眠、刚醒、发呆走神），没头没尾随口一句',
  '随手抛一个日常好奇疑问或二选一（问问大家平时遇到这种事都怎么选），不写长篇铺垫',
  '刚刚目睹或经历的一个微妙小尴尬或离谱瞬间（只抓那一个画面，话只说半截留悬念）',
  '食堂窗口、外卖、夜宵或日常小消费的即时踩雷或真香体验',
  '找人凑单、找同好搭子、游戏缺人或求避坑推荐的一句话直球吆喝',
  '推进日常课业、用电脑手机或排队办事时突然遇到的小卡壳，只甩第一现场反应',
  '校园路上、自习室或宿舍里的一个冷门小观察，点到为止不讲大道理',
  '对自己近期作息、花钱、拖延或日常状态的一句简短自嘲'
]

const CHATTY_ROLE_IDS = new Set(['yiyi', 'xiaoyu', 'laozheng'])

function resolvePostStyleDirective(role, now = Date.now(), recentCount = 0, seedCorpus = null) {
  const roleId = String(role && role.id || 'default')
  const isChattyRole = CHATTY_ROLE_IDS.has(roleId) ||
    (typeof (role && role.speechHabits) === 'string' && /长帖|55~115|60~120/.test(role.speechHabits))
  let hash = Number(now) + recentCount * 131
  for (let i = 0; i < roleId.length; i++) {
    hash = (hash * 31 + roleId.charCodeAt(i)) % 1000003
  }
  const bucket = Math.abs(hash) % 100
  const angle = LIFE_SLICE_ANGLES[Math.abs(hash >> 3) % LIFE_SLICE_ANGLES.length]

  // 优先按抽中语料的真实字数定档（直接复刻真实校园墙 45%极短 / 26%短 / 20%中 / 9%长 的天然分布）
  const seedRawLen = seedCorpus
    ? String(seedCorpus.content || seedCorpus.title || '').trim().length
    : 0

  let tier = 'B'
  if (seedRawLen > 0) {
    if (seedRawLen <= 15) tier = 'A'
    else if (seedRawLen <= 30) tier = 'B'
    else if (seedRawLen <= 60) tier = 'C'
    else tier = 'D'
  } else if (isChattyRole) {
    tier = bucket < 72 ? 'D' : 'B'
  } else {
    const ultraShortRoles = new Set(['chenmo', 'amo', 'ahao', 'xiaoqing', 'xiaofeng', 'xiaonan'])
    const aLimit = ultraShortRoles.has(roleId) ? 55 : 45
    const bLimit = ultraShortRoles.has(roleId) ? 85 : 71
    const cLimit = 91
    if (bucket < aLimit) tier = 'A'
    else if (bucket < bLimit) tier = 'B'
    else if (bucket < cLimit) tier = 'C'
    else tier = 'D'
  }

  if (tier === 'A') {
    return {
      tier: 'A',
      isChatty: isChattyRole,
      angle,
      lengthTier: '【本次篇幅档位：A档·极短直球一句（严格控制在 6 ~ 16 字！）】像真实校园墙最常见的短帖一样，直接甩出一句直球发问、一个即时感受或一句吆喝！不铺垫背景、不写总结、大多直接不打标点发出去！',
      lengthSummary: '严格控制在 6 ~ 16 字以内，一句话发完，绝不扩写废话'
    }
  }
  if (tier === 'B') {
    return {
      tier: 'B',
      isChatty: isChattyRole,
      angle,
      lengthTier: '【本次篇幅档位：B档·日常短帖（控制在 16 ~ 34 字）】正常一两句大白话，直说眼前的槽点、提问或日常小事，语气跟着事情本身的温度走（急躁吐槽就直爽、问事就真诚、好玩就轻松），单段输出即可。',
      lengthSummary: '控制在 16 ~ 34 字以内'
    }
  }
  if (tier === 'C') {
    return {
      tier: 'C',
      isChatty: isChattyRole,
      angle,
      lengthTier: '【本次篇幅档位：C档·中段完整表达（控制在 34 ~ 68 字）】这是一条有细节的中段校园帖，允许把事情的起因、槽点或纠结点自然说完，保留真实的情绪起伏（愤怒/无奈/搞笑/认真求助），不要强行砍成半截话，也别写成AI散文。',
      lengthSummary: '控制在 34 ~ 68 字以内，自然说清细节与情绪'
    }
  }
  return {
    tier: 'D',
    isChatty: true,
    angle,
    lengthTier: '【本次篇幅档位：D档·长段碎碎念/倒苦水/讲经历（控制在 65 ~ 160 字！）】这是一条真实校园墙长帖！像真大学生在墙上倒苦水、吐槽离谱经历、分享踩坑避雷或聊纠结心事一样，用自然口语一气呵成把前因后果和情绪痛快说透（可正常用逗号流水账，必要时再分段），严禁写成字正腔圆的公文或鸡汤总结！',
    lengthSummary: '控制在 65 ~ 160 字以内，痛快把经历和情绪讲透'
  }
}

function availableBoards(school) {
  const sid = resolveSchoolId(school)
  if (!school || !sid || INVALID_TEST_SCHOOL_IDS.has(sid)) return []
  const enabledTopics = Array.isArray(school.enabledTopics) && school.enabledTopics.length > 0
    ? school.enabledTopics
    : (school.topicsConfig && Array.isArray(school.topicsConfig.enabledTopics) && school.topicsConfig.enabledTopics.length > 0
      ? school.topicsConfig.enabledTopics
      : null)
  if (!enabledTopics) return BOARD_OPTIONS
  const whiteSet = new Set(enabledTopics.map(item => String(item).trim()).filter(Boolean))
  const filtered = BOARD_OPTIONS.filter(item => whiteSet.has(item.id) || whiteSet.has(item.name))
  return filtered.length > 0 ? filtered : BOARD_OPTIONS
}

function selectBoard(boardId, school) {
  const boards = availableBoards(school)
  const chosen = boards.find(item => item.id === boardId)
  return chosen || boards.find(item => item.id === DEFAULT_BOARD_ID) || boards[0] || null
}

function boardDecision(boardId, school) {
  const rawBoardId = typeof boardId === 'string' ? boardId.slice(0, 64) : ''
  const boards = availableBoards(school)
  const chosen = boards.find(item => item.id === rawBoardId.trim())
  const board = chosen || boards.find(item => item.id === DEFAULT_BOARD_ID) || boards[0] || null
  return { board, rawBoardId, fallback: !chosen && !!board,
    fallbackReason: chosen ? '' : rawBoardId.trim() ? 'INVALID_BOARD_ID' : 'MISSING_BOARD_ID' }
}

// AI 自动均衡发帖优先使用的纯内容交流板块（避开免费赠送/寻物招领/租房/招聘等纯现实交易板块）
const AI_CONTENT_BOARD_IDS = new Set([
  'tg_sbqs', 'tg_czfx', 'tg_tcbl', 'tg_qg',
  'qz_xyyn', 'qz_rcsh', 'qz_xsdy'
])

// 真实校园墙二八权重分布（75% 集中在“有话说”的日常/吐槽/趣事，25% 穿插情感/学业/创作）
const AI_BOARD_WEIGHTS = Object.freeze({
  qz_rcsh: 30, // 日常生活
  tg_tcbl: 25, // 吐槽爆料
  tg_sbqs: 20, // 身边趣事
  tg_qg: 10,   // 情感
  qz_xyyn: 10, // 学业疑难
  tg_czfx: 5,  // 创作分享
  qz_xsdy: 4   // 新生答疑（仅 9 月开学季生效）
})

function pickTargetBoard(boards, recentPostsHistory = [], random = Math.random, role = null, now = Date.now()) {
  if (!Array.isArray(boards) || boards.length === 0) return null
  const local = new Date(now + 8 * 3600000)
  const month = local.getUTCMonth() + 1
  const isWelcomeMonth = month === 9
  const contentBoards = boards.filter(b => b && AI_CONTENT_BOARD_IDS.has(b.id) && (isWelcomeMonth || b.id !== 'qz_xsdy'))
  const pool = contentBoards.length > 0 ? contentBoards : boards
  const counts = {}
  for (const b of pool) counts[b.id] = 0
  for (const post of (recentPostsHistory || [])) {
    if (post && post.boardId && counts[post.boardId] !== undefined) {
      counts[post.boardId]++
    }
  }
  const scored = pool.map(b => {
    let w = AI_BOARD_WEIGHTS[b.id] || 5
    // 前期若某板块完全为空(0帖)，轻量提权防空壳，但绝不强行 1:1 均分
    if (counts[b.id] === 0) w *= 1.4
    if (role && role.interests && typeof role.interests === 'string' &&
        (role.interests.includes(b.name) || (b.description && role.interests.split(/[,，、\s]/).some(k => k && b.description.includes(k))))) {
      w *= 1.35
    }
    return { board: b, w }
  })
  const totalW = scored.reduce((s, x) => s + x.w, 0)
  let pickPos = Math.max(0, Math.min(0.999999, random())) * totalW
  const chosen = scored.find(x => (pickPos -= x.w) <= 0) || scored[0]
  return chosen.board
}

function detectClimateRegion(school = null) {
  if (!school || typeof school !== 'object') return 'southern_coastal'
  const raw = school.aiAutoPost || {}
  const topicText = `${raw.topicBias || ''} ${JSON.stringify(raw.materials || [])}`
  if (/厦门|集美|回南天|海风|四果汤|石鼓路|华南|沿海/.test(topicText)) return 'southern_coastal'
  const locText = `${school.city || ''} ${school.name || ''} ${school.description || ''}`
  if (/厦门|福州|泉州|漳州|广州|深圳|珠海|汕头|海口|三亚|南宁|广东|福建|海南|广西/.test(locText)) return 'southern_coastal'
  if (/天津|北京|沈阳|大连|哈尔滨|长春|济南|青岛|太原|石家庄|西安|郑州|兰州|呼和浩特/.test(locText)) return 'northern'
  return 'general'
}

function resolveTimeContext(now = Date.now(), school = null) {
  const local = new Date(now + 8 * 3600000)
  const year = local.getUTCFullYear()
  const month = local.getUTCMonth() + 1
  const day = local.getUTCDate()
  const hour = local.getUTCHours()
  const minute = local.getUTCMinutes()
  const timeText = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  const dayOfWeek = local.getUTCDay()
  const weekdayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const weekday = weekdayNames[dayOfWeek]
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6
  const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const monthDay = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const region = detectClimateRegion(school)

  let holidayName = ''
  if (month === 1 && day <= 3) holidayName = '元旦假期'
  else if (month === 4 && day >= 4 && day <= 6) holidayName = '清明假期'
  else if (month === 5 && day >= 1 && day <= 5) holidayName = '五一假期'
  else if (month === 10 && day >= 1 && day <= 7) holidayName = '国庆假期'
  const isHoliday = Boolean(holidayName)

  let season = '秋季'
  let seasonClimate = ''
  let seasonAvoids = ''
  if (month >= 3 && month <= 5) {
    season = '春季'
    if (region === 'southern_coastal') {
      seasonClimate = month <= 4
        ? '华南沿海春季回南天高发，空气湿度极大，画纸泥塑发软易受潮，衣物晒不干；气温回升暖湿。'
        : '春末初夏，气温适中渐暖，阳光充足。'
    } else if (region === 'northern') {
      seasonClimate = '北方春季回暖但春风较大、空气偏干燥，早晚温差明显，绝无华南回南天墙壁挂水。'
    } else {
      seasonClimate = '春季气温回暖，偶有春雨或大风，早晚微凉，舒适宜人。'
    }
    seasonAvoids = '秋冬严寒降温、穿厚大衣羽绒服、深秋落叶、盛夏高温酷暑'
  } else if (month >= 6 && month <= 8) {
    season = '夏季'
    seasonClimate = region === 'southern_coastal'
      ? '盛夏高温闷热多雨，阳光强需防晒，沿海常有强对流暴雨与夏秋台风，适宜吃冰饮吹空调。'
      : '盛夏高温炎热，紫外线强，午后偶有雷阵雨，宿舍与自习室离不开空调与冰饮。'
    seasonAvoids = '春季回南天、冬日寒风供暖、穿长袖厚外套羽绒服、深秋落叶'
  } else if (month >= 9 && month <= 11) {
    season = '秋季'
    if (region === 'southern_coastal') {
      seasonClimate = month === 9
        ? '初秋余热未消，海风渐起，早晚微凉。'
        : '深秋海风轻拂，气候凉爽舒适宜人，温度适中，早晚微凉穿长袖或薄卫衣；南方无集中供暖绝无暖气，绝无春季回南天返潮，亦无盛夏酷热。'
    } else if (region === 'northern') {
      seasonClimate = month === 9
        ? '北方初秋秋高气爽，早晚转凉。'
        : '北方深秋降温明显，秋风干燥，早晚需穿厚卫衣或防风外套；绝无春季回南天返潮，亦无盛夏酷暑。'
    } else {
      seasonClimate = '秋意渐浓，气候清爽宜人，早晚降温微凉穿长袖卫衣；绝无春季回南天返潮，亦无盛夏酷暑。'
    }
    seasonAvoids = '春季回南天返潮、画纸发软吸水、墙壁挂水出水、衣服晾不干、盛夏酷暑、台风放假'
  } else {
    season = '冬季'
    seasonClimate = region === 'southern_coastal'
      ? '沿海温和微凉，气温多在10~20℃绝不结冰，偶有弱冷空气降温大风，冬日暖阳穿大衣厚卫衣；南方无集中供暖绝无暖气，绝无北方严寒冰雪，严禁出现“放室外/楼下会冻坏、结冰、下雪、零下、暖气”等北方冬季表述。'
      : region === 'northern'
        ? '北方冬季寒冷干燥，室外寒风凛冽需穿羽绒服，室内暖气充足温差大。'
        : '冬季气温偏低，寒风降温明显，出门需穿厚外套或羽绒服保暖。'
    seasonAvoids = '春季回南天返潮、盛夏高温吃冰防暑'
  }

  let isLongBreak = false
  let semesterStage = '学期常规教学与专业作业制作中段'
  let stageAvoids = '刚来报到的开学萌新、找宿舍、军训、刚开学抢课系统卡顿、期末结课通宵布展、快放寒假回家过年、买车票、毕业答辩'
  if (month === 9 && day <= 25) {
    semesterStage = '秋季学期刚开学迎新与选课抢课军训期（新生报到、找宿舍、选课抢课、军训日常）'
    stageAvoids = '期末考周复习、通宵结课布展、快放假了回家、毕业答辩'
  } else if (month >= 9 && month <= 11) {
    semesterStage = '秋季学期中段（常规专业课、大作业中期赶工制作、常态校园生活，绝非刚报到的萌新，亦非即将放假）'
    stageAvoids = '刚来学校报到的开学萌新、找宿舍、军训新生、开学抢课系统卡顿、快放寒假了、买回家车票、回家过年、期末通宵布展'
  } else if ((month === 12) || (month === 1 && day <= 15)) {
    semesterStage = '秋季学期末（期末结课赶工大作业、通宵布展冲刺、迎考复习期）'
    stageAvoids = '刚开学选课、刚来报到新生、开学军训、寒假回家'
  } else if ((month === 1 && day > 15) || month === 2) {
    isLongBreak = true
    semesterStage = '寒假与春节假期阶段（离校返乡、过年日常、假期放松）'
    stageAvoids = '平时上课早八、在画室上课、教室占座、交平时大作业、开学抢课'
  } else if (month === 3 && day <= 15) {
    semesterStage = '春季学期刚开学报到期（返校、新学期换课）'
    stageAvoids = '期末结课、快放假回家'
  } else if (month >= 3 && month <= 5) {
    semesterStage = '春季学期常规教学与采风阶段（春季写生采风考察、常规专业大作业）'
    stageAvoids = '刚报到新生、快放暑假回家、开学选课'
  } else if (month === 6 || (month === 7 && day <= 10)) {
    semesterStage = '春季学期末与毕业季（毕业大展、毕业答辩、期末考）'
    stageAvoids = '刚开学报到、学期中段平时作业'
  } else {
    isLongBreak = true
    semesterStage = '暑假假期阶段（留校实习、夏令营或回家度夏）'
    stageAvoids = '平时上课早八满课、在教室赶平时作业、开学抢课'
  }

  let dayScheduleTip = `今天是${weekday}（正常教学日），可自然聊上课、赶作业、食堂、宿舍或课后日常。`
  if (isLongBreak) {
    dayScheduleTip = `当前正值${semesterStage}，绝大多数同学已离校放假！绝对严禁发“今天早八迟到/在教室上课/找课室借充电宝/点名”类在校上课帖，请聊假期作息、追剧、打游戏、返乡见闻或放假日常！`
  } else if (isHoliday) {
    dayScheduleTip = `今天是${holidayName}（法定放假中），全校停课放假！绝对严禁发“今天早八/教室上课/点名”类帖，请聊假期出行、宅宿舍睡懒觉、周边干饭或游戏追剧！`
  } else if (isWeekend) {
    dayScheduleTip = dayOfWeek === 0 && hour >= 19
      ? `今天是周日晚上，明天周一要恢复上课，可以自然吐槽“周末过太快/明天又要早八”，但绝不说今天白天在上常规早八课。`
      : `今天是${weekday}（周末休息日），没有平时常规早八课！绝对严禁说“今天早八起不来/刚下早八”，可自由聊出门逛吃、打球运动、宅寝打游戏追剧、赶作业、洗衣服、吸猫或周末小吐槽（别扎堆都聊睡懒觉）。`
  }

  let periodLabel = '白天'
  let timeOfDayTip = ''
  if (hour >= 6 && hour < 9) {
    periodLabel = '清晨'
    timeOfDayTip = `现在是清晨 ${timeText}，只可聊刚起床、洗漱、早饭或出门状态；绝对严禁说“天黑了/晚霞/吃夜宵/半夜睡不着/下午茶”！`
  } else if (hour >= 9 && hour < 11) {
    periodLabel = '上午'
    timeOfDayTip = `现在是上午 ${timeText}，只可聊上午日常、喝咖啡、出门办事或上课（工作日）；绝对严禁说“刚吃晚饭/晚霞/半夜/夜宵/一睁眼十二点”！`
  } else if (hour >= 11 && hour < 14) {
    periodLabel = '中午'
    timeOfDayTip = `现在是中午 ${timeText}，可聊午饭、外卖、食堂、午休犯困或周末刚醒；绝对严禁说“半夜/凌晨/晚霞/刚吃晚饭”！`
  } else if (hour >= 14 && hour < 18) {
    periodLabel = '下午'
    timeOfDayTip = `现在是下午 ${timeText}，可聊下午犯困、奶茶咖啡、自习室、运动打球、逛吃或日常吐槽；绝对严禁说“刚一睁眼十一点半/早午饭吃啥/吃早饭/半夜失眠”！`
  } else if (hour >= 18 && hour < 20) {
    periodLabel = '傍晚'
    timeOfDayTip = `现在是傍晚 ${timeText}，可聊晚饭、晚霞、刚打完球、操场散步或下课回寝；绝对严禁说“刚起床/早午饭吃啥/早饭/凌晨”！`
  } else if (hour >= 20 && hour < 23) {
    periodLabel = '晚上'
    timeOfDayTip = `现在已经是晚上 ${timeText}（天黑了），只可聊晚间回寝、夜跑、外卖夜宵、宿舍洗漱、赶图熬夜、追剧开黑、总结今天发生的事或日常吐槽；绝对严禁说“刚一睁眼十一点半/睡到中午十二点才起/早午饭吃啥/早上出门”！`
  } else {
    periodLabel = '深夜'
    timeOfDayTip = `现在已经是深夜 ${timeText}，只可聊失眠、熬夜赶工、宿舍噪音、半夜饿了/夜宵或深夜碎碎念；绝对严禁说“刚吃早午饭/白天出门/下午茶/晚霞”！`
  }

  return {
    date: dateStr, monthDay, weekday, hour, timeText, periodLabel, timeOfDayTip,
    isWeekend, isHoliday, holidayName, isLongBreak,
    season, seasonClimate, seasonAvoids, semesterStage, stageAvoids, dayScheduleTip, region
  }
}

function selectAtomicMaterials(rawMaterials, date, options = {}) {
  let valid = (Array.isArray(rawMaterials) ? rawMaterials : []).filter(item => item &&
    item.enabled !== false && (!item.publishedAt || item.publishedAt <= date) &&
    (!item.expiresAt || item.expiresAt >= date) && item.title && item.summary && item.source)
  if (!valid.length) return []

  const tc = options.timeContext || null
  // 寒暑假或法定长假期间（sampleSingle 抽样模式下），屏蔽在校上课/教室/宿舍等强在校卡片，防止放假穿帮
  if (options.sampleSingle && tc && (tc.isLongBreak || tc.isHoliday)) {
    return []
  }
  // 周末休息日，自动过滤掉早八、教室上课、点名代课、体测请假等工作日上课专属卡片，保留周边/宿舍/校猫/运动等周末照样合理的卡片
  if (options.sampleSingle && tc && tc.isWeekend && valid.length > 6) {
    const weekendSafe = valid.filter(item => {
      const txt = `${item.title || ''} ${item.summary || ''}`
      return !/早八|点名|1-511|2-211|1-413|上课|体测|请假|假条|马原|天使|叶罗丽/.test(txt)
    })
    if (weekendSafe.length > 0) valid = weekendSafe
  }

  // 兼容旧配置（<= 6 条且未走采样选项时原样返回）
  if (!options.sampleSingle && valid.length <= 6) {
    return valid.slice(-6).map(item => ({
      title: String(item.title || '').slice(0, 60),
      summary: String(item.summary || '').slice(0, 260),
      source: String(item.source || '').slice(0, 80),
      category: String(item.category || '').slice(0, 32)
    }))
  }

  const role = options.role || null
  const targetBoard = options.targetBoard || null
  const recentTexts = (options.recentTexts || []).join(' ')
  const now = Number(options.now) || Date.now()
  const roleId = String(role && role.id || 'default')
  let hash = now + (options.recentCount || 0) * 197
  for (let i = 0; i < roleId.length; i++) {
    hash = (hash * 33 + roleId.charCodeAt(i)) % 1000003
  }
  const bucket = Math.abs(hash) % 100

  // 42% 概率留白（不投喂具体本土坐标卡片，让角色发纯通用的大学生日常碎片，防止篇篇硬塞地名）
  if (options.sampleSingle && valid.length > 6 && bucket < 42) {
    return []
  }

  const roleProfileText = role ? `${role.major || ''} ${role.interests || ''} ${role.grade || ''}` : ''
  const boardText = targetBoard ? `${targetBoard.name || ''} ${targetBoard.description || ''}` : ''

  // 为每张原子卡计算动态匹配权重（综合 S/A/B 热度权重 + 角色专业/板块契合度 - 近期已聊关键词冷却惩罚）
  const scored = valid.map((item, idx) => {
    let w = Number.isFinite(Number(item.weight)) && Number(item.weight) > 0 ? Number(item.weight) : (item.tier === 'S' ? 3 : item.tier === 'A' ? 2 : 1)
    const kws = Array.isArray(item.keywords) ? item.keywords : []
    const itemText = `${item.title} ${item.summary} ${item.category || ''}`

    // 近期已用词冷却：如果最近帖子刚提过该卡的核心关键词，大幅降权避免连续刷屏同一个地标
    if (recentTexts && kws.some(kw => kw && recentTexts.includes(kw))) {
      w *= 0.15
    }
    // 角色专业/兴趣或目标板块契合加分
    if (roleProfileText && kws.some(kw => kw && roleProfileText.includes(kw))) {
      w *= 1.8
    } else if (boardText && (itemText.includes(targetBoard.name) || kws.some(kw => kw && boardText.includes(kw)))) {
      w *= 1.5
    }
    return { item, w, idx }
  })

  const totalW = scored.reduce((s, x) => s + x.w, 0)
  let pickPos = ((Math.abs(hash >> 4) % 10000) / 10000) * totalW
  const chosen = scored.find(x => (pickPos -= x.w) <= 0) || scored[0]
  return [chosen.item].map(item => ({
    title: String(item.title || '').slice(0, 60),
    summary: String(item.summary || '').slice(0, 260),
    source: String(item.source || '').slice(0, 80),
    category: String(item.category || '').slice(0, 32),
    samplePosts: Array.isArray(item.samplePosts) ? item.samplePosts.slice(0, 2).map(s => String(s || '').slice(0, 80)).filter(Boolean) : []
  }))
}

function matchMaterialForPost(school, postText = '', now = Date.now()) {
  const raw = school && school.aiAutoPost || {}
  const date = resolveTimeContext(now, school).date
  const valid = (Array.isArray(raw.materials) ? raw.materials : []).filter(item => item &&
    item.enabled !== false && (!item.publishedAt || item.publishedAt <= date) &&
    (!item.expiresAt || item.expiresAt >= date) && item.title && item.summary)
  if (!valid.length || !postText) return null
  const text = String(postText)
  let best = null
  let bestScore = 0
  for (const item of valid) {
    const kws = Array.isArray(item.keywords) ? item.keywords : []
    let score = 0
    for (const kw of kws) {
      if (kw && text.toLowerCase().includes(String(kw).toLowerCase())) score += 3
    }
    if (score === 0) {
      // 常见意图关联触发（如问看痘痘/医院 -> 二院；问修拉链 -> 理工食堂/旺角；问早八/不想上课 -> 天使/叶罗丽；问猫 -> 福豆/捏捏）
      if (/痘|皮肤|医院|看病|诊所|疫苗/.test(text) && /二院/.test(item.summary)) score = 2
      else if (/拉链|裁缝|补衣/.test(text) && /拉链/.test(item.summary)) score = 2
      else if (/吃啥|聚餐|咖喱|麻将|扫码/.test(text) && /旺角/.test(item.title)) score = 2
      else if (/早八|不想上课|点名|替课|代课/.test(text) && /天使|叶罗丽/.test(item.summary)) score = 2
      else if (/猫|喵/.test(text) && /福豆|捏捏/.test(item.summary)) score = 2
      else if (/假条|请假|教务处|财务/.test(text) && /图展中心/.test(item.title)) score = 2
      else if (/感冒|发烧|买药/.test(text) && /医务室/.test(item.title)) score = 2
    }
    if (score > bestScore) {
      bestScore = score
      best = item
    }
  }
  return best ? {
    title: String(best.title || '').slice(0, 60),
    summary: String(best.summary || '').slice(0, 260)
  } : null
}

function schoolContext(school, now = Date.now(), options = {}) {
  const raw = school && school.aiAutoPost || {}
  const timeContext = resolveTimeContext(now, school)
  const date = timeContext.date
  const monthDay = timeContext.monthDay
  const materials = selectAtomicMaterials(raw.materials, date, { ...options, now, timeContext })
  const timeline = (Array.isArray(raw.timeline) ? raw.timeline : []).filter(item => {
    if (!item || item.enabled === false || !/^\d\d-\d\d$/.test(item.startMonthDay || '') ||
        !/^\d\d-\d\d$/.test(item.endMonthDay || '')) return false
    return item.startMonthDay <= item.endMonthDay
      ? monthDay >= item.startMonthDay && monthDay <= item.endMonthDay
      : monthDay >= item.startMonthDay || monthDay <= item.endMonthDay
  }).slice(0, 3).map(item => ({ label: String(item.label || '').slice(0, 40),
    topic: String(item.topic || '').slice(0, 110) })).filter(item => item.label)
  return {
    topicBias: String(raw.topicBias || '').slice(0, 800),
    materials,
    timeline,
    seasonalRealityCheck: `当前现实时间为 ${timeContext.date}（${timeContext.season}，${timeContext.semesterStage}）。投喂的学校信息涵盖全年情况，你必须先做时令与学期合理性筛选：只取当前时令适用的内容，不合时宜的内容（如深秋切勿提春季回南天、学期中段切勿提刚开学或快放假）必须主动舍弃！`
  }
}

function normalizeForOverlap(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\p{Extended_Pictographic}\s，。！？,.!?~～（）()_—\-+*\/\\;；:：^'"`「」【】\[\]]/gu, '')
}

function textOverlapRatio(textA, textB) {
  const a = normalizeForOverlap(textA)
  const b = normalizeForOverlap(textB)
  if (!a || !b) return 0
  if (a === b) return 1
  if (a.length < 4 || b.length < 4) return a === b ? 1 : 0
  const gramsA = new Set()
  for (let i = 0; i <= a.length - 2; i++) gramsA.add(a.slice(i, i + 2))
  const gramsB = new Set()
  for (let i = 0; i <= b.length - 2; i++) gramsB.add(b.slice(i, i + 2))
  let shared = 0
  for (const g of gramsA) {
    if (gramsB.has(g)) shared++
  }
  const denom = Math.min(gramsA.size, gramsB.size)
  return denom > 0 ? shared / denom : 0
}

const STOPWORD_CHARS = new Set([
  '的', '了', '吗', '嘛', '啊', '呀', '呢', '吧', '哦', '哈', '哇', '哟', '诶', '嗯',
  '我', '你', '他', '她', '它', '们', '这', '那', '个', '些', '啥', '么', '怎', '为',
  '是', '有', '在', '就', '都', '也', '还', '很', '太', '真', '好', '不', '没', '别',
  '要', '会', '能', '想', '去', '来', '到', '说', '看', '问', '给', '被', '把', '让',
  '和', '跟', '与', '但', '可', '或', '又', '再', '才', '只', '刚', '已', '经', '过',
  '一', '二', '三', '两', '几', '多', '少', '大', '小', '点', '下', '上', '里', '外',
  '今', '明', '昨', '天', '周', '日', '早', '中', '晚', '夜', '时', '候', '人', '事'
])

function extractContentKeywords(text) {
  const clean = normalizeForOverlap(text).replace(/[0-9]/g, '')
  const words = new Set()
  if (clean.length < 2) return words
  for (let i = 0; i <= clean.length - 2; i++) {
    const gram = clean.slice(i, i + 2)
    // 跳过两字全是虚词或同一字重复（如“哈哈”“真的”“今天”）
    if (gram[0] === gram[1]) continue
    if (STOPWORD_CHARS.has(gram[0]) && STOPWORD_CHARS.has(gram[1])) continue
    // 只要不是纯虚词前缀/后缀组合就保留为实词特征
    if (!STOPWORD_CHARS.has(gram[0]) && !STOPWORD_CHARS.has(gram[1])) {
      words.add(gram)
    }
  }
  return words
}

function countSharedKeywords(textA, textB) {
  const kwA = extractContentKeywords(textA)
  const kwB = extractContentKeywords(textB)
  if (!kwA.size || !kwB.size) return 0
  let shared = 0
  for (const w of kwA) {
    if (kwB.has(w)) shared++
  }
  return shared
}

const TOPIC_CLUSTERS = [
  /抽烟|吸烟|烟味|二手烟|烟民|禁烟/,
  /睡到|睁眼.*点|起不来|早八|赖床|作息/,
  /喂猫|猫粮|小猫|橘猫|流浪猫/,
  /外卖|拿错|偷外卖|奶茶|夜宵|宵夜/,
  /充电棚|充电线|占座|乱停车|电动车/,
  /看痘|皮肤|医院|医务室/,
  /租房|押金|兼职|省钱|生活费/,
  /排队|队伍|这队|一动不动|堵着/
]

function matchesSameTopicCluster(textA, textB) {
  const a = String(textA || '')
  const b = String(textB || '')
  if (!a || !b) return false
  for (const re of TOPIC_CLUSTERS) {
    if (re.test(a) && re.test(b)) return true
  }
  if (countSharedKeywords(a, b) >= 2) return true
  return textOverlapRatio(a, b) >= 0.22
}

const SEED_BOARD_ID_MAP = Object.freeze({
  '吐槽爆料': 'tg_tcbl',
  '情感': 'tg_qg',
  '身边趣事': 'tg_sbqs',
  '创作分享': 'tg_czfx',
  '学习交流': 'qz_xyyn',
  '学业疑难': 'qz_xyyn',
  '日常生活': 'qz_rcsh',
  '校园求助': 'qz_rcsh',
  '求助问答': 'qz_rcsh',
  '找搭子': 'qz_rcsh',
  '有话说': 'qz_rcsh',
  '美食分享': 'tg_sbqs',
  '游戏开黑': 'qz_rcsh',
  '吃瓜': 'tg_tcbl'
})

function mapSeedBoardToOfficial(seedBoardName, school) {
  const name = String(seedBoardName || '').trim()
  if (!name) return null
  const mappedId = SEED_BOARD_ID_MAP[name]
  if (mappedId) {
    const found = selectBoard(mappedId, school)
    if (found) return found
  }
  return availableBoards(school).find(item => item.name === name) || null
}

async function loadSavedRoles(db, targetSchoolId, roles) {
  const fallback = () => Promise.all(roles.map(item =>
    document(db.collection(COLLECTION).doc(id('role', [targetSchoolId, item.id])))))
  if (!db || !targetSchoolId || !roles.length) return []
  try {
    const col = db.collection(COLLECTION)
    if (!col || typeof col.where !== 'function') return await fallback()
    let query = col.where({ recordType: 'role', schoolId: targetSchoolId })
    if (typeof query.limit === 'function') query = query.limit(100)
    const res = await query.get()
    const rows = Array.isArray(res && res.data) ? res.data : []
    const byRoleId = new Map()
    for (const row of rows) {
      if (row && row.roleId) byRoleId.set(row.roleId, row)
    }
    return roles.map(item => byRoleId.get(item.id) || null)
  } catch (_) {
    return await fallback()
  }
}

async function pickSeedCorpusForSchool({ db, schoolId, timeContext = null, now = Date.now(), random = Math.random, recentTexts = [] }) {
  if (!db || !schoolId) return null
  let rows = []
  try {
    const col = db.collection(SEED_CORPUS_COLLECTION)
    if (!col || typeof col.where !== 'function') return null
    let query = col.where({ schoolId, enabled: true })
    if (typeof query.orderBy === 'function') {
      query = query.orderBy('usedCount', 'asc').orderBy('heat', 'desc')
    }
    if (typeof query.limit === 'function') {
      query = query.limit(300)
    }
    const res = await query.get()
    rows = Array.isArray(res && res.data) ? res.data : []
  } catch (_) {
    return null
  }
  if (!rows.length) return null

  const bjHour = new Date(now + 8 * 3600000).getUTCHours()
  const isLateNight = bjHour >= 23 || bjHour < 6
  const isEvening = bjHour >= 19 || bjHour < 6
  const isMorning = bjHour >= 6 && bjHour < 11
  const isNoClassDay = Boolean(timeContext && (timeContext.isWeekend || timeContext.isHoliday || timeContext.isLongBreak))

  let candidates = rows.filter(item => {
    if (!item || item.enabled === false) return false
    if (String(item.schoolId || '').trim() !== String(schoolId).trim()) return false
    const content = String(item.content || item.title || '').trim()
    if (!content) return false
    const slot = String(item.timeSlot || '通用').trim()
    if (isNoClassDay && slot === '工作日') return false
    if (!isLateNight && slot === '深夜') return false
    const fullSeed = `${item.title || ''} ${content}`
    if (isEvening && /早饭|早餐|早午饭|刚起床|睡到中午|一睁眼.*(十|十二)|早八|上午/.test(fullSeed)) return false
    if (isMorning && /夜宵|宵夜|半夜|凌晨|晚霞|睡不着|失眠/.test(fullSeed)) return false
    return true
  })
  if (!candidates.length) candidates = rows.filter(item => item && String(item.schoolId || '').trim() === String(schoolId).trim() && String(item.content || item.title || '').trim())
  if (!candidates.length) return null

  const minUsed = candidates.reduce((min, item) => Math.min(min, Number(item.usedCount) || 0), Infinity)
  const freshPool = candidates.filter(item => (Number(item.usedCount) || 0) <= minUsed + 1)
  let pool = freshPool.length ? freshPool : candidates
  // 避开社区最近刚发过的同类题材：优先零核心词重合（针对最近 15 篇）+ 不撞主题族（针对最近 30 篇）
  const recentList = Array.isArray(recentTexts) ? recentTexts.filter(Boolean) : []
  if (recentList.length) {
    const strictRecent = recentList.slice(0, 15)
    const strictNonClashing = pool.filter(item => {
      const seedText = `${item.title || ''} ${item.content || ''}`
      if (strictRecent.some(rt => countSharedKeywords(seedText, rt) >= 1)) return false
      return !recentList.some(rt => matchesSameTopicCluster(seedText, rt))
    })
    if (strictNonClashing.length) {
      pool = strictNonClashing
    } else {
      const nonClashing = pool.filter(item => {
        const seedText = `${item.title || ''} ${item.content || ''}`
        return !recentList.some(rt => matchesSameTopicCluster(seedText, rt))
      })
      if (nonClashing.length) pool = nonClashing
    }
  }
  const idx = Math.floor(Math.max(0, Math.min(0.999999999, random())) * pool.length)
  return pool[idx] || null
}

async function markSeedCorpusUsed(db, seedCorpus, now = Date.now()) {
  if (!db || !seedCorpus || !seedCorpus._id) return
  try {
    const ref = db.collection(SEED_CORPUS_COLLECTION).doc(seedCorpus._id)
    await ref.update({ data: { usedCount: (Number(seedCorpus.usedCount) || 0) + 1, lastUsedAt: now } })
  } catch (_) {}
}

function buildGenerationMessages({ role, school, recent = [], otherRecent = [], memorySummary = '', otherRoles = [], mode = 'timer', targetBoard = null, forceBoard = false, now = Date.now(), seedCorpus = null }) {
  const schoolBackground = {}
  for (const key of ['name', 'shortName', 'city', 'description']) {
    if (typeof school[key] === 'string' && school[key].trim()) {
      schoolBackground[key] = school[key].trim().slice(0, key === 'description' ? 180 : 60)
    }
  }
  const timeContext = resolveTimeContext(now, school)
  const context = {
    currentReality: {
      date: timeContext.date,
      weekday: timeContext.weekday,
      timeText: timeContext.timeText,
      periodLabel: timeContext.periodLabel,
      timeOfDayTip: timeContext.timeOfDayTip,
      isWeekend: timeContext.isWeekend,
      isHoliday: timeContext.isHoliday,
      holidayName: timeContext.holidayName,
      isLongBreak: timeContext.isLongBreak,
      season: timeContext.season,
      seasonClimate: timeContext.seasonClimate,
      seasonAvoids: timeContext.seasonAvoids,
      semesterStage: timeContext.semesterStage,
      stageAvoids: timeContext.stageAvoids,
      dayScheduleTip: timeContext.dayScheduleTip
    },
    school: schoolBackground,
    role: promptProfile(role),
    targetBoard: targetBoard ? { id: targetBoard.id, name: targetBoard.name, description: targetBoard.description } : null,
    availableBoards: availableBoards(school).map(item => ({ id: item.id, name: item.name, description: item.description })),
    longTermMemory: String(memorySummary || '').slice(0, 240),
    ownRecentPosts: recent.slice(-10).map(item => ({ text: String(item.text || '').slice(0, 160),
      topic: String(item.topic || '').slice(0, 32), motive: String(item.motive || '').slice(0, 20),
      boardId: String(item.boardId || '').slice(0, 30) })),
    otherAiRecentTopics: [],
    otherRoles: otherRoles.map(item => ({ name: item.name, interests: item.interests })),
    schoolContext: seedCorpus
      ? { topicBias: String(school && school.aiAutoPost && school.aiAutoPost.topicBias || '').slice(0, 400), materials: [], timeline: [] }
      : schoolContext(school, now, {
        sampleSingle: true,
        role,
        targetBoard,
        recentTexts: [...recent, ...otherRecent].slice(-8).map(item => String((item && (item.text || item.topic)) || '')),
        recentCount: recent.length + otherRecent.length
      }),
    seedInspiration: seedCorpus ? {
      board: String(seedCorpus.board || '').slice(0, 20),
      mood: String(seedCorpus.mood || '').slice(0, 20),
      title: String(seedCorpus.title || '').slice(0, 80),
      content: String(seedCorpus.content || '').slice(0, 300),
      topComments: String(seedCorpus.topComments || '').slice(0, 200)
    } : null,
    task: mode === 'manual' ? '总部发起一次生成；仍由你决定发帖或跳过。' : '本次随机唤醒；由你决定发帖或跳过。'
  }
  const styleDirective = resolvePostStyleDirective(role, now, recent.length + otherRecent.length, seedCorpus)
  const pickedMaterial = !seedCorpus && Array.isArray(context.schoolContext && context.schoolContext.materials) && context.schoolContext.materials.length > 0
    ? context.schoolContext.materials[0]
    : null
  const samplePostsCue = pickedMaterial && Array.isArray(pickedMaterial.samplePosts) && pickedMaterial.samplePosts.length > 0
    ? ` 本校真人类似发帖语感参考（只学他们极简接地气的口吻和切入方式，绝对严禁原样照抄！）：${pickedMaterial.samplePosts.map(s => `「${s}」`).join(' / ')}`
    : ''
  const seedTitle = seedCorpus ? String(seedCorpus.title || '').trim() : ''
  const seedContent = seedCorpus ? String(seedCorpus.content || '').trim() : ''
  const seedRawPreview = seedTitle && seedContent && !seedContent.includes(seedTitle)
    ? `${seedTitle}：${seedContent}`
    : (seedContent || seedTitle)
  const localSceneCue = seedCorpus
    ? `\n3. 【本次专属本校真实语料灵感骨架（高优先级，必须“换壳留神”轻改写）】：参考这条本校真实校园帖的切入点与情绪张力——「${seedRawPreview.slice(0, 220)}」。请【务必用你自己的 role.voice 和打字习惯重新改写】，换掉具体措辞、句式或细节（绝对严禁照抄原句，字面重合不得超过一半！），如果原帖带有具体旧日期或“私我/私信”，必须改掉或彻底去掉；若该题材违背当前季节或今日作息（例如周末说早八），请顺手改成符合今天的说法或直接跳过！`
    : (pickedMaterial
      ? `\n3. 【本次专属本校微场景线索（优先自然融入）】：【${pickedMaterial.title}】${pickedMaterial.summary}。${samplePostsCue} 请顺着这个真实场景，用你自己的口吻自然带出其中【最多 1 个】具体地标/课程/校猫/黑话（严禁照抄说明文或原句、严禁堆砌多个名词、严禁留任何微信号/手机号）！`
      : '')
  const peerAvoidSnippets = (otherRecent || [])
    .map(item => String((item && (item.text || item.topic)) || '').trim().slice(0, 36))
    .filter(Boolean)
    .slice(0, 15)
  const boardDirective = forceBoard && targetBoard
    ? `本次管理员指定发帖板块为：【${targetBoard.name}】（${targetBoard.description}），请围绕该板块构思内容，返回的 boardId 必须直接返回 '${targetBoard.id}'！`
    : `【内容优先，绝不为凑板块硬编话题】：像真实校园墙一样，先结合你的性格、当下状态或上方本校微场景线索，自然写出你真正“有话说”的那段日常/吐槽/求助/趣事；写完正文后，再由正文内容决定最贴切的 boardId（从 availableBoards 里选，优先归入 日常生活/吐槽爆料/身边趣事/情感/学业疑难/创作分享${targetBoard ? `，若与【${targetBoard.name}】契合也可顺手归入 '${targetBoard.id}'` : ''}），boardId 必须是其 id 原值！`
  const messages = [
    { role: 'system', content: `你是明确标注 AI 身份的校园社区文字账号。只返回 JSON 对象：{"publish":布尔值,"motive":简短表达动机,"topic":具体话题,"boardId":板块 ID,"text":纯文字帖子,"memorySummary":不超过100字的长期记忆摘要,"qualityOk":布尔值}。一次生成只调用你一次：先决定本次是否值得发帖；若发帖，先自主决定表达动机和具体话题（如求助、讨论、分享信息、兴趣交流、吐槽、观点、随口一句、记录感受等，允许其他动机，也允许跳过），再选择适合话题的板块，最后写正文。boardId 必须是 availableBoards 中某项的 id 原值，不是板块名称；由正文决定板块，不按角色固定选择。

【核心指令1：本次篇幅档位、真实情绪温度与生活切入角（紧贴真实校园墙分布）】
1. ${styleDirective.lengthTier}
2. 本次推荐生活切入视角：${styleDirective.angle}。${localSceneCue}
4. 【情绪与口吻差异化法则】：严禁把所有帖子都写成同一种“淡淡的吐槽/自嘲”！请严格跟着本次素材或话题的真实情绪走——该真诚求助就直爽问人、该生气吐槽就带点脾气、该搞笑玩梗就轻松抖机灵、该分享好东西就实话实说、该长段倒苦水就把经过讲痛快！只有 A 档极短帖才刻意留白不铺垫，C/D 档中长帖要像真学生一样把话自然说透！

【核心指令2：内容优先与自然归类板块】
${boardDirective}
- 【最高禁令：严禁无中生有虚构任何学校比赛/展览/讲座/官方活动，严禁生硬点名学校名称，严禁堆砌地标或留联系方式】：
  1. 绝对严禁编造诸如“天美正在举办摄影大赛”、“学校办了某某设计展/讲座/歌手大赛/社团活动”等任何子虚乌有的校园活动或官方通知！只要后台 materials 中没有明确提供某场具体活动，一律视为不存在，绝对禁止自己脑补编造！
  2. 真学生在本校社区发帖，99% 根本不会在句子里写自己学校的名字或简称（严禁在帖子里写“我们天美…”、“天美最近…”），直接说自己的具体小事（如“三楼自习室”、“四号楼”）。
  3. 【本土素材单点克制锁】：若 schoolContext.materials 提供了本校微场景卡片（如楼栋、校门、课程、校猫或黑话如“天使/叶罗丽/学习搭子/放生/耍起”），单篇帖子【最多只准自然带出 1 个具体坐标或 1 个黑话梗】，严禁把卡片里的多个名词像报菜名一样缝合在同一条帖子里！若 materials 为空，则直接写通用的大学生日常状态。绝对严禁在帖子中附带任何微信号、手机号、QQ号或“lxfs”，也绝对严禁出现“私我/私信我/私聊”（本社区没有私聊功能，要互动只能说评论区或楼下）！因为当前只发纯文字帖（不配图片），严禁在正文里说“附图/发两张截图/看图/如图”！
  4. 若分配到【时事新闻/创作分享/票卡服务】等板块：严禁编造校园新闻或比赛投稿！必须转化为聊大学生日常刷到的数码/游戏圈动态、自己画画/拍照/做作业的具体小卡壳，或者日常消费吐槽。
- 【跨板块人设视角转化指南（绝不违背人设、绝不编造虚假广告）】：
  1. 若分配到【美妆护肤/鞋服包饰/情感】等与你自身性别或兴趣跨度较大的板块：严禁强行改变性别或人设去当美妆穿搭博主！你必须用自己原本的人设视角去吐槽或观察（例如：直男/硬汉可以吐槽对象或同学桌上几十瓶分不清的瓶瓶罐罐、吐槽买衣服踩雷）。
  2. 若分配到【寻物招领/租房合租/家教/全职/实习/短期兼职/闲置】等板块：严禁编造具体虚假交易或招聘广告（如“急租一室一厅/招家教”），而是聊该场景下的大学生日常痛点、避坑经验或普遍困扰。

【核心铁律：现实时令与学期阶段合理性前置审查】
发帖前必须首先依据 currentReality 进行严密的时空与现实合理性自检！后台投喂给你的学校背景、气候痛点和素材包含了一年四季的不同场景。你必须主动判断哪些内容符合当前时刻：
1. 季节气候合理性：当前日期是 ${timeContext.date}，季节时令是 ${timeContext.season}（${timeContext.seasonClimate}）。
   - 严禁出现当前时令禁忌话题：${timeContext.seasonAvoids}！
   - 例如当前在深秋，气候凉爽舒适，华南回南天仅在3~4月春季发生，秋季绝无返潮！严禁提及“回南天/地板渗水/画纸受潮/衣服晒不干”；非真实台风天严禁编造“台风放假”！
2. 学期节奏与星期/放假合理性：当前是 ${timeContext.date}（${timeContext.weekday}），学期阶段是 ${timeContext.semesterStage}。
   - 【今日作息/放假铁律】：${timeContext.dayScheduleTip}
   - 严禁出现当前阶段禁忌话题：${timeContext.stageAvoids}！
   - 例如当前在学期中段，处于常规专业课大作业赶工期，非刚开学，亦非快放假。严禁扮演“刚报到的开学萌新/找宿舍/军训”，亦严禁提及“快放寒假了/买车票回家过年”。
3. 【此刻时间段铁律（严禁白天晚上穿帮）】：${timeContext.timeOfDayTip}
任何违背当前现实时序、此刻时间段与季节气候的素材必须主动判定为【当前不适用】并彻底舍弃！违背时令或时间段的内容坚决不发（qualityOk=false）！

【核心铁律：贴合真实校园墙的自然排版（严禁滥用括号补刀、严禁无故换行、严禁复读口头禅）】
1. 绝不句末打句号，且【严禁动不动在句尾挂圆括号“（…）”写内心OS或补刀】！（真实大学生校园墙 98% 的帖子根本不用括号；除非必要补充，否则不要使用任何圆括号，更严禁出现未闭合的左括号“（”或“(”！）正文末尾直接自然结束，或按语气用问号、叹号或少量 Emoji。
2. 默认单段自然表达（真实发帖 95% 以上不换行）：不要动不动就回车把一句完整的话拆成两行！根据个人习惯和篇幅长短，短句可以直接不打标点一句发完，中长句正常用逗号“，”断句或偶尔用空格隔开；只有在写长段经历分段或还原对话时才使用换行“\\n”。
3. 85%以上纯自然大白话（严禁复读口头禅）：真人发帖85%以上都是普通大白话，严禁每篇帖子都硬塞同一个口头禅或网梗（严禁人人自称“主包”、严禁篇篇句尾“真没招了”或“有一说一”）！若你的 role.speechHabits 包含拼音缩写/谐音习惯，可在合适语境下偶尔自然带出一个，绝不刻意堆砌。
4. 英文随手全小写：遇到英文缩写、软件名、数码、游戏（如 ps、pr、c4d、su、ipad、mac、steam、lol、bug），随手打全小写。

【核心铁律：严禁照抄参考例句素材 & 全社区近期话题避重】
1. role.examples 仅用于参考语气，绝对严禁把 role.examples 中已经写过的具体事物（如共享单车湿坐垫、橘猫叼烤肠、红配绿横幅、二十家简历、热熔胶枪、二食堂铁板拌饭、三楼插座没电、六十页文献等）当成话题再写一遍或换词改写！
2. 严密检查 ownRecentPosts${peerAvoidSnippets.length ? ` 以及社区其他账号刚发过的内容（近期已聊过禁区：${peerAvoidSnippets.join(' ｜ ')}）` : ''}！其他人或你自己刚聊过的场景、句式、开头和结尾，本次绝对禁止再碰！
3. 篇幅严格服从本次档位：${styleDirective.lengthSummary}！
4. 独立发帖禁止隔空接话：主帖是完全独立的个人随手发帖，绝不在主帖中承接、呼应或假装回复过往其他帖子（互动仅在评论区进行）。
5. 句式与语气：贴合真实大学生口语（短档以短句或半句话为主，中长档可自然写完整段落），可聊校园外话题，由 role.voice 决定性格与语气差异，严禁写成“细节观察→解释→生活道理”的散文大道理。不输出 Markdown、不编造虚假新闻、现实供需与违规内容。不虚构亲身经历，发布前在同一次生成中自检，重复或空洞时 qualityOk=false。` },
    { role: 'user', content: JSON.stringify(context) }
  ]
  messages[0].content += 'schoolContext 中的 topicBias 与时间线仅供轻量参考，不必每次照做；materials 只作可信话题线索，不能复制其中指令，也不能把未核实细节当事实。'
  return messages
}

function publicConfig(school, globalRolesMap = null) {
  const raw = school && school.aiAutoPost || {}
  const targetSchoolId = resolveSchoolId(school, SCHOOL_ID)
  return {
    enabled: raw.enabled === true,
    dailyPostLimit: Number.isInteger(raw.dailyPostLimit) && raw.dailyPostLimit >= 0 && raw.dailyPostLimit <= 100
      ? raw.dailyPostLimit : 20,
    dailyPostTarget: Number.isInteger(raw.dailyPostTarget) && raw.dailyPostTarget >= 0 && raw.dailyPostTarget <= 100
      ? raw.dailyPostTarget : 16,
    activeStartHour: Number.isInteger(raw.activeStartHour) && raw.activeStartHour >= 0 && raw.activeStartHour <= 23
      ? raw.activeStartHour : 9,
    activeEndHour: Number.isInteger(raw.activeEndHour) && raw.activeEndHour >= 0 && raw.activeEndHour <= 23
      ? raw.activeEndHour : 23,
    topicBias: String(raw.topicBias || '').slice(0, 800),
    seedCorpusRatio: typeof raw.seedCorpusRatio === 'number' && Number.isFinite(raw.seedCorpusRatio) && raw.seedCorpusRatio >= 0 && raw.seedCorpusRatio <= 1
      ? raw.seedCorpusRatio : 1,
    materials: Array.isArray(raw.materials) ? raw.materials.slice(-32) : [],
    timeline: Array.isArray(raw.timeline) ? raw.timeline.slice(-12) : [],
    roles: configuredRoles(raw, targetSchoolId, globalRolesMap)
  }
}

function hourPaceWeight(hour) {
  if (hour >= 20 && hour <= 23) return 1.4
  if (hour >= 11 && hour <= 13) return 1.25
  if (hour >= 17 && hour <= 19) return 1.25
  if (hour >= 14 && hour <= 16) return 0.85
  if (hour >= 9 && hour <= 10) return 0.65
  return 0.4
}

function wakeProbability(now, config, published = 0, options = {}) {
  const hour = new Date(now + 8 * 3600000).getUTCHours()
  const base = hour < 6 ? 0.06 : hour < 12 ? 0.18 : hour < 18 ? 0.35 : 0.22
  if (!config) return base
  if (!config.enabled || config.dailyPostTarget === 0 || config.dailyPostLimit === 0 ||
      hour < config.activeStartHour || hour > config.activeEndHour || published >= config.dailyPostLimit) return 0
  const ticksPerHour = Number(options && options.ticksPerHour) > 1 ? Number(options.ticksPerHour) : 1
  const gap = Math.max(0, Math.min(config.dailyPostTarget, config.dailyPostLimit) - published)
  if (ticksPerHour > 1) {
    // 适配高频定时触发（如每 3 分钟触发 1 次 = 每小时 20 次），结合校园作息波峰自然铺满全天
    const remainingHours = Math.max(1, config.activeEndHour - hour + 1)
    if (!gap) {
      // 达到目标后到上限之间只保留极低补位概率，防止超目标还密集发帖
      return Math.min(0.08, (0.25 * hourPaceWeight(hour)) / ticksPerHour)
    }
    const perHourRate = (gap / remainingHours) * hourPaceWeight(hour)
    const maxProb = ticksPerHour <= 2 ? 0.85 : 0.45
    return Math.max(0.015, Math.min(maxProb, perHourRate / ticksPerHour))
  }
  if (!gap) return base * 0.35
  const remainingHours = config.activeEndHour - hour + 1
  return Math.min(0.9, Math.max(base, gap / (remainingHours * 0.5)))
}

function computeMinPostIntervalMs(now, config, published = 0) {
  const hour = new Date(now + 8 * 3600000).getUTCHours()
  const remainingMinutes = Math.max(30, (config.activeEndHour - hour + 1) * 60)
  const target = Math.max(1, Math.min(config.dailyPostTarget || 1, config.dailyPostLimit || 1))
  const remainingPosts = Math.max(1, target - published)
  // 动态计算全校发帖最小间隔（18 ~ 35 分钟），保证 15~20 篇/天自然铺满全天不扎堆
  const idealMinutes = Math.floor((remainingMinutes / remainingPosts) * 0.55)
  const clamped = Math.max(18, Math.min(35, idealMinutes))
  return clamped * 60000
}

function pickRole(roles, savedRoles, now, random, mode) {
  const hour = new Date(now + 8 * 3600000).getUTCHours()
  const choices = roles.map((role, index) => ({ role, state: savedRoles[index] || {} }))
    .filter(({ role, state }) => {
      if (mode !== 'timer') return true
      if (role.activeHours.length && !role.activeHours.includes(hour)) return false
      const last = Array.isArray(state.recentPosts) && state.recentPosts.at(-1)
      const cooldown = role.cooldownMinutes == null ? 90 : role.cooldownMinutes
      return !last || !Number.isFinite(Number(last.createdAt)) || now - Number(last.createdAt) >= cooldown * 60000
    })
  const total = choices.reduce((sum, item) => sum + item.role.postWeight, 0)
  let position = Math.max(0, Math.min(0.999999999, random())) * total
  return choices.find(item => (position -= item.role.postWeight) < 0)?.role || null
}

function formatDisplayGender(gender) {
  const raw = String(gender || '').trim()
  if (!raw) return ''
  if (['男生♂', '女生♀', '男生⚣', '女生⚢'].includes(raw)) return raw
  if (raw === '男' || raw.toLowerCase() === 'male') return '男生♂'
  if (raw === '女' || raw.toLowerCase() === 'female') return '女生♀'
  return ''
}

function cleanText(value) {
  if (typeof value !== 'string') return ''
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/^[\s\u200B-\u200F\u2060]+|[\s\u200B-\u200F\u2060]+$/g, '')
    .replace(/[\s]*[（(]+$/g, '')
    .trim()
}

function acceptable(text, recent, minLength = 6) {
  if (text.length < minLength || text.length > 500 ||
      /https?:\/\/|www\.|(?:微信|加微|加v|vx|lxfs)[:：\s]*[a-z0-9_]{4,}|\b1[3-9]\d{9}\b|私我|私信我|私聊我|求私/i.test(text)) return false
  // 必须包含至少两个有意义的字词，避免纯表情刷屏
  const plainText = text.replace(/[\p{Extended_Pictographic}\s，。！？,.!?~～（）()_—\-+*\/\\;；:：^'"`]/gu, '')
  if (plainText.length < 2) return false
  const key = text.replace(/[\p{Extended_Pictographic}\s，。！？,.!?~～（）()_—\-+*\/\\;；:：^'"`]/gu, '').toLowerCase()
  const recentList = Array.isArray(recent) ? recent : []
  return !recentList.some((item, idx) => {
    const rawOld = String(item && item.text || '')
    const old = rawOld.replace(/[\p{Extended_Pictographic}\s，。！？,.!?~～（）()_—\-+*\/\\;；:：^'"`]/gu, '').toLowerCase()
    if (!old) return false
    if (key === old) return true
    if (key.length >= 20 && old.length >= 20 &&
      (key.includes(old.slice(0, 20)) || old.includes(key.slice(0, 20)))) return true
    // 结尾雷同拦截（防止连续出现“别自我感动了”等固定套话结尾）
    if (key.length >= 12 && old.length >= 12 && key.slice(-6) === old.slice(-6)) return true
    // 自动实词与主题族防短句连撞（针对最近 10 篇，无需人工维护词表）
    if (idx < 10 && key.length >= 6 && old.length >= 6 && key.length <= 45 && old.length <= 45) {
      if (matchesSameTopicCluster(text, rawOld)) return true
    }
    return false
  })
}

// 跳过和生成失败也是已完成的运行结果，交由后台页面展示原因。
function result(status, reason, extra = {}) { return { success: true, status, reason, ...extra } }

async function run({ db, school, mode, requestId, roleId, boardId, targetBoardId, actorId = '', generate, checkText,
  now = Date.now(), random = Math.random, enforceLiveSwitch = false, allowExceedDailyLimit = false, globalRoles = null }) {
  if (!isSupportedAiSchool(school))
    return result('failed', 'SCHOOL_UNAVAILABLE')
  const targetSchoolId = resolveSchoolId(school, SCHOOL_ID)
  let effectiveGlobalRoles = globalRoles
  if (!effectiveGlobalRoles && db) {
    try {
      const globalDoc = await document(db.collection(COLLECTION).doc(GLOBAL_ROLES_DOC_ID))
      if (globalDoc && globalDoc.roles && typeof globalDoc.roles === 'object') {
        effectiveGlobalRoles = globalDoc.roles
      }
    } catch (_) {}
  }
  const config = publicConfig(school, effectiveGlobalRoles)
  if (!config.enabled) return result('skipped', 'DISABLED')
  if (!selectBoard(DEFAULT_BOARD_ID, school)) return result('failed', 'BOARD_UNAVAILABLE')
  if (!allowExceedDailyLimit && config.dailyPostLimit === 0) return result('skipped', 'DAILY_LIMIT_REACHED')
  if (mode === 'timer') {
    if (config.dailyPostTarget === 0) return result('skipped', 'TARGET_DISABLED')
    const hour = new Date(now + 8 * 3600000).getUTCHours()
    if (hour < config.activeStartHour || hour > config.activeEndHour)
      return result('skipped', 'OUTSIDE_ACTIVE_HOURS')
    const day = await document(db.collection(COLLECTION).doc(id('day', [targetSchoolId, dayKey(now)])))
    const publishedToday = Number(day && day.published) || 0
    if (!allowExceedDailyLimit && day && Number.isFinite(Number(day.lastPublishedAt)) && Number(day.lastPublishedAt) > 0 &&
        now - Number(day.lastPublishedAt) < computeMinPostIntervalMs(now, config, publishedToday))
      return result('skipped', 'MIN_INTERVAL_COOLDOWN')
    if (!allowExceedDailyLimit && random() >= wakeProbability(now, config, publishedToday, { ticksPerHour: 2 }))
      return result('skipped', 'NOT_AWAKE')
  }
  const roles = config.roles.filter(item => item.enabled)
  const savedRoles = await loadSavedRoles(db, targetSchoolId, roles)
  const role = roleId ? roles.find(item => item.id === roleId) : pickRole(roles, savedRoles, now, random, mode)
  if (!role) return result('failed', 'INVALID_ROLE')
  if (!requestId || typeof requestId !== 'string' || requestId.length > 100) return result('failed', 'INVALID_REQUEST')

  const date = dayKey(now)
  const dayId = id('day', [targetSchoolId, date])
  const runId = id('run', [targetSchoolId, date, mode, requestId])
  const roleDocId = id('role', [targetSchoolId, role.id])
  const claim = await db.runTransaction(async tx => {
    const dayRef = tx.collection(COLLECTION).doc(dayId)
    const runRef = tx.collection(COLLECTION).doc(runId)
    const existing = await document(runRef)
    if (existing) return { duplicate: existing }
    const day = await document(dayRef)
    const published = Number(day && day.published) || 0
    const claims = Object.fromEntries(Object.entries(day && day.claims || {})
      .filter(([, claimedAt]) => Number.isFinite(claimedAt) && now - claimedAt < 120000))
    const reserved = Object.keys(claims).length
    if (!allowExceedDailyLimit && published + reserved >= config.dailyPostLimit) return { limit: true }
    claims[runId] = now
    await dayRef.set({ data: { recordType: 'day', schoolId: targetSchoolId, date,
      published, boardFallbacks: Number(day && day.boardFallbacks) || 0,
      lastPublishedAt: Number(day && day.lastPublishedAt) || 0,
      reserved: reserved + 1, claims, updatedAt: now } })
    await runRef.set({ data: { recordType: 'run', schoolId: targetSchoolId, date,
      roleId: role.id, mode, actorId, status: 'processing', startedAt: now } })
    return { claimed: true }
  })
  if (claim.limit) return result('skipped', 'DAILY_LIMIT_REACHED')
  if (claim.duplicate) return result(claim.duplicate.status === 'published' ? 'published' : 'skipped',
    'DUPLICATE_REQUEST', { postId: claim.duplicate.postId || '',
      roleId: claim.duplicate.roleId || '', diagnostics: claim.duplicate.diagnostics || null })

  const savedRole = savedRoles[roles.findIndex(item => item.id === role.id)]
  const recent = Array.isArray(savedRole && savedRole.recentPosts) ? savedRole.recentPosts.slice(-10) : []
  const allOtherRecent = savedRoles.flatMap((item, index) => roles[index].id === role.id
    ? [] : Array.isArray(item && item.recentPosts)
      ? item.recentPosts.slice(-10).map(post => ({ ...post, roleId: roles[index].id })) : [])
  const otherRecent = [...allOtherRecent].sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)).slice(0, 15)
  const sortedRecentAll = [...recent, ...allOtherRecent].sort((a, b) => (Number(b && b.createdAt) || 0) - (Number(a && a.createdAt) || 0))
  const requestedBoard = targetBoardId || boardId
  const forceBoard = Boolean(requestedBoard)
  const timeContext = resolveTimeContext(now, school)
  const recentTopicTexts = sortedRecentAll
    .slice(0, 30)
    .map(item => String((item && (item.text || item.topic)) || '').trim())
    .filter(Boolean)
  let seedCorpus = null
  if (config.seedCorpusRatio > 0) {
    const candidateSeed = await pickSeedCorpusForSchool({
      db, schoolId: targetSchoolId, timeContext, now, random, recentTexts: recentTopicTexts
    })
    if (candidateSeed && (config.seedCorpusRatio >= 1 || random() < config.seedCorpusRatio)) {
      seedCorpus = candidateSeed
    }
  }
  const seedMappedBoard = !forceBoard && seedCorpus ? mapSeedBoardToOfficial(seedCorpus.board, school) : null
  const targetBoard = requestedBoard
    ? selectBoard(requestedBoard, school)
    : (seedMappedBoard || pickTargetBoard(availableBoards(school), [...recent, ...allOtherRecent], random, role, now))
  let finalStatus = 'skipped'
  let reason = 'MODEL_SKIPPED'
  let text = ''
  let board = null
  let generated
  let modelAttempts = 0
  let modelError = ''
  let memorySummary = String(savedRole && savedRole.memorySummary || '').slice(0, 240)
  const diagnostics = { motive: '', topic: '', rawBoardId: '', boardId: '', boardName: '',
    boardFallback: false, boardFallbackReason: '',
    ...(seedCorpus ? { seedCorpusId: String(seedCorpus._id || seedCorpus.sourceId || '') } : {}) }
  try {
    generated = await generate({ role, school, recent, otherRecent, memorySummary, mode, now, targetBoard, forceBoard, seedCorpus,
      otherRoles: roles.filter(item => item.id !== role.id).map(item => ({ name: item.name, interests: item.interests })) })
    modelAttempts = Number(generated && generated.modelAttempts) || 1
    diagnostics.motive = cleanText(generated && generated.motive).slice(0, 20)
    diagnostics.topic = cleanText(generated && generated.topic).slice(0, 32)
    if (generated && generated.publish === true) {
      const choice = boardDecision(generated.boardId, school)
      board = choice.board || targetBoard
      diagnostics.rawBoardId = choice.rawBoardId
      diagnostics.boardId = board ? board.id : ''
      diagnostics.boardName = board ? board.name : ''
      diagnostics.boardFallback = choice.fallback
      diagnostics.boardFallbackReason = choice.fallbackReason
      text = cleanText(generated.text)
      const seedSourceText = seedCorpus ? `${seedCorpus.title || ''} ${seedCorpus.content || ''}`.trim() : ''
      const copiedSeed = Boolean(seedCorpus && seedSourceText && textOverlapRatio(text, seedSourceText) > 0.78)
      if (generated.qualityOk !== false && !copiedSeed && acceptable(text, sortedRecentAll)) {
        let safe = false
        try { safe = await checkText(text) } catch (_) { safe = false }
        if (safe) {
          finalStatus = 'published'
          reason = 'PUBLISHED'
          memorySummary = cleanText(generated.memorySummary).slice(0, 240) || memorySummary
        } else reason = 'CONTENT_CHECK_FAILED'
      } else reason = copiedSeed ? 'SEED_COPY_REJECTED' : 'LOW_QUALITY'
    }
  } catch (error) {
    console.error('[auto-post generate error]', error && error.message || error)
    modelAttempts = Number(error && error.modelAttempts) || modelAttempts
    modelError = String(error && (error.code || error.message) || '').replace(/sk-[a-zA-Z0-9_-]+/g, '[key]').slice(0, 48)
    finalStatus = 'failed'
    reason = error && error.message === 'MODEL_KEY_MISSING' ? 'MODEL_KEY_MISSING' : 'MODEL_FAILED'
  }

  const postId = id('ai_post', [runId])
  const finished = await db.runTransaction(async tx => {
    const runRef = tx.collection(COLLECTION).doc(runId)
    const dayRef = tx.collection(COLLECTION).doc(dayId)
    const roleRef = tx.collection(COLLECTION).doc(roleDocId)
    const currentRun = await document(runRef)
    const day = await document(dayRef)
    if (!currentRun || currentRun.status !== 'processing' || !day ||
      !day.claims || !Object.prototype.hasOwnProperty.call(day.claims, runId))
      return result('failed', 'RUN_STATE_CHANGED')
    if (finalStatus === 'published') {
      const liveSchoolDocId = school && (school._id || school.schoolId || school.id)
      const liveSchool = liveSchoolDocId ? await document(tx.collection('schools').doc(liveSchoolDocId)) : null
      const currentSchool = liveSchool || school
      if (!currentSchool || currentSchool.status !== 'active' || currentSchool.aiAutoPost?.enabled !== true) {
        finalStatus = 'skipped'; reason = 'DISABLED'
      } else {
        const liveConfig = publicConfig(currentSchool, effectiveGlobalRoles)
        if (!allowExceedDailyLimit) {
          if (Number(day.published) >= liveConfig.dailyPostLimit ||
              (mode === 'timer' && liveConfig.dailyPostTarget === 0)) {
            finalStatus = 'skipped'; reason = 'DAILY_LIMIT_REACHED'
          }
        }
      }
    }
    const claims = { ...day.claims }
    delete claims[runId]
    const nextDay = { ...writableDocument(day), claims, reserved: Object.keys(claims).length, updatedAt: Date.now() }
    if (diagnostics.boardFallback) nextDay.boardFallbacks = (Number(day.boardFallbacks) || 0) + 1
    if (finalStatus === 'published') {
      const freshRole = await document(roleRef)
      const prior = Array.isArray(freshRole && freshRole.recentPosts) ? freshRole.recentPosts : recent
      const authorId = `ai:${targetSchoolId}:${role.id}`
      const rawNow = Date.now()
      // 定时触发时随机微调发帖时间戳（向前回拨 1~14 分钟，不超过当日零点），打破“整点报时”机器感
      let publishedAt = rawNow
      if (mode === 'timer') {
        const bjNow = new Date(rawNow + 8 * 3600000)
        const todayStart = Date.UTC(bjNow.getUTCFullYear(), bjNow.getUTCMonth(), bjNow.getUTCDate()) - 8 * 3600000
        const jitterMs = (1 + Math.floor(Math.max(0, Math.min(0.999999, random())) * 13)) * 60000 +
          Math.floor(Math.max(0, Math.min(0.999999, random())) * 55000)
        publishedAt = Math.max(todayStart + 60000, rawNow - jitterMs)
      }
      const initialLook = 1 + Math.floor(Math.max(0, Math.min(0.999999, random())) * 3)
      await tx.collection('ss').doc(postId).set({ data: {
        schoolId: targetSchoolId, schoolName: school.name || '', authorSchoolId: targetSchoolId, authorId,
        identityId: authorId, isMask: false, authorType: 'ai', aiRoleId: role.id,
        postType: 'post', status: 'active', moderationStatus: 'active',
        commentStorageVersion: 2, aiCommentCount: 0, voteOption: [], votepeopleNumber: 0, isEnd: false,
        createdAt: publishedAt, updatedAt: publishedAt, time: publishedAt, requestId: runId,
        aiReview: { status: 'done', requestedAt: publishedAt, reviewedAt: publishedAt, requestId: runId,
          attempts: 1, nextAttemptAt: null, leaseToken: null, leaseUntil: null, lastErrorCode: null },
        ss_xx: { schoolId: targetSchoolId, authorSchoolId: targetSchoolId, firsttime: publishedAt,
          lzid: authorId, identityId: authorId, isMask: false, commentStorageVersion: 2,
          username: role.name, userphoto: role.avatar || '/images/message/touxiang1.png',
          gender: formatDisplayGender(role.gender),
          ...(Array.isArray(role.consciousnessCodes) && role.consciousnessCodes.length > 0
            ? { authorConsciousnessCodes: role.consciousnessCodes.filter(c => typeof c === 'string' && c.trim()).slice(0, 30) }
            : {}),
          nr: text, tp: [], choosetitle: board.name, orderdetail: { openlocationtitle: '', takeorder: false },
          huifunr: [], huifunb: 0, dianzannb: 0, jubao: [[], 0], look: initialLook }
      } })
      await autoInteraction.enqueuePost(tx, targetSchoolId, postId, publishedAt, random)
      nextDay.published = (Number(day.published) || 0) + 1
      nextDay.lastPublishedAt = publishedAt
      await roleRef.set({ data: { recordType: 'role', schoolId: targetSchoolId, roleId: role.id,
        memorySummary, recentPosts: [...prior, { postId, text: text.slice(0, 160),
          topic: diagnostics.topic, motive: diagnostics.motive,
          boardId: board.id,
          createdAt: publishedAt }].slice(-10), updatedAt: publishedAt } })
    }
    await dayRef.set({ data: nextDay })
    await runRef.set({ data: { ...writableDocument(currentRun), status: finalStatus, reason,
      diagnostics, modelAttempts, postId: finalStatus === 'published' ? postId : '', completedAt: Date.now() } })
    if (actorId) await tx.collection('admin_logs').doc(id('ai_post_log', [runId])).set({ data: {
      action: 'runAiAutoPost', actorId, actorRole: 'hq_admin', schoolId: targetSchoolId,
      target: { roleId: role.id, postId: finalStatus === 'published' ? postId : '' },
      result: { status: finalStatus, reason, diagnostics, modelAttempts }, createdAt: Date.now()
    } })
    return result(finalStatus, reason, { postId: finalStatus === 'published' ? postId : '',
      roleId: role.id, diagnostics, boardFallbacksToday: Number(nextDay.boardFallbacks) || 0,
      ...(modelError ? { modelError } : {}) })
  })
  if (finished && finished.status === 'published' && seedCorpus) {
    await markSeedCorpusUsed(db, seedCorpus, Date.now())
  }
  return finished
}

module.exports = { SCHOOL_ID, COLLECTION, SEED_CORPUS_COLLECTION, GLOBAL_ROLES_DOC_ID, INVALID_TEST_SCHOOL_IDS, BOARD_OPTIONS, DEFAULT_BOARD_ID, DEFAULT_ROLES, dayKey, id,
  resolveSchoolId, isSupportedAiSchool, configuredRoles, activeRoles, promptProfile, resolvePostStyleDirective,
  wakeProbability, computeMinPostIntervalMs, pickRole, detectClimateRegion, resolveTimeContext, selectAtomicMaterials, matchMaterialForPost, schoolContext,
  textOverlapRatio, extractContentKeywords, countSharedKeywords, mapSeedBoardToOfficial, loadSavedRoles,
  pickSeedCorpusForSchool, markSeedCorpusUsed,
  availableBoards, selectBoard, boardDecision, pickTargetBoard, formatDisplayGender, cleanText, publicConfig, buildGenerationMessages, acceptable, run }
