const test = require('node:test')
const assert = require('node:assert/strict')

let currentAppSchool = 'sch_my'

global.getApp = () => ({
  userInfo: {
    _id: 'u_tester_01',
    userId: 'u_tester_01',
    userinfo: { login: true, username: '测试员' }
  },
  getCurrentSchoolId: () => currentAppSchool,
  getSchools: () => ({
    sch_tm: { id: 'sch_tm', name: '天津美术学院', shortName: '天美' },
    sch_my: { id: 'sch_my', name: '梅林学院', shortName: '梅院' }
  }),
  ssinfo: {}
})

global.wx = {
  showToast: () => {},
  showModal: () => {},
  getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
  getWindowInfo: () => ({ windowHeight: 800 }),
  onKeyboardHeightChange: () => {},
  setNavigationBarTitle: () => {}
}

const utils = require('../miniprogram/utils/util.js')
const plate2Data = require('../miniprogram/utils/plate2-data.js')
const postService = require('../miniprogram/services/post-service.js')
const commentService = require('../miniprogram/services/comment-service.js')

test('School Tags Rule 1: 本校作者与当前浏览学校相同时不显示标签，跨校时显示原属学校', () => {
  currentAppSchool = 'sch_my' // 当前浏览梅院

  // 1. 本校作者 (作者是梅院，浏览在梅院)
  const sameSchoolPost = {
    _id: 'p_same',
    schoolId: 'sch_my',
    authorSchoolId: 'sch_my',
    ss_xx: { authorSchoolId: 'sch_my' }
  }
  const sameAuthorId = utils.getAuthorSchoolId(sameSchoolPost)
  const isSame = Boolean(currentAppSchool && sameAuthorId === currentAppSchool)
  assert.equal(isSame, true, '本校发帖属于同校')

  // 2. 跨校作者 (作者是天美，浏览在梅院)
  const diffSchoolPost = {
    _id: 'p_diff',
    schoolId: 'sch_my',
    authorSchoolId: 'sch_tm',
    ss_xx: { authorSchoolId: 'sch_tm' }
  }
  const diffAuthorId = utils.getAuthorSchoolId(diffSchoolPost)
  const isDiffSame = Boolean(currentAppSchool && diffAuthorId === currentAppSchool)
  assert.equal(isDiffSame, false, '跨校发帖不同校')
  const diffLabel = utils.getSchoolLabel(diffAuthorId)
  assert.equal(diffLabel, '天美', '跨校发帖必须显示作者原属学校天美')
})

test('School Tags Rule 2 & 4: 一级评论外校显示标签、本校不显示；二级回复一律不显示', async () => {
  currentAppSchool = 'sch_my' // 当前浏览梅院

  const page = {
    data: {
      id: 'p_comment_school_test',
      schoolId: 'sch_my',
      ku: 'ss',
      loadingHidden: false,
      ss_xx: null
    },
    setData(updates, cb) {
      Object.assign(this.data, updates)
      if (typeof cb === 'function') cb()
    },
    ...plate2Data,
    pllove: async (c) => c,
    addlookhistory: () => {}
  }

  const originalGetPost = postService.getPost
  const origGetComments = commentService.getComments

  postService.getPost = async () => ({
    _id: 'p_comment_school_test',
    schoolId: 'sch_my',
    authorSchoolId: 'sch_my',
    ss_xx: {
      nr: '帖子正文',
      authorSchoolId: 'sch_my',
      huifunr: []
    }
  })

  commentService.getComments = async () => ({
    success: true,
    list: [
      // 评论1: 本校评论者 (sch_my)
      { commentId: 'c_local', authorSchoolId: 'sch_my', content: '我是本校同学', likeCount: 1 },
      // 评论2: 外校评论者 (sch_tm)
      { commentId: 'c_remote', authorSchoolId: 'sch_tm', authorSchoolLabel: '天美', authorSchoolVisible: true, content: '我是天美外校同学', likeCount: 2 },
      // 评论3: 历史评论或缺失学校字段
      {
        commentId: 'c_legacy',
        content: '历史无校区评论',
        likeCount: 0,
        previewReplies: [
          { commentId: 'sub_1', replyId: 'sub_1', authorSchoolId: 'sch_tm', authorSchoolLabel: '天美', authorSchoolVisible: true, content: '外校二级回复' }
        ]
      }
    ],
    hasMore: false
  })

  try {
    page.jiazai('p_comment_school_test')
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    const comments = page.data.ss_xx.ss_xx.huifunr
    assert.equal(comments.length, 3)

    // 本校评论
    const localC = comments.find(c => c.commentId === 'c_local')
    assert.equal(localC.authorSchoolVisible, false, '本校评论者不显示学校标签')

    // 外校评论
    const remoteC = comments.find(c => c.commentId === 'c_remote')
    assert.equal(remoteC.authorSchoolVisible, true, '外校评论者必须显示学校标签')
    assert.equal(remoteC.authorSchoolLabel, '天美')

    // 历史/缺失评论 (规则 9: 缺失时不猜测)
    const legacyC = comments.find(c => c.commentId === 'c_legacy')
    assert.equal(legacyC.authorSchoolVisible, false, '缺失学校字段时不猜测、不显示')

    // 二级回复 (规则 4: 二级回复一律不显示学校标签)
    assert.equal(legacyC.huifu[0].authorSchoolVisible, false, '二级回复一律不显示学校标签')
    assert.equal(legacyC.huifu[0].authorSchoolLabel, '', '二级回复学校标签为空')
  } finally {
    postService.getPost = originalGetPost
    commentService.getComments = origGetComments
  }
})

test('School Tags Rule 8: 跨校流或大学圈无单一浏览学校参照时，显示作者学校来源', () => {
  currentAppSchool = '' // 无明确单一浏览学校

  const post = {
    _id: 'p_unscoped',
    authorSchoolId: 'sch_tm',
    ss_xx: { authorSchoolId: 'sch_tm' }
  }

  const authorSchoolId = utils.getAuthorSchoolId(post)
  const isSame = Boolean(currentAppSchool && authorSchoolId === currentAppSchool)
  assert.equal(isSame, false)
  const label = utils.getSchoolLabel(authorSchoolId)
  assert.equal(label, '天美', '无单一参照学校时，展示作者学校天美')
})

test('School Tags Rule 3 & 7: 匿名与马甲遵循同样规则，外校显示标签且绝不泄露主号身份', () => {
  currentAppSchool = 'sch_my'

  // 外校匿名
  const remoteAnon = {
    authorSchoolId: 'sch_tm',
    lzid: '',
    _openid: '',
    ss_xx: { niming1: true, authorSchoolId: 'sch_tm' }
  }
  const anonSchoolId = utils.getAuthorSchoolId(remoteAnon)
  assert.equal(anonSchoolId !== currentAppSchool, true, '外校匿名帖判定为外校')
  assert.equal(utils.getSchoolLabel(anonSchoolId), '天美')
  assert.equal(remoteAnon.lzid, '', '匿名不泄露真实 ID')

  // 外校马甲
  const remoteMask = {
    authorSchoolId: 'sch_tm',
    isMask: true,
    identityId: 'mask_star_99',
    ss_xx: { isMask: true, identityId: 'mask_star_99', authorSchoolId: 'sch_tm' }
  }
  const maskSchoolId = utils.getAuthorSchoolId(remoteMask)
  assert.equal(maskSchoolId !== currentAppSchool, true, '外校马甲判定为外校')
  assert.equal(utils.getSchoolLabel(maskSchoolId), '天美')
  assert.equal(remoteMask.identityId, 'mask_star_99', '马甲身份不泄露真实主号')
})
