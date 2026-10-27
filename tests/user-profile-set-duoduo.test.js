const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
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
  assert.ok(wxml.includes('修改个人资料卡片'))
  assert.ok(wxml.includes('展示个人信息'))
  assert.ok(wxml.includes('个人主页展示 ID'))

  // Core bindings (custom avatar & nickname)
  assert.ok(wxml.includes('bindtap="chooseCustomAvatar"'))
  assert.ok(wxml.includes('bindtap="openNicknameModal"'))
  assert.ok(wxml.includes('bindchange="onTogglePersonalInfo"'))
  assert.ok(wxml.includes('bindchange="onToggleShowId"'))
  assert.ok(wxml.includes('bindtap="openEditDetailModal"'))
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
    getApp: () => ({ userInfo: { userinfo: { username: '测试' } } }),
    require: name => {
      if (name.includes('util')) return {}
      if (name.includes('school-selector')) return { getActiveSchools: () => [] }
      if (name.includes('user-service')) return { ensureUser: async () => ({}) }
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

  // 3. Modal open / close
  pageDef.openEditDetailModal.call(ctx)
  assert.equal(ctx.data.showEditDetailModal, true)
  pageDef.closeEditDetailModal.call(ctx)
  assert.equal(ctx.data.showEditDetailModal, false)

  // 4. Custom nickname dialog
  pageDef.openNicknameModal.call(ctx)
  assert.equal(ctx.data.showNicknameModal, true)
  pageDef.onNicknameInput.call(ctx, { detail: { value: '邱志杰' } })
  assert.equal(ctx.data.tempNickname, '邱志杰')
  pageDef.saveCustomNickname.call(ctx)
  assert.equal(ctx.data.nickname, '邱志杰')
  assert.equal(ctx.data.showNicknameModal, false)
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
        setCachedSelfContact: () => {}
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
      schoolId: 'tjarts',
      selectedSchoolName: '天津美术学院',
      // multiIndex保持默认[0, 0]，即未选学院和年级
      multiIndex: [0, 0]
    },
    setData(patch) { Object.assign(this.data, patch) },
    getSelectedMajor: pageDef.getSelectedMajor,
    validateFirstRegistrationQuiz: pageDef.validateFirstRegistrationQuiz
  }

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

