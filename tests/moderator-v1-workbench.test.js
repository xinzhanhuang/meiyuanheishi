const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

const root = path.join(__dirname, '..', 'miniprogram', 'pages')
const tick = () => new Promise(resolve => setImmediate(resolve))

function page(file, app, service, wxOverrides = {}) {
  let definition
  const navigations = []
  const wx = { showToast() {}, navigateBack() {}, navigateTo({ url }) { navigations.push(url) }, ...wxOverrides }
  const fullPath = fs.existsSync(path.join(root, file))
    ? path.join(root, file)
    : path.join(__dirname, '..', 'miniprogram', 'package-admin', 'pages', file)
  const source = fs.readFileSync(fullPath, 'utf8')
  vm.runInNewContext(source, {
    Page(value) { definition = value }, getApp() { return app }, wx, console, setTimeout() {}, Promise,
    require(name) {
      if (name.endsWith('admin-service')) return service
      if (name.endsWith('wd-user')) return {}
      if (name.endsWith('cloud-call')) return { callCloudFunction() {} }
      return { getPostTargetUrl() {} }
    }
  }, { filename: file })
  const instance = { ...definition, data: { ...definition.data }, setData(update) { Object.assign(this.data, update) } }
  return { instance, navigations }
}

const catalog = { A: { id: 'A', name: '甲校', status: 'active' }, B: { id: 'B', name: '乙校', status: 'preparing' } }
test('我的页面仅为有效新版管理身份显示入口，撤权后隐藏', async () => {
  const app = { userInfo: { userId: 'u1' } }
  let context = null
  const { instance } = page('my/wd/wd.js', app, { getContextCached: () => context ? Promise.resolve(context) : Promise.reject(Error('denied')) })
  await instance.getgl(); assert.equal(instance.data.isgl, false)
  context = { role: 'school_admin', v2: { schools: [] } }
  await instance.getgl(); assert.equal(instance.data.isgl, false)
  context = { role: 'big_host', v2: { schools: [{ schoolId: 'A', role: 'big_host' }] } }
  await instance.getgl(); assert.equal(instance.data.isgl, true)
  context = null
  await instance.getgl(); assert.equal(instance.data.isgl, false)
})

test('多校工作台按选中学校展示主持人权限，切换不改变普通浏览学校', async () => {
  const app = { getSchools: () => catalog, getCurrentSchoolId: () => 'A', setCurrentSchoolId() { throw Error('must not change browsing school') } }
  const calls = []
  const service = {
    getAdminContext: schoolId => { calls.push(schoolId); return Promise.resolve({ role: 'big_host', schoolIds: ['A', 'B'], permissions: [], v2: { schools: [{ schoolId: 'A', role: 'big_host' }, { schoolId: 'B', role: 'small_host' }] } }) },
    getDashboard() { throw Error('新版主持人不得读取旧管理看板') },
    hasPermission: () => false
  }
  const { instance, navigations } = page('Bgd_control/Bgd_control.js', app, service)
  await instance.loadContext()
  assert.equal(instance.data.roleLabel, '大主持人')
  assert.equal(instance.data.showStats, false)
  assert.equal(instance.data.cards.find(card => card.key === 'host-content').desc.includes('隐藏'), true)
  instance.selectSchool({ detail: { value: 1 } })
  await tick()
  assert.equal(instance.data.currentSchoolId, 'B')
  assert.equal(instance.data.roleLabel, '小主持人')
  assert.equal(instance.data.cards.find(card => card.key === 'host-content').desc, '查看本校已隐藏帖子')
  instance.cardTap({ currentTarget: { dataset: { key: 'host-content' } } })
  assert.match(navigations[0], /schoolId=B/)
  assert.deepEqual(calls, [undefined, 'B'])
})

test('新版总部可见统一治理入口及主持人管理', async () => {
  const app = { getSchools: () => catalog, getCurrentSchoolId: () => 'A' }
  const service = { getAdminContext: async () => ({ role: 'hq_admin', schoolIds: [], permissions: [], v2: { isHqAdmin: true, schools: [] } }),
    hasPermission: () => false, getDashboard: async () => ({ stats: {} }) }
  const { instance } = page('Bgd_control/Bgd_control.js', app, service)
  await instance.loadContext()
  assert.deepEqual(Array.from(instance.data.cards, card => card.key), ['governance', 'hosts', 'host-content'])
})

test('总部任命和撤职后刷新名单，撤权后重新进入拒绝', async () => {
  const app = { getSchools: () => catalog }
  let hq = true
  let grant = false
  let reads = 0
  const service = {
    getAdminContext: async () => hq ? { role: 'hq_admin', v2: { isHqAdmin: true } } : Promise.reject(Error('denied')),
    listHostGrantsPage: async () => { reads++; return { grants: grant ? [{ userId: 'u2', schoolId: 'A', role: 'big_host' }] : [], nextSkip: 0, hasMore: false } },
    appointHost: async () => { grant = true; return {} },
    revokeHost: async () => { grant = false; return {} }
  }
  const { instance } = page('admin-governance/admin-governance.js', app, service,
    { showModal({ success }) { success({ confirm: true, content: '测试原因' }) } })
  instance._options = { tab: '3', schoolId: 'A' }
  await instance.checkAccess(true)
  assert.equal(reads, 1)
  instance.setData({ hostUserId: 'u2', hostRole: 'big_host' })
  instance.appointHost()
  await tick(); await tick()
  assert.equal(instance.data.hostGrants.length, 1)
  instance.revokeHost({ currentTarget: { dataset: { userid: 'u2', schoolid: 'A' } } })
  await tick(); await tick()
  assert.equal(instance.data.hostGrants.length, 0)
  assert.equal(reads, 3)
  hq = false
  await instance.checkAccess(false)
  assert.equal(instance.data.ready, false)
})
