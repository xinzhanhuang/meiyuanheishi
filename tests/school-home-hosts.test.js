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
    navigateBack: () => {}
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

    // 4. 竞选入口
    pageInstance.goToElection()
    assert.equal(toastCalls.some(t => t.title.includes('非竞选期')), true)
  } finally {
    Module._load = originalLoad
    global.Page = originalPage
    global.wx = originalWx
    global.getApp = originalGetApp
  }
})

test('P2-5 学校主页展示大主持人换届竞选卡片并支持学生点击投票', async () => {
  const toastCalls = []
  const mockWx = {
    showToast: opt => toastCalls.push(opt),
    showModal: ({ success }) => { if (typeof success === 'function') success({ confirm: true }) },
    switchTab: () => {},
    navigateTo: () => {},
    previewImage: () => {},
    navigateBack: () => {},
    setClipboardData: () => {}
  }

  const mockApp = {
    homeSchoolId: 'school-a',
    currentSchoolId: 'school-a',
    getCurrentSchoolId: () => 'school-a',
    schoolConfigReady: true
  }

  const mockSchoolHomeService = {
    load: async () => ({
      school: { id: 'school-a', name: '测试大学', status: 'active' },
      announcements: [],
      communityQrCode: '',
      hosts: [],
      election: {
        _id: 'elec-123',
        title: '2026秋大主持全校竞选',
        status: 'open',
        candidates: [
          { userId: 'c1', username: '候选人一号', voteCount: 10 },
          { userId: 'c2', username: '候选人二号', voteCount: 8 }
        ],
        hasVoted: false,
        votedCandidateUserId: null
      }
    })
  }

  let castVoteArgs = null
  const mockAdminService = {
    castHostElectionVote: async args => {
      castVoteArgs = args
      return { success: true }
    }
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
    if (request === '../../services/admin-service') return mockAdminService
    return originalLoad.call(this, request, parent, isMain)
  }

  try {
    delete require.cache[require.resolve('../miniprogram/pages/school-home/school-home.js')]
    require('../miniprogram/pages/school-home/school-home.js')

    assert.ok(pageConfig)
    const pageInstance = {
      data: { ...pageConfig.data },
      setData(update) { Object.assign(this.data, update) }
    }
    Object.assign(pageInstance, pageConfig)

    // 1. 加载主页，竞选数据正确填充
    await pageInstance.loadSchool()
    assert.ok(pageInstance.data.election)
    assert.equal(pageInstance.data.election.status, 'open')
    assert.equal(pageInstance.data.election.hasVoted, false)
    assert.equal(pageInstance.data.election.candidates[0].voteCount, 10)

    // 2. 竞选期快捷提示
    pageInstance.goToElection()
    assert.equal(toastCalls.some(t => t.title.includes('竞选正在进行中')), true)

    // 3. 点击投票候选人 c1
    await pageInstance.voteCandidate({ currentTarget: { dataset: { userId: 'c1' } } })
    assert.ok(castVoteArgs)
    assert.equal(castVoteArgs.electionId, 'elec-123')
    assert.equal(castVoteArgs.candidateUserId, 'c1')

    // 4. 投票后页面状态变更：已投票，c1 票数 + 1
    assert.equal(pageInstance.data.election.hasVoted, true)
    assert.equal(pageInstance.data.election.votedCandidateUserId, 'c1')
    assert.equal(pageInstance.data.election.candidates[0].voteCount, 11)

    // 5. 再次点击投票，被前端直接拦截
    toastCalls.length = 0
    await pageInstance.voteCandidate({ currentTarget: { dataset: { userId: 'c2' } } })
    assert.equal(toastCalls.some(t => t.title.includes('已参与过')), true)
  } finally {
    Module._load = originalLoad
    global.Page = originalPage
    global.wx = originalWx
    global.getApp = originalGetApp
  }
})
