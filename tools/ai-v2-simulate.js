#!/usr/bin/env node
// 纯本地概率/容量模拟；不连接 CloudBase，不调用模型，不代表实际云端吞吐量。
const autoPost = require('../cloudfunctions/aiAutoPost/auto-post')
const interaction = require('../cloudfunctions/aiAutoPost/auto-interaction')

function randomSeed(seed) {
  let value = seed >>> 0
  return () => ((value = (1664525 * value + 1013904223) >>> 0) / 4294967296)
}

function simulateSchool({ id, roleCount, cap = 8, target = 5, activeStartHour = 9, activeEndHour = 23,
  enabled = true, seed, disabledHours = [] }) {
  const random = randomSeed(seed)
  const config = {
    enabled,
    dailyPostLimit: cap,
    dailyPostTarget: target,
    activeStartHour,
    activeEndHour
  }
  const roles = Array.from({ length: roleCount }, (_, index) => ({ id: `role_${index}`,
    enabled: true, activeHours: [], cooldownMinutes: 90,
    postWeight: index % 5 === 0 ? 2 : 1 }))
  const state = roles.map(() => ({ recentPosts: [] }))
  const totals = { schoolId: id, roleCount, cap, target, days: 7, published: 0,
    daysMetTarget: 0, unmetDaysReasons: {},
    modelSkips: 0, timeouts: 0, invalidContent: 0, notAwakeCount: 0, outsideActiveHoursCount: 0,
    cooldownSkips: 0, zeroCommentPosts: 0,
    multiCommentPosts: 0, commentAttempts: 0, replied: 0,
    commentDistribution: { 0: 0, 1: 0, 2: 0, 3: 0, 5: 0 },
    actualCommentCountDistribution: {},
    replyDistribution: {},
    dayCounts: [], rolesUsed: {},
    modelCallsEstimate: { post: 0, comment: 0, reply: 0, total: 0 },
    dbScansEstimate: { minuteTaskQueries: 1440 * 7, recoveryScans: 1440 * 7 },
    isMock: true,
    notice: '纯本地 Mock 模拟数据，不代表真实运营效果' }

  for (let day = 0; day < 7; day++) {
    let daily = 0
    let dayUnmetReasons = []
    for (let hour = 0; hour < 24; hour++) {
      const now = Date.UTC(2026, 9, 1 + day, hour - 8)
      if (disabledHours.includes(day * 24 + hour) || !config.enabled) {
        if (!config.enabled) dayUnmetReasons.push('DISABLED')
        continue
      }
      if (config.dailyPostLimit === 0) {
        dayUnmetReasons.push('CAP_ZERO')
        continue
      }
      if (config.dailyPostTarget === 0) {
        dayUnmetReasons.push('TARGET_ZERO')
        continue
      }
      if (hour < config.activeStartHour || hour > config.activeEndHour) {
        totals.outsideActiveHoursCount++
        continue
      }
      if (daily >= config.dailyPostLimit) {
        continue
      }
      const wakeProb = autoPost.wakeProbability(now, config, daily)
      if (random() >= wakeProb) {
        totals.notAwakeCount++
        continue
      }
      const role = autoPost.pickRole(roles, state, now, random, 'timer')
      if (!role) {
        totals.cooldownSkips++
        continue
      }
      totals.modelCallsEstimate.post++
      const outcome = random()
      if (outcome < 0.10) { totals.timeouts++; dayUnmetReasons.push('MODEL_TIMEOUT'); continue }
      if (outcome < 0.20) { totals.invalidContent++; dayUnmetReasons.push('CONTENT_CHECK_FAILED'); continue }
      if (outcome < 0.40) { totals.modelSkips++; dayUnmetReasons.push('MODEL_SKIPPED'); continue }
      daily++
      totals.published++
      totals.rolesUsed[role.id] = (totals.rolesUsed[role.id] || 0) + 1
      state[roles.indexOf(role)].recentPosts.push({ createdAt: now })

      // 一级评论与二级回复规划模拟
      const planned = interaction.plannedAttempts(random)
      totals.commentDistribution[planned] = (totals.commentDistribution[planned] || 0) + 1
      // 最多不超过去除作者后的角色数与 5 条上限
      const maxPossible = Math.min(planned, roleCount - 1, 5)
      if (maxPossible === 0) totals.zeroCommentPosts++
      if (maxPossible >= 2) totals.multiCommentPosts++

      let actualComments = 0
      let actualReplies = 0
      for (let attempt = 0; attempt < maxPossible; attempt++) {
        totals.commentAttempts++
        totals.modelCallsEstimate.comment++
        // 模拟模型评论决策：75% 发布，25% 主动跳过
        if (random() < 0.75) {
          actualComments++
          // 评论成功后原作者考虑回复：模型 70% 回复，30% 不回复
          totals.modelCallsEstimate.reply++
          if (random() < 0.70) {
            totals.replied++
            actualReplies++
          }
        }
      }
      totals.actualCommentCountDistribution[actualComments] = (totals.actualCommentCountDistribution[actualComments] || 0) + 1
      totals.replyDistribution[actualReplies] = (totals.replyDistribution[actualReplies] || 0) + 1
    }
    totals.dayCounts.push(daily)
    if (daily >= config.dailyPostTarget) {
      totals.daysMetTarget++
    } else {
      totals.unmetDaysReasons[`day_${day + 1}`] = dayUnmetReasons.length ? [...new Set(dayUnmetReasons)] : ['INSUFFICIENT_WAKE_OPPORTUNITIES']
    }
  }
  totals.zeroCommentRate = totals.published > 0 ? (totals.zeroCommentPosts / totals.published).toFixed(3) : '0'
  totals.modelCallsEstimate.total = totals.modelCallsEstimate.post + totals.modelCallsEstimate.comment + totals.modelCallsEstimate.reply
  return totals
}

function run() {
  return {
    fourRoles: simulateSchool({ id: 'tjarts', roleCount: 4, cap: 8, target: 5, seed: 41,
      disabledHours: [40, 41, 42, 43, 44, 45] }),
    twentyRoles: simulateSchool({ id: 'tjarts', roleCount: 20, cap: 8, target: 5, seed: 42 }),
    threeSchools: [
      simulateSchool({ id: 'tjarts', roleCount: 4, cap: 8, target: 5, seed: 43 }),
      simulateSchool({ id: 'other-a', roleCount: 7, cap: 5, target: 3, seed: 44 }),
      simulateSchool({ id: 'other-b', roleCount: 20, cap: 0, target: 0, seed: 45 })
    ],
    scope: '算法级模拟；实际云函数当前仅允许 tjarts，多校部署仍未打通'
  }
}

if (require.main === module) process.stdout.write(JSON.stringify(run(), null, 2) + '\n')
module.exports = { run, simulateSchool }
