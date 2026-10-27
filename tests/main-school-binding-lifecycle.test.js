const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

const storage = new Map()
global.wx = {
  getStorageSync: key => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: key => storage.delete(key),
  showLoading: () => {},
  hideLoading: () => {},
  showToast: () => {},
  showModal: () => {},
  reLaunch: () => {},
  navigateBack: () => {},
  navigateTo: () => {}
}

const schools = require('../miniprogram/config/schools')
const schoolContext = require('../miniprogram/services/school-context-service')
const schoolSelector = require('../miniprogram/services/school-selector-service')
const { errorMessage } = require('../miniprogram/utils/cloud-call')

const catalog = [
  { id: 'tjarts', name: '天津美术学院', shortName: '天美', status: 'active' },
  { id: 'buaa', name: '北京航空航天大学', shortName: '北航', status: 'active' },
  { id: 'prep_school', name: '筹备艺术学院', shortName: '筹备校', status: 'preparing' }
]

test('主学校绑定链路 1：首次绑定常驻主学校成功，且浏览校区保持独立', async () => {
  storage.clear()
  schools.setSchoolCatalog(catalog)

  let cloudCalled = false
  let boundSchoolId = ''

  const app = {
    schools: schools.getSchools(),
    schoolConfigReady: true,
    homeSchoolId: '',
    mainSchoolId: '',
    currentSchoolId: 'tjarts',
    userInfo: { _id: 'u1', userId: 'user_1', homeSchoolId: '', schoolId: '' },
    getCurrentSchoolId() { return this.currentSchoolId },
    getMainSchoolId() { return this.homeSchoolId },
    setMainSchoolId(schoolId) {
      cloudCalled = true
      boundSchoolId = schoolId
      this.homeSchoolId = schoolId
      this.mainSchoolId = schoolId
      if (this.userInfo) this.userInfo.homeSchoolId = schoolId
      return Promise.resolve(schoolId)
    }
  }

  // 1. 用户首次将 buaa 设为主学校
  const res = await schoolSelector.selectMainSchool(app, 'buaa')
  assert.equal(res, 'buaa')
  assert.equal(cloudCalled, true)
  assert.equal(boundSchoolId, 'buaa')
  assert.equal(app.homeSchoolId, 'buaa')
  assert.equal(app.userInfo.homeSchoolId, 'buaa')

  // 2. 核心隔离保证：设为主学校绝不自动改变当前浏览上下文
  assert.equal(app.currentSchoolId, 'tjarts')
})

test('主学校绑定链路 2：切换浏览校区绝不改变用户常驻主学校身份', () => {
  storage.clear()
  schools.setSchoolCatalog(catalog)

  const app = {
    schools: schools.getSchools(),
    schoolConfigReady: true,
    homeSchoolId: 'tjarts',
    mainSchoolId: 'tjarts',
    userInfo: { userId: 'u_artist', homeSchoolId: 'tjarts', schoolId: 'tjarts' }
  }

  // 用户常驻天美，但正在浏览北航
  schoolSelector.selectBrowseSchool(app, 'buaa')
  assert.equal(schoolContext.get(app).id, 'buaa')
  assert.equal(storage.get('currentSchoolId'), 'buaa')
  // 主学校完全不受影响
  assert.equal(app.homeSchoolId, 'tjarts')
  assert.equal(app.userInfo.homeSchoolId, 'tjarts')

  // 再切换至筹备院校
  schoolSelector.selectBrowseSchool(app, 'prep_school')
  assert.equal(schoolContext.get(app).status, 'preparing')
  assert.equal(app.homeSchoolId, 'tjarts')
})

test('主学校绑定链路 3：云端接口 setMainSchool 针对已绑定用户的变更拦截与审核要求', async () => {
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init() {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => db,
        getWXContext: () => ({ OPENID: 'test_openid' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const existingBoundUser = {
    _id: 'doc_user_1',
    _openid: 'test_openid',
    userId: 'user_1',
    homeSchoolId: 'tjarts',
    schoolId: 'tjarts',
    registrationCompleted: true
  }

  const db = {
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              if (name === 'schools') return { data: { _id: id, status: 'active' } }
              if (name === 'users' && id === 'doc_user_1') return { data: existingBoundUser }
              return { data: null }
            },
            async update({ data }) {
              return { stats: { updated: 1 } }
            }
          }
        },
        where(query) {
          return {
            limit() { return this },
            async get() {
              if (name === 'schools') return { data: [{ id: query.id || 'buaa', status: 'active' }] }
              if (name === 'users') return { data: [existingBoundUser] }
              return { data: [] }
            }
          }
        }
      }
    }
  }

  const loginFile = path.resolve(__dirname, '../cloudfunctions/login/index.js')
  delete require.cache[loginFile]
  const { main } = require(loginFile)

  try {
    // 已绑定天美的用户，试图通过 setMainSchool 变更为北航
    const result = await main({
      action: 'setMainSchool',
      schoolId: 'buaa'
    })

    // 云函数端硬校验拦截：必须返回 SCHOOL_CHANGE_REQUIRES_REVIEW，严禁直接覆写！
    assert.equal(result.success, false)
    assert.equal(result.errCode, 'SCHOOL_CHANGE_REQUIRES_REVIEW')

    // 错误消息映射检验
    const humanMsg = errorMessage({ result })
    assert.equal(humanMsg, '修改常驻学校需提交人工审核')
  } finally {
    Module._load = originalLoad
  }
})

test('主学校绑定链路 4：非法或无效学校 ID 绑定被拒绝', () => {
  const app = {
    schools: schools.getSchools(),
    schoolConfigReady: true,
    homeSchoolId: '',
    setMainSchoolId: () => Promise.resolve()
  }

  assert.throws(() => {
    schoolSelector.selectMainSchool(app, 'invalid_school_id_xyz')
  }, /学校不存在或未启用/)
})
