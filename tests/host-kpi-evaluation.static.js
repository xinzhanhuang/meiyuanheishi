const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('现行主持人考核由 smallHostMonthly 结算，旧 KPI action 不再暴露', () => {
  const root = path.resolve(__dirname, '..')
  const cloud = fs.readFileSync(path.join(root, 'cloudfunctions/adminAction/index.js'), 'utf8')
  const worker = fs.readFileSync(path.join(root, 'cloudfunctions/smallHostMonthly/index.js'), 'utf8')
  assert.match(cloud, /handleHostMonthlyAction/)
  assert.match(worker, /small_host_monthly_v2/)
  assert.doesNotMatch(cloud, /handleHostKpiAction/)
  assert.doesNotMatch(cloud, /settleHostMonthlyAssessment/)
})
