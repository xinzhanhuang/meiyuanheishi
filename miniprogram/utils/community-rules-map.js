// miniprogram/utils/community-rules-map.js
/**
 * 校园社区规范与违规处罚规则映射百科字典
 * 权威对齐 miniprogram/pages/my/community-guidelines/ 社区规范条款
 */

const DEFAULT_CLAUSES = [
  {
    num: '1',
    ruleId: '1.7',
    text: '存在散布虚假未经核实信息，破坏校园社区正常秩序的行为（规范 1.7）'
  },
  {
    num: '2',
    ruleId: '3.7',
    text: '存在重复发布同质化违规内容或利用不同身份回避规范的行为（规范 3.7）'
  },
  {
    num: '3',
    ruleId: '6.4',
    text: '存在利用马甲等保护机制实施违规行为，处罚穿透作用于账号主体（规范 6.4）'
  }
]

const REASON_RULES_MAP = [
  {
    keywords: ['广告', '引流', '刷单', '兼职', '私域', '私下交易', '营销', '推广'],
    clauses: [
      {
        num: '1',
        ruleId: '5.7',
        text: '严禁在正文、图片或评论区发布未经许可的第三方私域引流或私下交易信息（规范 5.7）'
      },
      {
        num: '2',
        ruleId: '5.6',
        text: '严禁发布兼职刷单、网络代办、虚假招募等涉嫌欺诈或资金风险的营销信息（规范 5.6）'
      },
      {
        num: '3',
        ruleId: '5.1',
        text: '严禁以商家、微商、代购、中介等商业牟利身份在校园公共区域发布广告（规范 5.1）'
      }
    ]
  },
  {
    keywords: ['人身攻击', '造谣', '诽谤', '谩骂', '侮辱', '引战', '攻击', '挑衅', '不友善'],
    clauses: [
      {
        num: '1',
        ruleId: '4.6',
        text: '严禁使用不文明、轻蔑或羞辱性语言攻击他人或实体（规范 4.6 谩骂）'
      },
      {
        num: '2',
        ruleId: '4.2',
        text: '严禁捏造事实、歪曲真相或未核实情况下散布谣言损害他人名誉（规范 4.2 诽谤）'
      },
      {
        num: '3',
        ruleId: '4.4',
        text: '严禁以不友好的方式激怒他人、恶意臆测动机蓄意制造群体争端（规范 4.4 挑衅）'
      }
    ]
  },
  {
    keywords: ['涉黄', '色情', '低俗', '暴力', '恐怖', '违禁', '侵权'],
    clauses: [
      {
        num: '1',
        ruleId: '1.8',
        text: '严禁发布或传播含有淫秽、色情、露骨低俗或具有性暗示的图文内容（规范 1.8）'
      },
      {
        num: '2',
        ruleId: '1.13',
        text: '严禁发布含有法律、行政法规禁止的其他危害公共安全的有害信息（规范 1.13）'
      },
      {
        num: '3',
        ruleId: '4.7',
        text: '严禁针对性别、生理特征、疾病或特定群体的歧视性或骚扰性言论（规范 4.7 歧视）'
      }
    ]
  },
  {
    keywords: ['隐私', '开盒', '泄露', '违规交易', '床位', '学生证', '代考', '作弊', '校园卡'],
    clauses: [
      {
        num: '1',
        ruleId: '1.10',
        text: '严禁泄露他人未经授权的手机号、微信号、证件照及住址等隐私信息（规范 1.10 泄露隐私）'
      },
      {
        num: '2',
        ruleId: '2.1',
        text: '严禁发布出租、求租或转让宿舍床位、校园卡、学生证或校内官方账号信息（规范 2.1）'
      },
      {
        num: '3',
        ruleId: '2.2',
        text: '严禁征集或提供代跑、代课、代考、代写作业等学术与考试违规作弊服务（规范 2.2）'
      }
    ]
  }
]

/**
 * 百科抽屉展示的权威规则卡片
 */
const WIKI_RULES_CARDS = [
  {
    badge: '规范 1',
    title: '文明友善交流与反网络暴力',
    body: '严禁发布任何谩骂侮辱、恶意攻击、造谣诽谤或煽动群体对立的言论。校园是学习与成长的温馨场所，平台对网络暴力、人身攻击持零容忍态度。'
  },
  {
    badge: '规范 2',
    title: '禁止非规范引流与商业诈骗',
    body: '禁止散布刷单兼职、高息代办、外部私域诱导链接及未经允许的商业广告。脱离平台保护的私下交易存在极高财产安全与隐私泄露风险。'
  },
  {
    badge: '规范 3',
    title: '遵守校规校纪与个人隐私保护',
    body: '严禁出租或买卖宿舍床位、校园卡及认证账号，严禁代考代课等作弊信息；严禁未经授权公开他人肖像、联系方式或个人敏感隐私。'
  },
  {
    badge: '规范 4',
    title: '马甲身份治理与穿透追责机制',
    body: '马甲身份仅用于保护同学们的隐私表达，绝非规避治理的防护伞。任何马甲违规将直接穿透并连带处罚底层真实账号主体。'
  },
  {
    badge: '规范 5',
    title: '公开公正的人工复核与申诉通道',
    body: '若因系统初筛误伤或对处置有异议，您可在详情页面提交陈述与证据材料。校园管理员将在 24 小时内进行人工复核，核实无误将立即解除限制。'
  }
]

/**
 * 根据违规原因匹配 3 条精准社区规范条款
 * @param {string} reasonText
 * @returns {Array<{ num: string, ruleId: string, text: string }>}
 */
function getClausesByReason(reasonText) {
  if (!reasonText || typeof reasonText !== 'string') return DEFAULT_CLAUSES
  const text = reasonText.toLowerCase()
  for (const item of REASON_RULES_MAP) {
    if (item.keywords.some(k => text.includes(k.toLowerCase()))) {
      return item.clauses
    }
  }
  return DEFAULT_CLAUSES
}

/**
 * 清理历史或旧拼接文案中重复的处罚类型方括号前缀
 * @param {string} rawReason
 * @returns {string}
 */
function cleanViolationReason(rawReason) {
  return String(rawReason || '')
    .trim()
    .replace(/^(?:【(?:严重违规关联冻结|内容违规关联处罚|违规关联冻结|违规关联禁言|校园管控|系统处罚)】\s*)+/g, '')
    .trim()
}

module.exports = {
  getClausesByReason,
  cleanViolationReason,
  WIKI_RULES_CARDS,
  COMMUNITY_GUIDELINES_URL: '/pages/my/community-guidelines/community-guidelines'
}
