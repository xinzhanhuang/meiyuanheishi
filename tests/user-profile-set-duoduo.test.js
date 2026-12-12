const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const sharedIdentity = require('../cloudfunctions/login/lib/identity')
const vm = require('node:vm')

const setJsonPath = path.resolve(__dirname, '../miniprogram/pages/my/set/set.json')
const setWxmlPath = path.resolve(__dirname, '../miniprogram/pages/my/set/set.wxml')
const setWxssPath = path.resolve(__dirname, '../miniprogram/pages/my/set/set.wxss')
const setJsPath = path.resolve(__dirname, '../miniprogram/pages/my/set/set.js')

test('1. set.json matches DuoDuo personal info navigation bar', () => {
  const jsonContent = JSON.parse(fs.readFileSync(setJsonPath, 'utf8'))
  assert.equal(jsonContent.navigationBarTitleText, '个人信息')
  assert.equal(jsonContent.navigationBarBackgroundColor, '#5a85ea')
  assert.equal(jsonContent.navigationBarTextStyle, 'white')
})

test('2. set.wxml contains DuoDuo 1:1 list cells and switchers', () => {
  const wxml = fs.readFileSync(setWxmlPath, 'utf8')
  // Group 1
  assert.ok(wxml.includes('头像'))
  assert.ok(wxml.includes('昵称'))
  assert.ok(wxml.includes('学校'))
  assert.ok(wxml.includes('手机号'))
  assert.ok(wxml.includes('校园认证'))
  assert.ok(wxml.includes('数字 ID'))

  // Group 2
  assert.ok(wxml.includes('个人意识代码'))
  assert.ok(wxml.includes('展示个人信息'))
  assert.ok(wxml.includes('个人主页展示 ID'))

  // Core bindings (native chooseAvatar & inline nickname)
  assert.ok(wxml.includes('open-type="chooseAvatar" bindchooseavatar="onChooseAvatar"'))
  assert.ok(wxml.includes('type="nickname"'))
  assert.ok(wxml.includes('bindchange="onTogglePersonalInfo"'))
  assert.ok(wxml.includes('bindchange="onToggleShowId"'))
  assert.ok(wxml.includes('bindtap="openConsciousnessCodePage"'))
})

test('3. set.wxss has DuoDuo card group, cells, avatar and switcher styling', () => {
  const wxss = fs.readFileSync(setWxssPath, 'utf8')
  assert.ok(wxss.includes('.duo-card-group'))
  assert.ok(wxss.includes('.duo-cell-item'))
  assert.ok(wxss.includes('.duo-cell-label'))
  assert.ok(wxss.includes('.duo-avatar-img'))
  assert.ok(wxss.includes('.duo-switch'))
  assert.ok(wxss.includes('.duo-primary-save-btn'))
  assert.ok(wxss.includes('.duo-modal-mask'))
  assert.ok(wxss.includes('.duo-modal-box'))
})

test('4. set.js methods handle switch toggles, custom nickname and modal lifecycle', () => {
  const setJs = fs.readFileSync(setJsPath, 'utf8')
  let pageDef
  const cloudCalls = []

  vm.runInNewContext(setJs, {
    Page: def => { pageDef = def },
    setTimeout,
    clearTimeout,
    getApp: () => ({ userInfo: { userinfo: { username: '测试' } } }),
    require: name => {
      if (name.includes('util')) return {}
      if (name.includes('school-selector')) return { getActiveSchools: () => [] }
      if (name.includes('user-service')) return {
        ensureUser: async () => ({}),
        updateProfile: async (patch) => {
          cloudCalls.push({ name: 'login', data: { action: 'updateProfile', profile: patch } })
          return { success: true }
        },
        runUserAction: async (action, data) => {
          cloudCalls.push({ name: 'login', data: { action, ...data } })
          return { success: true }
        }
      }
      if (name.includes('referral-service')) return {}
      if (name.includes('config-service')) return { getClientConfig: async () => ({ system: { about: {} } }) }
      return {}
    },
    wx: {
      cloud: {
        callFunction: opt => {
          cloudCalls.push(opt)
          return Promise.resolve({ result: { success: true } })
        }
      },
      showToast: () => {}
    },
    console: { log() {}, warn() {}, error() {} }
  })

  const ctx = {
    data: { ...pageDef.data },
    setData(patch) { Object.assign(this.data, patch) }
  }

  // 1. Toggle personal info
  pageDef.onTogglePersonalInfo.call(ctx, { detail: { value: false } })
  assert.equal(ctx.data.showPersonalInfo, false)
  assert.equal(cloudCalls.length, 1)
  assert.equal(cloudCalls[0].data.profile.showPersonalInfo, false)

  // 2. Toggle show ID
  pageDef.onToggleShowId.call(ctx, { detail: { value: false } })
  assert.equal(ctx.data.showIdOnProfile, false)
  assert.equal(cloudCalls.length, 2)
  assert.equal(cloudCalls[1].data.profile.showIdOnProfile, false)

  // 3. Consciousness code page entry navigation
  let navigatedUrl = ''
  const origNav = pageDef.openConsciousnessCodePage
  assert.equal(typeof origNav, 'function')

  // 4. Inline nickname editing
  ctx.autoSaveProfile = pageDef.autoSaveProfile
  pageDef.onNicknameDirectInput.call(ctx, { detail: { value: '邱志杰' } })
  assert.equal(ctx.data.nickname, '邱志杰')
  pageDef.onNicknameBlur.call(ctx, { detail: { value: '邱志杰' } })
  assert.equal(ctx.data.nickname, '邱志杰')
})

test('5. login cloudfunction saves showPersonalInfo & showIdOnProfile and redacts on getPublicProfile', async () => {
  const loginIndexSource = fs.readFileSync(path.resolve(__dirname, '../cloudfunctions/login/index.js'), 'utf8')
  const dbData = {
    users: [
      {
        _id: 'u-1',
        _openid: 'openid-1',
        userId: '10000001',
        username: '张同学',
        schoolId: 'tjarts',
        zhuanye: ['造型艺术学院', '2024级'],
        showPersonalInfo: true,
        showIdOnProfile: true
      },
      {
        _id: 'user_doc_2',
        _openid: 'openid-other',
        userId: '10000002',
        username: '访客同学',
        userphoto: '/images/user/default-avatar.png'
      }
    ]
  }

  const db = {
    command: {
      or: (...args) => ({ $or: Array.isArray(args[0]) ? args[0] : args }),
      in: arr => ({ $in: arr })
    },
    collection: name => {
      const rows = dbData[name] || []
      return {
        add: async ({ data }) => {
          const doc = Object.assign({ _id: 'doc_' + Date.now() }, data)
          rows.push(doc)
          return { _id: doc._id }
        },
        doc: id => ({
          get: async () => ({ data: rows.find(r => r._id === id || r.userId === id) }),
          update: async ({ data }) => {
            const found = rows.find(r => r._id === id || r.userId === id)
            if (found) Object.assign(found, data)
            return { stats: { updated: 1 } }
          }
        }),
        where: query => ({
          limit: () => ({
            get: async () => {
              const matched = rows.filter(r => {
                if (query._openid) return r._openid === query._openid
                if (query.$or) {
                  return query.$or.some(sub => Object.keys(sub).every(k => r[k] === sub[k]))
                }
                return Object.keys(query).every(k => r[k] === query[k])
              })
              return { data: matched }
            }
          })
        })
      }
    }
  }

  let callerOpenid = 'openid-1'
  const cloud = {
    init: () => {},
    DYNAMIC_CURRENT_ENV: 'test',
    database: () => db,
    getWXContext: () => ({ OPENID: callerOpenid })
  }

  let handler
  vm.runInNewContext(loginIndexSource, {
    cloud,
    exports: { set main(fn) { handler = fn } },
    require: name => {
      if (name === 'wx-server-sdk') return cloud
      if (name === './lib/identity') return sharedIdentity
      if (name.includes('referral')) return { pendingReferral: () => null, settlePendingReferral: async () => ({}) }
      if (name.includes('identity')) return { newUserId: () => '10000002', newUserDocumentId: () => 'doc-x' }
      return {}
    },
    console: { log() {}, warn() {}, error() {} }
  })

  // 1. 本人关闭 showPersonalInfo 和 showIdOnProfile
  const updateRes = await handler({
    action: 'updateProfile',
    profile: {
      showPersonalInfo: false,
      showIdOnProfile: false
    }
  })
  assert.equal(updateRes.success, true)
  assert.equal(dbData.users[0].showPersonalInfo, false)
  assert.equal(dbData.users[0].showIdOnProfile, false)

  // 2. 本人查看自己公开主页：displayId 与学校年级已按开关隐藏，userId 保留供后台识别
  callerOpenid = 'openid-1'
  const selfProfile = await handler({
    action: 'getPublicProfile',
    targetUserId: '10000001'
  })
  assert.equal(selfProfile.profile.isSelf, true)
  assert.equal(selfProfile.profile.userId, '10000001')
  assert.equal(selfProfile.profile.displayId, '') // 按开关隐藏
  assert.equal(selfProfile.profile.showIdOnProfile, false)
  assert.equal(selfProfile.profile.showPersonalInfo, false)
  assert.equal(selfProfile.profile.schoolId, '')
  assert.equal(selfProfile.profile.zhuanye.length, 0)

  // 3. 他人查看该用户主页：同样完全隐藏
  callerOpenid = 'openid-other'
  const visitorProfile = await handler({
    action: 'getPublicProfile',
    targetUserId: '10000001'
  })
  assert.equal(visitorProfile.profile.isSelf, false)
  assert.equal(visitorProfile.profile.displayId, '') // 隐藏展示ID
  assert.equal(visitorProfile.profile.schoolId, '') // 隐藏学校年级
  assert.equal(visitorProfile.profile.zhuanye.length, 0)
})

test('6. set.js tijiao seamlessly saves without blocking on school or major selection', async () => {
  const setJs = fs.readFileSync(setJsPath, 'utf8')
  let pageDef
  const cloudCalls = []
  const toastCalls = []

  const mockApp = {
    homeSchoolId: 'tjarts',
    currentSchoolId: 'tjarts',
    userInfo: {
      schoolId: 'tjarts',
      homeSchoolId: 'tjarts',
      registrationCompleted: true,
      userinfo: {
        username: '邱志杰',
        gender: '男生♂'
      }
    },
    consumePendingPostTarget: () => null
  }

  vm.runInNewContext(setJs, {
    Page: def => { pageDef = def },
    getApp: () => mockApp,
    require: name => {
      if (name.includes('util')) return { getPostTargetUrl: () => '/pages/index/index' }
      if (name.includes('school-selector')) return {
        getActiveSchools: () => [{ id: 'tjarts', name: '天津美术学院' }],
        validateSchoolSelection: () => ({ valid: true, schoolId: 'tjarts' })
      }
      if (name.includes('user-service')) return {
        ensureUser: async () => ({ _id: 'u-1', schoolId: 'tjarts', registrationCompleted: true }),
        setCachedSelfContact: () => {},
        updateProfile: async (patch) => {
          cloudCalls.push({ name: 'login', data: { action: 'updateProfile', profile: patch } })
          return { success: true }
        },
        runUserAction: async (action, data) => {
          cloudCalls.push({ name: 'login', data: { action, ...data } })
          return { success: true }
        }
      }
      if (name.includes('referral-service')) return { pending: () => ({}) }
      if (name.includes('config-service')) return { getClientConfig: async () => ({ system: { about: {} } }) }
      return {}
    },
    wx: {
      cloud: {
        callFunction: opt => {
          cloudCalls.push(opt)
          return Promise.resolve({ result: { success: true } })
        }
      },
      showLoading: () => {},
      hideLoading: () => {},
      showToast: opt => { toastCalls.push(opt) },
      showModal: () => {},
      switchTab: () => {},
      navigateTo: () => {}
    },
    console: { log() {}, warn() {}, error() {} }
  })

  const ctx = {
    data: {
      ...pageDef.data,
      nickname: '邱志杰',
      gender: '男生♂',
      tx: 'cloud://test-avatar.png',
      phone: '13800138000',
      schoolId: 'tjarts',
      selectedSchoolName: '天津美术学院',
      isSchoolLocked: true,
      // multiIndex保持默认[0, 0]，即未选学院和年级
      multiIndex: [0, 0]
    },
    setData(patch) { Object.assign(this.data, patch) },
    getSelectedMajor: pageDef.getSelectedMajor,
    validateFirstRegistrationQuiz: pageDef.validateFirstRegistrationQuiz,
    _doSubmitProfile: pageDef._doSubmitProfile,
    openSubmitConfirmModal: pageDef.openSubmitConfirmModal,
    clearSubmitConfirmTimer: pageDef.clearSubmitConfirmTimer
  }

  // 模拟已注册用户修改资料直接提交（跳过首次 3 秒绑定确认）
  ctx.data.registrationCompleted = true

  // 1. 测试未选学院年级时 getSelectedMajor 返回空数组，不包含“请选择学院”
  const major = pageDef.getSelectedMajor.call(ctx)
  assert.equal(major.length, 0)

  // 2. 模拟点击保存修改
  pageDef.tijiao.call(ctx)

  // 等待可能存在的异步微任务
  await new Promise(r => setImmediate(r))

  // 验证成功调用 updateProfile，且未被“请选择学院和年级”拦截
  assert.equal(cloudCalls.length, 1)
  assert.equal(cloudCalls[0].name, 'login')
  assert.equal(cloudCalls[0].data.action, 'updateProfile')
  assert.equal(cloudCalls[0].data.schoolId, 'tjarts')
  assert.equal(cloudCalls[0].data.profile.username, '邱志杰')
  assert.equal(cloudCalls[0].data.registrationCompleted, true)

  // 验证 toast 是保存成功，而不是报错拦截
  const successToast = toastCalls.find(t => t.title === '保存成功')
  assert.ok(successToast, '应弹出保存成功提示')
  const errorToast = toastCalls.find(t => t.title && t.title.includes('请选择学院'))
  assert.equal(errorToast, undefined, '绝不应弹出请选择学院拦截')
})

test('7. set page links to standalone consciousness-code page and auto-saves inline nickname', async () => {
  const wxml = fs.readFileSync(setWxmlPath, 'utf8')
  const setJs = fs.readFileSync(setJsPath, 'utf8')

  // 1. 验证 WXML：入口跳转独立个人意识代码页，彻底移除旧资料抽屉与旧 MBTI 控件
  assert.ok(wxml.includes('openConsciousnessCodePage'))
  assert.ok(wxml.includes('profileCardSummary'))
  assert.equal(wxml.includes('showEditDetailModal'), false, '不应残留已下线的旧详细资料弹窗')
  assert.equal(wxml.includes('onMbtiChange'), false, '不应残留已下线的旧 MBTI 选择器')
  assert.equal(wxml.includes('openDepartmentOptions'), false, '不应残留学院选择事件')
  assert.equal(wxml.includes('openGradeOptions'), false, '不应残留年级选择事件')

  // 验证 WXML：底部具备“提交保存”二次确认按钮
  assert.equal(wxml.includes('提交保存'), true, '页面底部应包含提交保存按钮')
  assert.equal(wxml.includes('duo-primary-save-btn'), true, '页面应渲染保存按钮元素')

  // 2. 验证 JS 逻辑：昵称失去焦点立即自动保存，个人意识代码入口正确跳转
  let pageDef
  const cloudCalls = []
  let jumpedUrl = ''
  vm.runInNewContext(setJs, {
    Page: def => { pageDef = def },
    getApp: () => ({
      userInfo: {
        schoolId: 'tjarts',
        userinfo: { username: '新同学' }
      },
      consumePendingPostTarget: () => null
    }),
    require: name => {
      if (name.includes('util')) return {}
      if (name.includes('school-selector')) return { getActiveSchools: () => [] }
      if (name.includes('consciousness-code-service')) return { MAX_SELECT_COUNT: 30, getUserCodeIds: () => [] }
      if (name.includes('user-service')) return {
        ensureUser: async () => ({}),
        updateProfile: async (patch) => {
          cloudCalls.push({ name: 'login', data: { action: 'updateProfile', profile: patch } })
          return { success: true }
        },
        runUserAction: async (action, data) => {
          cloudCalls.push({ name: 'login', data: { action, ...data } })
          return { success: true }
        }
      }
      if (name.includes('referral-service')) return {}
      if (name.includes('config-service')) return { getClientConfig: async () => ({ system: { about: {} } }) }
      return {}
    },
    wx: {
      cloud: {
        callFunction: opt => {
          cloudCalls.push(opt)
          return Promise.resolve({ result: { success: true } })
        }
      },
      showLoading: () => {},
      hideLoading: () => {},
      showToast: () => {},
      navigateTo: ({ url }) => { jumpedUrl = url }
    },
    console: { log() {}, warn() {}, error() {} }
  })

  const ctx = {
    data: { ...pageDef.data, gender: '女生♀' },
    setData(patch) { Object.assign(this.data, patch) },
    autoSaveProfile: pageDef.autoSaveProfile,
    getSelectedMajor: pageDef.getSelectedMajor
  }

  pageDef.openConsciousnessCodePage.call(ctx)
  assert.equal(jumpedUrl, '/pages/my/consciousness-code/consciousness-code')

  pageDef.onNicknameBlur.call(ctx, { detail: { value: '梅院学长' } })
  assert.equal(ctx.data.nickname, '梅院学长')
  assert.equal(cloudCalls.length, 1)
  assert.equal(cloudCalls[0].data.action, 'updateProfile')
  assert.equal(cloudCalls[0].data.profile.username, '梅院学长')
})

test('8. set.js correctly loads showPersonalInfo & showIdOnProfile according to user actual settings', async () => {
  const setJs = fs.readFileSync(setJsPath, 'utf8')
  let pageDef
  const storage = {
    USER_PRIVACY_SHOW_PERSONAL_INFO: false,
    USER_PRIVACY_SHOW_ID: false
  }

  const mockApp = {
    userInfo: {
      userId: 'u_1001',
      showPersonalInfo: false,
      showIdOnProfile: false,
      userinfo: {
        username: '真实用户',
        showPersonalInfo: false,
        showIdOnProfile: false
      }
    },
    homeSchoolId: 'tjarts'
  }

  vm.runInNewContext(setJs, {
    Page: def => { pageDef = def },
    getApp: () => mockApp,
    require: name => {
      if (name.includes('util')) return {}
      if (name.includes('school-selector')) return { getActiveSchools: () => [] }
      if (name.includes('user-service')) return {
        ensureUser: async () => ({
          _id: 'doc_1',
          userId: 'u_1001',
          showPersonalInfo: false,
          showIdOnProfile: false,
          userinfo: { username: '真实用户', showPersonalInfo: false, showIdOnProfile: false }
        }),
        getSelfContact: async () => '13800000000',
        updateProfile: async () => ({ success: true }),
        runUserAction: async () => ({ success: true })
      }
      if (name.includes('referral-service')) return {}
      if (name.includes('config-service')) return { getClientConfig: async () => ({ system: { about: {} } }) }
      return {}
    },
    wx: {
      getStorageSync: k => storage[k],
      setStorageSync: (k, v) => { storage[k] = v },
      showToast: () => {}
    },
    console: { log() {}, warn() {}, error() {} }
  })

  const ctx = {
    data: { ...pageDef.data },
    setData(patch) { Object.assign(this.data, patch) },
    syncSelectedSchool() {},
    checkRegistrationStatus: pageDef.checkRegistrationStatus,
    loadSchools() {},
    autoSaveProfile: pageDef.autoSaveProfile
  }

  // 1. 验证 onLoad 立即按用户设置（false）秒开填充，不再写死 true
  pageDef.onLoad.call(ctx, {})
  assert.equal(ctx.data.showPersonalInfo, false)
  assert.equal(ctx.data.showIdOnProfile, false)

  // 2. 验证 checkRegistrationStatus 云端返回并正确设置 false
  await ctx.checkRegistrationStatus()
  assert.equal(ctx.data.showPersonalInfo, false)
  assert.equal(ctx.data.showIdOnProfile, false)

  // 3. 验证拨动开关保存至 true 并更新 storage
  pageDef.onTogglePersonalInfo.call(ctx, { detail: { value: true } })
  assert.equal(ctx.data.showPersonalInfo, true)
  assert.equal(storage.USER_PRIVACY_SHOW_PERSONAL_INFO, true)
  assert.equal(mockApp.userInfo.showPersonalInfo, true)
})

test('9. set page legacy edit detail drawer and mbti styles are removed', () => {
  const wxml = fs.readFileSync(setWxmlPath, 'utf8')
  const wxss = fs.readFileSync(setWxssPath, 'utf8')

  assert.doesNotMatch(wxml, /class="duo-drawer-panel"/, '旧详细资料半屏抽屉已迁移至独立页并彻底清理')
  assert.doesNotMatch(wxss, /\.duo-drawer-panel\b/, 'set.wxss 不得残留已废弃的 .duo-drawer-panel 样式')
  assert.doesNotMatch(wxss, /\.duo-mbti-badge\b/, 'set.wxss 不得残留已废弃的 .duo-mbti-badge 样式')
})




