const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')

test('旧手工 KPI action 与服务包装已移除，现行自然月考核入口保留', () => {
  const cloud = fs.readFileSync(path.join(root, 'cloudfunctions/adminAction/index.js'), 'utf8')
  const service = fs.readFileSync(path.join(root, 'miniprogram/services/admin-service.js'), 'utf8')
  for (const action of ['getMyHostKpi', 'listSchoolHostKpis', 'recordHostAssessment', 'listHostAssessments', 'settleHostMonthlyAssessment']) {
    assert.equal(cloud.includes(action), false, `${action} 不应继续保留`)
    assert.equal(service.includes(action), false, `${action} 的前端包装不应继续保留`)
  }
  assert.match(cloud, /getSmallHostMonthlyProgress/)
  assert.match(cloud, /getBigHostMonthlyProgress/)
})

test('增长贡献统计与主持人任免仍保留，不再输出旧阈值考核结论', () => {
  const cloud = fs.readFileSync(path.join(root, 'cloudfunctions/adminAction/index.js'), 'utf8')
  assert.match(cloud, /computeHostMetrics/)
  assert.match(cloud, /async function getOperationsDashboard/)
  assert.match(cloud, /applyHostGrantInTx/)
  assert.doesNotMatch(cloud, /minReferrals: 10/)
})
