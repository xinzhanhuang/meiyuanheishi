/**
 * 板块与子板块服务层 (Section & SubTopic Service) 2.0
 * 1:1 完整对齐朵朵原版 26 大板块及全部介绍弹窗文案 (按真机 API 接口数据完整回填)
 * 1. 投稿（身边趣事、创作分享、吐槽爆料、时事新闻、情感、朵朵有嘻哈、电子游戏）
 * 2. 求助（学业疑难、日常生活、寻物招领、新生答疑）
 * 3. 招聘（家教、全职、实习、短期兼职）
 * 4. 闲置讨论求购（免费赠送、鞋服包饰、美妆护肤、书籍资料、电子数码、生活百货、电器家具、食品饮料、运动健身、票卡服务、租房合租）
 */

const DEFAULT_IDLE_SUB_CATEGORIES = [
  { id: 'idle', name: '闲置', hint: '格式：名称 + 原价 + 售价 + 使用情况 + 其他描述' },
  { id: 'discuss', name: '讨论', hint: '在此处输入正文...' },
  { id: 'buy', name: '求购', hint: '格式：名称 + 目标价格 + 其他要求' }
];

// 板块专属底色与 Emoji 视觉字典（与 plate4 板块矩阵统一）
const SUBTOPIC_STYLE_MAP = {
  '身边趣事': { emoji: '🐱', bg: '#FFF0F0' },
  '创作分享': { emoji: '🎨', bg: '#F3E8FF' },
  '吐槽爆料': { emoji: '📢', bg: '#FFEFE6' },
  '时事新闻': { emoji: '📰', bg: '#EBF5FF' },
  '情感': { emoji: '💌', bg: '#FFF0F5' },
  '快乐源泉': { emoji: '🤣', bg: '#FFF7E6' },
  '校园随想': { emoji: '🍃', bg: '#E8F8F5' },
  '电子游戏': { emoji: '🎮', bg: '#F0EEFF' },
  '学业疑难': { emoji: '🎓', bg: '#EBF3FF' },
  '日常生活': { emoji: '☕', bg: '#FFF7E6' },
  '寻物招领': { emoji: '🔍', bg: '#E6F9FF' },
  '新生答疑': { emoji: '🌱', bg: '#E8F8F0' },
  '家教': { emoji: '✏️', bg: '#FFF5F0' },
  '全职': { emoji: '👔', bg: '#F0F4F8' },
  '实习': { emoji: '💼', bg: '#EFF4FE' },
  '短期兼职': { emoji: '🤝', bg: '#FFF8E7' },
  '免费赠送': { emoji: '🎁', bg: '#FFF0F0' },
  '鞋服包饰': { emoji: '👟', bg: '#F5F5F7' },
  '美妆护肤': { emoji: '💄', bg: '#FFF0F5' },
  '书籍资料': { emoji: '📚', bg: '#EBF5FF' },
  '电子数码': { emoji: '📱', bg: '#F0F0F5' },
  '生活百货': { emoji: '🛒', bg: '#FFF7E6' },
  '电器家具': { emoji: '🪑', bg: '#F4EFEA' },
  '食品饮料': { emoji: '🥤', bg: '#FFF2E8' },
  '运动健身': { emoji: '⚽', bg: '#E8F8F0' },
  '票卡服务': { emoji: '🎫', bg: '#FFF0F8' },
  '租房合租': { emoji: '🏠', bg: '#EFF4FE' }
};

function attachGroupsEmojiStyle(groups) {
  if (!Array.isArray(groups)) return groups;
  groups.forEach(g => {
    if (!Array.isArray(g.list)) return;
    g.list.forEach(item => {
      const style = SUBTOPIC_STYLE_MAP[item.name] || { emoji: '📌', bg: '#F5F6F8' };
      if (!item.emoji) item.emoji = style.emoji;
      if (!item.bg) item.bg = style.bg;
    });
  });
  return groups;
}

const DUO_TOPIC_GROUPS = [
  {
    "id": "tougao",
    "numericId": 1,
    "name": "投稿",
    "displayName": "投稿",
    "subTitle": "投稿",
    "color": "#FF7978",
    "list": [
      {
        "id": "tg_sbqs",
        "name": "身边趣事",
        "status": "active",
        "subTitle": "人类早期驯服野生日常的珍贵影像，乐子、梗图与随想",
        "desc": "人类早期驯服野生日常的珍贵影像，乐子、梗图与随想",
        "warning": "谢绝恶意跟拍与偷拍，纯水贴会被无情清理",
        "hint": "记录奇葩瞬间、搞笑梗图、发呆顿悟或野生现场",
        "introduction": "日常乐子 / 野生人类观察\n\n生活总比剧本离谱。偶遇的奇葩瞬间、让人笑出猪叫的怪核表情包、或者洗澡走路时的胡思乱想，统统往这儿扔。别端着，好活当赏。",
        "subCategories": []
      },
      {
        "id": "tg_czfx",
        "name": "创作分享",
        "status": "active",
        "subTitle": "甲方看不懂的，发这儿大家都懂",
        "desc": "甲方看不懂的，发这儿大家都懂",
        "warning": "严禁抄袭与无授权搬运，非本人原创请自觉注明出处",
        "hint": "晒出成稿、废稿、手作实物或制作过程",
        "introduction": "作品展示 / 脑洞陈列室\n\n成稿、废案、打板手作或者半夜三点的灵光一现。不用迎合大众审美，只管拿出你的看家本领。非原创请注明来源，偷图容易社死。",
        "subCategories": []
      },
      {
        "id": "tg_tcbl",
        "name": "吐槽爆料",
        "status": "active",
        "subTitle": "乳腺疏通中心，专治各种憋屈与不服",
        "desc": "乳腺疏通中心，专治各种憋屈与不服",
        "warning": "挂人先打码，吵架别造谣，严禁开盒曝光他人隐私",
        "hint": "前因后果讲明白，有理有据，体面开麦",
        "introduction": "乳腺疏通 / 情绪垃圾桶\n\n忍一时越想越气，退一步乳腺增生。遇到离谱事直接开麦，允许发牢骚，拒绝爹味说教。但切记：讲事实、留底线，不造谣不网暴，讲武德才能骂得漂亮。",
        "subCategories": []
      },
      {
        "id": "tg_ssxw",
        "name": "时事新闻",
        "status": "disabled",
        "subTitle": "2G冲浪选手退散，吃瓜也要讲基本法",
        "desc": "2G冲浪选手退散，吃瓜也要讲基本法",
        "warning": "认准靠谱信源，禁止传播未证实谣言与敏感违规内容",
        "hint": "分享行业动态、展览资讯与公共热点讨论",
        "introduction": "前沿动态 / 理性吃瓜\n\n展览资讯、行业动向与外界大事件。吃瓜前先看清信源，别被营销号牵着鼻子走。保持大脑在线，理性开麦。",
        "subCategories": []
      },
      {
        "id": "tg_qg",
        "name": "情感",
        "status": "active",
        "subTitle": "智者不入爱河，倒苦水、处CP或游戏摇人来这儿",
        "desc": "智者不入爱河，倒苦水、处CP或游戏摇人来这儿",
        "warning": "禁止在别人伤口上撒盐、恶意攻击或违规拉群",
        "hint": "支持主身份或马甲发帖，倾诉心事或呼叫同好搭子",
        "introduction": "深夜树洞 / 恋爱脑康复与摇人中心\n\n暧昧拉扯、失恋破防、单纯觉得孤独，或者缺个游戏开黑/看展搭子。想求摸摸头还是求敲醒都随你，支持套马甲匿名发言，反正没人知道你是谁。",
        "subCategories": []
      },
      {
        "id": "tg_ddyxh",
        "name": "快乐源泉",
        "status": "disabled",
        "subTitle": "精神状态遥遥领先，专治各种不高兴",
        "desc": "精神状态遥遥领先，专治各种不高兴",
        "warning": "幽默不等于低俗下流，拒绝人身攻击与恶意引战",
        "hint": "搞笑段子、怪核表情包、神级截图投递",
        "introduction": "精神快充 / 梗图发疯区\n\n当代年轻人的电子布洛芬。搞笑段子、冷幽默、怪核表情包大本营。只要能让人笑出猪叫，你就是今日份的活菩萨。",
        "subCategories": []
      },
      {
        "id": "tg_dzyx",
        "name": "电子游戏",
        "status": "disabled",
        "subTitle": "菜就多练，缺搭子就来这儿摇人",
        "desc": "菜就多练，缺搭子就来这儿摇人",
        "warning": "拒绝平台鄙视链引战，禁止商业代练广告与违规拉群",
        "hint": "晒战绩、聊攻略、吐槽平衡性或呼叫开黑队友",
        "introduction": "赛博避难 / 游戏摇人区\n\n不管是主机大作、Steam独立神作还是手游开黑。找固玩、晒战绩、聊攻略都行。拒绝平台鄙视链，电子阳痿患者也可入内围观。",
        "subCategories": []
      },
      {
        "id": "tg_xysx",
        "name": "校园随想",
        "status": "disabled",
        "subTitle": "大脑放空时的胡思乱想与碎碎念",
        "desc": "大脑放空时的胡思乱想与碎碎念",
        "warning": "随性表达，拒绝无意义刷屏",
        "hint": "记录洗澡时的顿悟、走路时的发呆或深夜随笔",
        "introduction": "大脑漫游 / 废话备忘录\n\n洗澡时的顿悟、耳机里的歌、走路时的发呆瞬间。不用凑字数也不用强行升华主题，想到啥写啥，给无处安放的脑电波留个存档点。",
        "subCategories": []
      }
    ]
  },
  {
    "id": "qiuzhu",
    "numericId": 2,
    "name": "求助",
    "displayName": "求助",
    "subTitle": "求助",
    "color": "#24C2B9",
    "list": [
      {
        "id": "qz_xyyn",
        "name": "学业疑难",
        "status": "active",
        "subTitle": "软件又双叒崩了？在线呼叫民间大神抢救",
        "desc": "软件又双叒崩了？在线呼叫民间大神抢救",
        "warning": "严禁代做作业、代考等作弊行为，被抓了神仙也救不了",
        "hint": "说明具体软件版本、工艺翻车现场与报错截图",
        "introduction": "技术抢救 / 疑难杂症\n\n考研出国、考级考证、建模报错、渲染死机、材料开裂或者理论卡壳。与其对着屏幕薅秃头发，不如把问题抛出来让大佬救命。严禁一切学术作弊交易。",
        "subCategories": []
      },
      {
        "id": "qz_rcsh",
        "name": "日常生活",
        "status": "active",
        "subTitle": "生活常识盲区抢救，有问必有老油条答",
        "desc": "生活常识盲区抢救，有问必有老油条答",
        "warning": "提问前建议先搜一下历史帖，省得大家再敲一遍键盘",
        "hint": "问周边好店、材料采购、维修避坑或新手生存指南",
        "introduction": "生活百科 / 避坑指南\n\n哪家店好吃不贵？哪家打印店不坑人？衣食住行各种疑难杂症互助。善用搜索，友好提问，收获热心解答。",
        "subCategories": []
      },
      {
        "id": "qz_swzl",
        "name": "寻物招领",
        "status": "active",
        "subTitle": "失物招领：寻找那些自己长腿跑掉的宝贝",
        "desc": "失物招领：寻找那些自己长腿跑掉的宝贝",
        "warning": "发证件或卡类照片，务必给身份证号、卡号等打码",
        "hint": "格式：物品名称 + 走失/捡到时间地点 + 联系方式",
        "introduction": "失物招领 / 物品回家通道\n\n耳机少了一只？身份证离家出走？捡到东西的活雷锋请留步，丢三落四的倒霉蛋请速查。找到后记得更新状态。",
        "subCategories": []
      },
      {
        "id": "qz_xsdy",
        "name": "新生答疑",
        "status": "active",
        "subTitle": "萌新防坑指南，老油条在线传授生存经验",
        "desc": "萌新防坑指南，老油条在线传授生存经验",
        "warning": "重要官方政策请以红头文件为准，民间经验仅供参考",
        "hint": "咨询工具选购、环境适应、生活起居等各类新手问题",
        "introduction": "新手村引导 / 前辈带路\n\n刚来一头雾水？工具避坑、生活指南、隐藏生存技巧答疑。没有蠢问题，只有过来人的血泪经验包。",
        "subCategories": []
      }
    ]
  },
  {
    "id": "zhaopin",
    "numericId": 3,
    "name": "招聘",
    "displayName": "招聘",
    "subTitle": "招聘",
    "color": "#2875EE",
    "list": [
      {
        "id": "zp_jj",
        "name": "家教",
        "status": "active",
        "subTitle": "凭本事赚点零花钱，个人家教直连无中间商赚差价",
        "desc": "凭本事赚点零花钱，个人家教直连无中间商赚差价",
        "warning": "仅限个人真实需求直发，抽成黑中介与机构请自觉圆润离开",
        "hint": "格式：辅导科目 + 具体要求 + 时薪数字 + 地点（拒绝面议）",
        "introduction": "知识变现 / 家教直聘\n\n靠自己的脑子和手艺赚点零花钱。仅限个人真实需求对接，严禁任何中介收介绍费。发帖请直接亮出时薪数字，拒绝画饼面议。",
        "subCategories": []
      },
      {
        "id": "zp_qz",
        "name": "全职",
        "status": "active",
        "subTitle": "搞钱要紧，正经工作室与企业直聘（拒绝画饼）",
        "desc": "搞钱要紧，正经工作室与企业直聘（拒绝画饼）",
        "warning": "必须标明真实薪资范围与公司全称，严禁无底薪画饼与黑中介",
        "hint": "格式：公司/工作室名称 + 岗位职责 + 薪资范围 + 投递方式",
        "introduction": "搞钱阵地 / 全职直聘\n\n独立工作室、设计厂牌与靠谱企业招人通道。谈钱不伤感情，发帖必须明盘薪资待遇。单休压榨、无底薪画饼与黑中介勿扰。",
        "subCategories": []
      },
      {
        "id": "zp_sx",
        "name": "实习",
        "status": "active",
        "subTitle": "攒经验顺便搞点补贴，坚决拒绝付费上班",
        "desc": "攒经验顺便搞点补贴，坚决拒绝付费上班",
        "warning": "实习补贴与工作周期必须写明，抵制白嫖廉价劳动力",
        "hint": "格式：团队名称 + 实习岗位 + 补贴标准 + 周期地点 + 投递方式",
        "introduction": "打怪升级 / 实习招募\n\n工作室助理、项目跟组与企业实习机会。支持明码标价的带薪实习，坚决抵制用爱发电和无意义打杂。",
        "subCategories": []
      },
      {
        "id": "zp_dqjz",
        "name": "短期兼职",
        "status": "active",
        "subTitle": "赚点快钱改善伙食，干完活痛快结账",
        "desc": "赚点快钱改善伙食，干完活痛快结账",
        "warning": "所有刷单、交押金、办卡跑分的骗子请绕道，发现即封号",
        "hint": "格式：工作内容 + 时间地点 + 报酬及结算方式 + 联系方式",
        "introduction": "短期搞钱 / 临时外快\n\n展会布展、摄影跟拍、市集看摊等短期活儿。严禁任何预收押金或违法擦边兼职。干活拿钱，痛快结算。",
        "subCategories": []
      }
    ]
  },
  {
    "id": "xianzhi",
    "numericId": 4,
    "name": "闲置 · 讨论 · 求购",
    "displayName": "闲置讨论求购",
    "subTitle": "闲置 · 讨论 · 求购",
    "color": "#F79A13",
    "list": [
      {
        "id": "xz_mfzs",
        "name": "免费赠送",
        "status": "active",
        "subTitle": "零元购（合法版）：扔了可惜，免费送有缘人",
        "desc": "零元购（合法版）：扔了可惜，免费送有缘人",
        "warning": "纯公益白送，严禁名为赠送实则收高额跑腿费或营销引流",
        "hint": "格式：物品名称 + 状态描述 + 自提地点",
        "introduction": "零元渡让 / 赛博菩萨专区\n\n带不走、用不上、占地儿的闲置物品，免费送给需要的人。纯公益用爱发电，拒绝任何变相收费套路。",
        "subCategories": [
          {
            "id": "idle",
            "name": "闲置",
            "hint": ""
          },
          {
            "id": "discuss",
            "name": "讨论",
            "hint": ""
          },
          {
            "id": "buy",
            "name": "求购",
            "hint": ""
          }
        ]
      },
      {
        "id": "xz_xfbs",
        "name": "鞋服包饰",
        "status": "active",
        "subTitle": "衣柜与梳妆台抢救计划，古着穿搭与闲置美妆香氛回血",
        "desc": "衣柜与梳妆台抢救计划，古着穿搭与闲置美妆香氛回血",
        "warning": "明盘标价，如实交代尺码瑕疵与美妆保质期，假货倒爷出门左转",
        "hint": "格式：品牌品名 + 尺码/余量保质期 + 原价与现价 + 成色说明",
        "introduction": "穿搭美妆 / 颜值回血专区\n\n冲动消费的衣服鞋包、小众Vintage孤品、色号踩雷的粉底或只喷过三次的香水。当面验视，明码标价，美妆个护请务必写明开封时间与保质期。",
        "subCategories": [
          {
            "id": "idle",
            "name": "闲置",
            "hint": "格式：名称+原价+售价+使用情况+其他描述"
          },
          {
            "id": "discuss",
            "name": "讨论",
            "hint": ""
          },
          {
            "id": "buy",
            "name": "求购",
            "hint": "格式：名称+目标价格+其他要求"
          }
        ]
      },
      {
        "id": "xz_mzhf",
        "name": "美妆护肤",
        "status": "disabled",
        "subTitle": "色号踩雷自救，闲置香氛与护肤品出清",
        "desc": "色号踩雷自救，闲置香氛与护肤品出清",
        "warning": "用在脸上的东西必须保真，务必写明开封时间和保质期",
        "hint": "格式：品牌品名 + 剩余容量 + 购入渠道 + 转让价",
        "introduction": "颜值回血 / 美妆余量流转\n\n跟风买错的粉底、只喷过三次的香水、囤太多的护肤品。真实交代余量与保质期，安全省心回血。",
        "subCategories": [
          {
            "id": "idle",
            "name": "闲置",
            "hint": "格式：名称+原价+售价+使用情况+其他描述"
          },
          {
            "id": "discuss",
            "name": "讨论",
            "hint": ""
          },
          {
            "id": "buy",
            "name": "求购",
            "hint": "格式：名称+目标价格+其他要求"
          }
        ]
      },
      {
        "id": "xz_sjzl",
        "name": "书籍资料",
        "status": "active",
        "subTitle": "买书如山倒，看书如抽丝，画册教材与读物转给下一位",
        "desc": "买书如山倒，看书如抽丝，画册教材与读物转给下一位",
        "warning": "严禁倒卖盗版翻印资料与涉密考题，支持正版",
        "hint": "格式：书名版本 + 品相笔记情况 + 转让价格",
        "introduction": "纸本漂流 / 精神食粮转让\n\n全新未拆的画册、只翻了两页的理论大部头、绝版读物与Zine。知识不掉价，但二手书可以打折，让好书继续流转。",
        "subCategories": [
          {
            "id": "idle",
            "name": "闲置",
            "hint": "格式：请尽量列出详细的闲置书籍目录，会获取更大的曝光流量，并标注价格"
          },
          {
            "id": "discuss",
            "name": "讨论",
            "hint": ""
          },
          {
            "id": "buy",
            "name": "求购",
            "hint": "格式：名称+目标价格+其他要求"
          }
        ]
      },
      {
        "id": "xz_dzsm",
        "name": "电子数码",
        "status": "active",
        "subTitle": "摄影穷三代，数码毁一生，闲置设备回血区",
        "desc": "摄影穷三代，数码毁一生，闲置设备回血区",
        "warning": "贵重设备强烈建议当面验机，严禁隐瞒拆修暗病与异地诈骗",
        "hint": "格式：设备型号 + 成色暗病 + 电池/快门状况 + 配件 + 价格",
        "introduction": "装备回血 / 数码硬件交易\n\n相机、镜头、数位屏、游戏机与音频外设。贵重物品当面摸机测试，一手交钱一手交货，拒绝暗病套路。",
        "subCategories": [
          {
            "id": "idle",
            "name": "闲置",
            "hint": "格式：名称+原价+售价+使用情况+其他描述"
          },
          {
            "id": "discuss",
            "name": "讨论",
            "hint": ""
          },
          {
            "id": "buy",
            "name": "求购",
            "hint": "格式：名称+目标价格+其他要求"
          }
        ]
      },
      {
        "id": "xz_shbh",
        "name": "生活百货",
        "status": "active",
        "subTitle": "万物皆可盘：桌椅小家电、画具杂物、运动器材与演出票券",
        "desc": "万物皆可盘：桌椅小家电、画具杂物、运动器材与演出票券",
        "warning": "电器须电路安全，食品须密封在保质期内，门票严禁黄牛加价！",
        "hint": "格式：物品/票券名称 + 成色/保质期/场次 + 转让价格 + 自提地点",
        "introduction": "万物皆可盘 / 破烂王与百货集散地\n\n搬不动的工学椅小家电、五金画具余料、落灰的滑板瑜伽垫、吃不完的密封零食，甚至临时去不了的Livehouse展览票，统统往这儿扔。你的累赘可能正是别人的急需宝贝，明码标价，拒绝黄牛与三无产品。",
        "subCategories": [
          {
            "id": "idle",
            "name": "闲置",
            "hint": "格式：名称+原价+售价+使用情况+其他描述"
          },
          {
            "id": "discuss",
            "name": "讨论",
            "hint": ""
          },
          {
            "id": "buy",
            "name": "求购",
            "hint": "格式：名称+目标价格+其他要求"
          }
        ]
      },
      {
        "id": "xz_dqjj",
        "name": "电器家具",
        "status": "disabled",
        "subTitle": "搬不动的大件家具与小家电，求有缘人抬走",
        "desc": "搬不动的大件家具与小家电，求有缘人抬走",
        "warning": "二手电器必须确保电路安全，漏电短路的危险品千万别卖",
        "hint": "格式：物品名称 + 尺寸规格 + 功能状况 + 自提地点",
        "introduction": "大件出清 / 家具家电自提\n\n人体工学椅、大桌子、小冰箱、电风扇。体积太大邮费比东西还贵，最适合同城自提。出手前请确保功能正常。",
        "subCategories": [
          {
            "id": "idle",
            "name": "闲置",
            "hint": "格式：名称+原价+售价+使用情况+其他描述"
          },
          {
            "id": "discuss",
            "name": "讨论",
            "hint": ""
          },
          {
            "id": "buy",
            "name": "求购",
            "hint": "格式：名称+目标价格+其他要求"
          }
        ]
      },
      {
        "id": "xz_spyl",
        "name": "食品饮料",
        "status": "disabled",
        "subTitle": "嘴馋囤多了吃不完，保质期内零食饮料低价匀",
        "desc": "嘴馋囤多了吃不完，保质期内零食饮料低价匀",
        "warning": "食品安全大于天！临期、过期、开封或三无自制食品严禁发布",
        "hint": "格式：食品名称 + 保质期 + 包装状态 + 价格",
        "introduction": "零食共享 / 小卖部平替\n\n整箱买多喝不完的饮料、家里寄太多的特产、未拆封的进口零食。必须在保质期内且密封完好，吃坏肚子可不是闹着玩的。",
        "subCategories": [
          {
            "id": "idle",
            "name": "闲置",
            "hint": "格式：名称+原价+售价+使用情况+其他描述"
          },
          {
            "id": "discuss",
            "name": "讨论",
            "hint": ""
          },
          {
            "id": "buy",
            "name": "求购",
            "hint": "格式：名称+目标价格+其他要求"
          }
        ]
      },
      {
        "id": "xz_ydjs",
        "name": "运动健身",
        "status": "disabled",
        "subTitle": "办卡一时爽，一直不去一直爽，器材卡券转让",
        "desc": "办卡一时爽，一直不去一直爽，器材卡券转让",
        "warning": "会员卡转让请提前问清转卡手续费，拒绝商业炒卡",
        "hint": "格式：器材/卡券名称 + 成色/有效期 + 原价与转让价",
        "introduction": "装备转让 / 告别虚假自律\n\n买来只滑过一次的滑板、用来垫灰的瑜伽垫、羽毛球拍与健身房卡。转给真正爱运动的人，及时止损。",
        "subCategories": [
          {
            "id": "idle",
            "name": "闲置",
            "hint": "格式：名称+原价+售价+使用情况+其他描述"
          },
          {
            "id": "discuss",
            "name": "讨论",
            "hint": ""
          },
          {
            "id": "buy",
            "name": "求购",
            "hint": "格式：名称+目标价格+其他要求"
          }
        ]
      },
      {
        "id": "xz_pkfw",
        "name": "票卡服务",
        "status": "disabled",
        "subTitle": "演出票务：临时被放鸽子自救，平价转票（黄牛滚粗）",
        "desc": "演出票务：临时被放鸽子自救，平价转票（黄牛滚粗）",
        "warning": "严禁加价倒卖热门门票！黄牛见一个封一个！严禁买卖发票！",
        "hint": "格式：演出/展览名称 + 场次时间 + 票面原价 + 转让价",
        "introduction": "票务回血 / 现场门票互助\n\n抢到了票却突然有事的痛谁懂？Livehouse、展览、音乐节、电影票平价或打折转。坚决抵制黄牛加价行为。",
        "subCategories": [
          {
            "id": "idle",
            "name": "闲置",
            "hint": "格式：名称+原价+售价+使用情况+其他描述"
          },
          {
            "id": "discuss",
            "name": "讨论",
            "hint": ""
          },
          {
            "id": "buy",
            "name": "求购",
            "hint": "格式：名称+目标价格+其他要求"
          }
        ]
      },
      {
        "id": "xz_zfhg",
        "name": "租房合租",
        "status": "active",
        "subTitle": "寻找作息合拍的中国好室友，个人真实房源直租转租",
        "desc": "寻找作息合拍的中国好室友，个人真实房源直租转租",
        "warning": "仅限个人真实房源，黑中介与职业二房东发现即刻封号",
        "hint": "格式：小区位置 + 户型租金 + 租期 + 室友要求 + 水电说明",
        "introduction": "安心落脚 / 找室友与转租\n\n工作室分租、个人转租、寻找不吵不闹的神仙室友。没有中介费套路，线下实地看房请务必注意人身安全。",
        "subCategories": [
          {
            "id": "idle",
            "name": "闲置",
            "hint": "格式：地址+配套设施+价格+其他描述"
          },
          {
            "id": "discuss",
            "name": "讨论",
            "hint": ""
          },
          {
            "id": "buy",
            "name": "求购",
            "hint": "格式：地址+配套设施+目标价格+其他要求"
          }
        ]
      }
    ]
  }
];

function getDuoTopicGroups() {
  // 优先尝试读取云端热同步缓存 (v2 完整分页合并版)
  try {
    if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
      const cached = wx.getStorageSync('topics_cloud_cache_v2');
      if (Array.isArray(cached) && cached.length > 0) {
        return rebuildGroupsFromRecords(cached);
      }
    }
  } catch (_) {}
  return JSON.parse(JSON.stringify(DUO_TOPIC_GROUPS));
}

/**
 * 将云数据库导出的扁平 records 与本地默认完整板块基底智能合并
 * 既保证云端修改实时生效，又绝不因分页截断或部分导入而丢失任何板块
 * 支持：
 * 1. 字段动态覆盖 (introduction, warning, hint, subCategories 等)
 * 2. 院校专属新增特色板块
 * 3. 院校单独下线/禁用板块 (status: 'disabled' 或 disabled: true)
 * 4. 院校精简冷启动白名单模式 (enabledTopics)
 * 5. 自定义独立模式 (inheritGlobal: false)
 */
function rebuildGroupsFromRecords(records, schoolOptions = {}) {
  if (!Array.isArray(records) || records.length === 0) {
    return JSON.parse(JSON.stringify(DUO_TOPIC_GROUPS));
  }

  // 1. 解析院校控制选项 (可从 schoolOptions 传入，或从 records 中的特殊控制记录提取)
  let enabledTopics = schoolOptions.enabledTopics || (schoolOptions.topicsConfig && schoolOptions.topicsConfig.enabledTopics);
  let inheritGlobal = schoolOptions.inheritGlobal;

  // 检查 records 中是否有院校维度的总控配置项
  const controlRecord = records.find(r => r && (r._type === 'school_topic_control' || r.isSchoolControl));
  if (controlRecord) {
    if (Array.isArray(controlRecord.enabledTopics) && controlRecord.enabledTopics.length > 0) {
      enabledTopics = controlRecord.enabledTopics;
    }
    if (typeof controlRecord.inheritGlobal === 'boolean') {
      inheritGlobal = controlRecord.inheritGlobal;
    }
  }

  const whiteSet = (Array.isArray(enabledTopics) && enabledTopics.length > 0) 
    ? new Set(enabledTopics.map(String)) 
    : null;

  // 2. 识别被单独禁用的板块集合
  const disabledNames = new Set();
  records.forEach(r => {
    if (r && (r.status === 'disabled' || r.disabled === true)) {
      if (r.id) disabledNames.add(String(r.id));
      if (r.name) disabledNames.add(String(r.name));
    }
  });

  const baseGroups = (inheritGlobal === false) 
    ? [] 
    : JSON.parse(JSON.stringify(DUO_TOPIC_GROUPS));

  // 建立云端有效记录按 id 和 name 的双索引
  const recordById = new Map();
  const recordByName = new Map();
  records.forEach(r => {
    if (!r || r._type === 'school_topic_control' || r.isSchoolControl) return;
    if (r.id) recordById.set(String(r.id), r);
    if (r.name) recordByName.set(String(r.name), r);
  });

  const matchedNames = new Set();

  // 3. 更新基底板块（自动拦截尚未带 status 标记的旧版 global 朵朵缓存，防止旧文案回滚覆盖新版）
  baseGroups.forEach(g => {
    (g.list || []).forEach(item => {
      const cloudItem = recordById.get(String(item.id)) || recordByName.get(String(item.name));
      if (cloudItem) {
        matchedNames.add(String(cloudItem.name));
        const isStaleGlobalCache = cloudItem.schoolId === 'global' && !cloudItem.status;
        if (!isStaleGlobalCache) {
          if (cloudItem.status) {
            item.status = cloudItem.status;
          }
          item.subTitle = cloudItem.subTitle || cloudItem.desc || item.subTitle || '';
          item.desc = cloudItem.desc || cloudItem.subTitle || item.desc || '';
          item.warning = cloudItem.warning !== undefined ? cloudItem.warning : (item.warning || '');
          item.hint = cloudItem.hint !== undefined ? cloudItem.hint : (item.hint || '');
          item.introduction = cloudItem.introduction || item.introduction || '';
          if (Array.isArray(cloudItem.subCategories) && cloudItem.subCategories.length > 0) {
            item.subCategories = cloudItem.subCategories;
          }
        }
      }
    });
  });

  // 4. 若云端有新增板块（不在默认基底中），自动追加到对应大组
  const groupMap = new Map(baseGroups.map(g => [g.id, g]));
  records.forEach(r => {
    if (!r || !r.name || r._type === 'school_topic_control' || r.isSchoolControl || matchedNames.has(String(r.name))) return;
    const gId = r.groupId || 'xianzhi';
    if (!groupMap.has(gId)) {
      const newGroup = {
        id: gId,
        name: r.groupName || gId,
        displayName: r.groupName || gId,
        subTitle: r.groupName || gId,
        color: r.groupColor || '#3A62D7',
        list: []
      };
      baseGroups.push(newGroup);
      groupMap.set(gId, newGroup);
    }
    groupMap.get(gId).list.push({
      id: r.id || r._id,
      name: r.name,
      subTitle: r.subTitle || r.desc || '',
      desc: r.desc || r.subTitle || '',
      warning: r.warning || '',
      hint: r.hint || '',
      introduction: r.introduction || '',
      subCategories: Array.isArray(r.subCategories) ? r.subCategories : []
    });
  });

  // 5. 过滤被禁用的板块以及未在白名单中的板块
  baseGroups.forEach(g => {
    if (!Array.isArray(g.list)) return;
    g.list = g.list.filter(item => {
      const name = String(item.name);
      const id = String(item.id);
      // 排除云端显式禁用或本地默认已合并禁用（且未被云端显式改为 active）的板块
      if (disabledNames.has(name) || disabledNames.has(id) || (!schoolOptions.includeDisabled && (item.status === 'disabled' || item.disabled))) {
        return false;
      }
      // 白名单过滤
      if (whiteSet && !whiteSet.has(name) && !whiteSet.has(id)) {
        return false;
      }
      return true;
    });
  });

  return attachGroupsEmojiStyle(baseGroups.filter(g => Array.isArray(g.list) && g.list.length > 0));
}

function resolveCurrentSchool(schoolId = '') {
  let targetSchoolId = schoolId;
  let targetSchool = null;
  if (typeof getApp === 'function') {
    try {
      const app = getApp();
      targetSchool = app && app.currentSchool;
      if (!targetSchoolId && targetSchool) {
        targetSchoolId = targetSchool.id || targetSchool.schoolId || targetSchool._id || targetSchool.name || '';
      }
    } catch (_) {}
  }
  if (!targetSchool && targetSchoolId && targetSchoolId !== 'global') {
    try {
      const { getSchool } = require('../config/schools');
      targetSchool = getSchool(targetSchoolId);
    } catch (_) {}
  }
  return {
    schoolId: targetSchoolId || 'global',
    school: targetSchool
  };
}

const TOPICS_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 天本地长期缓存

/**
 * 异步从云数据库拉取板块数据 (支持多院校隔离：获取全局通用板块 + 当前院校专属特色板块)
 */
async function fetchCloudTopics(schoolId = '', schoolOptions = {}) {
  const { schoolId: targetSchoolId, school: targetSchool } = resolveCurrentSchool(schoolId);
  const cacheKey = `topics_cloud_cache_v2_${targetSchoolId}`;
  const cacheTsKey = `topics_cloud_cache_v2_ts_${targetSchoolId}`;
  const mergedSchoolOptions = Object.assign(
    {},
    targetSchool && Array.isArray(targetSchool.enabledTopics) && targetSchool.enabledTopics.length > 0
      ? { enabledTopics: targetSchool.enabledTopics }
      : {},
    schoolOptions
  );

  // 非强刷且 7 天内已有本地有效板块缓存时直接命中，零数据库查询
  if (!mergedSchoolOptions.forceRefresh && typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
    try {
      const cachedTs = Number(wx.getStorageSync(cacheTsKey)) || 0;
      const cachedRecords = wx.getStorageSync(cacheKey);
      if (cachedTs > 0 && (Date.now() - cachedTs < TOPICS_CACHE_TTL_MS) && Array.isArray(cachedRecords) && cachedRecords.length > 0) {
        return rebuildGroupsFromRecords(cachedRecords, mergedSchoolOptions);
      }
    } catch (_) {}
  }

  if (typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud.database !== 'function') {
    return getGroupedSections(targetSchoolId, [], mergedSchoolOptions);
  }
  try {
    const db = wx.cloud.database();
    const _ = db.command;
    const MAX_LIMIT = 20;
    let allRecords = [];
    let page = 0;

    // 查询条件：匹配全局通用板块 (schoolId 为 global 或空) OR 匹配当前院校专属板块 (schoolId == targetSchoolId)
    const queryCondition = (targetSchoolId && targetSchoolId !== 'global')
      ? _.or([
          { schoolId: 'global' },
          { schoolId: targetSchoolId },
          { schoolId: _.exists(false) } // 兼容无 schoolId 字段的基线数据，默认归入全局
        ])
      : _.or([
          { schoolId: 'global' },
          { schoolId: _.exists(false) }
        ]);

    while (page < 6) {
      const res = await db.collection('topics')
        .where(queryCondition)
        .orderBy('order', 'asc')
        .skip(page * MAX_LIMIT)
        .limit(MAX_LIMIT)
        .get();
      const batch = (res && Array.isArray(res.data)) ? res.data : [];
      allRecords = allRecords.concat(batch);
      if (batch.length < MAX_LIMIT) {
        break;
      }
      page += 1;
    }

    if (allRecords.length > 0) {
      // 院校专属优先策略：若当前院校存在同名板块，专属记录覆盖全局记录
      const schoolRecords = [];
      const globalRecords = [];
      allRecords.forEach(r => {
        if (r.schoolId && r.schoolId === targetSchoolId) {
          schoolRecords.push(r);
        } else {
          globalRecords.push(r);
        }
      });
      const mergedMap = new Map();
      globalRecords.forEach(r => mergedMap.set(r.name, r));
      schoolRecords.forEach(r => mergedMap.set(r.name, r));
      const finalRecords = Array.from(mergedMap.values()).sort((a, b) => (Number(a.order) || 99) - (Number(b.order) || 99));

      try {
        wx.setStorageSync(cacheKey, finalRecords);
        wx.setStorageSync(cacheTsKey, Date.now());
      } catch (_) {}
      return rebuildGroupsFromRecords(finalRecords, mergedSchoolOptions);
    }
  } catch (err) {
    console.warn(`从云数据库 topics 拉取 [${targetSchoolId}] 板块配置降级使用预置数据:`, err);
  }
  return getGroupedSections(targetSchoolId, [], mergedSchoolOptions);
}

/**
 * 获取指定院校的完整大组与板块列表（支持多院校特色板块隔离与专属缓存）
 */
function getGroupedSections(schoolId = '', customSections = [], schoolOptions = {}) {
  const { schoolId: targetSchoolId, school: targetSchool } = resolveCurrentSchool(schoolId);
  const cacheKey = `topics_cloud_cache_v2_${targetSchoolId}`;

  const mergedSchoolOptions = Object.assign(
    {},
    targetSchool && Array.isArray(targetSchool.enabledTopics) && targetSchool.enabledTopics.length > 0
      ? { enabledTopics: targetSchool.enabledTopics }
      : {},
    schoolOptions
  );

  // 1. 若本校云端缓存已就绪，优先由云端动态数据驱动
  if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
    try {
      const cached = wx.getStorageSync(cacheKey) || wx.getStorageSync('topics_cloud_cache_v2_global') || wx.getStorageSync('topics_cloud_cache_v2');
      if (Array.isArray(cached) && cached.length > 0) {
        return rebuildGroupsFromRecords(cached, mergedSchoolOptions);
      }
    } catch (_) {}
  }

  // 2. 否则使用基础规范模板垫底
  let groups = getDuoTopicGroups();

  if (Array.isArray(customSections) && customSections.length > 0) {
    const campusList = customSections.map((c, idx) => ({
      id: c.id || `campus_${idx}`,
      name: c.name || c.title11 || `特色${idx + 1}`,
      desc: c.desc || c.title22 || '本校特色板块'
    }));

    groups.push({
      id: 'campus',
      name: '本校 · 特色',
      displayName: '本校特色',
      subTitle: '本校 · 特色',
      color: '#2E7D32',
      list: campusList
    });
  }

  // 3. 默认过滤 status === 'disabled' 的已合并板块（除非显式传入 includeDisabled: true）
  if (!mergedSchoolOptions.includeDisabled) {
    groups.forEach(g => {
      if (Array.isArray(g.list)) {
        g.list = g.list.filter(item => item.status !== 'disabled' && !item.disabled);
      }
    });
  }

  // 4. 应用白名单过滤（若配置了 enabledTopics，取交集）
  if (Array.isArray(mergedSchoolOptions.enabledTopics) && mergedSchoolOptions.enabledTopics.length > 0) {
    const whiteSet = new Set(mergedSchoolOptions.enabledTopics.map(String));
    groups.forEach(g => {
      if (Array.isArray(g.list)) {
        g.list = g.list.filter(item => whiteSet.has(String(item.name)) || whiteSet.has(String(item.id)));
      }
    });
  }

  groups = groups.filter(g => Array.isArray(g.list) && g.list.length > 0);

  return attachGroupsEmojiStyle(groups);
}

/**
 * 展平成扁平列表（100% 兼容旧版 choosetitle）
 */
function getFlatSections(schoolId, customSections = [], schoolOptions = {}) {
  const groups = getGroupedSections(schoolId, customSections, schoolOptions);
  const flat = [];
  groups.forEach(g => {
    const groupName = g.displayName || g.name.replace(/\n/g, '');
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
        _icon: item.emoji || '📌',
        emoji: item.emoji || '📌',
        bg: item.bg || '#F5F6F8',
        _label: item.name
      });
    });
  });
  return flat;
}

/**
 * 依据名称查找板块及所属大组与全部兄弟子板块
 */
function findSectionByName(name, schoolId, customSections = []) {
  if (!name) return null;
  const cleanName = String(name).replace(/^[^\u4e00-\u9fa5a-zA-Z0-9]+/, '').trim();
  const groups = getGroupedSections(schoolId, customSections);

  for (const g of groups) {
    const groupName = g.displayName || g.name.replace(/\n/g, '');
    // 检查是否匹配子板块
    for (const item of g.list) {
      if (item.name === cleanName || item.name === name) {
        const style = SUBTOPIC_STYLE_MAP[item.name] || { emoji: '📌', bg: '#F5F6F8' };
        return {
          id: item.id,
          name: item.name,
          emoji: item.emoji || style.emoji,
          bg: item.bg || style.bg,
          desc: item.desc,
          subTitle: item.subTitle || item.desc || '',
          warning: item.warning || '',
          hint: item.hint || '',
          introduction: item.introduction || '',
          subCategories: item.subCategories || [],
          groupId: g.id,
          groupName: groupName,
          groupColor: g.color,
          subList: g.list.map(x => x.name)
        };
      }
    }
    // 检查是否匹配主大组名
    if (groupName === cleanName || groupName === name || g.name === name) {
      const firstItem = g.list[0] || { id: g.id, name: groupName, desc: '' };
      const style = SUBTOPIC_STYLE_MAP[firstItem.name] || { emoji: '📌', bg: '#F5F6F8' };
      return {
        id: firstItem.id,
        name: firstItem.name,
        emoji: firstItem.emoji || style.emoji,
        bg: firstItem.bg || style.bg,
        desc: firstItem.desc,
        subTitle: firstItem.subTitle || firstItem.desc || '',
        warning: firstItem.warning || '',
        hint: firstItem.hint || '',
        introduction: firstItem.introduction || '',
        subCategories: firstItem.subCategories || [],
        groupId: g.id,
        groupName: groupName,
        groupColor: g.color,
        subList: g.list.map(x => x.name)
      };
    }
  }

  // 兜底：若为历史已合并的旧板块名称，从完整基底字典中返回元数据以保障旧帖详情正常渲染
  for (const g of DUO_TOPIC_GROUPS) {
    const groupName = g.displayName || g.name.replace(/\n/g, '');
    for (const item of g.list) {
      if (item.name === cleanName || item.name === name) {
        const style = SUBTOPIC_STYLE_MAP[item.name] || { emoji: '📌', bg: '#F5F6F8' };
        return {
          id: item.id,
          name: item.name,
          emoji: item.emoji || style.emoji,
          bg: item.bg || style.bg,
          desc: item.desc,
          subTitle: item.subTitle || item.desc || '',
          warning: item.warning || '',
          hint: item.hint || '',
          introduction: item.introduction || '',
          subCategories: item.subCategories || [],
          groupId: g.id,
          groupName: groupName,
          groupColor: g.color,
          subList: g.list.filter(x => x.status !== 'disabled').map(x => x.name)
        };
      }
    }
  }
  return null;
}

module.exports = {
  DUO_TOPIC_GROUPS,
  getDuoTopicGroups,
  getGroupedSections,
  getAllSections: getGroupedSections,
  getFlatSections,
  findSectionByName,
  fetchCloudTopics
};
