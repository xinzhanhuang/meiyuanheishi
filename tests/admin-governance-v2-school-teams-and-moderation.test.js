const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

const tick = () => new Promise(resolve => setImmediate(resolve))

function createPage(file, app, service, wxOverrides = {}) {
  let definition
  const navigations = []
  const wx = {
    showToast() {},
    hideLoading() {},
    showLoading() {},
    switchTab() {},
    navigateBack() {},
    navigateTo({ url }) { navigations.push(url) },
    ...wxOverrides
  }
  const fullPath = path.join(__dirname, '..', 'miniprogram', 'package-admin', 'pages', file)
  const loadSandboxModule = (targetPath) => {
    const src = fs.readFileSync(targetPath, 'utf8')
    const mod = { exports: {} }
    vm.runInNewContext(src, {
      module: mod,
      exports: mod.exports,
      Page(value) { definition = value },
      getApp() { return app },
      wx,
      console,
      setTimeout() {},
      Promise,
      Date,
      Math,
      Object,
      Array,
      String,
      Number,
      Boolean,
      RegExp,
      isNaN,
      Map,
      Set,
      require(name) {
        if (name.endsWith('admin-service')) return service
        if (name.endsWith('post-service')) return { getPost: async () => ({}) }
        if (name.startsWith('./')) {
          const resolved = path.resolve(path.dirname(targetPath), name.endsWith('.js') ? name : `${name}.js`)
          return loadSandboxModule(resolved)
        }
        return {}
      }
    }, { filename: targetPath })
    return mod.exports
  }
  loadSandboxModule(fullPath)

  const instance = {
    ...definition,
    data: JSON.parse(JSON.stringify(definition.data || {})),
    setData(update, cb) {
      Object.assign(this.data, update)
      if (typeof cb === 'function') cb()
    }
  }
  return { instance, navigations }
}

const catalog = {
  sch_xmu: { id: 'sch_xmu', name: '厦门艺术学院', status: 'active' },
  sch_jmu: { id: 'sch_jmu', name: '集美大学', status: 'active' }
}

test('HQ 超管在 Tab 0 (内容治理) 支持子分段切换到全网 AI 垃圾样本库', async () => {
  let sampleCalls = 0
  const app = { getSchools: () => catalog }
  const service = {
    getAdminContext: async () => ({ role: 'hq_admin', v2: { isHqAdmin: true, schools: [] } }),
    listHostPosts: async () => ({ posts: [], hasMore: false }),
    listSpamSamples: async () => {
      sampleCalls++
      return [{ _id: 'sp_1', content: '违禁赌博代考', category: 'spam', status: 'active' }]
    }
  }

  const { instance } = createPage('admin-governance/admin-governance.js', app, service)
  instance._options = { tab: '0' }
  await instance.checkAccess(true)

  assert.equal(instance.data.contentSubTab, 'posts')
  assert.equal(sampleCalls, 1)
  assert.equal(instance.data.spamSamples.length, 1)

  // 切换到样本库子标签
  instance.switchContentSubTab({ currentTarget: { dataset: { tab: 'samples' } } })
  assert.equal(instance.data.contentSubTab, 'samples')
})

test('HQ 超管在 Tab 3 未下钻时展示全国各院校团队卡片，点击下钻后仅展示该校专属业务', async () => {
  let hqHomeCalls = 0
  let grantsCalls = 0
  let annCalls = 0
  const app = { getSchools: () => catalog }
  const service = {
    getAdminContext: async () => ({ role: 'hq_admin', v2: { isHqAdmin: true, schools: [] } }),
    getHqHome: async () => {
      hqHomeCalls++
      return {
        schools: [
          { schoolId: 'sch_xmu', name: '厦门艺术学院', bigHostOnDuty: true, smallHostCount: 3, pendingApplications: 1 },
          { schoolId: 'sch_jmu', name: '集美大学', bigHostOnDuty: false, smallHostCount: 0, pendingApplications: 0 }
        ],
        hasMore: false,
        total: 2
      }
    },
    listHostGrantsPage: async (schoolId) => {
      grantsCalls++
      return {
        grants: schoolId === 'sch_xmu' ? [{ userId: 'u_host1', schoolId: 'sch_xmu', role: 'big_host' }] : []
      }
    },
    listSchoolAnnouncementsAdmin: async () => {
      annCalls++
      return { announcements: [{ _id: 'ann_1', title: '厦艺校庆公告', status: 'active' }], total: 1 }
    },
    listSmallHostMonthlyResults: async () => ({ results: [], total: 0 }),
    listBigHostMonthlyResults: async () => ({ results: [], total: 0 }),
    listHostApplicationsAdmin: async () => ({ applications: [], total: 0 }),
    listSchoolsAdmin: async () => ({ schools: Object.values(catalog) }),
    listLogs: async () => [],
    getOperationsDashboard: async () => ({ overview: {}, schoolComparison: [] })
  }

  const { instance } = createPage('admin-governance/admin-governance.js', app, service)
  instance._options = { tab: '3' }
  await instance.checkAccess(true)

  // 1. 未下钻：展示各院校团队总览卡片
  assert.equal(instance.data.isHqDrilled, false)
  assert.equal(instance.data.teamSubTab, 'schools')
  assert.equal(hqHomeCalls, 1)
  assert.equal(instance.data.hqSchools.length, 2)
  assert.equal(instance.data.hqSchools[0].name, '厦门艺术学院')
  assert.equal(instance.data.hqSchools[0].pendingApplications, 1)

  // 2. 点击下钻进入厦门艺术学院 (openHqSchool 会自动异步拉取该校属地数据)
  instance.openHqSchool({ currentTarget: { dataset: { schoolid: 'sch_xmu', tab: 3 } } })
  assert.equal(instance.data.isHqDrilled, true)
  assert.equal(instance.data.currentSchoolId, 'sch_xmu')

  await tick(); await tick()
  assert.equal(instance.data.teamDrillTab, 'team')
  assert.ok(grantsCalls >= 1)
  assert.equal(instance.data.hostGrants.length, 1)
  assert.equal(instance.data.hostGrants[0].userId, 'u_host1')
  assert.ok(annCalls >= 1, '进入团队页即预取公告角标')

  // 2.1 切到「申请与认证」子段，加载申请与学籍认证
  await instance.switchTeamDrillTab({ currentTarget: { dataset: { tab: 'review' } } })
  assert.equal(instance.data.teamDrillTab, 'review')
  assert.equal(instance.data.hostApplications.length, 0)
  assert.equal(instance.data.campusAuthTodos.length, 0)

  // 2.2 切到「校园公告」子段，加载公告
  await instance.switchTeamDrillTab({ currentTarget: { dataset: { tab: 'announcements' } } })
  assert.equal(instance.data.teamDrillTab, 'announcements')
  assert.ok(annCalls >= 1)
  assert.equal(instance.data.adminAnnouncements.length, 1)

  // 3. 点击返回院校大盘，返回全国卡片视图
  instance.exitHqDrill()
  assert.equal(instance.data.isHqDrilled, false)
  assert.equal(instance.data.primaryScope, 'platform')
  assert.equal(instance.data.currentTab, 5)
})
