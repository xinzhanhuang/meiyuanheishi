const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

test('P1-1 学校主页展示本校主持人团队并支持申请小主持弹窗与复制联系方式', async () => {
  const clipboardCalls = []
  const toastCalls = []
  const mockWx = {
    setClipboardData: ({ data, success }) => {
      clipboardCalls.push(data)
      if (typeof success === 'function') success()
    },
    showToast: opt => toastCalls.push(opt),
    switchTab: () => {},
    navigateTo: () => {},
    previewImage: () => {},
    navigateBack: () => {},
    showLoading: () => {},
    hideLoading: () => {}
  }

  const mockApp = {
    homeSchoolId: 'school-a',
    currentSchoolId: 'school-a',
    getCurrentSchoolId: () => 'school-a',
    schoolConfigReady: true
  }

  // Mock school-home-service
  const mockSchoolHomeService = {
    load: async () => ({
      school: { id: 'school-a', name: '测试大学', status: 'active', description: '学校介绍' },
      announcements: ['开学通知'],
      communityQrCode: 'https://qr.jpg',
      hosts: [
        { userId: 'u1', role: 'big_host', roleName: '大主持人', username: '大主持同学' },
        { userId: 'u2', role: 'small_host', roleName: '小主持人', username: '小主持同学' }
      ]
    })
  }

  let pageConfig = null
  const originalPage = global.Page
  const originalWx = global.wx
  const originalGetApp = global.getApp

  global.Page = cfg => { pageConfig = cfg }
  global.wx = mockWx
  global.getApp = () => mockApp

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === '../../services/school-home-service') return mockSchoolHomeService
    if (request === '../../services/admin-service') return { getMyHostApplication: async () => ({ application: null }) }
    if (request === '../../services/school-contribution-service') return { beijingDay: () => '2026-11-11', getRanking: async () => ({ top: [], list: [] }) }
    return originalLoad.call(this, request, parent, isMain)
  }

  try {
    delete require.cache[require.resolve('../miniprogram/pages/school-home/school-home.js')]
    require('../miniprogram/pages/school-home/school-home.js')

    assert.ok(pageConfig)

    // 模拟 Page 实例
    const pageInstance = {
      data: { ...pageConfig.data },
      setData(update) { Object.assign(this.data, update) }
    }
    Object.assign(pageInstance, pageConfig)

    // 1. 加载学校主页
    await pageInstance.loadSchool()
    assert.equal(pageInstance.data.loading, false)
    assert.equal(pageInstance.data.school.name, '测试大学')
    assert.equal(pageInstance.data.hosts.length, 2)
    assert.equal(pageInstance.data.hosts[0].roleName, '大主持人')
    assert.equal(pageInstance.data.hosts[1].roleName, '小主持人')
    assert.equal(pageInstance.data.hasBigHost, true)
    mockSchoolHomeService.load = async () => ({
      school: { id: 'school-a', name: '测试大学', status: 'active' },
      announcements: [], communityQrCode: '',
      hosts: [{ userId: 'u2', role: 'small_host', roleName: '小主持人' }]
    })
    await pageInstance.loadSchool()
    assert.equal(pageInstance.data.hasBigHost, false)
    assert.doesNotMatch(require('node:fs').readFileSync(path.join(__dirname,
      '../miniprogram/pages/school-home/school-home.wxml'), 'utf8'), /大主持人岗位暂时空缺/)

    // 2. 申请小主持弹窗开启与关闭
    assert.equal(pageInstance.data.showApplyModal, false)
    pageInstance.showApplyModal()
    assert.equal(pageInstance.data.showApplyModal, true)
    pageInstance.closeApplyModal()
    assert.equal(pageInstance.data.showApplyModal, false)

    // 3. 复制报名联系方式
    pageInstance.copyApplyContact()
    assert.equal(clipboardCalls.length, 1)
    assert.equal(clipboardCalls[0], pageInstance.data.applyContact)

    assert.equal(pageInstance.goToElection, undefined)

    // 等待 showApplyModal 内部未 await 的异步链收敛，避免测试结束后回调访问已还原的全局 wx
    await new Promise(resolve => setImmediate(resolve))
  } finally {
    Module._load = originalLoad
    global.Page = originalPage
    global.wx = originalWx
    global.getApp = originalGetApp
  }
})

test('P0-5 学校主页即使收到旧竞选数据也不展示投票入口', async () => {
  let pageConfig = null
  let voteCalls = 0
  const oldPage = global.Page
  const oldWx = global.wx
  const oldGetApp = global.getApp
  const oldLoad = Module._load
  global.Page = config => { pageConfig = config }
  global.wx = { showToast() {}, navigateBack() {}, switchTab() {}, navigateTo() {} }
  global.getApp = () => ({ getCurrentSchoolId: () => 'school-a' })
  Module._load = function (request, parent, isMain) {
    if (request === '../../services/school-home-service') return { load: async () => ({
      school: { id: 'school-a', name: '测试大学', status: 'active' },
      announcements: ['正常公告'], communityQrCode: '', hosts: [{ userId: 'host', roleName: '大主持人' }],
      election: { _id: 'old-open', status: 'open', candidates: [{ userId: 'candidate' }] }
    }) }
    if (request === '../../services/admin-service') return { castHostElectionVote: async () => { voteCalls++ } }
    if (request === '../../services/school-contribution-service') return { beijingDay: () => '2026-11-11', getRanking: async () => ({ top: [], list: [] }) }
    return oldLoad.call(this, request, parent, isMain)
  }
  try {
    delete require.cache[require.resolve('../miniprogram/pages/school-home/school-home.js')]
    require('../miniprogram/pages/school-home/school-home.js')
    const page = { data: { ...pageConfig.data }, setData(update) { Object.assign(this.data, update) } }
    Object.assign(page, pageConfig)
    await page.loadSchool()
    assert.equal(page.data.school.name, '测试大学')
    assert.deepEqual(page.data.announcements, ['正常公告'])
    assert.equal(page.data.hosts.length, 1)
    assert.equal(page.data.election, undefined)
    assert.equal(page.voteCandidate, undefined)
    assert.equal(voteCalls, 0)
    const wxml = require('node:fs').readFileSync(path.join(__dirname, '../miniprogram/pages/school-home/school-home.wxml'), 'utf8')
    assert.equal(wxml.includes('bindtap="voteCandidate"'), false)
    assert.equal(wxml.includes('换届与竞选通道'), false)
  } finally {
    Module._load = oldLoad
    global.Page = oldPage
    global.wx = oldWx
    global.getApp = oldGetApp
  }
})

test('P0-5 学校主页数据读取保留公告与主持人，不调用已禁用的竞选查询', async () => {
  const oldLoad = Module._load
  let electionReads = 0
  Module._load = function (request, parent, isMain) {
    if (request === './admin-service') return {
      listPublicHosts: async () => [{ userId: 'host' }],
      listPublicAnnouncements: async () => ({ enabledV2: true, announcements: [{ content: '学校公告' }] }),
      getPublicElection: async () => { electionReads++; return { status: 'open' } }
    }
    return oldLoad.call(this, request, parent, isMain)
  }
  try {
    delete require.cache[require.resolve('../miniprogram/services/school-home-service.js')]
    const service = require('../miniprogram/services/school-home-service.js')
    const app = { schoolConfigReady: true, getCurrentSchoolId: () => 'school-a',
      getSchools: () => ({ 'school-a': { id: 'school-a', name: '测试大学', status: 'active', communityQrCode: 'qr.png' } }) }
    const result = await service.load(app)
    assert.deepEqual(result.announcements.map(item => item.content), ['学校公告'])
    assert.equal(result.communityQrCode, 'qr.png')
    assert.equal(result.hosts.length, 1)
    assert.equal(result.election, null)
    assert.equal(electionReads, 0)
  } finally {
    Module._load = oldLoad
  }
})
