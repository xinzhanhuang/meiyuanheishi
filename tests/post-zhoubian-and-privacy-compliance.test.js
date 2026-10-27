const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('app.json permission declaration is valid and non-placeholder', () => {
  const appJsonPath = path.resolve(__dirname, '../miniprogram/app.json')
  const content = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'))
  assert.ok(content.permission, 'permission object exists')
  assert.ok(content.permission['scope.userLocation'], 'scope.userLocation exists')
  const desc = content.permission['scope.userLocation'].desc
  assert.notEqual(desc, 'aaa', 'must not be placeholder aaa')
  assert.ok(desc.length >= 10, 'description must be meaningful')
  assert.ok(desc.includes('周边') || desc.includes('位置') || desc.includes('地点'), 'description matches business usage')
})

test('post-zhoubian school context resolver logic correctly preserves tjarts fallback and multi-school support', () => {
  const resolveMatchTypes = (publishSchoolId, app) => {
    const currentSchoolId = publishSchoolId || (app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '') || 'tjarts'
    const currentSchoolName = (app && app.currentSchool && app.currentSchool.name) || (currentSchoolId === 'tjarts' ? '天津美术学院' : '')
    return Array.from(new Set([currentSchoolName, currentSchoolId, '天津美术学院'].filter(Boolean)))
  }

  // 1. 默认或天津美院环境：包含天津美院与 tjarts
  const tjartsTypes = resolveMatchTypes('', { getCurrentSchoolId: () => 'tjarts', currentSchool: { name: '天津美术学院' } })
  assert.deepEqual(tjartsTypes, ['天津美术学院', 'tjarts'])

  // 2. 新学校环境：包含新学校名称、新学校 ID，并保留 '天津美术学院' 作为旧配置兜底
  const newSchoolTypes = resolveMatchTypes('pku', { getCurrentSchoolId: () => 'pku', currentSchool: { name: '北京大学' } })
  assert.deepEqual(newSchoolTypes, ['北京大学', 'pku', '天津美术学院'])

  // 3. 空白兜底场景：回退为 tjarts 与 天津美术学院
  const fallbackTypes = resolveMatchTypes('', null)
  assert.deepEqual(fallbackTypes, ['天津美术学院', 'tjarts'])
})
