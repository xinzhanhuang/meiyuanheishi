/**
 * 轻量纯本地中国传统老黄历历法引擎（覆盖 2024 ~ 2035 年，零外部依赖）
 * 计算：真实农历月日、干支年月日、建除十二神、传统宜忌、冲煞、吉神方位、五行纳音、彭祖百忌
 */

const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸']
const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥']
const ZODIAC = ['鼠', '牛', '虎', '兔', '龙', '蛇', '马', '羊', '猴', '鸡', '狗', '猪']
const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]
const WEEKDAYS_CN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

const LUNAR_MONTH_NAMES = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月']
const LUNAR_DAY_NAMES = [
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'
]

// 2024 ~ 2035 农历编码表（经典位编码：bit0..3 闰月, bit4..15 12个月大小(1=30天,0=29天), bit16 闰月大小）
const LUNAR_INFO_BASE_YEAR = 2024
const LUNAR_INFO = [
  0x0d4a0, // 2024
  0x0ea56, // 2025 (闰六月)
  0x0d550, // 2026
  0x05aa0, // 2027
  0x0ab55, // 2028 (闰五月)
  0x056d0, // 2029
  0x04ae0, // 2030
  0x0a574, // 2031 (闰三月)
  0x0a4d0, // 2032
  0x0d26b, // 2033 (闰十一月)
  0x0d250, // 2034
  0x0d550  // 2035
]
// 2024年农历正月初一对应公历 2024-02-10
const LUNAR_BASE_UTC = Date.UTC(2024, 1, 10)

function getLunarDate(year, month0, day) {
  const targetUtc = Date.UTC(year, month0, day)
  let offset = Math.floor((targetUtc - LUNAR_BASE_UTC) / 86400000)
  if (offset < 0 || year < LUNAR_INFO_BASE_YEAR || year >= LUNAR_INFO_BASE_YEAR + LUNAR_INFO.length) {
    return { lunarYear: year, monthIndex: month0, day: day, isLeap: false, text: `${LUNAR_MONTH_NAMES[month0]}${LUNAR_DAY_NAMES[day] || ''}` }
  }

  let lYear = LUNAR_INFO_BASE_YEAR
  for (let i = 0; i < LUNAR_INFO.length; i += 1) {
    const code = LUNAR_INFO[i]
    const leapMonth = code & 0xf
    let yearDays = 0
    for (let m = 1; m <= 12; m += 1) {
      yearDays += (code & (0x10000 >> m)) ? 30 : 29
    }
    if (leapMonth > 0) {
      yearDays += (code & 0x10000) ? 30 : 29
    }
    if (offset < yearDays) {
      lYear = LUNAR_INFO_BASE_YEAR + i
      break
    }
    offset -= yearDays
  }

  const code = LUNAR_INFO[lYear - LUNAR_INFO_BASE_YEAR]
  const leapMonth = code & 0xf
  let isLeap = false
  let lMonth = 1
  for (let m = 1; m <= 12; m += 1) {
    const mdays = (code & (0x10000 >> m)) ? 30 : 29
    if (offset < mdays) {
      lMonth = m
      break
    }
    offset -= mdays
    if (leapMonth === m) {
      const leapDays = (code & 0x10000) ? 30 : 29
      if (offset < leapDays) {
        lMonth = m
        isLeap = true
        break
      }
      offset -= leapDays
    }
  }
  const lDay = offset + 1
  const mName = (isLeap ? '闰' : '') + (LUNAR_MONTH_NAMES[lMonth - 1] || `${lMonth}月`)
  const dName = LUNAR_DAY_NAMES[lDay] || `${lDay}日`
  return {
    lunarYear: lYear,
    monthIndex: lMonth - 1,
    day: lDay,
    isLeap,
    text: `${mName}${dName}`
  }
}

// 六十甲子纳音（30 组，每连续 2 个干支共享 1 个纳音）
const NAYIN_30 = [
  '海中金', '炉中火', '大林木', '路旁土', '剑锋金',
  '山头火', '涧下水', '城头土', '白蜡金', '杨柳木',
  '泉中水', '屋上土', '霹雳火', '松柏木', '长流水',
  '砂中金', '山下火', '平地木', '壁上土', '金箔金',
  '覆灯火', '天河水', '大驿土', '钗钏金', '桑柘木',
  '大溪水', '沙中土', '天上火', '石榴木', '大海水'
]

// 建除十二神及其传统宜忌
const JIANCHU_12 = [
  { name: '建日', yi: ['出行', '会友', '赴任'], ji: ['动土', '开仓', '破土'] },
  { name: '除日', yi: ['沐浴', '扫舍', '求医'], ji: ['嫁娶', '远行', '赴任'] },
  { name: '满日', yi: ['祈福', '开市', '纳财'], ji: ['动土', '安葬', '词讼'] },
  { name: '平日', yi: ['修饰', '涂泥', '结网'], ji: ['嫁娶', '开市', '移徙'] },
  { name: '定日', yi: ['会友', '纳采', '裁衣'], ji: ['诉讼', '出行', '搬家'] },
  { name: '执日', yi: ['祈福', '祭祀', '捕捉'], ji: ['开市', '移徙', '远行'] },
  { name: '破日', yi: ['求医', '破屋', '坏垣'], ji: ['嫁娶', '签约', '开市'] },
  { name: '危日', yi: ['安床', '祭祀', '祈福'], ji: ['登高', '行船', '动土'] },
  { name: '成日', yi: ['开市', '入学', '嫁娶'], ji: ['词讼', '打官司', '争执'] },
  { name: '收日', yi: ['纳财', '签约', '会友'], ji: ['开市', '出行', '安葬'] },
  { name: '开日', yi: ['出行', '会友', '开市'], ji: ['动土', '安葬', '破土'] },
  { name: '闭日', yi: ['修造', '补垣', '塞穴'], ji: ['开市', '出行', '求医'] }
]

// 彭祖百忌（天干 10 + 地支 12）
const PENGZU_STEM = [
  '甲不开仓', '乙不栽植', '丙不修灶', '丁不剃头', '戊不受田',
  '己不破券', '庚不经络', '辛不合酱', '壬不汲水', '癸不词讼'
]
const PENGZU_BRANCH = [
  '子不问卜', '丑不冠带', '寅不祭祀', '卯不穿井', '辰不哭泣', '巳不远行',
  '午不苫盖', '未不服药', '申不安床', '酉不会客', '戌不吃犬', '亥不嫁娶'
]

// 喜神 / 财神方位（按日天干 0..9）
const XISHEN_DIR = ['东北', '西北', '西南', '正南', '东南', '东北', '西北', '西南', '正南', '东南']
const CAISHEN_DIR = ['东北', '东北', '西南', '西南', '正北', '正北', '正东', '正东', '正南', '正南']
// 煞方（按日地支 % 4: 申子辰煞南, 寅午戌煞北, 巳酉丑煞东, 亥卯未煞西）
const SHA_DIR = ['南', '东', '北', '西', '南', '东', '北', '西', '南', '东', '北', '西']

const EXHIBITION_YI_EGGS = ['看逐鹭展', '拍打卡照', '逛集美Hi市', '偶遇同好']
const EXHIBITION_QUOTES = [
  '热爱可抵岁月漫长，且停且看且随风',
  '生活不仅有眼前，还有此刻的光与影',
  '世界喧嚣，但你此刻刚好站在艺术里',
  '所有不期而遇，都是生活藏好的彩蛋',
  '世间五彩斑斓，愿你始终眼里有光',
  '终场哨响之前，没有什么是不可能的'
]

function getRealAlmanac(date = new Date(), seedNum = 0) {
  const y = date.getFullYear()
  const m = date.getMonth()
  const d = date.getDate()
  const w = date.getDay()

  const lunar = getLunarDate(y, m, d)
  const gzYear = STEMS[(lunar.lunarYear - 4 + 60) % 10] + BRANCHES[(lunar.lunarYear - 4 + 60) % 12] + '年'

  // 日干支（2000-01-01 为戊午日，索引 54）
  const diffDays = Math.floor((Date.UTC(y, m, d) - Date.UTC(2000, 0, 1)) / 86400000)
  const dayIdx = ((54 + diffDays) % 60 + 60) % 60
  const stemIdx = dayIdx % 10
  const branchIdx = dayIdx % 12
  const gzDay = STEMS[stemIdx] + BRANCHES[branchIdx] + '日'

  // 建除十二神（正月建寅 branch=2，以农历月地支起建）
  const monthBranch = (lunar.monthIndex + 2) % 12
  const jianchuIdx = ((branchIdx - monthBranch) % 12 + 12) % 12
  const jianchu = JIANCHU_12[jianchuIdx]

  // 冲煞（地支相冲 +6）
  const chongIdx = (branchIdx + 6) % 12
  const chongSha = `冲${ZODIAC[chongIdx]}煞${SHA_DIR[branchIdx]}`

  const nayin = NAYIN_30[Math.floor(dayIdx / 2)]
  const pengzu = `${PENGZU_STEM[stemIdx]} · ${PENGZU_BRANCH[branchIdx]}`
  const xishen = XISHEN_DIR[stemIdx]
  const caishen = CAISHEN_DIR[stemIdx]

  // 传统宜忌为主 + 顺手夹带 1 条看展/打卡小彩蛋
  const eggYi = EXHIBITION_YI_EGGS[Math.abs(d + seedNum) % EXHIBITION_YI_EGGS.length]
  const yiList = [jianchu.yi[0], jianchu.yi[1], jianchu.yi[2], eggYi]
  const jiList = [jianchu.ji[0], jianchu.ji[1], jianchu.ji[2], '精神内耗']
  const quote = EXHIBITION_QUOTES[Math.abs(y + m * 31 + d + seedNum) % EXHIBITION_QUOTES.length]

  return {
    year: String(y),
    monthEn: MONTHS_EN[m] || 'December',
    monthCn: `${m + 1}月`,
    dayStr: String(d).padStart(2, '0'),
    weekdayCn: WEEKDAYS_CN[w] || '星期日',
    lunarText: lunar.text,
    gzYear,
    gzDay,
    jianchuName: jianchu.name,
    chongSha,
    nayin,
    pengzu,
    xishen,
    caishen,
    yiList,
    jiList,
    quote
  }
}

module.exports = {
  getRealAlmanac
}
