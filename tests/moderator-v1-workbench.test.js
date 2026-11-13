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
  const loadSandboxModule = (targetPath) => {
    const src = fs.readFileSync(targetPath, 'utf8')
    const mod = { exports: {} }
    vm.runInNewContext(src, {
      module: mod,
      exports: mod.exports,
      Page(value) { definition = value }, getApp() { return app }, wx, console, setTimeout() {}, Promise,
      Date, Math, Object, Array, String, Number, Boolean, RegExp, isNaN, Map, Set,
      require(name) {
        if (name.endsWith('admin-service')) return service
        if (name.endsWith('wd-user')) return {}
        if (name.endsWith('cloud-call')) return { callCloudFunction() {} }
        if (name.startsWith('./')) {
          const resolved = path.resolve(path.dirname(targetPath), name.endsWith('.js') ? name : `${name}.js`)
          return loadSandboxModule(resolved)
        }
        return { getPostTargetUrl() {} }
      }
    }, { filename: targetPath })
    return mod.exports
  }
  loadSandboxModule(fullPath)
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

test('旧版主持人工作台 Bgd_control 已彻底废弃移除，统一由 admin-governance 替代', () => {
  const bgdPath = path.join(__dirname, '..', 'miniprogram', 'package-admin', 'pages', 'Bgd_control')
  assert.equal(fs.existsSync(bgdPath), false, '旧版 Bgd_control 目录已被完全清理')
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
  await tick()
  instance.toggleReasonTag({ currentTarget: { dataset: { index: 0 } } })
  await instance.confirmReasonSheet()
  await tick(); await tick()
  assert.equal(instance.data.hostGrants.length, 1)
  instance.revokeHost({ currentTarget: { dataset: { userid: 'u2', schoolid: 'A' } } })
  await tick()
  instance.toggleReasonTag({ currentTarget: { dataset: { index: 0 } } })
  await instance.confirmReasonSheet()
  await tick(); await tick()
  assert.equal(instance.data.hostGrants.length, 0)
  assert.equal(reads, 3)
  hq = false
  await instance.checkAccess(false)
  assert.equal(instance.data.ready, false)
})
