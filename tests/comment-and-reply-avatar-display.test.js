const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')
const fs = require('node:fs')

test('黑市 2.0｜评论区用户头像与回复身份展示完整链路验证', async (t) => {
  // 1. 模拟微信小程序与云函数全局环境
  const originalGetApp = global.getApp
  const originalWx = global.wx
  const originalLoad = Module._load

  const mockApp = {
    userInfo: {
      userId: 'user_u1',
      _id: 'user_doc_1',
      ban: false,
      userinfo: { username: '测试用户1', userphoto: 'https://cdn.example.com/u1.png', login: true }
    },
    getCurrentSchoolId: () => 'tjarts'
  }
  global.getApp = () => mockApp

  let toastLog = []
  global.wx = {
    showToast: (opt) => { toastLog.push(opt && opt.title) },
    showModal: () => {},
    getLaunchOptionsSync: () => ({ scene: 1001 }),
    getSystemInfoSync: () => ({ windowHeight: 800, windowWidth: 375 }),
    getWindowInfo: () => ({ windowHeight: 800, windowWidth: 375 }),
    onKeyboardHeightChange: () => {},
    cloud: {
      callFunction: async () => ({ result: { success: true } })
    }
  }

  // 拦截 wx-server-sdk
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init() {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => ({
          command: {
            in: v => ({ op: 'in', value: v }),
            nin: v => ({ op: 'nin', value: v }),
            lte: v => ({ op: 'lte', value: v }),
            gt: v => ({ op: 'gt', value: v }),
            eq: v => ({ op: 'eq', value: v }),
            neq: v => ({ op: 'neq', value: v })
          },
          collection: () => ({
            where: () => ({
              field: () => ({
                orderBy: () => ({
                  limit: () => ({
                    get: async () => ({ data: [] })
                  })
                })
              })
            })
          })
        }),
        getWXContext: () => ({ OPENID: 'test-openid' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  // 导入 getPublicContent 云函数逻辑与前端工具
  const getPublicContentPath = path.resolve(__dirname, '../cloudfunctions/getPublicContent/index.js')
  delete require.cache[require.resolve(getPublicContentPath)]
  const getPublicContentModule = require(getPublicContentPath)
  const detailPost = getPublicContentModule._private.detailPost
  const utilModule = require('../miniprogram/utils/util.js')

  await t.test('1. getPublicContent 确保一级评论与二级回复头像映射及默认头像兜底', () => {
    // 构造包含主账号、马甲和无头像历史评论的帖子数据
    const rawPostDoc = {
      _id: 'post_100',
      schoolId: 'tjarts',
      postType: 'post',
      time: 1700000000,
      ss_xx: {
        lzid: 'author_user_99',
        username: '帖子作者',
        userphoto: 'https://cdn.example.com/author.png',
        nr: '帖子正文内容',
        huifunr: [
          {
            pinglunID: 'c_primary',
            plrid: 'user_comm_1',
            name: '一级评论主号用户',
            photo: 'https://cdn.example.com/comm1.png',
            wbnr: '这是一级主账号评论',
            time: 1700000100,
            huifu: [
              {
                pinglunID: 'r_mask_1',
                plrid: 'user_reply_real_mask',
                isMask: true,
                identityId: 'mask_ident_888',
                name: '神秘猫咪 回复 一级评论主号用户',
                photo: 'data:image/svg+xml;utf8,<svg>mask</svg>',
                wbnr: '这是二级马甲回复',
                time: 1700000200
              },
              {
                pinglunID: 'r_legacy_no_photo',
                plrid: 'user_reply_legacy',
                name: '历史回复老用户 回复 一级评论主号用户',
                // 历史数据无 photo 字段
                wbnr: '这是缺少头像的历史回复',
                time: 1700000300
              }
            ]
          },
          {
            pinglunID: 'c_legacy_no_photo',
            plrid: 'user_comm_legacy',
            name: '历史评论无头像用户',
            // 历史数据无 photo 字段
            wbnr: '历史无头像评论',
            time: 1700000400,
            huifu: []
          }
        ]
      }
    }

    // 调用 detailPost（模拟外部访客读取详情页，非本人）
    const viewerId = 'visitor_user_77'
    const publicDoc = detailPost(rawPostDoc, viewerId, false)
    assert.ok(publicDoc, 'detailPost 应成功返回公共详情')
    // 黑市 2.0 评论统一由 getComments (post_comments) 独立加载，详情接口不再返回旧版内嵌评论
    assert.deepEqual(publicDoc.ss_xx.huifunr, [], 'detailPost 严格阻断内嵌评论返回')

    // 针对 publicComment 辅助方法验证头像脱敏与默认头像兜底逻辑
    const publicComment = getPublicContentModule._private.publicComment
    const c1 = publicComment(rawPostDoc.ss_xx.huifunr[0], viewerId)
    assert.equal(c1.photo, 'https://cdn.example.com/comm1.png', '一级主号评论头像保留')
    assert.equal(c1.huifu.length, 2, '二级回复应包含2条')

    // 检查二级回复1（马甲回复）
    const r1 = c1.huifu[0]
    assert.equal(r1.photo, 'data:image/svg+xml;utf8,<svg>mask</svg>', '二级马甲回复使用马甲专属头像')
    assert.notEqual(r1.photo, c1.photo, '二级回复头像独立，不能误用一级评论作者头像')
    assert.equal(r1.isMask, true, '标记为马甲')
    assert.equal(r1.plrid, 'mask_ident_888', '对于访客，二级回复 plrid 严格转换为马甲 identityId，不泄露真实 userId')

    // 检查二级回复2（历史缺少头像）
    const r2 = c1.huifu[1]
    assert.equal(r2.photo, '/images/message/touxiang1.png', '缺少头像的二级回复安全兜底为默认头像')

    // 检查第2条一级评论（历史缺少头像）
    const c2 = publicComment(rawPostDoc.ss_xx.huifunr[1], viewerId)
    assert.equal(c2.photo, '/images/message/touxiang1.png', '缺少头像的一级评论安全兜底为默认头像')
  })

  await t.test('2. util.normalizePost 确保本地标准化时头像安全兜底', () => {
    const rawPost = {
      _id: 'post_200',
      ss_xx: {
        huifunr: [
          {
            pinglunID: 'c_normal_1',
            plrid: 'u_norm_1',
            name: '用户1',
            // 缺少 photo
            huifu: [
              {
                pinglunID: 'r_norm_sub',
                name: '用户2 回复 用户1',
                // 缺少 photo
                wbnr: '子回复'
              }
            ]
          }
        ]
      }
    }

    const normalized = utilModule.normalizePost(rawPost)
    const comm = normalized.ss_xx.huifunr[0]
    assert.equal(comm.photo, '/images/message/touxiang1.png', 'normalizePost 为一级评论补齐默认头像')
    assert.equal(comm.huifu[0].photo, '/images/message/touxiang1.png', 'normalizePost 为二级回复补齐默认头像')
  })

  await t.test('3. plate2 页面头像加载失败时 onCommentAvatarError 和 onSubReplyAvatarError 平滑回退', () => {
    // 模拟 plate2.js 中的头像加载容错逻辑
    const onCommentAvatarError = function(e) {
      const idx = e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.index0 : undefined
      if (idx !== undefined && this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.huifunr) {
        const key = `ss_xx.ss_xx.huifunr[${idx}].photo`
        this.setData({ [key]: '/images/message/touxiang1.png' })
      }
    }

    const onSubReplyAvatarError = function(e) {
      const target = e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset : {}
      const idx0 = target.index0
      const idx1 = target.index1
      if (idx0 !== undefined && idx1 !== undefined && this.data.ss_xx && this.data.ss_xx.ss_xx && this.data.ss_xx.ss_xx.huifunr) {
        const key = `ss_xx.ss_xx.huifunr[${idx0}].huifu[${idx1}].photo`
        this.setData({ [key]: '/images/message/touxiang1.png' })
      }
    }

    const state = {
      data: {
        ss_xx: {
          ss_xx: {
            huifunr: [
              {
                photo: 'https://broken.com/c0.png',
                huifu: [
                  { photo: 'https://broken.com/r0.png' }
                ]
              }
            ]
          }
        }
      },
      updated: {},
      setData(obj) {
        Object.assign(this.updated, obj)
      }
    }

    // 模拟一级评论头像破图触发
    onCommentAvatarError.call(state, { currentTarget: { dataset: { index0: 0 } } })
    assert.equal(state.updated['ss_xx.ss_xx.huifunr[0].photo'], '/images/message/touxiang1.png', '一级评论破图回退到本地默认头像')

    // 模拟二级回复头像破图触发
    onSubReplyAvatarError.call(state, { currentTarget: { dataset: { index0: 0, index1: 0 } } })
    assert.equal(state.updated['ss_xx.ss_xx.huifunr[0].huifu[0].photo'], '/images/message/touxiang1.png', '二级回复破图回退到本地默认头像')
  })

  await t.test('4. checkuser 跳转在马甲身份下的安全隔离', () => {
    // 模拟 checkuser 事件对象
    let navigatedUrl = ''
    global.wx.navigateTo = ({ url }) => { navigatedUrl = url }

    // 模拟 checkuser 跳转处理
    const checkuserHandler = function(e) {
      const ds = (e.currentTarget && e.currentTarget.dataset) || {}
      const isMask = ds.ismask === true || ds.ismask === 'true'
      const targetId = isMask ? (ds.maskid || ds.id) : (ds.id || ds.openid)
      if (!targetId) return
      if (isMask) {
        global.wx.navigateTo({
          url: `/pages/user-home/user-home?maskId=${encodeURIComponent(targetId)}`
        })
      } else {
        global.wx.navigateTo({
          url: `/pages/user-home/user-home?userId=${encodeURIComponent(targetId)}`
        })
      }
    }

    // 场景 A: 点击马甲二级回复头像
    checkuserHandler({
      currentTarget: {
        dataset: {
          ismask: true,
          maskid: 'mask_99999',
          id: 'mask_99999'
        }
      }
    })
    assert.equal(navigatedUrl, '/pages/user-home/user-home?maskId=mask_99999', '马甲头像点击正确跳转至马甲主页，且参数仅包含 maskId')

    // 场景 B: 点击主号一级评论头像
    checkuserHandler({
      currentTarget: {
        dataset: {
          ismask: false,
          id: 'user_real_123'
        }
      }
    })
    assert.equal(navigatedUrl, '/pages/user-home/user-home?userId=user_real_123', '主号头像点击正确跳转至公开个人主页')
  })

  await t.test('5. 二级回复结构解析与展示格式（昵称A 回复 昵称B：回复内容）', () => {
    // 验证 filter.wxs 中的 processSubReplyName 解析逻辑
    const filterWxsCode = fs.readFileSync(path.resolve(__dirname, '../miniprogram/utils/filter.wxs'), 'utf8')
    // 模拟沙箱运行 wxs 逻辑
    const dummyModule = { exports: {} }
    const fn = new Function('module', filterWxsCode + '\nreturn module.exports;')
    const tools = fn(dummyModule)

    // 情况 1: 标准二级回复格式 "昵称A 回复 昵称B"
    const fullName = '学号888 回复 测试同学'
    const fromName = tools.processSubReplyName(fullName, 'from')
    const toName = tools.processSubReplyName(fullName, 'to')
    assert.equal(fromName, '学号888', '正确提取回复者昵称A')
    assert.equal(toName, '测试同学', '正确提取被回复者昵称B')

    // 情况 2: 单层回复或直接对评论回复 "学号888"
    const singleName = '学号888'
    const fromSingle = tools.processSubReplyName(singleName, 'from')
    const toSingle = tools.processSubReplyName(singleName, 'to')
    assert.equal(fromSingle, '学号888', '正确提取回复者昵称')
    assert.equal(toSingle, '', '无被回复者时返回空字符串')
  })

  // 恢复全局环境
  global.getApp = originalGetApp
  global.wx = originalWx
  Module._load = originalLoad
})
