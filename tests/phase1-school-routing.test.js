const test = require('node:test')
const assert = require('node:assert/strict')

const util = require('../miniprogram/utils/util')

test('ordinary content links use the content school, never the browsing school', () => {
  global.getApp = () => ({ getCurrentSchoolId: () => 'A' })
  const crossSchool = util.getPostTargetUrl({ postId: 'post-b', postType: 'ss', schoolId: 'B', source: 'message' })
  assert.match(crossSchool, /schoolId=B/)
  assert.doesNotMatch(crossSchool, /schoolId=A/)
  const missing = util.getPostTargetUrl({ postId: 'post-b', postType: 'ss', source: 'message' })
  assert.doesNotMatch(missing, /schoolId=/)
})

test('the existing nearby route retains its legacy browser-school fallback', () => {
  global.getApp = () => ({ getCurrentSchoolId: () => 'A' })
  assert.match(util.getPostTargetUrl({ postId: 'nearby', postType: 'zhoubian' }), /schoolId=A/)
})
