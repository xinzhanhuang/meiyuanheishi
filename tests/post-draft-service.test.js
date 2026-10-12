const test = require('node:test')
const assert = require('node:assert/strict')

const draftService = require('../miniprogram/services/post-draft-service')
let postService

function withDraftStorage(run) {
  const previousWx = global.wx
  const previousGetApp = global.getApp
  const storage = new Map()
  const app = { userInfo: { _id: 'legacy-user-a', userId: 'business-user-a' }, getCurrentSchoolId: () => 'school-a' }
  global.getApp = () => app
  global.wx = {
    setStorageSync(key, value) { storage.set(key, value) },
    getStorageSync(key) { return storage.get(key) },
    removeStorageSync(key) { storage.delete(key) }
  }
  if (!postService) postService = require('../miniprogram/services/post-service')
  try { run({ app, storage }) } finally {
    global.wx = previousWx
    global.getApp = previousGetApp
  }
}

test('new drafts use permanent userId and require a resolved identity and school', () => {
  withDraftStorage(({ app }) => {
    assert.equal(draftService.getDraftStorageKey('post'), 'postDraft:post:school-a:business-user-a')
    assert.equal(draftService.getDraftStorageKey(), 'postDraft:ss:school-a:business-user-a')
    app.userInfo = {}
    delete app.getCurrentSchoolId
    assert.equal(draftService.getDraftStorageKey('post'), '')
  })
})

test('post-service keeps synchronous save, read and clear behavior without loading old document-ID drafts', () => {
  withDraftStorage(({ storage }) => {
    const key = 'postDraft:post:school-a:business-user-a'
    storage.set('postDraft:post:school-a:legacy-user-a', { text: 'old draft' })
    assert.equal(postService.getDraft('post'), null)
    assert.equal(postService.saveDraft('post', { text: 'new text' }), undefined)
    assert.equal(storage.get(key).text, 'new text')
    assert.equal(storage.get(key).postType, 'post')
    assert.equal(typeof storage.get(key).savedAt, 'number')
    assert.equal(postService.getDraft('post').text, 'new text')
    assert.equal(postService.clearDraft('post'), undefined)
    assert.equal(postService.getDraft('post'), null)
    assert.equal(storage.get('postDraft:post:school-a:legacy-user-a').text, 'old draft')
  })
})

test('drafts remain isolated by user, school and post type', () => {
  withDraftStorage(({ app }) => {
    postService.saveDraft('post', { text: 'A post' })
    postService.saveDraft('order', { text: 'A order' })
    assert.equal(postService.getDraft('order').text, 'A order')
    app.getCurrentSchoolId = () => 'school-b'
    assert.equal(postService.getDraft('post'), null)
    postService.saveDraft('post', { text: 'B post' })
    app.getCurrentSchoolId = () => 'school-a'
    app.userInfo = { _id: 'legacy-user-b', userId: 'business-user-b' }
    assert.equal(postService.getDraft('post'), null)
    app.userInfo = { _id: 'legacy-user-a', userId: 'business-user-a' }
    assert.equal(postService.getDraft('post').text, 'A post')
    app.getCurrentSchoolId = () => 'school-b'
    assert.equal(postService.getDraft('post').text, 'B post')
  })
})

test('storage and key failures preserve logging, return values and containment', () => {
  withDraftStorage(({ app }) => {
    const previousWarn = console.warn
    const warnings = []
    console.warn = (...args) => warnings.push(args)
    try {
      global.wx.setStorageSync = () => { throw new Error('save failed') }
      global.wx.getStorageSync = () => { throw new Error('read failed') }
      global.wx.removeStorageSync = () => { throw new Error('clear failed') }
      assert.equal(postService.saveDraft('post', {}), undefined)
      assert.equal(postService.getDraft('post'), null)
      assert.equal(postService.clearDraft('post'), undefined)
      app.userInfo = null
      assert.equal(postService.getDraft('post'), null)
      assert.deepEqual(warnings.map(item => item[0]), [
        '保存发帖草稿失败', '读取发帖草稿失败', '清理发帖草稿失败'
      ])
    } finally { console.warn = previousWarn }
  })
})

test('unresolved identity cannot read, overwrite or remove another user draft', () => {
  withDraftStorage(({ app, storage }) => {
    postService.saveDraft('post', { text: 'A draft' })
    const key = draftService.getDraftStorageKey('post')
    app.userInfo = { _id: 'legacy-user-a' }
    assert.equal(postService.getDraft('post'), null)
    postService.saveDraft('post', { text: 'anonymous write' })
    postService.clearDraft('post')
    assert.equal(storage.get(key).text, 'A draft')
    app.userInfo = { _id: 'legacy-user-b', userId: 'business-user-b' }
    assert.equal(postService.getDraft('post'), null)
  })
})
