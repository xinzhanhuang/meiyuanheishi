const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const ROOT_DIR = path.resolve(__dirname, '..')

// 预设全局 wx 环境防止其他 service 在 node 环境报错
global.wx = global.wx || {}
global.wx.cloud = {
  callFunction: async () => ({ result: { success: true } }),
  database: () => ({
    command: {
      in: () => {},
      nin: () => {},
      eq: () => {}
    },
    collection: () => ({
      where: () => ({
        skip: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }),
        get: async () => ({ data: [] })
      })
    })
  })
}

// 1. 验证 app.json 页面注册
test('Search V2: app.json contains both plate4 and search-result routes', () => {
  const appConfigPath = path.resolve(__dirname, '../miniprogram/app.json')
  const content = JSON.parse(fs.readFileSync(appConfigPath, 'utf8'))

  assert.ok(content.pages.includes('pages/plate4/plate4'), 'plate4 must be registered in app.json')
  assert.ok(content.pages.includes('pages/search-result/search-result'), 'search-result must be registered in app.json')
})

// 2. 验证板块探索矩阵与 sectionService 联动
test('Search V2: sectionService provides all section groups for search index matrix', () => {
  const sectionService = require('../miniprogram/services/section-service')
  const sections = sectionService.getGroupedSections('school_meiyuan')

  assert.ok(Array.isArray(sections), 'sections must be an array')
  assert.ok(sections.length >= 4, 'must have at least 4 core groups (投稿/求助/招聘/闲置等)')

  // 验证每个大组具备颜色、名称与非空子板块
  sections.forEach(group => {
    assert.ok(group.id, 'group must have an id')
    assert.ok(group.name, 'group must have a name')
    assert.ok(group.color, 'group must have a theme color')
    assert.ok(Array.isArray(group.list) && group.list.length > 0, 'group must have subtopics')
  })
})

// 3. 验证 plate4 引导页的核心状态与跳转逻辑模拟
test('Search V2: plate4 lifecycle and navigation behavior', async () => {
  let navigatedUrl = null
  let showModalCalled = false

  const sharedApp = {
    userInfo: {
      search: ['兼职', '二手']
    },
    getCurrentSchoolId: () => 'school_meiyuan'
  }
  global.getApp = () => sharedApp

  global.wx.navigateTo = ({ url }) => {
    navigatedUrl = url
  }
  global.wx.showModal = ({ success }) => {
    showModalCalled = true
    success({ confirm: true })
  }
  global.wx.showToast = () => {}

  let pageConfig = null
  global.Page = (cfg) => {
    pageConfig = cfg
  }

  // 加载 plate4.js
  delete require.cache[require.resolve('../miniprogram/pages/plate4/plate4.js')]
  require('../miniprogram/pages/plate4/plate4.js')

  assert.ok(pageConfig, 'Page config must be defined')

  // 构造页面实例 mock
  const instance = {
    data: JSON.parse(JSON.stringify(pageConfig.data)),
    setData(patch, cb) {
      Object.assign(this.data, patch)
      if (typeof cb === 'function') cb()
    }
  }
  Object.assign(instance, pageConfig)

  // 触发 onLoad
  instance.onLoad({ hotsearckeys: JSON.stringify(['考研资料', '租房']) })

  assert.equal(instance.data.sectionGroups.length > 0, true, 'sectionGroups should be populated')
  assert.equal(instance.data.sectionGroups[0].name, '投稿 · 求助', '第一组必须将投稿与求助合并为“投稿 · 求助”')
  const xzGroup = instance.data.sectionGroups.find(g => g.id === 'xianzhi')
  assert.ok(xzGroup, '必须包含闲置讨论求购大组')
  assert.equal(xzGroup.name, '闲置 · 讨论 · 求购', '闲置大组标题必须为单行横向“闲置 · 讨论 · 求购”，严禁换行')
  assert.deepEqual(instance.data.hotKeywords, ['考研资料', '租房'], 'hotKeywords should parse correctly')
  assert.deepEqual(instance.data.historyList, ['二手', '兼职'], 'historyList should be reversed order of recent searches')

  // 测试点击子板块跳转
  instance.onTapSubtopic({ currentTarget: { dataset: { name: '身边趣事' } } })
  assert.ok(navigatedUrl && navigatedUrl.includes('/pages/plate1/plate1?choosetitle='), 'should navigate to plate1 on subtopic tap')
  assert.ok(navigatedUrl.includes(encodeURIComponent('身边趣事')), 'should encode topic name')

  // 测试确认搜索跳转及静默上报
  navigatedUrl = null
  let recordedKw = null
  const postListService = require('../miniprogram/services/content-list-service')
  const originalRecord = postListService.recordSearch
  postListService.recordSearch = (kw) => { recordedKw = kw; return Promise.resolve({ success: true }) }

  instance.setData({ search: '二手自行车' })
  instance.onConfirmSearch()
  assert.ok(navigatedUrl && navigatedUrl.includes('/pages/search-result/search-result?keyword='), 'should navigate to search-result on confirm')
  assert.ok(navigatedUrl.includes(encodeURIComponent('二手自行车')), 'should encode search keyword')
  assert.equal(recordedKw, '二手自行车', '搜索词必须调用 recordSearch 上报入库')
  postListService.recordSearch = originalRecord

  // 测试从 postListService 获取真实热门搜索聚合数据
  const originalGetHotKeywords = postListService.getHotKeywords
  postListService.getHotKeywords = async () => ['电动车', '考研', '猫咪']
  instance.initHotKeywords({})
  await new Promise(r => setTimeout(r, 10))
  assert.deepEqual(instance.data.hotKeywords, ['电动车', '考研', '猫咪'], 'hotKeywords 必须优先拉取云端真实搜索聚合')

  postListService.getHotKeywords = originalGetHotKeywords

  // 测试单项历史删除 (朵朵 1:1)
  sharedApp.userInfo.search = ['兼职', '二手', '考研']
  instance.refreshHistoryList()
  assert.deepEqual(instance.data.historyList, ['考研', '二手', '兼职'])
  instance.deleteSingleHistory({ currentTarget: { dataset: { keyword: '二手' } } })
  assert.ok(!sharedApp.userInfo.search.includes('二手'), '单项删除应成功从 search 数组中剔除对应关键词')
  assert.deepEqual(instance.data.historyList, ['考研', '兼职'])

  // 测试清空历史
  instance.onClearHistory()
  assert.ok(showModalCalled, 'showModal should be triggered on clear history')
  assert.equal(instance.data.historyList.length, 0, 'historyList should be cleared')
})

// 3.1 验证 plate4.wxml、wxss 与 json 符合朵朵 1:1 视觉架构与沉浸式导航栏
test('Search V2: plate4 wxml, wxss and json 1:1 match Duoduo visual structure', () => {
  const jsonPath = path.resolve(__dirname, '../miniprogram/pages/plate4/plate4.json')
  const wxmlPath = path.resolve(__dirname, '../miniprogram/pages/plate4/plate4.wxml')
  const wxssPath = path.resolve(__dirname, '../miniprogram/pages/plate4/plate4.wxss')
  const json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
  const wxml = fs.readFileSync(wxmlPath, 'utf8')
  const wxss = fs.readFileSync(wxssPath, 'utf8')

  // JSON
  assert.equal(json.navigationStyle, 'custom', '必须使用自定义导航栏实现沉浸式吸顶搜索')

  // WXML
  assert.ok(wxml.includes('duo-custom-nav'), '必须包含朵朵同款沉浸式吸顶导航栏')
  assert.ok(wxml.includes('duo-nav-back'), '导航栏必须包含返回箭头')
  assert.ok(wxml.includes('duo-search-box'), '导航栏必须包含内嵌式白底搜索框')
  assert.ok(!wxml.includes('hot-badge'), '热门搜索不得包含多余的 HOT 标')
  assert.ok(wxml.includes('tag-item rounded {{index < 3 ? \'warning\' : \'\'}}'), '前三名热搜词必须带 warning 橙红高亮')
  assert.ok(wxml.includes('group-title-arrow'), '大组标题必须包含折角小三角')
  assert.ok(wxml.includes('topic-logo-wrapper'), '子板块必须包含 60rpx 圆形图标底座')
  assert.ok(wxml.includes('class="topic-wrap"'), '必须包含三列子板块网格')
  assert.ok(wxml.includes('/images/icon_topic_data.png'), '必须复用朵朵数据小图标')
  assert.ok(wxml.includes('class="topic-data"'), '必须包含指标行数字展示')

  // WXSS
  assert.ok(wxss.includes('background-color: #ffffff') || wxss.includes('background-color: #384f8f'), '自定义导航栏必须为吸顶统一背景')
  assert.ok(wxss.includes('grid-template-columns: 1fr 1fr 1fr'), '板块网格必须是三列 1fr 1fr 1fr')
  assert.ok(wxss.includes('rgba(253, 79, 55, 0.12)'), 'warning 高亮必须是朵朵同款浅橙红底色')
  assert.ok(wxss.includes('group-title-arrow'), '必须定义折角小三角样式')
  assert.ok(wxss.includes('white-space: nowrap'), '大组标题必须保持单行横向排版，禁止换行')
  assert.ok(wxss.includes('history-tag-wrap.collapsed'), '搜索历史折叠状态必须严格限制两行高度')
  assert.ok(wxss.includes('DINAlternate-Bold'), '数据数字必须使用 DINAlternate 粗体')
  assert.ok(wxss.includes('topic-logo-wrapper'), '必须定义圆形图标底座样式')
})

// 4. 验证 search-result 页面检索与历史记录沉淀
test('Search V2: search-result executes post query and records history', async () => {
  let queryPostsParam = null
  let userActionRecorded = null

  // Mock postListService
  const postListService = require('../miniprogram/services/content-list-service')
  const originalQuery = postListService.queryPosts
  postListService.queryPosts = async (params) => {
    queryPostsParam = params
    return {
      data: [
        { _id: 'post_1', content: '出一辆九成新二手自行车', schoolId: 'school_meiyuan' }
      ]
    }
  }

  // Mock userService
  const userService = require('../miniprogram/services/user-service')
  const originalRunUserAction = userService.runUserAction
  userService.runUserAction = async (action, data) => {
    userActionRecorded = { action, data }
    return { success: true }
  }

  global.getApp = () => ({
    userInfo: {
      search: ['兼职']
    }
  })

  global.wx.stopPullDownRefresh = () => {}
  global.wx.showToast = () => {}

  let resultPageConfig = null
  global.Page = (cfg) => {
    resultPageConfig = cfg
  }

  delete require.cache[require.resolve('../miniprogram/pages/search-result/search-result.js')]
  require('../miniprogram/pages/search-result/search-result.js')

  const resultInstance = {
    data: JSON.parse(JSON.stringify(resultPageConfig.data)),
    setData(patch, cb) {
      Object.assign(this.data, patch)
      if (typeof cb === 'function') cb()
    }
  }
  Object.assign(resultInstance, resultPageConfig)

  // 模拟携带 keyword 进入 search-result
  resultInstance.onLoad({ keyword: encodeURIComponent('自行车') })

  // 等待异步查询
  await resultInstance.doSearch(true)

  assert.ok(queryPostsParam, 'queryPosts should be called')
  assert.equal(queryPostsParam.scope, 'globalSearch')
  assert.equal(queryPostsParam.keyword, '自行车', '传递给后端的关键词必须为纯净词，不得拼接 .* 通配符')
  assert.equal(queryPostsParam.sort, 'time', '默认排序必须为 time')
  assert.equal(resultInstance.data.posts.length, 1)
  assert.equal(resultInstance.data.searchedKeyword, '自行车')

  // 验证切换为最热讨论时，排序参数映射为 likes
  resultInstance.onSelectSortOption({ currentTarget: { dataset: { sort: 'hot' } } })
  assert.equal(resultInstance.data.currentSort, 'hot')
  await resultInstance.doSearch(true)
  assert.equal(queryPostsParam.sort, 'likes', '最热讨论必须映射为合法排序 likes')

  // 验证品类 Tab 切换（全部 / 动态帖子 / 校园派单）
  resultInstance.onTapTab({ currentTarget: { dataset: { type: 'order' } } })
  assert.equal(resultInstance.data.currentType, 'order')
  await resultInstance.doSearch(true)
  assert.equal(queryPostsParam.contentType, 'order', '品类切换必须携带 contentType: order')

  // 验证点击空状态推荐词发起搜索
  resultInstance.onTapSuggestedKeyword({ currentTarget: { dataset: { keyword: '兼职' } } })
  await resultInstance.doSearch(true)
  assert.equal(queryPostsParam.keyword, '兼职', '点击推荐词必须立即发起对应关键词检索')

  // 验证搜索历史记录沉淀
  assert.ok(userActionRecorded, 'userAction should be recorded')
  assert.equal(userActionRecorded.action, 'recordSearch')

  // 验证 post-item 高亮与 plate4 单项删除逻辑
  let postItemCfg = null
  global.Component = (cfg) => { postItemCfg = cfg }
  delete require.cache[require.resolve('../miniprogram/components/post-item/post-item.js')]
  require('../miniprogram/components/post-item/post-item.js')

  const postItemInstance = {
    data: { item: { ss_xx: { nr: '有一辆九成新山地自行车转让' } }, highlightKeyword: '' },
    setData(p) { Object.assign(this.data, p) }
  }
  Object.assign(postItemInstance, postItemCfg.methods)
  postItemInstance.updateContentSegments('有一辆九成新山地自行车转让', '自行车')
  assert.ok(postItemInstance.data.contentSegments.length > 0, '高亮分词应成功切分')
  const hitSegment = postItemInstance.data.contentSegments.find(s => s.highlight)
  assert.ok(hitSegment && hitSegment.text === '自行车', '命中的关键词必须被标记 highlight: true')

  // 验证云函数 getPublicContent 中 globalSearch 的配置
  const cloudIndexContent = fs.readFileSync(path.join(ROOT_DIR, 'cloudfunctions/getPublicContent/index.js'), 'utf8')
  assert.ok(cloudIndexContent.includes("globalSearch: ['time', 'likes', 'comments']"), '云函数必须支持 globalSearch 最新与最热排序')
  assert.ok(cloudIndexContent.includes("content: regex"), '云函数搜索范围必须覆盖 2.0 正文字段 content')
  assert.ok(cloudIndexContent.includes("'ss_xx.choosetitle': regex"), '云函数搜索范围必须覆盖板块名')
  assert.ok(cloudIndexContent.includes("'ss_xx.tags': regex"), '云函数搜索范围必须覆盖标签')

  // 恢复原始方法
  postListService.queryPosts = originalQuery
  userService.runUserAction = originalRunUserAction
})

// 5. 验证 INVALID_SORT 容错自愈与卡片边距 1:1 对齐首页
test('Search V2: INVALID_SORT degradation, client-side fallback, and card margin match homepage', async () => {
  const wxssPath = path.resolve(__dirname, '../miniprogram/pages/search-result/search-result.wxss')
  const wxss = fs.readFileSync(wxssPath, 'utf8')

  // 验证边距对齐首页规范：无左右 padding 挤压卡片，卡片项无额外 margin-bottom 叠加大间距
  assert.ok(wxss.includes('.post-feed {'), '必须定义 post-feed')
  assert.ok(wxss.includes('padding: 10rpx 0 30rpx 0;') || wxss.includes('padding: 0;'), '左右 padding 必须为 0 严格参考首页边距')
  assert.ok(wxss.includes('margin-bottom: 0;'), 'post-feed-item 必须 margin-bottom: 0 与首页自然间距一致')

  // 模拟 postListService 模拟服务端抛出 INVALID_SORT 错误（旧云函数场景）
  const postListService = require('../miniprogram/services/content-list-service')
  const originalQuery = postListService.queryPosts
  let queryAttempts = []

  postListService.queryPosts = async (params) => {
    queryAttempts.push(params.sort)
    if (params.sort === 'likes') {
      // 模拟线上旧云函数抛出 INVALID_SORT
      const err = new Error('INVALID_SORT')
      err.errCode = 'INVALID_SORT'
      throw err
    }
    return {
      data: [
        { _id: 'post_older', ss_xx: { nr: '旧帖子', dianzannb: 1, orderdetail: { openlocationtitle: '' } } },
        { _id: 'post_hotter', ss_xx: { nr: '高赞帖子', dianzannb: 99, orderdetail: { openlocationtitle: '' } } },
        { _id: 'order_1', ss_xx: { nr: '代取快递', dianzannb: 5, orderdetail: { openlocationtitle: '梅苑菜鸟驿站' } } }
      ]
    }
  }

  let resultPageConfig = null
  global.Page = (cfg) => { resultPageConfig = cfg }
  delete require.cache[require.resolve('../miniprogram/pages/search-result/search-result.js')]
  require('../miniprogram/pages/search-result/search-result.js')

  const instance = {
    data: JSON.parse(JSON.stringify(resultPageConfig.data)),
    setData(patch, cb) {
      Object.assign(this.data, patch)
      if (typeof cb === 'function') cb()
    }
  }
  Object.assign(instance, resultPageConfig)

  // 模拟选择最热排序发起搜索
  instance.setData({ keyword: '测试', currentSort: 'hot', currentType: 'all' })
  await instance.doSearch(true)

  // 验证第一次尝试为 likes，失败后自动优雅降级为 time 再次请求，且前端排序生效
  assert.deepEqual(queryAttempts, ['likes', 'time'], '遇到 INVALID_SORT 时必须无缝降级为 time 重试')
  assert.equal(instance.data.posts.length, 3)
  assert.equal(instance.data.posts[0]._id, 'post_hotter', '前端降级重排后，高赞内容必须排在首位')

  // 验证切换为“校园派单”时的客户端兜底过滤
  instance.setData({ currentType: 'order' })
  queryAttempts = []
  await instance.doSearch(true)
  assert.equal(instance.data.posts.length, 1, '派单分类下必须且仅能展示派单数据')
  assert.equal(instance.data.posts[0]._id, 'order_1')

  // 验证切换为“动态帖子”时的客户端兜底过滤
  instance.setData({ currentType: 'post' })
  queryAttempts = []
  await instance.doSearch(true)
  assert.equal(instance.data.posts.length, 2, '动态帖子分类下不得混入派单数据')
  assert.ok(instance.data.posts.every(p => !p.ss_xx.orderdetail.openlocationtitle))

  postListService.queryPosts = originalQuery
})

// 6. 验证轻量直观版：沉浸式导航栏拉满、x 清空、3大核心品类Tab与外露排序胶囊
test('Search V2: Lightweight clean search result page with custom navbar, 3 core tabs and exposed sort pill', async () => {
  const jsonPath = path.resolve(__dirname, '../miniprogram/pages/search-result/search-result.json')
  const wxmlPath = path.resolve(__dirname, '../miniprogram/pages/search-result/search-result.wxml')
  const wxssPath = path.resolve(__dirname, '../miniprogram/pages/search-result/search-result.wxss')
  const postItemWxssPath = path.resolve(__dirname, '../miniprogram/components/post-item/post-item.wxss')
  const json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
  const wxml = fs.readFileSync(wxmlPath, 'utf8')
  const wxss = fs.readFileSync(wxssPath, 'utf8')
  const postItemWxss = fs.readFileSync(postItemWxssPath, 'utf8')

  // 1. 验证搜索框像朵朵一样放到顶部自定义导航栏
  assert.equal(json.navigationStyle, 'custom', 'search-result 必须配置 navigationStyle: custom 实现沉浸式导航')
  assert.ok(wxml.includes('duo-custom-nav'), '必须使用朵朵 1:1 duo-custom-nav 沉浸式自定义导航栏')
  assert.ok(wxml.includes('duo-search-box'), '搜索框必须置于顶部导航栏 duo-search-box 内')
  assert.ok(wxml.includes('duo-nav-back'), '导航栏必须包含左侧返回箭头')
  assert.ok(wxml.includes('duo-clear-btn'), '必须包含独立清空按钮')

  // 2. 验证关键词标红但无浅红色背景
  assert.ok(postItemWxss.includes('.kw-highlight'), 'post-item 必须定义 kw-highlight 样式')
  const kwHighlightBlock = (postItemWxss.match(/\.kw-highlight\s*\{([^}]+)\}/) || [])[1] || ''
  assert.ok(!kwHighlightBlock.includes('background'), '关键词高亮必须去除浅红底色，保持纯字色标红')
  assert.ok(kwHighlightBlock.includes('#fd4f37') || kwHighlightBlock.includes('--color-text-like'), '关键词字色必须标红')

  // 3. 验证轻量化 3 大核心品类 Tab 栏与外露排序胶囊
  assert.ok(wxml.includes('duo-tabs-bar'), '必须包含吸顶 Tab 栏')
  assert.ok(wxml.includes('simple-tabs'), '必须使用简洁均分的 simple-tabs')
  assert.ok(!wxml.includes('filter-dropdown-panel'), '必须移除沉重易误触的二级筛选弹窗')
  assert.ok(!wxml.includes('filter-backdrop'), '必须移除阻挡操作的黑色遮罩层')
  assert.ok(wxml.includes('duo-sort-pill'), '必须包含直接外露的最新/最热微型排序胶囊')

  // 4. 验证 search-result.js 逻辑与 Tab 分类
  let pageCfg = null
  global.Page = (cfg) => { pageCfg = cfg }
  delete require.cache[require.resolve('../miniprogram/pages/search-result/search-result.js')]
  require('../miniprogram/pages/search-result/search-result.js')

  const instance = {
    data: JSON.parse(JSON.stringify(pageCfg.data)),
    setData(patch, cb) {
      Object.assign(this.data, patch)
      if (typeof cb === 'function') cb()
    }
  }
  Object.assign(instance, pageCfg)

  // 验证 Tab 列表：收敛为全部、动态帖子、校园派单 3 大核心分类
  const tabIds = instance.data.typeTabs.map(t => t.id)
  assert.deepEqual(tabIds, ['all', 'post', 'order'], 'Tab 栏必须精简收敛为全部/动态帖子/校园派单')

  // 验证导航栏动态尺寸计算
  assert.ok(typeof instance.initNavBar === 'function', '必须具有 initNavBar 导航栏尺寸动态计算')
  instance.initNavBar()
  assert.ok(instance.data.navHeight > 0 && instance.data.searchWidth > 0, '导航高度与搜索框宽度必须正常计算')

  // 验证 x 清空功能
  instance.setData({ keyword: '旧关键词' })
  instance.onClearInput()
  assert.equal(instance.data.keyword, '', '点击 x 必须将 keyword 清空')
  assert.equal(instance.data.inputFocus, true, '点击 x 后必须自动重新聚焦输入框')

  // 验证外露排序切换
  let searchTriggered = false
  instance.doSearch = async () => { searchTriggered = true }
  instance.onSelectSortOption({ currentTarget: { dataset: { sort: 'hot' } } })
  assert.equal(instance.data.currentSort, 'hot', '点击外露最热药丸应立即生效')
  assert.equal(searchTriggered, true, '切换排序必须立即刷新搜索结果')

  // 验证品类 Tab 切换
  searchTriggered = false
  instance.onTapTab({ currentTarget: { dataset: { type: 'order' } } })
  assert.equal(instance.data.currentType, 'order')
  assert.equal(instance.data.currentTypeName, '校园派单')
  assert.equal(searchTriggered, true, '切换品类必须立即刷新搜索结果')
})
