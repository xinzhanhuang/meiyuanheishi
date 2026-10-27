const test = require('node:test')
const assert = require('node:assert/strict')

global.getApp = () => ({
  userInfo: {
    _id: 'u_tester_01',
    userId: 'u_tester_01',
    msgnb: [0, 0],
    userinfo: { login: true, username: '测试员', userphoto: '/images/avatar.png' }
  },
  getCurrentSchoolId: () => 'tjarts',
  getSchools: () => ({ tjarts: { name: '天津美术学院' }, hqu: { name: '华侨大学' } })
})

global.wx = global.wx || {
  showToast: () => {},
  showModal: () => {},
  getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
  getWindowInfo: () => ({ windowHeight: 800 }),
  onKeyboardHeightChange: () => {},
  getLaunchOptionsSync: () => ({ scene: 1001 })
}

const postService = require('../miniprogram/services/post-service')
const utils = require('../miniprogram/utils/util')
const plate2Lifecycle = require('../miniprogram/utils/plate2-lifecycle')

test('Post V2: buildPublishRecord binds schoolId and schoolName for cross-school publishing', () => {
  const form = {
    wbnr: '今天在华侨大学图书馆自习，校园环境太棒了！',
    ordertitle: '',
    jg: '',
    starPOINT: '',
    endPOINT: '',
    lianxi: '',
    weixin: ''
  }
  const pageData = {
    choosetitle111: '校园日常',
    selectedTags: ['学习打卡', '华大图书馆'],
    openlocationtitle: ''
  }
  const userInfo = {
    userId: 'user_author_001',
    userinfo: {
      username: '天美小画家',
      zhuanye: ['油画系'],
      gender: '女生⚢',
      userphoto: 'cloud://avatar_me.png'
    }
  }

  // 跨校发帖：作者来自天美，当前浏览学校为华侨大学 hqu
  const targetSchoolId = 'hqu'
  const targetSchoolName = '华侨大学'

  const record = postService.buildPublishRecord({
    form,
    pageData,
    userInfo,
    schoolId: targetSchoolId,
    schoolName: targetSchoolName
  })

  assert.ok(record, '发布记录必须成功生成')
  assert.equal(record.schoolId, 'hqu', '内容归属学校必须为目标学校 hqu')
  assert.equal(record.schoolName, '华侨大学', '内容学校名称必须为华侨大学')
  assert.equal(record.nr, '今天在华侨大学图书馆自习，校园环境太棒了！')
  assert.equal(record.choosetitle, '校园日常')
  assert.deepEqual(record.tags, ['学习打卡', '华大图书馆'])
  assert.equal(record.lzid, 'user_author_001', '发帖作者必须绑定稳定 userId')
  assert.equal(record.username, '天美小画家')
})

test('Post V2 Feed Card: checkLongText detects long posts and toggleExpand controls state', () => {
  // 模拟 post-item 组件的 checkLongText 与 toggleExpand 逻辑
  const createMockComponent = () => ({
    data: { isExpanded: false, isLongText: false },
    setData(patch) {
      Object.assign(this.data, patch)
    },
    checkLongText(item) {
      const nr = (item && item.ss_xx && item.ss_xx.nr) || ''
      const isLong = nr.length > 180 || (nr.split('\n').length > 6)
      this.setData({ isLongText: isLong })
    },
    toggleExpand() {
      this.setData({ isExpanded: !this.data.isExpanded })
    }
  })

  // 1. 短文本
  const comp1 = createMockComponent()
  comp1.checkLongText({ ss_xx: { nr: '今天天气真好，出去散散步！' } })
  assert.equal(comp1.data.isLongText, false, '短文本不应当触发长文本折叠')

  // 2. 超长文本 (> 180字)
  const comp2 = createMockComponent()
  const longText180 = '这是一段非常长非常长的校园帖子内容。'.repeat(15) // > 200 字
  comp2.checkLongText({ ss_xx: { nr: longText180 } })
  assert.equal(comp2.data.isLongText, true, '超过180字的帖子必须标记为长文本折叠')
  assert.equal(comp2.data.isExpanded, false, '默认初始状态为折叠状态')

  // 展开全文
  comp2.toggleExpand()
  assert.equal(comp2.data.isExpanded, true, '点击后应切换为展开全文')

  // 收起
  comp2.toggleExpand()
  assert.equal(comp2.data.isExpanded, false, '再次点击后应恢复收起状态')

  // 3. 多行文本 (> 6行)
  const comp3 = createMockComponent()
  const multiLineText = '第一行\n第二行\n第三行\n第四行\n第五行\n第六行\n第七行'
  comp3.checkLongText({ ss_xx: { nr: multiLineText } })
  assert.equal(comp3.data.isLongText, true, '超过6行的文本必须标记为长文本折叠')
})

test('Post V2 Detail: source routing parameter extraction and normalization', () => {
  // 1. 规范来源归一化：index -> home
  const targetHome = utils.getPostTarget({ id: 'p1', source: 'index', schoolId: 'hqu' })
  assert.equal(targetHome.source, 'home', '来源为 index 时必须归一化为 home')

  // 2. 收藏来源透传
  const targetFav = utils.getPostTarget({ id: 'p2', source: 'favorite', schoolId: 'jmu' })
  assert.equal(targetFav.source, 'favorite', '收藏来源必须精准识别')

  // 3. 消息通知来源透传
  const targetMsg = utils.getPostTarget({ id: 'p3', source: 'message', schoolId: 'xmut' })
  assert.equal(targetMsg.source, 'message', '消息来源必须精准识别')

  // 4. 外部分享来源（带 fenxiang=true）
  const targetShare = utils.getPostTarget({ id: 'p4', fenxiang: 'true', schoolId: 'tjarts' })
  assert.equal(targetShare.source, 'share', '带 fenxiang 参数时自动归一化为 share 来源')

  // 5. 目标 URL 构造包含规范的 source 参数
  const targetUrl = utils.getPostTargetUrl({ postId: 'p5', source: 'search', schoolId: 'hqu' })
  assert.ok(targetUrl.includes('source=search'), '构造的详情页 URL 必须包含 source=search')
  assert.ok(targetUrl.includes('schoolId=hqu'), '构造的详情页 URL 必须包含 schoolId=hqu')
})

test('Post V2 Detail: navigateBackBySource redirects correctly by source without mutating homeSchoolId', () => {
  let navBackCount = 0
  let switchTabUrl = ''

  // 模拟微信环境
  global.wx = {
    navigateBack({ delta }) {
      navBackCount += delta || 1
    },
    switchTab({ url }) {
      switchTabUrl = url
    }
  }

  // 1. 页面栈多于 1 层时：统一调用原生 navigateBack
  global.getCurrentPages = () => [{ route: 'pages/index/index' }, { route: 'pages/plate2/plate2' }]
  const pageMulti = {
    source: 'favorite',
    data: { source: 'favorite' },
    navigateBackBySource: plate2Lifecycle.navigateBackBySource
  }
  pageMulti.navigateBackBySource()
  assert.equal(navBackCount, 1, '多页栈时必须直接 navigateBack')

  // 2. 页面栈只有 1 层（冷启动）且 source === message：重定向到消息 Tab
  global.getCurrentPages = () => [{ route: 'pages/plate2/plate2' }]
  navBackCount = 0
  switchTabUrl = ''
  const pageMsg = {
    source: 'message',
    data: { source: 'message' },
    navigateBackBySource: plate2Lifecycle.navigateBackBySource
  }
  pageMsg.navigateBackBySource()
  assert.equal(switchTabUrl, '/pages/message/index/index', '消息来源单页必须重定向到消息中心')

  // 3. 页面栈只有 1 层且 source === profile 或 favorite：重定向到我的 Tab
  switchTabUrl = ''
  const pageProfile = {
    source: 'profile',
    data: { source: 'profile' },
    navigateBackBySource: plate2Lifecycle.navigateBackBySource
  }
  pageProfile.navigateBackBySource()
  assert.equal(switchTabUrl, '/pages/my/wd/wd', '个人中心/收藏来源单页必须重定向到我的')

  // 4. 默认 home 或 share：重定向到首页
  switchTabUrl = ''
  const pageShare = {
    source: 'share',
    data: { source: 'share' },
    navigateBackBySource: plate2Lifecycle.navigateBackBySource
  }
  pageShare.navigateBackBySource()
  assert.equal(switchTabUrl, '/pages/index/index', '分享来源单页必须平稳返回首页')
})
