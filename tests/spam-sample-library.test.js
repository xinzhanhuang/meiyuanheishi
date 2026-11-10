const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const mockCloud = {
  DYNAMIC_CURRENT_ENV: 'test',
  init() {},
  database: () => ({
    command: { in: val => val },
    collection: () => ({})
  })
}

const originalLoad = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return mockCloud
  return originalLoad.call(this, request, parent, isMain)
}

let aiReview
try {
  aiReview = require('../cloudfunctions/aiReviewRetry/ai-review.js')
} finally {
  Module._load = originalLoad
}

test('样本库核心算法: 文本指纹生成与相似度计算', () => {
  const { generateFingerprint, calculateSimilarity } = aiReview._private

  // 1. 指纹提取
  const text1 = '【兼职直聘】加V信：abc1234，日入200元！！'
  const fp1 = generateFingerprint(text1)
  assert.equal(fp1, '兼职直聘加v信abc1234日入200元')

  // 2. 相似度比较 (轻微变体)
  const template = '诚招手工兼职加微信日结两百元'
  const variant = '诚招手工兼职，快加微信，日结两百元！'
  const normal = '请问明天南区图书馆几点开门？'

  const simVariant = calculateSimilarity(template, variant)
  const simNormal = calculateSimilarity(template, normal)

  assert.ok(simVariant >= 0.75, `变体相似度应大于等于 0.75，实际: ${simVariant}`)
  assert.ok(simNormal < 0.2, `无关文本相似度应极低，实际: ${simNormal}`)
})

test('安全雷达动态融合: 命中垃圾样本库的内容自动被标为高风险并推入人工复核', () => {
  const { evaluateContent } = aiReview._private

  const activeSamples = [
    {
      _id: 'sample-1',
      content: '校园代课代考保过加v信详聊',
      category: 'fraud',
      reason: '代课保过灰产引流',
      threshold: 0.75,
      status: 'active'
    },
    {
      _id: 'sample-disabled',
      content: '二手自行车转让',
      category: 'spam',
      threshold: 0.75,
      status: 'disabled' // 已停用
    }
  ]

  // 1. 命中活跃样本
  const hitRes = evaluateContent('专业校园代课代考，保过！加v信详聊', { samples: activeSamples })
  assert.equal(hitRes.riskCategory, 'fraud')
  assert.equal(hitRes.riskLevel, 'high')
  assert.equal(hitRes.needManualReview, true)
  assert.match(hitRes.reason, /命中垃圾样本库/)

  // 2. 命中已停用样本：不应拦截
  const disabledHit = evaluateContent('急出二手自行车转让八成新', { samples: activeSamples })
  assert.equal(disabledHit.riskCategory, 'safe')
  assert.equal(disabledHit.riskLevel, 'low')
  assert.equal(disabledHit.needManualReview, false)
})

test('样本库管理端: 权限与学校作用域隔离规则', () => {
  // 模拟角色与管辖范围
  const checkScopePermission = (role, userSchoolId, targetScope) => {
    if (role === 'hq_admin' || role === 'super_admin') return true
    if (role === 'big_host') {
      // 大主持只能管理本校，不能维护全局样本或跨校
      return targetScope !== '*' && targetScope === userSchoolId
    }
    return false // 小主持与其他用户无权
  }

  // 大主持只能录入本校样本
  assert.equal(checkScopePermission('big_host', 'tjarts', 'tjarts'), true)
  assert.equal(checkScopePermission('big_host', 'tjarts', 'other_school'), false)
  assert.equal(checkScopePermission('big_host', 'tjarts', '*'), false, '大主持不可创建全局样本')

  // 超管可以管理全局和任意校区
  assert.equal(checkScopePermission('hq_admin', '', '*'), true)
  assert.equal(checkScopePermission('hq_admin', '', 'tjarts'), true)

  // 小主持无权
  assert.equal(checkScopePermission('small_host', 'tjarts', 'tjarts'), false)
})
