const test = require('node:test')
const assert = require('node:assert/strict')
const { run } = require('../tools/ai-v2-simulate')

test('seven-day local simulation keeps each school under its own cap and permits zero-comment posts', () => {
  const result = run()
  const cases = [result.fourRoles, result.twentyRoles, ...result.threeSchools]
  for (const item of cases) {
    assert.equal(item.dayCounts.length, 7)
    assert.ok(item.dayCounts.every(count => count <= item.cap))
    assert.equal(item.dayCounts.reduce((sum, value) => sum + value, 0), item.published)
    assert.ok(Object.keys(item.rolesUsed).length <= item.roleCount)
  }
  assert.equal(result.threeSchools[2].published, 0)
  assert.ok(cases.some(item => item.zeroCommentPosts > 0))
  assert.ok(cases.some(item => item.multiCommentPosts > 0))
  assert.match(result.scope, /仅允许 tjarts/)
})
