const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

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

  global.getApp = () => ({
    userInfo: {
      search: ['兼职', '二手']
    },
    getCurrentSchoolId: () => 'school_meiyuan'
  })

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
  assert.deepEqual(instance.data.hotKeywords, ['考研资料', '租房'], 'hotKeywords should parse correctly')
  assert.deepEqual(instance.data.historyList, ['二手', '兼职'], 'historyList should be reversed order of recent searches')

  // 测试点击子板块跳转
  instance.onTapSubtopic({ currentTarget: { dataset: { name: '身边趣事' } } })
  assert.ok(navigatedUrl && navigatedUrl.includes('/pages/plate1/plate1?choosetitle='), 'should navigate to plate1 on subtopic tap')
  assert.ok(navigatedUrl.includes(encodeURIComponent('身边趣事')), 'should encode topic name')

  // 测试确认搜索跳转及静默上报
  navigatedUrl = null
  let recordedKw = null
  const postListService = require('../miniprogram/services/post-list-service')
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
  assert.ok(wxss.includes('background-color: #384f8f'), '自定义导航栏必须为沉浸式深蓝背景 #384f8f')
  assert.ok(wxss.includes('grid-template-columns: 1fr 1fr 1fr'), '板块网格必须是三列 1fr 1fr 1fr')
  assert.ok(wxss.includes('rgba(253, 79, 55, 0.12)'), 'warning 高亮必须是朵朵同款浅橙红底色')
  assert.ok(wxss.includes('group-title-arrow'), '必须定义折角小三角样式')
  assert.ok(wxss.includes('DINAlternate-Bold'), '数据数字必须使用 DINAlternate 粗体')
  assert.ok(wxss.includes('topic-logo-wrapper'), '必须定义圆形图标底座样式')
})

// 4. 验证 search-result 页面检索与历史记录沉淀
test('Search V2: search-result executes post query and records history', async () => {
  let queryPostsParam = null
  let userActionRecorded = null

  // Mock postListService
  const postListService = require('../miniprogram/services/post-list-service')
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
  assert.equal(resultInstance.data.posts.length, 1)
  assert.equal(resultInstance.data.searchedKeyword, '自行车')

  // 验证搜索历史记录沉淀
  assert.ok(userActionRecorded, 'userAction should be recorded')
  assert.equal(userActionRecorded.action, 'recordSearch')
  assert.equal(userActionRecorded.data.keyword, '自行车')

  // 恢复原始方法
  postListService.queryPosts = originalQuery
  userService.runUserAction = originalRunUserAction
})
