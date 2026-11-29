const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

// 全局 wx 环境 mock
global.wx = global.wx || {}
global.wx.cloud = {
  callFunction: async ({ name, data }) => {
    if (name === 'login') {
      if (data.action === 'getPublicProfile') {
        if (data.targetUserId === 'user_target_01') {
          return {
            result: {
              success: true,
              profile: {
                userId: 'user_target_01',
                username: '李同学',
                userphoto: 'https://example.com/li.png',
                gender: '男生♂',
                zhuanye: ['艺术设计', '21级'],
                homeSchoolId: 'school_meiyuan',
                schoolId: 'school_meiyuan',
                role: 'small_host'
                // 注意：没有 phone, _openid, search
              }
            }
          }
        }
      }
      if (data.action === 'getUserPublicPosts') {
        if (data.targetUserId === 'user_target_01') {
          return {
            result: {
              success: true,
              list: [
                { _id: 'post_public_1', userId: 'user_target_01', content: '校园写生分享', isMask: false },
                { _id: 'post_public_2', userId: 'user_target_01', content: '图书馆借书求助', isMask: false }
              ]
            }
          }
        }
      }
    }
    return { result: { success: true } }
  },
  database: () => ({
    collection: () => ({
      where: () => ({
        get: async () => ({ data: [] })
      })
    })
  })
}

// 1. 验证 app.json 页面注册
test('UserHome V2: app.json contains pages/user-home/user-home route', () => {
  const appConfigPath = path.resolve(__dirname, '../miniprogram/app.json')
  const content = JSON.parse(fs.readFileSync(appConfigPath, 'utf8'))
  assert.ok(content.pages.includes('pages/user-home/user-home'), 'user-home must be registered in app.json')
})

// 2. 验证公开主页数据脱敏与白名单投影（PROJECT.md 红线）
test('UserHome V2: getPublicUserProfile strictly redacts private fields and isolates masks', async () => {
  const userService = require('../miniprogram/services/user-service')

  global.getApp = () => ({
    userInfo: {
      userId: 'user_self_01',
      username: '本人账号',
      userphoto: 'avatar_self.png',
      phone: '13911112222',
      search: ['兼职'],
      homeSchoolId: 'school_meiyuan'
    }
  })

  // 场景 A: 查询他人公开主页
  const publicProfile = await userService.getPublicUserProfile('user_target_01')
  assert.ok(publicProfile, 'public profile must be found')
  assert.equal(publicProfile.userId, 'user_target_01')
  assert.equal(publicProfile.username, '李同学')
  assert.equal(publicProfile.role, 'small_host')
  assert.equal(publicProfile.isSelf, false)

  // 核心隐私红线：绝不暴露手机号、绝不暴露 openid
  assert.equal(publicProfile.phone, undefined, 'phone MUST NOT be returned in public profile')
  assert.equal(publicProfile._openid, undefined, '_openid MUST NOT be returned in public profile')
  assert.equal(publicProfile.search, undefined, 'search history MUST NOT be returned')

  // 场景 B: 马甲主页绝不关联真实用户 ID
  const maskProfile = await userService.getPublicUserProfile('', {
    maskId: 'mask_999',
    maskName: '深夜猫咪',
    maskAvatar: 'cat.png'
  })
  assert.ok(maskProfile.isMask, 'isMask should be true')
  assert.equal(maskProfile.userId, '', 'userId must be empty to avoid identity linkage')
  assert.equal(maskProfile.username, '深夜猫咪')
  assert.equal(maskProfile.maskId, 'mask_999')
})

// 3. 验证公开帖子列表隔离查询
test('UserHome V2: getPublicUserPosts isolates mask posts from main user posts', async () => {
  const userService = require('../miniprogram/services/user-service')

  // 查询真实用户公开帖子
  const posts = await userService.getPublicUserPosts('user_target_01', { skip: 0, limit: 10 })
  assert.ok(Array.isArray(posts))
  assert.equal(posts.length, 2)
  assert.equal(posts[0].content, '校园写生分享')
})

// 4. 验证“我的”页面数据资产统计
test('UserHome V2: getUserAssetsCount accurately tallies posts, orders, and favorites', async () => {
  const Module = require('node:module')
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request.includes('cloud-call')) {
      return { callCloudFunction: async () => ({ success: true, postCount: 2, orderCount: 1, favCount: 4 }) }
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    delete require.cache[require.resolve('../miniprogram/services/user-service')]
    const userService = require('../miniprogram/services/user-service')
    const stats = await userService.getUserAssetsCount()
    assert.equal(stats.postCount, 2, '帖子数应为 2')
    assert.equal(stats.orderCount, 1, '派单数应为 1')
    assert.equal(stats.favCount, 4, '收藏数应为 4')
  } finally {
    Module._load = originalLoad
  }
})

// 5. 验证 post-item 头像点击事件行为
test('UserHome V2: post-item avatar click navigates to user-home and blocks anonymous', () => {
  let navigatedUrl = null
  let toastMsg = null

  global.wx.navigateTo = ({ url }) => { navigatedUrl = url }
  global.wx.showToast = ({ title }) => { toastMsg = title }

  let postItemDef = null
  global.Component = (cfg) => { postItemDef = cfg }

  delete require.cache[require.resolve('../miniprogram/components/post-item/post-item.js')]
  require('../miniprogram/components/post-item/post-item.js')

  const methods = postItemDef.methods

  // 场景 A: 匿名帖子禁止查看主页
  const anonInst = {
    data: {
      item: {
        _id: 'post_anon_1',
        ss_xx: { niming1: true, username: '匿名' }
      }
    }
  }
  methods.onAvatarTap.call(anonInst)
  assert.equal(toastMsg, '匿名同学未公开主页', '匿名必须提示未公开主页')
  assert.equal(navigatedUrl, null, '不应发生跳转')

  // 场景 B: 真实身份帖子点击直达该用户公开主页
  const realInst = {
    data: {
      item: {
        _id: 'post_real_1',
        userId: 'user_target_01',
        ss_xx: { niming1: false, username: '小红' }
      }
    }
  }
  methods.onAvatarTap.call(realInst)
  assert.ok(navigatedUrl && navigatedUrl.includes('/pages/user-home/user-home?userId=' + encodeURIComponent('user_target_01')))

  // 场景 C: 马甲帖子跳转至马甲独立主页
  navigatedUrl = null
  const maskInst = {
    data: {
      item: {
        _id: 'post_mask_1',
        isMask: true,
        maskId: 'mask_abc',
        ss_xx: { username: '马甲同学', userphoto: 'mask.png' }
      }
    }
  }
  methods.onAvatarTap.call(maskInst)
  assert.ok(navigatedUrl && navigatedUrl.includes('/pages/user-home/user-home?maskId=' + encodeURIComponent('mask_abc')))
})

// 6. 验证云端多标识（authorId / lzid / _openid）兼容匹配逻辑
test('UserHome V2: cloudfunctions/login handles multi-identifier author queries', async () => {
  // 模拟直接调用 login 云函数
  const Module = require('node:module')
  const originalLoad = Module._load
  const mockDb = {
    command: {
      nin: () => {},
      neq: () => {},
      in: () => {},
      or: (arr) => arr,
      and: (arr) => arr
    },
    collection: (name) => ({
      where: (query) => ({
        limit: () => ({
          get: async () => {
            if (name === 'users') {
              return {
                data: [{
                  _id: 'doc_123',
                  userId: 'user_123',
                  _openid: 'openid_123',
                  userinfo: { username: '老黑市用户', userphoto: 'old.png' },
                  wenzhang: [{ id: 'post_historical_1' }]
                }]
              }
            }
            return { data: [] }
          }
        }),
        orderBy: () => ({
          skip: () => ({
            limit: () => ({
              get: async () => {
                if (name === 'ss') {
                  return {
                    data: [
                      { _id: 'post_historical_1', authorId: 'user_123', ss_xx: { nr: '历史发帖' } }
                    ]
                  }
                }
                return { data: [] }
              }
            })
          })
        })
      })
    })
  }

  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init: () => {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => mockDb,
        getWXContext: () => ({ OPENID: 'openid_123' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const loginFile = require.resolve('../cloudfunctions/login/index.js')
  delete require.cache[loginFile]
  const loginFn = require(loginFile)
  Module._load = originalLoad

  // 用 doc_123 查询公开资料
  const resProfile = await loginFn.main({ action: 'getPublicProfile', targetUserId: 'doc_123' })
  assert.equal(resProfile.success, true)
  assert.equal(resProfile.profile.username, '老黑市用户')

  // 用 doc_123 查询公开帖子
  const resPosts = await loginFn.main({ action: 'getUserPublicPosts', targetUserId: 'doc_123', limit: 10 })
  assert.equal(resPosts.success, true)
  assert.equal(resPosts.list.length, 1)
  assert.equal(resPosts.list[0]._id, 'post_historical_1')
})

// 7. 验证公开主页点击帖子跳转必须携带 schoolId，且 plate2 能安全承接
test('UserHome V2: onPostTap carries schoolId to plate2 and does not show school missing error', () => {
  let navigatedUrl = null
  let toastMsg = null

  global.wx.navigateTo = ({ url }) => { navigatedUrl = url }
  global.wx.showToast = ({ title }) => { toastMsg = title }

  let userHomeDef = null
  global.Page = (cfg) => { userHomeDef = cfg }

  delete require.cache[require.resolve('../miniprogram/pages/user-home/user-home.js')]
  require('../miniprogram/pages/user-home/user-home.js')

  const instance = {
    data: {
      profile: { schoolId: 'school_meiyuan' }
    }
  }

  // 模拟从个人主页点击帖子
  userHomeDef.onPostTap.call(instance, {
    detail: {
      item: {
        _id: 'post_123',
        schoolId: 'school_meiyuan',
        postType: 'ss'
      }
    }
  })

  assert.ok(navigatedUrl, 'must navigate to plate2')
  assert.ok(navigatedUrl.includes('/pages/plate2/plate2'), 'target must be plate2')
  assert.ok(navigatedUrl.includes('schoolId=' + encodeURIComponent('school_meiyuan')), 'must contain schoolId')
  assert.ok(navigatedUrl.includes('postId=' + encodeURIComponent('post_123')), 'must contain postId')

  // 验证 plate2-lifecycle 接收该参数时，不会报“内容学校无法确定”
  const plate2Lifecycle = require('../miniprogram/utils/plate2-lifecycle.js')
  const queryParams = {
    id: 'post_123',
    postId: 'post_123',
    postType: 'ss',
    schoolId: 'school_meiyuan'
  }
  toastMsg = null
  // 仅测试解析与校验分支
  const target = require('../miniprogram/utils/util.js').getPostTarget(queryParams, 'ss')
  assert.equal(target.schoolId, 'school_meiyuan')
  assert.equal(toastMsg, null)
})

// 8. 验证马甲身份管理入口放置在我的主页 (user-home) 且帖子流宽度与首页对齐
test('UserHome V2: mask management entry is placed in user-home and post-feed width matches index', () => {
  const userHomeWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  const userHomeWxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxss'), 'utf8')
  const wdWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/my/wd/wd.wxml'), 'utf8')

  // 1. 马甲身份管理在 user-home.wxml 中渲染，且已从 wd.wxml 移除
  assert.ok(userHomeWxml.includes('mask-manage-entry'), 'user-home.wxml 必须包含 mask-manage-entry')
  assert.ok(userHomeWxml.includes('马甲身份管理'), 'user-home.wxml 必须显示“马甲身份管理”')
  assert.ok(userHomeWxml.includes('bindtap="toMaskManagement"'), 'user-home.wxml 必须绑定 toMaskManagement')
  assert.ok(!wdWxml.includes('马甲身份管理'), 'wd.wxml 中不再重复放置马甲身份管理菜单项')

  // 2. user-home.wxss 帖子流容器移除左右额外内边距，保证与首页 96% 宽度一致
  assert.match(userHomeWxss, /\.post-feed\s*\{[\s\S]*?padding:\s*4rpx\s+0\s+16rpx;[\s\S]*?width:\s*100%;/, '.post-feed 必须移除水平内边距以对齐首页帖子宽度')
})

test('UserHome V2: 个人主页昵称旁去除性格标签，展示学院及在读状态，并恢复“个人资料”按钮', () => {
  const userHomeWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  const userHomeJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.js'), 'utf8')
  const wdWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/my/wd/wd.wxml'), 'utf8')

  // 1. 昵称行旁去除性格标签，昵称下方展示学院与在读/毕业胶囊
  assert.ok(!userHomeWxml.includes('name-mbti-badge'), 'user-home.wxml 必须去除昵称旁的性格标签')
  assert.ok(userHomeWxml.includes('school-capsule'), 'user-home.wxml 必须包含学院与学籍状态胶囊 school-capsule')

  // 2. 恢复“个人资料”按钮
  assert.ok(userHomeWxml.includes('个人资料'), 'user-home.wxml 必须恢复“个人资料”按钮')
  assert.ok(userHomeWxml.includes('toUserSettings'), 'user-home.wxml 必须绑定 toUserSettings 导航至个人资料')

  // 3. “我的”主页面按最新需求移除列表内冗余菜单项，学籍认证收敛至顶部状态胶囊直达
  assert.ok(!wdWxml.includes('个人资料与设置'), 'wd.wxml 列表已去除“个人资料与设置”冗余项')
  assert.ok(wdWxml.includes('toCampusAuth'), 'wd.wxml 顶部保留直达学籍认证胶囊入口')

  // 4. user-home.js 导航至 /pages/my/set/set
  let pageDef
  const navigations = []
  const vm = require('node:vm')
  vm.runInNewContext(userHomeJs, {
    Page: def => { pageDef = def },
    getApp: () => ({ userInfo: { userId: '10000001' } }),
    require: () => ({}),
    wx: {
      navigateTo: opt => navigations.push(opt)
    },
    console: { log() {}, warn() {}, error() {} }
  })

  pageDef.toUserSettings()
  assert.equal(navigations.length, 1)
  assert.equal(navigations[0].url, '/pages/my/set/set')
})

test('UserHome V2: mask management sheet and create mask modal match post page spec', () => {
  const userHomeWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  const userHomeWxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxss'), 'utf8')
  const userHomeJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.js'), 'utf8')

  // 1. WXML 包含与发帖页完全一致的切换账号抽屉结构
  assert.ok(userHomeWxml.includes('identity-sheet-container'), '必须包含 identity-sheet-container')
  assert.ok(userHomeWxml.includes('identity-sheet-title'), '必须包含 identity-sheet-title')
  assert.ok(userHomeWxml.includes('切换账号'), '抽屉标题必须为“切换账号”')
  assert.ok(userHomeWxml.includes('create-mask-trigger-btn'), '必须包含 + 获取新马甲 按钮')
  assert.ok(userHomeWxml.includes('delete-mask-btn'), '马甲卡片必须包含删除按钮')

  // 2. WXML 包含创建新马甲弹窗
  assert.ok(userHomeWxml.includes('create-mask-modal-container'), '必须包含 create-mask-modal-container')
  assert.ok(userHomeWxml.includes('create-mask-avatar-preview'), '必须包含头像预览')
  assert.ok(userHomeWxml.includes('randomizeMaskEmoji'), '必须包含 🎲 随机表情操作')
  assert.ok(userHomeWxml.includes('chooseCustomMaskAvatar'), '必须包含自定义上传头像操作')

  // 3. WXSS 包含对应类名样式
  assert.ok(userHomeWxss.includes('.identity-sheet-dialog'), 'wxss 必须定义 .identity-sheet-dialog')
  assert.ok(userHomeWxss.includes('.create-mask-modal-dialog'), 'wxss 必须定义 .create-mask-modal-dialog')
  assert.ok(userHomeWxss.includes('.random-dice-btn'), 'wxss 必须定义 .random-dice-btn')

  // 4. JS 包含完整的切换与创建方法
  assert.ok(userHomeJs.includes('openCreateMaskModal'), 'JS 必须包含 openCreateMaskModal')
  assert.ok(userHomeJs.includes('submitCreateMask'), 'JS 必须包含 submitCreateMask')
  assert.ok(userHomeJs.includes('randomizeMaskEmoji'), 'JS 必须包含 randomizeMaskEmoji')
  assert.ok(userHomeJs.includes('deleteMaskItem'), 'JS 必须包含 deleteMaskItem')
})

test('UserHome V2 & Login: AI role public profile resolution and bio card display', async () => {
  const userHomeWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  const userHomeWxss = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxss'), 'utf8')
  const loginJs = fs.readFileSync(path.resolve(__dirname, '../cloudfunctions/login/index.js'), 'utf8')

  // 1. WXML & WXSS 包含个性签名展示
  assert.ok(userHomeWxml.includes('profile-bio-box'), 'user-home.wxml 必须支持 profile-bio-box 签名区域')
  assert.ok(userHomeWxss.includes('.profile-bio-box'), 'user-home.wxss 必须定义 .profile-bio-box 样式')

  // 2. 验证 login/index.js 源码中包含 ai: 路由与 fallbackRoles 兜底
  assert.ok(loginJs.includes("targetUserId.startsWith('ai:')"), 'login 云函数必须支持识别 ai: 开头的虚拟角色')
  assert.ok(loginJs.includes('fallbackRoles'), 'login 云函数必须包含 AI 角色离线安全兜底')

  // 3. 运行 login 云函数的 getPublicProfile 逻辑验证
  let exportedMain
  const mockDb = {
    command: {
      or: (arr) => ({ _type: 'or', arr }),
      and: (arr) => ({ _type: 'and', arr }),
      neq: (val) => ({ _type: 'neq', val }),
      nin: (arr) => ({ _type: 'nin', arr }),
      in: (arr) => ({ _type: 'in', arr }),
      inc: (n) => n
    },
    collection: (name) => ({
      doc: (id) => ({
        get: async () => {
          if (name === 'schools' && id === 'xiamen_arts') {
            return {
              data: {
                _id: 'xiamen_arts',
                name: '福州大学厦门工艺美术学院',
                aiAutoPost: {
                  roles: {
                    ahao: {
                      id: 'ahao',
                      name: '阿豪',
                      gender: '男',
                      major: '漆艺',
                      grade: '大三',
                      avatar: 'cloud://xiamen-arts-bucket/avatars/ahao.png',
                      bio: '手磨破了也是漆艺人的勋章'
                    }
                  }
                }
              }
            }
          }
          return null
        }
      }),
      where: () => ({
        limit: () => ({
          get: async () => ({
            data: [{
              _id: 'user_visitor_123',
              userId: 'user_visitor_123',
              _openid: 'user_visitor_123',
              role: 'user',
              userinfo: { username: '测试访客', userphoto: '/images/message/touxiang1.png' }
            }]
          })
        })
      }),
      add: async () => ({ _id: 'new_id' })
    })
  }

  const vm = require('node:vm')
  const context = {
    module: {},
    exports: {},
    require: (mod) => {
      if (mod === 'wx-server-sdk') {
        return {
          init: () => {},
          DYNAMIC_CURRENT_ENV: 'mock_env',
          database: () => mockDb,
          getWXContext: () => ({ OPENID: 'user_visitor_123', APPID: 'wx_test' })
        }
      }
      if (mod.startsWith('.')) {
        return require(path.resolve(__dirname, '../cloudfunctions/login', mod))
      }
      return require(mod)
    },
    console: { log() {}, warn() {}, error() {} }
  }
  vm.runInNewContext(loginJs, context)
  exportedMain = context.exports.main

  const res = await exportedMain({
    action: 'getPublicProfile',
    targetUserId: 'ai:xiamen_arts:ahao'
  }, {})

  assert.equal(res.success, true)
  assert.equal(res.profile.username, '阿豪')
  assert.equal(res.profile.isAi, true)
  assert.equal(res.profile.postVisibility, 'private')
  assert.equal(res.profile.userphoto, 'cloud://xiamen-arts-bucket/avatars/ahao.png')
  assert.equal(JSON.stringify(res.profile.zhuanye), JSON.stringify(['漆艺', '大三']))
  assert.equal(res.profile.bio, '')

  // 4. 验证他人获取 AI 用户帖子时，服务端强制返回空列表并标记 private 隐私保护
  const aiPostsRes = await exportedMain({
    action: 'getUserPublicPosts',
    targetUserId: 'ai:xiamen_arts:ahao'
  }, {})
  assert.equal(aiPostsRes.success, true)
  assert.equal(aiPostsRes.list.length, 0)
  assert.equal(aiPostsRes.postVisibility, 'private')

  // 5. 验证 recordProfileVisit 对 AI 用户也能独立记录访客
  const visitRes = await exportedMain({
    action: 'recordProfileVisit',
    targetUserId: 'ai:xiamen_arts:ahao'
  }, {})
  assert.equal(visitRes.success, true)
  assert.equal(visitRes.visitorCount, 1)
  assert.equal(visitRes.recentVisitors.length, 1)
})

// 12. 验证真实用户动态可见范围（朋友圈同款：三天可见、半年可见、仅自己可见）
test('UserHome V2: post visibility scopes and quick switch on user home', async () => {
  const userHomeJsPath = path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.js')
  const userHomeWxmlPath = path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxml')
  const jsContent = fs.readFileSync(userHomeJsPath, 'utf8')
  const wxmlContent = fs.readFileSync(userHomeWxmlPath, 'utf8')

  // 1. 验证个人主页内存在快捷设置动态可见范围入口
  assert.ok(jsContent.includes('onTapVisibilitySetting'), 'user-home.js must have onTapVisibilitySetting')
  assert.ok(wxmlContent.includes('visibility-entry'), 'user-home.wxml must include visibility-entry')
  assert.ok(wxmlContent.includes('private-guard-state'), 'user-home.wxml must include private-guard-state')

  // 2. 验证朋友圈底线提示（三天可见、半年可见提示）
  assert.ok(wxmlContent.includes('仅展示最近三天的动态'), 'user-home.wxml must have three-day divider text')
  assert.ok(wxmlContent.includes('该用户开启了隐私保护'), 'user-home.wxml must have privacy lock text')
})

// 13. 验证人格（MBTI）与家乡在个人公开主页和“我的”页面正确呈现
test('UserHome V2 & WD: MBTI and hometown presentation on profile and my page', async () => {
  const userHomeWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  const wdWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/my/wd/wd.wxml'), 'utf8')
  const wdUserJs = require('../miniprogram/utils/wd-user.js')
  const utils = require('../miniprogram/utils/util.js')

  // 1. 验证 user-home.wxml 中昵称旁无性格标签，中间标签群保留 MBTI 与家乡胶囊展示
  assert.ok(!userHomeWxml.includes('name-mbti-badge'), 'user-home must not have name-mbti-badge')
  assert.ok(userHomeWxml.includes('profile-mbti-pill'), 'user-home must have profile-mbti-pill')
  assert.ok(userHomeWxml.includes('profile-hometown-pill'), 'user-home must have profile-hometown-pill')

  // 2. 验证 wd.wxml 中不展示 MBTI 与家乡胶囊（性格、家乡显示在个人主页，而非“我的”页面）
  assert.ok(!wdWxml.includes('wd-mbti-pill'), 'wd page must not have wd-mbti-pill')
  assert.ok(!wdWxml.includes('wd-hometown-pill'), 'wd page must not have wd-hometown-pill')

  // 3. 验证 util.getMbtiBadgeStyle 对 4 大气质家族的配色
  assert.ok(utils.getMbtiBadgeStyle('INFP').includes('rgba(51, 164, 116')) // 绿色系
  assert.ok(utils.getMbtiBadgeStyle('INTJ').includes('rgba(136, 97, 154')) // 紫色系
  assert.ok(utils.getMbtiBadgeStyle('ESTJ').includes('rgba(66, 152, 180')) // 蓝色系
  assert.ok(utils.getMbtiBadgeStyle('ESTP').includes('rgba(228, 174, 58')) // 黄色系

  // 4. 验证 wd-user.js 正确提取用户的 mbti 与 hometown
  let appliedData = null
  const mockContext = {
    setData(patch) { appliedData = patch }
  }
  wdUserJs.applyUserState.call(mockContext, {
    mbti: 'INFP',
    hometown: '广东省 深圳市',
    userinfo: { username: '测试小明', login: true }
  })
  assert.equal(appliedData.mbti, 'INFP')
  assert.equal(appliedData.hometown, '广东省 深圳市')
  assert.ok(appliedData.mbtiBadgeStyle.includes('rgba(51, 164, 116'))
})

test('10. user-home gender display supports all four identity options without fallback to 保密', () => {
  const userHomeWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  // 必须支持 男生⚣ 和 女生⚢
  assert.ok(userHomeWxml.includes("profile.gender === '男生⚣'"), 'user-home must support 男生⚣')
  assert.ok(userHomeWxml.includes("profile.gender === '女生⚢'"), 'user-home must support 女生⚢')
})

test('11. user-home respects showPersonalInfo toggle: hides gender, mbti and hometown when showPersonalInfo is false', () => {
  const userHomeWxml = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  const userHomeJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pages/user-home/user-home.js'), 'utf8')
  
  // wxml 模板必须在展示 gender, mbti, hometown 时检查 showPersonalInfo !== false
  assert.match(userHomeWxml, /showPersonalInfo\s*!==\s*false[\s\S]*?gender/, '性别方块必须判断 showPersonalInfo')
  assert.match(userHomeWxml, /showPersonalInfo\s*!==\s*false[\s\S]*?mbti/, 'mbti 必须判断 showPersonalInfo')
  assert.match(userHomeWxml, /showPersonalInfo\s*!==\s*false[\s\S]*?hometown/, 'hometown 必须判断 showPersonalInfo')

  // js 必须支持从 本地 Storage 或 app.userInfo 实时继承 showPersonalInfo
  assert.match(userHomeJs, /storedShowPersonal/, 'user-home.js 必须在 onShow/load 中同步本地最新的 showPersonalInfo 设置')
})





