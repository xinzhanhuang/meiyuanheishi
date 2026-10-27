const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

const auditListPath = fs.existsSync(path.join(__dirname, '../miniprogram/package-admin/pages/audit-list/audit-list.js'))
  ? path.join(__dirname, '../miniprogram/package-admin/pages/audit-list/audit-list.js')
  : path.join(__dirname, '../miniprogram/pages/audit-list/audit-list.js')
const pageSource = fs.readFileSync(auditListPath, 'utf8')
const tick = () => new Promise(resolve => setImmediate(resolve))

function createAuditListPage(app, service, wxOverrides = {}) {
  let definition
  const navigations = []
  const titles = []
  const wx = {
    showToast() {},
    navigateBack() {},
    navigateTo({ url }) { navigations.push(url) },
    setNavigationBarTitle({ title }) { titles.push(title) },
    showLoading() {},
    hideLoading() {},
    ...wxOverrides
  }
  vm.runInNewContext(pageSource, {
    Page(value) { definition = value },
    getApp() { return app },
    wx,
    console,
    setTimeout(fn) { fn() },
    Promise,
    require(name) {
      if (name.endsWith('admin-service')) return service
      if (name.endsWith('util')) return {
        getPostTargetUrl(target) {
          return `/pages/plate2/plate2?postId=${target.postId}&source=${target.source}&schoolId=${target.schoolId}`
        }
      }
      return {}
    }
  }, { filename: 'audit-list.js' })
  const instance = { ...definition, data: { ...definition.data }, setData(update) { Object.assign(this.data, update) } }
  return { instance, navigations, titles }
}

const catalog = { A: { id: 'A', name: '美院A校', status: 'active' }, B: { id: 'B', name: '美院B校', status: 'active' } }

test('P0-2 hostMode 进入时标题设置为“已封禁帖子”，且大主持拥有管理权限', async () => {
  const app = { getSchools: () => catalog, getCurrentSchoolId: () => 'A' }
  const calls = []
  const service = {
    getContext: async schoolId => {
      calls.push(['getContext', schoolId])
      return {
        role: 'big_host',
        v2: {
          isHqAdmin: false,
          schools: [{ schoolId: 'A', role: 'big_host' }]
        }
      }
    },
    adminAction: async (action, data) => {
      calls.push([action, data])
      return {
        posts: [{
          _id: 'post-hidden-1',
          schoolId: 'A',
          time: 1700000000000,
          moderatedAt: 1700000100000,
          moderationReasonPublic: '涉嫌发布垃圾广告',
          status: 'hidden',
          moderationStatus: 'hidden',
          canRestore: true,
          ss_xx: { nr: '违规内容摘要', username: '测试违规人' }
        }],
        nextSkip: 1,
        hasMore: false
      }
    }
  }

  const { instance, titles, navigations } = createAuditListPage(app, service)
  instance.onLoad({ host: '1', schoolId: 'A' })
  await tick()
  await tick()

  assert.equal(instance.data.hostMode, true)
  assert.equal(instance.data.currentSchoolId, 'A')
  assert.equal(instance.data.hostCanManage, true)
  assert.equal(titles.includes('已封禁帖子'), true)
  assert.equal(instance.data.list.length, 1)
  assert.equal(instance.data.list[0].moderationReasonPublic, '涉嫌发布垃圾广告')
  assert.equal(Boolean(instance.data.list[0].formattedModeratedAt), true)

  // 点击卡片直接触发 openHostHiddenPost 跳转到 plate2
  instance.openHostHiddenPost({ currentTarget: { dataset: { id: 'post-hidden-1' } } })
  assert.equal(navigations.length, 1)
  assert.match(navigations[0], /\/pages\/plate2\/plate2\?postId=post-hidden-1&source=admin&schoolId=A/)
})

test('P0-2 small_host 拥有只读查看权限，hostCanManage 为 false，不可恢复', async () => {
  const app = { getSchools: () => catalog, getCurrentSchoolId: () => 'A' }
  const service = {
    getContext: async () => ({
      role: 'small_host',
      v2: {
        isHqAdmin: false,
        schools: [{ schoolId: 'A', role: 'small_host' }]
      }
    }),
    adminAction: async (action) => {
      if (action === 'listHostPosts') {
        return { posts: [{ _id: 'post-2', schoolId: 'A', canRestore: true, ss_xx: {} }] }
      }
      return {}
    }
  }

  const { instance, titles } = createAuditListPage(app, service)
  instance.onLoad({ host: '1', schoolId: 'A' })
  await tick()

  assert.equal(instance.data.hostMode, true)
  assert.equal(instance.data.hostCanManage, false)
  assert.equal(titles.includes('已封禁帖子'), true)
})

test('P0-2 非 host 模式（旧版内容审核）保留原审核标题', async () => {
  const app = { getSchools: () => catalog, getCurrentSchoolId: () => 'A' }
  const service = {
    getContext: async () => ({
      role: 'school_admin',
      schoolIds: ['A'],
      permissions: ['listPendingPosts', 'reviewPost'],
      v2: { schools: [] }
    }),
    adminAction: async () => ({ posts: [] })
  }

  const { instance, titles } = createAuditListPage(app, service)
  instance.onLoad({ schoolId: 'A' })
  await tick()

  assert.equal(instance.data.hostMode, false)
  assert.equal(titles.includes('帖子审核'), true)
})
