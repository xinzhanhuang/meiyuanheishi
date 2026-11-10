/**
 * 板块与子板块服务层 (Section & SubTopic Service) 2.0
 * 参考朵朵原版发帖板块体系与视觉规范：
 * 1. 投稿（身边趣事、创作分享、吐槽爆料、时事新闻、情感、校园随想、电子游戏）
 * 2. 求助（学业疑难、日常生活、寻物招领、新生答疑）
 * 3. 招聘/兼职（家教、全职、实习、短期兼职）
 * 4. 闲置讨论求购（免费赠送、鞋服包饰、美妆护肤、书籍资料、电子数码、生活百货、电器家具、食品饮料、运动健身、票卡服务、租房合租）
 * 5. 本校特色（按 schoolId 隔离的院校专属板块）
 */

const DUO_TOPIC_GROUPS = [
  {
    id: 'tougao',
    name: '投稿',
    subTitle: '投稿',
    color: '#ED6A6A',
    list: [
      { id: 'tg_sbqs', name: '身边趣事', desc: '校园新鲜事与有趣瞬间' },
      { id: 'tg_czfx', name: '创作分享', desc: '摄影、绘画、写作与手作分享' },
      { id: 'tg_tcbl', name: '吐槽爆料', desc: '校园生活吐槽与真情实感' },
      { id: 'tg_ssxw', name: '时事新闻', desc: '校园要闻与热点动态' },
      { id: 'tg_qg', name: '情感', desc: '树洞告白、情感倾诉与交友' },
      { id: 'tg_xysx', name: '校园随想', desc: '下课随想、随笔日常' },
      { id: 'tg_dzyx', name: '电子游戏', desc: '游戏开黑、主机与电竞交流' }
    ]
  },
  {
    id: 'qiuzhu',
    name: '求助',
    subTitle: '求助',
    color: '#38B8A6',
    list: [
      { id: 'qz_xyyn', name: '学业疑难', desc: '专业课难题、期末复习与考研求教' },
      { id: 'qz_rcsh', name: '日常生活', desc: '办事问询、设施使用与生活答疑' },
      { id: 'qz_swzl', name: '寻物招领', desc: '校园失物招领与寻物互助' },
      { id: 'qz_xsdy', name: '新生答疑', desc: '萌新报到、选课指南与避坑建议' }
    ]
  },
  {
    id: 'zhaopin',
    name: '招聘',
    subTitle: '招聘',
    color: '#5076E8',
    list: [
      { id: 'zp_jj', name: '家教', desc: '中小学家教与特长辅导需求' },
      { id: 'zp_qz', name: '全职', desc: '校招内推、应届全职岗位' },
      { id: 'zp_sx', name: '实习', desc: '寒暑假实习与学期兼岗实习' },
      { id: 'zp_dqjz', name: '短期兼职', desc: '展会协助、校园临时互助兼职' }
    ]
  },
  {
    id: 'xianzhi',
    name: '闲置 · 讨论 · 求购',
    displayName: '闲置讨论求购',
    subTitle: '闲置 · 讨论 · 求购',
    color: '#5B5064',
    list: [
      { id: 'xz_mfzs', name: '免费赠送', desc: '毕业送书、闲置零元赠予同学' },
      { id: 'xz_xfbs', name: '鞋服包饰', desc: '衣物鞋帽、包包配饰流转' },
      { id: 'xz_mzhf', name: '美妆护肤', desc: '全新闲置护肤品与彩妆' },
      { id: 'xz_sjzl', name: '书籍资料', desc: '教材课本、考研考证笔记真题' },
      { id: 'xz_dzsm', name: '电子数码', desc: '手机平板、耳机充电宝与数码配件' },
      { id: 'xz_shbh', name: '生活百货', desc: '台灯收纳、宿舍生活实用好物' },
      { id: 'xz_dqjj', name: '电器家具', desc: '风扇电锅、宿舍小家具与置物架' },
      { id: 'xz_spyl', name: '食品饮料', desc: '零食饮料、保质期内闲置分享' },
      { id: 'xz_ydjs', name: '运动健身', desc: '球拍球具、健身器材与运动周边' },
      { id: 'xz_pkfw', name: '票卡服务', desc: '演出门票、优惠卡券转让' },
      { id: 'xz_zfhg', name: '租房合租', desc: '校外租房、考研合租信息发布' }
    ]
  }
]

function getDuoTopicGroups() {
  return JSON.parse(JSON.stringify(DUO_TOPIC_GROUPS))
}

/**
 * 获取指定院校的完整大组与板块列表（支持多院校特色板块隔离）
 */
function getGroupedSections(schoolId, customSections = []) {
  const groups = getDuoTopicGroups()

  if (Array.isArray(customSections) && customSections.length > 0) {
    const campusList = customSections.map((c, idx) => ({
      id: c.id || `campus_${idx}`,
      name: c.name || c.title11 || `特色${idx + 1}`,
      desc: c.desc || c.title22 || '本校特色板块'
    }))

    groups.push({
      id: 'campus',
      name: '本校 · 特色',
      displayName: '本校特色',
      subTitle: '本校 · 特色',
      color: '#2E7D32',
      list: campusList
    })
  }

  return groups
}

/**
 * 展平成扁平列表（100% 兼容旧版 choosetitle）
 */
function getFlatSections(schoolId, customSections = []) {
  const groups = getGroupedSections(schoolId, customSections)
  const flat = []
  groups.forEach(g => {
    const groupName = g.displayName || g.name.replace(/\n/g, '')
    g.list.forEach(item => {
      flat.push({
        id: item.id,
        groupId: g.id,
        groupName: groupName,
        groupColor: g.color,
        title11: item.name,
        title22: item.desc || '',
        title33: `${groupName} · ${item.name}`,
        rawName: item.name,
        _icon: '📌',
        _label: item.name
      })
    })
  })
  return flat
}

/**
 * 依据名称查找板块及所属大组与全部兄弟子板块
 */
function findSectionByName(name, schoolId, customSections = []) {
  if (!name) return null
  const cleanName = String(name).replace(/^[^\u4e00-\u9fa5a-zA-Z0-9]+/, '').trim()
  const groups = getGroupedSections(schoolId, customSections)

  for (const g of groups) {
    const groupName = g.displayName || g.name.replace(/\n/g, '')
    // 检查是否匹配子板块
    for (const item of g.list) {
      if (item.name === cleanName || item.name === name) {
        return {
          id: item.id,
          name: item.name,
          desc: item.desc,
          groupId: g.id,
          groupName: groupName,
          groupColor: g.color,
          subList: g.list.map(x => x.name)
        }
      }
    }
    // 检查是否匹配主大组名
    if (groupName === cleanName || groupName === name || g.name === name) {
      const firstItem = g.list[0] || { id: g.id, name: groupName, desc: '' }
      return {
        id: firstItem.id,
        name: firstItem.name,
        desc: firstItem.desc,
        groupId: g.id,
        groupName: groupName,
        groupColor: g.color,
        subList: g.list.map(x => x.name)
      }
    }
  }
  return null
}

module.exports = {
  DUO_TOPIC_GROUPS,
  getDuoTopicGroups,
  getGroupedSections,
  getAllSections: getGroupedSections,
  getFlatSections,
  findSectionByName
}
