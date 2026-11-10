const test = require('node:test')
const assert = require('node:assert/strict')
const sectionService = require('../miniprogram/services/section-service')
const postService = require('../miniprogram/services/post-service')

test('Section & Tag 2.0: 平台全局官方板块对齐朵朵体系（投稿、求助、招聘、闲置讨论求购）', () => {
  const groups = sectionService.getDuoTopicGroups()
  assert.ok(Array.isArray(groups) && groups.length >= 4, '至少包含4个大组')

  const groupIds = groups.map(g => g.id)
  assert.ok(groupIds.includes('tougao'), '包含投稿大组')
  assert.ok(groupIds.includes('qiuzhu'), '包含求助大组')
  assert.ok(groupIds.includes('zhaopin'), '包含招聘大组')
  assert.ok(groupIds.includes('xianzhi'), '包含闲置讨论求购大组')

  const tougao = groups.find(g => g.id === 'tougao')
  const tgNames = tougao.list.map(t => t.name)
  assert.ok(tgNames.includes('身边趣事'), '投稿包含身边趣事')
  assert.ok(tgNames.includes('吐槽爆料'), '投稿包含吐槽爆料')
  assert.ok(tgNames.includes('电子游戏'), '投稿包含电子游戏')

  const xianzhi = groups.find(g => g.id === 'xianzhi')
  const xzNames = xianzhi.list.map(t => t.name)
  assert.ok(xzNames.includes('免费赠送'), '闲置包含免费赠送')
  assert.ok(xzNames.includes('书籍资料'), '闲置包含书籍资料')
  assert.ok(xzNames.includes('电子数码'), '闲置包含电子数码')
  assert.ok(xzNames.includes('租房合租'), '闲置包含租房合租')
})

test('Section & Tag 2.0: 院校专属特色板块严格按学校隔离', () => {
  const schoolACustom = [
    { name: '梅园琴房', desc: '琴房预约交流' }
  ]
  const groupsA = sectionService.getGroupedSections('school_A', schoolACustom)
  const campusGroupA = groupsA.find(g => g.id === 'campus')
  assert.ok(campusGroupA, 'A 校包含本校特色大组')
  assert.equal(campusGroupA.list[0].name, '梅园琴房')

  // B 校未配置该特色板块
  const groupsB = sectionService.getGroupedSections('school_B', [])
  const campusGroupB = groupsB.find(g => g.id === 'campus')
  assert.equal(campusGroupB, undefined, 'B 校不包含梅园琴房，严格隔离')
})

test('Section & Tag 2.0: 兼容旧版 choosetitle 扁平模型输出', () => {
  const flatList = sectionService.getFlatSections('school_demo')
  assert.ok(Array.isArray(flatList) && flatList.length > 0)

  const first = flatList[0]
  assert.ok(first.title11, '包含 title11 属性')
  assert.ok(first.title22 !== undefined, '包含 title22 属性')
  assert.ok(first.title33 !== undefined, '包含 title33 属性')
  assert.ok(first._icon, '包含 _icon')
  assert.ok(first._label, '包含 _label')
  assert.ok(first.groupName, '包含 groupName')
})

test('Section & Tag 2.0: 依据子板块或大组名称快速反查与子列表联动', () => {
  const found = sectionService.findSectionByName('书籍资料', 'school_demo')
  assert.ok(found, '能够找到书籍资料')
  assert.equal(found.name, '书籍资料')
  assert.equal(found.groupName, '闲置讨论求购')
  assert.ok(Array.isArray(found.subList) && found.subList.includes('电子数码'), '获取到同组兄弟子板块列表')

  // 容错通过大组名称反查
  const groupFound = sectionService.findSectionByName('求助', 'school_demo')
  assert.ok(groupFound, '能够通过大组名反查')
  assert.equal(groupFound.groupName, '求助')
})

test('Section & Tag 2.0: 发帖数据组装同时写入 choosetitle 与 tags', () => {
  const form = {
    wbnr: '出两本考研数学复习全书，九成新',
    ordertitle: '',
    jg: ''
  }
  const pageData = {
    choosetitle111: '书籍资料',
    selectedTags: ['书籍资料'],
    openlocationtitle: ''
  }
  const userInfo = {
    userinfo: {
      username: '小明',
      zhuanye: '计算机',
      gender: 1,
      userphoto: 'avatar.png'
    }
  }

  const record = postService.buildPublishRecord({ form, pageData, userInfo })
  assert.equal(record.choosetitle, '书籍资料', '保留选中的子板块名兼容历史')
  assert.deepEqual(record.tags, ['书籍资料'], '成功写入结构化子标签数组')
  assert.equal(record.nr, '出两本考研数学复习全书，九成新')
})

test('Section & Tag 2.0: 选择板块返回发帖页的提示弹窗机制 (朵朵同款)', () => {
  let modalOptions = null
  let storageMock = {}

  global.getApp = global.getApp || (() => ({}))
  global.wx = global.wx || {}
  global.wx.showModal = (options) => {
    modalOptions = options
  }
  global.wx.getStorageSync = (key) => storageMock[key]
  global.wx.setStorageSync = (key, val) => {
    storageMock[key] = val
  }
  global.wx.navigateTo = () => {}
  global.wx.navigateBack = () => {}

  let postConfig = null
  global.Page = (cfg) => { postConfig = cfg }
  delete require.cache[require.resolve('../miniprogram/package-post/pages/post/post.js')]
  require('../miniprogram/package-post/pages/post/post.js')

  const instance = Object.assign({}, postConfig)

  // 1. 首次选择“寻物招领”（求助大组）
  const topic1 = {
    id: 101,
    name: '寻物招领',
    desc: '失物招领与寻物求助，请务必写清丢失地点',
    groupId: 2,
    groupName: '求助'
  }
  instance.checkTipModal(topic1)

  assert.ok(modalOptions, '首次选择板块必须触发弹窗')
  assert.equal(modalOptions.title, '寻物招领 · 版块介绍')
  assert.equal(modalOptions.showCancel, false)
  assert.equal(modalOptions.confirmText, '确定')
  assert.ok(modalOptions.content.includes('失物招领'))
  assert.equal(storageMock['hasReadTopicReleaseInfo']['101'], 1, '已记录在 storage')

  // 2. 再次选择“寻物招领”（已读过介绍），触发求助类发帖自查要求
  modalOptions = null
  instance.checkTipModal(topic1)
  assert.ok(modalOptions, '已读过介绍再次选择触发自查弹窗')
  assert.equal(modalOptions.title, '求助类发帖的自查要求')
  assert.equal(modalOptions.cancelText, '前往搜索')
  assert.equal(modalOptions.confirmText, '都做了,继续发帖')
  assert.ok(modalOptions.content.includes('为了维护良好的社区氛围,请在发帖前确认:'))
  assert.ok(modalOptions.content.includes('是否在公开网络上自行搜索过'))

  // 3. 已读过“二手交易”（闲置大组），再次选择触发闲置交易自查要求
  storageMock['hasReadTopicReleaseInfo']['201'] = 1
  const topic2 = {
    id: 201,
    name: '二手交易',
    desc: '二手物品转让',
    groupId: 4,
    groupName: '闲置讨论求购'
  }
  modalOptions = null
  instance.checkTipModal(topic2)
  assert.ok(modalOptions)
  assert.equal(modalOptions.title, '闲置类发帖的自查要求')
  assert.equal(modalOptions.cancelText, '放弃发帖')
  assert.equal(modalOptions.confirmText, '我同意并继续')
  assert.ok(modalOptions.content.includes('为了维护良好的市场秩序,请在发帖前知悉:'))
  assert.ok(modalOptions.content.includes('禁止标价高于商品原购入价以牟利'))
})

test('Section & Tag 2.0: 从 plate1 跳转 post/post 时正确解码 URL 编码板块名称并匹配 selectedSection', async () => {
  global.getApp = () => ({
    globalData: {
      currentSchoolId: 'school_demo',
      choosetitle: []
    },
    getCurrentSchoolId: () => 'school_demo',
    getSchools: () => ({ school_demo: { name: '天津美术学院' } }),
    userInfo: { userinfo: { username: '测试用户' } }
  })
  global.wx = global.wx || {}
  global.wx.getStorageSync = () => null
  global.wx.setStorageSync = () => {}
  global.wx.removeStorageSync = () => {}
  global.wx.getSystemInfoSync = () => ({ statusBarHeight: 44, windowWidth: 375 })
  global.wx.getMenuButtonBoundingClientRect = () => ({ top: 48, height: 32 })

  let postConfig = null
  global.Page = (cfg) => { postConfig = cfg }
  delete require.cache[require.resolve('../miniprogram/package-post/pages/post/post.js')]
  require('../miniprogram/package-post/pages/post/post.js')

  const instance = Object.assign({}, postConfig, {
    data: JSON.parse(JSON.stringify(postConfig.data)),
    setData(patch) {
      Object.assign(this.data, patch)
    }
  })

  const encodedTopic = encodeURIComponent('身边趣事') // %E8%BA%AB%E8%BE%B9%E8%B6%A3%E4%BA%8B
  await instance.onLoad({
    choosetitle111: encodedTopic,
    posttitle: encodeURIComponent('1'),
    tctitle: encodeURIComponent('在这里分享身边的趣事~')
  })

  assert.equal(instance.data.choosetitle111, '身边趣事', 'choosetitle111 应解码为中文板块名而非百分号乱码')
  assert.ok(instance.data.selectedSection, '应匹配到对应的 selectedSection')
  assert.equal(instance.data.selectedSection.name, '身边趣事')
  assert.ok(instance.data.selectedSection.desc, 'selectedSection 包含板块说明 desc')
})


