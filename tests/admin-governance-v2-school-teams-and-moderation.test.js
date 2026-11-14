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
