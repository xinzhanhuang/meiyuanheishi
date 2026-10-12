const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const source = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-lifecycle.js'), 'utf8')

function loadPageWithAdminIds(glids) {
  const app = {
    glids,
    userInfo: { _id: 'user-document-id', msgnb: [0, 0] },
    glid: 'ordinary',
    bannerList2: [],
    getCurrentSchoolId: () => 'school-a'
  }
  const module = { exports: {} }
  const wx = {
    getSystemInfoSync: () => ({ windowHeight: 724, windowWidth: 375 }),
    getWindowInfo: () => ({ windowHeight: 724 }),
    onKeyboardHeightChange: () => {}
  }
  vm.runInNewContext(source, {
    module,
    getApp: () => app,
    wx,
    console: { log() {}, warn() {} },
    require: name => {
      if (name === './util') return { getPostTarget: () => ({ postId: 'post-a', schoolId: 'school-a', source: 'internal' }) }
      if (name === '../services/post-service') return { incrementView: () => Promise.resolve() }
      if (name === '../services/user-service') return {}
      throw new Error(`Unexpected dependency: ${name}`)
    }
  })
  const page = {
    data: { alldibutitle: ['提示'], DONOT: true },
    setData(value) { Object.assign(this.data, value) },
    setChatListHeight() {},
    jiazai(id) { this.loadedPostId = id }
  }
  module.exports.onLoad.call(page, {})
  return page
}

test('detail loads when legacy administrator IDs are not initialized yet', () => {
  const page = loadPageWithAdminIds(undefined)
  assert.equal(page.loadedPostId, 'post-a')
  assert.equal(page.data.isAdmin, false)
})

test('existing legacy administrator display state remains available', () => {
  const page = loadPageWithAdminIds(['user-document-id'])
  assert.equal(page.loadedPostId, 'post-a')
  assert.equal(page.data.isAdmin, true)
})
