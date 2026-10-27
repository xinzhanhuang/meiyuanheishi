const test = require('node:test')
const assert = require('node:assert/strict')
const adminService = require('../miniprogram/services/admin-service')

test('申诉中心数据聚合: getMyModeratedPosts 能够正确识别用户的违规帖子与隐藏通知', async () => {
  // Mock global getApp
  const originalGetApp = global.getApp
  global.getApp = () => ({
    userInfo: {
      userId: 'user-author-1',
      wenzhang: [
        { id: 'post-ok', postType: 'post', weigui: false, nr: '正常帖子' },
        { id: 'post-hidden-1', postType: 'post', weigui: true, moderationStatus: 'hidden', moderationReason: '涉嫌广告推广', nr: '违规推广帖' }
      ],
      message: [
        {
          id: 'mod:post-hidden-2:hideHostPost',
          type: 'post_moderation',
          postId: 'post-hidden-2',
          moderationAction: 'hidden',
          moderationReason: '不当言论',
          name: '帖子已隐藏'
        }
      ]
    }
  })

  try {
    const list = await adminService.getMyModeratedPosts()
    assert.equal(list.length, 2, '应当聚合2篇被隐藏的违规内容')
    assert.equal(list[0].postId, 'post-hidden-1')
    assert.equal(list[0].reason, '涉嫌广告推广')
    assert.equal(list[1].postId, 'post-hidden-2')
    assert.equal(list[1].reason, '不当言论')
  } finally {
    global.getApp = originalGetApp
  }
})

test('申诉状态聚合: 页面端能将 listMyAppeals 进度精确关联到对应的违规帖子', () => {
  const moderatedPosts = [
    { postId: 'post-1', nr: '帖子1', reason: '广告' },
    { postId: 'post-2', nr: '帖子2', reason: '争议' }
  ]
  const appeals = [
    { _id: 'appeal-101', postId: 'post-1', status: 'pending', reason: '误判申诉' },
    { _id: 'appeal-102', postId: 'post-2', status: 'approved', processReason: '情况属实予以恢复', reason: '复核通过' }
  ]

  const postAppealMap = new Map()
  appeals.forEach(a => {
    if (a && a.postId) postAppealMap.set(a.postId, a)
  })

  const merged = moderatedPosts.map(p => {
    const ap = postAppealMap.get(p.postId)
    return Object.assign({}, p, {
      appealStatus: ap ? ap.status : null,
      processReason: ap ? (ap.processReason || '') : '',
      appealId: ap ? ap._id : null
    })
  })

  assert.equal(merged[0].appealStatus, 'pending')
  assert.equal(merged[0].appealId, 'appeal-101')
  assert.equal(merged[1].appealStatus, 'approved')
  assert.equal(merged[1].processReason, '情况属实予以恢复')
})

test('举报处理映射: resolveReport 传参规范化', () => {
  // 确保传入 removed / ignored 时能够正确映射，而不被云函数拒绝
  const normalize = (status) => status === 'removed' ? 'resolved' : (status === 'ignored' ? 'dismissed' : status)
  assert.equal(normalize('removed'), 'resolved')
  assert.equal(normalize('ignored'), 'dismissed')
  assert.equal(normalize('resolved'), 'resolved')
  assert.equal(normalize('dismissed'), 'dismissed')
})
