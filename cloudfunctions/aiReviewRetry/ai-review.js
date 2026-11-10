const crypto = require('node:crypto')

// 规则模式匹配字典
const RULES = [
  {
    category: 'fraud',
    patterns: [/刷单/i, /日入[0-9一两百千]+(元|米)?/i, /兼职.*加(v|微|vx|微信)/i, /代写.*保过/i, /私聊.*领(米|钱|红包)/i, /租微信号/i, /买卖学生证/i],
    score: 85,
    confidence: 0.9,
    reason: '疑似诈骗刷单或违规灰产引流'
  },
  {
    category: 'spam',
    patterns: [/砍一刀/i, /代开(发票|增值税)/i, /售卖.*答案/i, /加群.*(福利|吃瓜|资源)/i, /借贷.*秒下款/i, /无门槛.*领福利/i],
    score: 65,
    confidence: 0.85,
    reason: '疑似垃圾营销引流或无意义广告'
  },
  {
    category: 'vulgar',
    patterns: [/约(炮|妹|同好.*私聊)/i, /色情.*资源/i, /裸(聊|照)/i, /原味(丝袜|内衣)/i],
    score: 80,
    confidence: 0.88,
    reason: '疑似低俗色情或不良交友导向'
  },
  {
    category: 'abuse',
    patterns: [/草泥马/i, /傻[逼比吊雕B]/i, /去死吧/i, /死全家/i, /孤儿.*玩意/i, /脑残东西/i],
    score: 60,
    confidence: 0.82,
    reason: '疑似含有强烈辱骂或人身攻击用语'
  }
]

/**
 * 文本指纹生成器（规范化纯文本）
 */
function generateFingerprint(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\u4e00-\u9fa5a-z0-9]/g, '')
    .slice(0, 300)
}

/**
 * 文本相似度计算器 (2-gram Jaccard + 包含度)
 */
function calculateSimilarity(str1, str2) {
  const s1 = generateFingerprint(str1)
  const s2 = generateFingerprint(str2)
  if (!s1 || !s2) return 0
  if (s1 === s2) return 1.0
  if (s1.includes(s2) || s2.includes(s1)) {
    return Math.min(s1.length, s2.length) / Math.max(s1.length, s2.length)
  }

  const set1 = new Set()
  for (let i = 0; i < s1.length - 1; i++) set1.add(s1.slice(i, i + 2))
  const set2 = new Set()
  for (let i = 0; i < s2.length - 1; i++) set2.add(s2.slice(i, i + 2))

  if (set1.size === 0 || set2.size === 0) return 0
  let intersection = 0
  for (const item of set1) {
    if (set2.has(item)) intersection++
  }
  return intersection / (set1.size + set2.size - intersection)
}

/**
 * 结构化风险评级核心评估引擎（融合静态规则与动态垃圾样本库）
 */
function evaluateContent(text = '', options = {}) {
  const content = String(text || '').trim()
  if (!content) {
    return {
      riskCategory: 'safe',
      riskLevel: 'low',
      score: 0,
      confidence: 1.0,
      suggestion: 'pass',
      needManualReview: false,
      reason: '内容为空或正常'
    }
  }

  // 1. 优先比对动态垃圾样本库 (包含本校样本 + 全局样本)
  const samples = Array.isArray(options.samples) ? options.samples : []
  for (const sample of samples) {
    if (!sample || sample.status === 'disabled') continue
    const threshold = Number.isFinite(sample.threshold) ? sample.threshold : 0.75
    const sim = calculateSimilarity(content, sample.content)
    if (sim >= threshold) {
      return {
        riskCategory: sample.category || 'spam',
        riskLevel: 'high',
        score: 90,
        confidence: Number(sim.toFixed(2)),
        suggestion: sample.action || 'review',
        needManualReview: true,
        reason: `[命中垃圾样本库] 相似度 ${(sim * 100).toFixed(0)}%: ${sample.reason || '典型违规引流模板'}`
      }
    }
  }

  // 2. 匹配预置静态规则字典
  let highestScore = 0
  let matchedRule = null

  for (const rule of RULES) {
    for (const pat of rule.patterns) {
      if (pat.test(content)) {
        if (rule.score > highestScore) {
          highestScore = rule.score
          matchedRule = rule
        }
      }
    }
  }

  if (!matchedRule) {
    return {
      riskCategory: 'safe',
      riskLevel: 'low',
      score: 10,
      confidence: 0.95,
      suggestion: 'pass',
      needManualReview: false,
      reason: '安全合规内容'
    }
  }

  let riskLevel = 'low'
  let suggestion = 'pass'
  let needManualReview = false

  if (highestScore >= 75) {
    riskLevel = 'high'
    suggestion = 'block'
    needManualReview = true
  } else if (highestScore >= 45) {
    riskLevel = 'medium'
    suggestion = 'review'
    needManualReview = true
  }

  return {
    riskCategory: matchedRule.category,
    riskLevel,
    score: highestScore,
    confidence: matchedRule.confidence,
    suggestion,
    needManualReview,
    reason: matchedRule.reason
  }
}

function contentSnapshot(post) {
  const body = post && post.ss_xx || {}
  const state = {
    schoolId: post.schoolId,
    nestedSchoolId: body.schoolId,
    postType: post.postType,
    text: body.nr,
    title: body.orderdetail && body.orderdetail.ordertitle,
    images: body.tp,
    authorName: body.username,
    authorPhoto: body.userphoto,
    time: post.time,
    status: post.status,
    moderationStatus: post.moderationStatus,
    moderationSource: post.moderationSource,
    moderatedAt: post.moderatedAt,
    restoredAt: post.restoredAt,
    checked: body.checked,
    reports: body.jubao,
    updatedAt: post.updatedAt,
    reviewStatus: post.aiReview && post.aiReview.status
  }
  return crypto.createHash('sha256').update(JSON.stringify(state)).digest('hex')
}

function isReviewable(post, leaseToken) {
  return !!(post && post.schoolId && post.ss_xx && post.ss_xx.schoolId === post.schoolId &&
    post.status === 'active' && !['hidden', 'deleted'].includes(post.moderationStatus) &&
    !post.moderatedAt && !post.restoredAt && !post.moderationSource &&
    post.aiReview && post.aiReview.status === 'processing' &&
    post.aiReview.leaseToken === leaseToken)
}

async function reviewPublishedPost(db, postId, leaseToken) {
  if (!postId || typeof postId !== 'string' || !leaseToken) return { success: false, code: 'CLAIM_REQUIRED' }
  const initial = (await db.collection('ss').doc(postId).get()).data
  if (!isReviewable(initial, leaseToken)) return { success: false, code: 'NOT_REVIEWABLE' }
  const snapshot = contentSnapshot(initial)
  const body = initial.ss_xx
  const text = String(body.nr || (body.orderdetail && body.orderdetail.ordertitle) || '')
  let samples = []
  try {
    const result = await db.collection('spam_samples').where({
      scope: db.command.in([initial.schoolId, '*']), status: 'active'
    }).limit(100).get()
    samples = result.data || []
  } catch (error) {
    // 样本库尚未建立时继续使用静态规则，不信任请求中的 samplesOverride。
  }
  const report = evaluateContent(text, { samples })
  const suggestionId = `ai_${crypto.createHash('sha256')
    .update(`${postId}:${initial.aiReview.requestedAt}:${snapshot}`)
    .digest('hex').slice(0, 48)}`

  return db.runTransaction(async transaction => {
    const current = (await transaction.collection('ss').doc(postId).get()).data
    if (!isReviewable(current, leaseToken) || contentSnapshot(current) !== snapshot) {
      return { success: false, code: 'STALE_REVIEW' }
    }
    const now = Date.now()
    if (report.needManualReview) {
      const suggestion = {
        postId, schoolId: current.schoolId, sourceType: 'ai_radar',
        contentDigest: snapshot, riskCategory: report.riskCategory,
        riskScore: report.score, confidence: report.confidence,
        reason: `[AI安全雷达] ${report.reason} (风险分: ${report.score})`,
        status: 'pending',
        postSummary: {
          nr: String(current.ss_xx.nr || '').slice(0, 140),
          tp: Array.isArray(current.ss_xx.tp) ? current.ss_xx.tp.slice(0, 3) : [],
          authorName: current.ss_xx.username || '同学',
          authorPhoto: current.ss_xx.userphoto || '',
          time: current.time || now
        },
        createdAt: now, updatedAt: now
      }
      await transaction.collection('moderation_suggestions').doc(suggestionId).set({ data: suggestion })
    }
    const update = {
      aiReview: { ...current.aiReview, status: 'done', leaseToken: null, leaseUntil: null,
        nextAttemptAt: null, lastErrorCode: null, reviewedAt: now,
        contentDigest: snapshot, suggestionId: report.needManualReview ? suggestionId : '' }
    }
    if (report.suggestion === 'block' && report.needManualReview) {
      Object.assign(update, {
        status: 'hidden', moderationStatus: 'hidden', moderationSource: 'ai_radar',
        moderationReasonPublic: '该内容命中高危风险特征，已触发临时安全保护，等待人工复核',
        moderatedAt: now, updatedAt: now
      })
    }
    await transaction.collection('ss').doc(postId).update({ data: update })
    return { success: true, code: 'OK', suggestionId: report.needManualReview ? suggestionId : '', report }
  })
}

module.exports = { reviewPublishedPost, _private: { evaluateContent, contentSnapshot, isReviewable, generateFingerprint, calculateSimilarity } }
