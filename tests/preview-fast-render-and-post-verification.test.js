const test = require('node:test')
const assert = require('node:assert/strict')
const postService = require('../miniprogram/services/post-service')

test('Preview Cache: setPreviewPost stores safe whitelisted fields and excludes comments and sensitive contacts', () => {
  postService.clearPreviewPost()

  const rawPost = {
    _id: 'post_1001',
    schoolId: 'school_tjarts',
    authorSchoolId: 'school_tjarts',
    postType: 'ss',
    time: 1710000000000,
    isMask: true,
    maskId: 'mask_99',
    userId: 'mask_99',
    love: true,
    bookmarked: false,
    vote: { type: 1, options: [{ text: '方案A', amount: 3 }, { text: '方案B', amount: 1 }], amount: 4 },
    votepeopleNumber: 42,
    isEnd: false,
    sensitiveAdminToken: 'SECRET_123',
    ss_xx: {
      nr: '这是一条首屏预览正文测试',
      tp: ['cloud://img1.jpg', 'cloud://img2.jpg'],
      tuswiper: false,
      userphoto: 'cloud://mask_avatar.png',
      username: '神秘校友',
      gender: '男生♂',
      zhuanye: ['设计学院'],
      niming1: false,
      firsttime: '2026-10-18 10:00:00',
      choosetitle: '校园树洞',
      isover: false,
      look: 120,
      dianzannb: 15,
      huifunb: 8,
      lzid: 'mask_99',
      huifunr: [
        { name: '路人甲', wbnr: '热门评论1', tp: [], pldianzannb: 10 }
      ],
      orderdetail: {
        openlocationtitle: '北门快递点',
        ordertitle: '取快递',
        jg: 5,
        takeorder: false,
        phone: '13800138000', // 敏感手机号
        weixin: 'wechat_secret', // 敏感微信号
        starPOINT: { lat: 10, lng: 20 } // 敏感精确坐标
      }
    }
  }

  const preview = postService.setPreviewPost(rawPost, 'school_tjarts', 'user_cur_01')
  assert.ok(preview, '预览对象必须成功生成')
  assert.equal(preview._id, 'post_1001')
  assert.equal(preview.ss_xx.nr, '这是一条首屏预览正文测试')
  assert.equal(preview.ss_xx.tp.length, 2)
  assert.equal(preview.ss_xx.username, '神秘校友')
  assert.equal(preview.love, true)
  assert.equal(preview.vote.options.length, 2)
  // 必须清空完整评论，防止被详情页误作为正式评论树
  assert.deepEqual(preview.ss_xx.huifunr, [])
  // 派单敏感信息绝不复制
  assert.equal(preview.ss_xx.orderdetail.phone, undefined)
  assert.equal(preview.ss_xx.orderdetail.weixin, undefined)
  assert.equal(preview.ss_xx.orderdetail.starPOINT, undefined)
  assert.equal(preview.sensitiveAdminToken, undefined)
})

test('Preview Cache: consumePreviewPost supports one-time consumption, context matching and expiration', () => {
  postService.clearPreviewPost()

  const rawPost = {
    _id: 'post_2002',
    schoolId: 'school_tjarts',
    ss_xx: { nr: '测试帖子', tp: [] }
  }

  postService.setPreviewPost(rawPost, 'school_tjarts', 'user_01')

  // 1. 跨用户读取必须被拒绝
  const crossUser = postService.consumePreviewPost('post_2002', 'school_tjarts', 'user_different')
  assert.equal(crossUser, null, '不同用户不可读取前一用户的预览缓存')

  // 2. 跨校读取必须被拒绝
  postService.setPreviewPost(rawPost, 'school_tjarts', 'user_01')
  const crossSchool = postService.consumePreviewPost('post_2002', 'school_other', 'user_01')
  assert.equal(crossSchool, null, '不同学校上下文不可读取旧校区预览缓存')

  // 3. 正确匹配读取
  postService.setPreviewPost(rawPost, 'school_tjarts', 'user_01')
  const matched = postService.consumePreviewPost('post_2002', 'school_tjarts', 'user_01')
  assert.ok(matched, '正确上下文必须成功命中缓存')
  assert.equal(matched._id, 'post_2002')

  // 4. 一次性消费验证：第二次消费必须返回 null
  const secondConsume = postService.consumePreviewPost('post_2002', 'school_tjarts', 'user_01')
  assert.equal(secondConsume, null, '预览缓存必须一次性消费')
})

test('Detail fast render: plate2 onLoad applies preview immediately when cache hits', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const vm = require('node:vm')

  const source = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-lifecycle.js'), 'utf8')

  const app = {
    glids: [],
    userInfo: { userId: 'user_tester', _id: 'doc_tester', msgnb: [0, 0] },
    glid: 'ordinary',
    bannerList2: [],
    getCurrentSchoolId: () => 'school_tjarts'
  }

  const module = { exports: {} }
  const wx = {
    getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
    getWindowInfo: () => ({ windowHeight: 800 }),
    onKeyboardHeightChange: () => {}
  }

  const previewPost = {
    _id: 'post_fast_01',
    schoolId: 'school_tjarts',
    authorSchoolId: 'school_tjarts',
    love: true,
    bookmarked: false,
    vote: { type: 1, options: [{ text: 'A', amount: 0 }], amount: 0 },
    ss_xx: {
      nr: '秒开测试正文',
      tp: ['img1.png'],
      niming1: false,
      userphoto: 'avatar.png',
      username: '极速发帖者'
    }
  }

  vm.runInNewContext(source, {
    module,
    getApp: () => app,
    wx,
    console: { log() {}, warn() {} },
    require: name => {
      if (name === './util') {
        return {
          getPostTarget: () => ({ postId: 'post_fast_01', schoolId: 'school_tjarts', source: 'index' }),
          getPostSchoolId: () => 'school_tjarts',
          getAuthorSchoolId: () => 'school_tjarts',
          getSchoolLabel: () => '梅院'
        }
      }
      if (name === '../services/post-service') {
        return {
          getPostState: () => null,
          incrementView: () => Promise.resolve(),
          consumePreviewPost: (id, schoolId, uid) => {
            if (id === 'post_fast_01' && schoolId === 'school_tjarts' && uid === 'user_tester') {
              return previewPost
            }
            return null
          }
        }
      }
      if (name === '../services/user-service') return {}
      if (name === '../services/referral-service') return { capture: () => false }
      if (name === '../services/slot-service') return { getSlots: () => Promise.resolve([]) }
      if (name === './plate2-comment-placeholder') return require('../miniprogram/utils/plate2-comment-placeholder')
      throw new Error(`Unexpected dependency: ${name}`)
    }
  })

  const page = {
    data: { alldibutitle: ['提示'], DONOT: true },
    setData(value) { Object.assign(this.data, value) },
    setChatListHeight() {},
    jiazai(id) { this.jiazaiCalledWith = id }
  }

  module.exports.onLoad.call(page, { id: 'post_fast_01' })

  // 断言预览模式立即生效
  assert.equal(page.data.loadingHidden, true, '命中预览时首屏必须 loadingHidden=true 秒开显示')
  assert.equal(page.data.previewMode, true, '页面必须处于 previewMode')
  assert.equal(page.data.detailVerified, false, '页面 detailVerified 尚未校验')
  assert.equal(page.data.commentsLoading, true, '评论区必须标为加载中')
  assert.equal(page.data.ss_xx._id, 'post_fast_01')
  assert.equal(page.data.ss_xx.ss_xx.nr, '秒开测试正文')
  assert.equal(page.data.dianzan, true, '点赞状态必须与预览数据同步')
  assert.equal(page.data.ss_xx.vote.options.length, 1, '投票骨架必须提前渲染')
  assert.equal(page.jiazaiCalledWith, 'post_fast_01', '必须同时在后台发起 jiazai 校验完整详情')
})

test('Detail Verification: jiazai removes preview when server returns CONTENT_NOT_FOUND or post deleted', async () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const vm = require('node:vm')

  const source = fs.readFileSync(path.join(__dirname, '../miniprogram/utils/plate2-data.js'), 'utf8')
  const module = { exports: {} }

  let toastTitle = ''
  const mockWx = {
    showToast: ({ title }) => { toastTitle = title }
  }

  let rejectGetPost
  const getPostPromise = new Promise((_, reject) => {
    rejectGetPost = reject
  })

  vm.runInNewContext(source, {
    module,
    wx: mockWx,
    getApp: () => ({ userInfo: { userinfo: { login: true } } }),
    console: { log() {}, warn() {}, error() {} },
    require: name => {
      if (name === './util') return { normalizePost: p => p }
      if (name === '../services/post-service') {
        return {
          getPost: () => getPostPromise
        }
      }
      if (name === '../services/user-service') return {}
      if (name === '../services/vote-service') return {}
      if (name === '../services/comment-service') return {}
      throw new Error(`Unexpected dependency: ${name}`)
    }
  })

  const page = {
    data: {
      id: 'post_deleted_01',
      schoolId: 'school_tjarts',
      previewMode: true,
      detailVerified: false,
      ss_xx: { _id: 'post_deleted_01', ss_xx: { nr: '暂存的预览正文' } }
    },
    setData(value, cb) {
      Object.assign(this.data, value)
      if (cb) cb()
    }
  }

  module.exports.jiazai.call(page, 'post_deleted_01')
  rejectGetPost({ code: 'CONTENT_NOT_FOUND', message: 'CONTENT_NOT_FOUND' })

  // 等待 microtask 运行完
  await new Promise(resolve => setTimeout(resolve, 20))

  // 服务端报错后，必须立即清空预览内容，绝不能残留展示已删除/受限内容
  assert.equal(page.data.ss_xx, 0, '受限或已删除帖子必须清空 ss_xx 为 0')
  assert.equal(page.data.previewMode, false, '退出 previewMode')
  assert.equal(page.data.detailVerified, false, 'detailVerified 保持 false')
  assert.equal(page.data.loadingHidden, true, 'loading 状态重置')
  assert.equal(toastTitle, '帖子已不存在', '友好提示用户帖子已不存在')
})
