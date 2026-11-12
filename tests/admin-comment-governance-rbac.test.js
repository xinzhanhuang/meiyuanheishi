const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')

test('评论治理只以 post_comments 为事实来源，不再读取或同步帖子内嵌 huifunr', () => {
  const governance = fs.readFileSync(path.join(root, 'cloudfunctions/adminAction/comment-governance.js'), 'utf8')
  const deletion = fs.readFileSync(path.join(root, 'cloudfunctions/delete/index.js'), 'utf8')
  assert.match(governance, /collection\('post_comments'\)/)
  assert.match(deletion, /collection\('post_comments'\)/)
  assert.doesNotMatch(governance, /prePost\.ss_xx\.huifunr|currentPost\.ss_xx\.huifunr/)
  assert.doesNotMatch(deletion, /post\.ss_xx\.huifunr|pDoc\.data\.ss_xx\.huifunr/)
})

test('V2 评论的权限、学校隔离、事务计数与日志逻辑仍由当前测试覆盖', () => {
  const governance = fs.readFileSync(path.join(root, 'cloudfunctions/adminAction/comment-governance.js'), 'utf8')
  assert.match(governance, /SCHOOL_SCOPE_DENIED/)
  assert.match(governance, /runTransaction/)
  assert.match(governance, /appendLog/)
  assert.match(governance, /banned_by_admin/)
})
