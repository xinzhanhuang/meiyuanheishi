const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

// ---------------------------------------------------------
// 辅助 Mock 容器，模拟云开发数据库与云函数环境
// ---------------------------------------------------------
function createCloudFixture(initialData = {}) {
  const rows = {
    users: {
      'user_doc_1': {
        _id: 'user_doc_1',
        userId: 'u_100',
        _openid: 'openid_100',
        homeSchoolId: 'tjarts',
        phone: '13800138000',
        ban: false,
        userinfo: { username: '测试小明', userphoto: '/avatar.png' },
        message: [],
        pinglunguode: []
      },
      ...initialData.users
    },
    schools: {
      'tjarts': { _id: 'tjarts', id: 'tjarts', schoolId: 'tjarts', status: 'active' },
      'paused_school': { _id: 'paused_school', id: 'paused_school', schoolId: 'paused_school', status: 'paused' },
      'prep_school': { _id: 'prep_school', id: 'prep_school', schoolId: 'prep_school', status: 'preparing' },
      ...initialData.schools
    },
    ss: {
      'post_active_1': {
        _id: 'post_active_1',
        schoolId: 'tjarts',
        status: 'active',
        ss_xx: {
          lzid: 'u_owner',
          nr: '天美正常贴',
          dianzanid: [],
          dianzannb: 0,
          Mazhu: [],
          huifunr: [],
          huifunb: 0
        }
      },
      ...initialData.ss
    },
    admin_roles: initialData.admin_roles || {},
    system: initialData.system || {},
    user_restrictions: initialData.user_restrictions || {},
    VoteOption: {}
  }

  let currentOpenid = 'openid_100'

  const command = {
    push: value => ({ operation: 'push', value }),
    pull: value => ({ operation: 'pull', value }),
    inc: value => ({ operation: 'inc', value }),
    in: val => ({ operation: 'in', val })
  }

  const applyUpdate = (target, updateData) => {
    for (const [key, value] of Object.entries(updateData)) {
      if (key === 'ss_xx' && value && typeof value === 'object' && !value.operation) {
        target.ss_xx = target.ss_xx || {}
        applyUpdate(target.ss_xx, value)
        continue
      }
      const parts = key.split('.')
      let curr = target
      for (let i = 0; i < parts.length - 1; i++) {
        curr = curr[parts[i]] = curr[parts[i]] || {}
      }
      const field = parts[parts.length - 1]
      if (value && value.operation === 'push') {
        const toPush = value.value && value.value.each ? value.value.each : [value.value]
        const nextList = Array.isArray(curr[field]) ? [...curr[field], ...toPush] : [...toPush]
        curr[field] = value.value && typeof value.value.slice === 'number' ? nextList.slice(value.value.slice) : nextList
      } else if (value && value.operation === 'inc') {
        curr[field] = (curr[field] || 0) + value.value
      } else {
        curr[field] = value
      }
    }
  }

  function findDoc(name, id) {
    if (rows[name] && rows[name][id]) return rows[name][id]
    if (rows[name]) return Object.values(rows[name]).find(r => r._id === id || r.id === id) || null
    return null
  }

  const db = {
    command,
    runTransaction: async (cb) => {
      let tempId = 1
      const transaction = {
        collection(name) {
          return {
            add: async ({ data }) => {
              const newId = `tx_${name}_${tempId++}`
              rows[name] = rows[name] || {}
              rows[name][newId] = { _id: newId, ...JSON.parse(JSON.stringify(data)) }
              return { _id: newId }
            },
            doc(id) {
              return {
                get: async () => {
                  const doc = findDoc(name, id)
                  if (!doc) {
                    const err = new Error(`[-502001 document not exists] document ${id} does not exist in ${name}`)
                    err.errCode = -502001
                    throw err
                  }
                  return { data: JSON.parse(JSON.stringify(doc)) }
                },
                update: async ({ data }) => {
                  const doc = findDoc(name, id)
                  if (doc) applyUpdate(doc, data)
                  return { stats: { updated: doc ? 1 : 0 } }
                }
              }
            }
          }
        }
      }
      return await cb(transaction)
    },
    collection(name) {
      if (!rows[name]) rows[name] = {}
      return {
        where(query) {
          const chain = {
            limit() { return chain },
            async get() {
              const allRows = Object.values(rows[name])
              const filtered = allRows.filter(row => {
                if (query && query.schoolId && row.schoolId !== query.schoolId) return false
                if (query && query.id && row.id !== query.id) return false
                if (query && query.userId && row.userId !== query.userId) return false
                if (query && query._openid && row._openid !== query._openid) return false
                if (query && query.authorId && row.authorId !== query.authorId) return false
                if (query && query.requestId && row.requestId !== query.requestId) return false
                if (query && query.active !== undefined && row.active !== query.active) return false
                if (query && query._id && row._id !== query._id) return false
                return true
              })
              return { data: JSON.parse(JSON.stringify(filtered)) }
            },
            async update({ data }) {
              const allRows = Object.values(rows[name])
              const filtered = allRows.filter(row => {
                if (query && query._id && row._id !== query._id) return false
                return true
              })
              filtered.forEach(row => applyUpdate(row, data))
              return { stats: { updated: filtered.length } }
            }
          }
          return chain
        },
        doc(id) {
          return {
            async get() {
              const doc = findDoc(name, id)
              if (!doc) {
                const err = new Error(`Document ${id} not found`)
                err.errCode = -1
                throw err
              }
              return { data: JSON.parse(JSON.stringify(doc)) }
            },
            async update({ data }) {
              const doc = findDoc(name, id)
              if (doc) applyUpdate(doc, data)
              return { stats: { updated: doc ? 1 : 0 } }
            }
          }
        }
      }
    }
  }

  const cloud = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => db,
    getWXContext: () => ({ OPENID: currentOpenid }),
    openapi: {
      subscribeMessage: {
        send: async () => ({ errCode: 0 })
      }
    }
  }

  return {
    rows,
    setOpenid(openid) { currentOpenid = openid },
    loadFunction(relPath) {
      const fullPath = path.resolve(__dirname, '..', relPath)
      delete require.cache[fullPath]
      const origLoad = Module._load
      Module._load = function (req, parent, isMain) {
        if (req === 'wx-server-sdk') return cloud
        return origLoad.apply(this, arguments)
      }
      try {
        return require(fullPath)
      } finally {
        Module._load = origLoad
      }
    }
  }
}

// ---------------------------------------------------------
// 测试 1: plate2.fasong 防重锁与各失败路径的可靠释放
// ---------------------------------------------------------
test('P0安全: plate2.fasong 统一防重锁生效并在连续点击时拦截，失败或异常时可靠释放', async () => {
  // 模拟 plate2 运行环境与 Page 实例化
  let capturedPageConfig = null
  const originalPage = global.Page
  const originalGetApp = global.getApp
  const originalWx = global.wx

  global.Page = (cfg) => { capturedPageConfig = cfg }
  global.getApp = () => ({
    userInfo: {
      userId: 'u_100',
      _id: 'user_doc_1',
      ban: false,
      userinfo: { username: '测试小明', userphoto: '/avatar.png' },
      pinglunguode: []
    },
    ssinfo: { plnb: 0 }
  })

  global.wx = {
    showLoading: () => {},
    hideLoading: () => {},
    showToast: () => {},
    showModal: () => {},
    cloud: { uploadFile: () => {} }
  }

  // 加载 plate2.js
  const plate2Path = path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.js')
  delete require.cache[plate2Path]
  require(plate2Path)

  assert.ok(capturedPageConfig, 'plate2 Page 配置应成功注册')

  // 1.1 验证并发/连续点击被锁拦截
  const pageInstance = Object.assign({}, capturedPageConfig, {
    data: {
      wbnr: '测试防重锁内容',
      imgs: [],
      Imgs: [],
      id: 'post_active_1',
      schoolId: 'tjarts',
      ss_xx: { ss_xx: { nr: '原贴内容', lzid: 'u_owner', huifunr: [] } }
    },
    setData(obj, cb) {
      Object.assign(this.data, obj)
      if (cb) cb()
    },
    checkFullLogin() { return true },
    checkStr: async () => true,
    imgcheck: async () => true,
    GIFimgcheck: async () => true
  })

  let fbplCalls = 0
  pageInstance.fbpl = async () => {
    fbplCalls++
    // 模拟网络延迟 30ms
    await new Promise(r => setTimeout(r, 30))
    return true
  }

  // 并发发起两次 fasong 调用
  const call1 = pageInstance.fasong()
  assert.equal(pageInstance._fasongSubmitting, true, '正在发送时应处于加锁状态')

  const call2 = pageInstance.fasong() // 第二次调用应立即被防重锁阻断
  await Promise.all([call1, call2])

  assert.equal(fbplCalls, 1, '重复点击应被防重锁拦截，fbpl 仅应执行一次')
  assert.equal(pageInstance._fasongSubmitting, false, '成功完成后锁必须被释放')

  // 1.2 验证敏感词检测不合规时，锁可靠释放
  pageInstance.checkStr = async () => false
  await pageInstance.fasong()
  assert.equal(pageInstance._fasongSubmitting, false, '文本敏感词拦截后锁必须释放')

  // 1.3 验证图片检测未过时，锁可靠释放
  pageInstance.checkStr = async () => true
  pageInstance.data.imgs = ['temp://test.png']
  pageInstance.imgcheck = async () => false
  await pageInstance.fasong()
  assert.equal(pageInstance._fasongSubmitting, false, '图片违规拦截后锁必须释放')

  // 1.4 验证图片上传发生异常时，锁可靠释放
  pageInstance.imgcheck = async () => true
  pageInstance.data.Imgs = ['temp://fail.png']
  global.wx.cloud.uploadFile = ({ fail }) => {
    setTimeout(() => fail(new Error('上传失败模拟')), 10)
  }
  await pageInstance.fasong()
  assert.equal(pageInstance._fasongSubmitting, false, '图片上传失败后锁必须释放')

  // 恢复环境
  global.Page = originalPage
  global.getApp = originalGetApp
  global.wx = originalWx
})

// ---------------------------------------------------------
// 测试 2: 文本检测与图片检测并行触发
// ---------------------------------------------------------
test('P0性能: plate2.fasong 文本检测与图片检测并行执行 (Promise.all)', async () => {
  const originalPage = global.Page
  const originalGetApp = global.getApp
  const originalWx = global.wx

  let capturedPageConfig = null
  global.Page = (cfg) => { capturedPageConfig = cfg }
  global.getApp = () => ({
    userInfo: { userId: 'u_100', ban: false, userinfo: { username: '小明' } },
    ssinfo: { plnb: 0 }
  })
  global.wx = { showLoading: () => {}, hideLoading: () => {}, showToast: () => {}, showModal: () => {} }

  const plate2Path = path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.js')
  delete require.cache[plate2Path]
  require(plate2Path)

  const callOrder = []
  const pageInstance = Object.assign({}, capturedPageConfig, {
    data: {
      wbnr: '并行测试文本',
      imgs: ['temp://photo.jpg'],
      Imgs: [],
      id: 'post_1',
      schoolId: 'tjarts',
      ss_xx: { ss_xx: { nr: '内容', lzid: 'u_owner', huifunr: [] } }
    },
    setData(obj, cb) {
      Object.assign(this.data, obj)
      if (cb) cb()
    },
    checkFullLogin() { return true },
    checkStr: async () => {
      callOrder.push('text_start')
      await new Promise(r => setTimeout(r, 20))
      callOrder.push('text_end')
      return true
    },
    imgcheck: async () => {
      callOrder.push('img_start')
      await new Promise(r => setTimeout(r, 20))
      callOrder.push('img_end')
      return true
    },
    fbpl: async () => true
  })

  await pageInstance.fasong()

  // 验证文本和图片是在彼此结束之前同时启动的（并行触发）
  const textStartIndex = callOrder.indexOf('text_start')
  const imgStartIndex = callOrder.indexOf('img_start')
  const textEndIndex = callOrder.indexOf('text_end')

  assert.ok(textStartIndex !== -1 && imgStartIndex !== -1, '文本与图片检测都必须被调用')
  assert.ok(imgStartIndex < textEndIndex, '图片检测应在文本检测完成前启动（并行执行）')

  global.Page = originalPage
  global.getApp = originalGetApp
  global.wx = originalWx
})

// ---------------------------------------------------------
// 测试 3: fbpl 服务端并行拉取与鉴权优先级
// ---------------------------------------------------------
test('P0性能与安全: fbpl 并行拉取学校与受限状态，且严格优先判定学校暂停/筹备拦截', async () => {
  const fixture = createCloudFixture({
    user_restrictions: {
      'r1': { userId: 'u_100', active: true, type: 'comment', scopeSchoolId: '*' }
    }
  })
  const fbpl = fixture.loadFunction('cloudfunctions/fbpl/index.js')

  // 3.1 当学校为 paused 时，优先抛出 SCHOOL_NOT_ACTIVE，而不是 ACCOUNT_RESTRICTED
  fixture.rows.ss.post_active_1.schoolId = 'paused_school'
  const pausedRes = await fbpl.main({
    postId: 'post_active_1',
    content: '评论',
    schoolId: 'paused_school',
    pinglunnr: { ssid: 'post_active_1', schoolId: 'paused_school', wbnr: '评论' },
    pd: ['', '']
  })
  assert.equal(pausedRes.success, false)
  assert.equal(pausedRes.errCode, 'SCHOOL_NOT_ACTIVE', '非 active 学校必须优先被硬拦截')

  // 3.2 当学校为 active 但用户被受限时，返回 ACCOUNT_RESTRICTED
  fixture.rows.ss.post_active_1.schoolId = 'tjarts'
  const restrictedRes = await fbpl.main({
    postId: 'post_active_1',
    content: '评论',
    schoolId: 'tjarts',
    pinglunnr: { ssid: 'post_active_1', schoolId: 'tjarts', wbnr: '评论' },
    pd: ['', '']
  })
  assert.equal(restrictedRes.success, false)
  assert.equal(restrictedRes.errCode, 'ACCOUNT_RESTRICTED', '正常学校的用户受限拦截生效')

  // 3.3 无受限时正常发表成功，返回 true，并产生性能统计日志
  delete fixture.rows.user_restrictions.r1
  const successRes = await fbpl.main({
    postId: 'post_active_1',
    content: '正常评论',
    schoolId: 'tjarts',
    pinglunnr: { ssid: 'post_active_1', schoolId: 'tjarts', wbnr: '正常评论' },
    pd: ['', '']
  })
  assert.ok(successRes === true || successRes.success === true, '正常发评成功')
})

// ---------------------------------------------------------
// 测试 4: publishPost 服务端用户与学校并行查询、前置校验与性能指标
// ---------------------------------------------------------
test('P0性能与安全: publishPost 并行拉取用户与学校记录，保持筹备与暂停规则，并返回指标', async () => {
  const fixture = createCloudFixture()
  const publishPost = fixture.loadFunction('cloudfunctions/publishPost/index.js')

  // 4.1 暂停学校拦截
  const pausedRes = await publishPost.main({
    schoolId: 'paused_school',
    ss_xx: { nr: '暂停学校发帖测试' }
  })
  assert.equal(pausedRes.success, false)
  assert.equal(pausedRes.code, 'SCHOOL_PAUSED', '暂停学校禁止发帖')

  // 4.2 筹备学校普通用户拦截
  const prepRes = await publishPost.main({
    schoolId: 'prep_school',
    ss_xx: { nr: '筹备学校发帖测试' }
  })
  assert.equal(prepRes.success, false)
  assert.equal(prepRes.code, 'SCHOOL_PREPARING', '筹备中学校普通学生禁止发公开贴')

  // 4.3 正常学校发帖成功，且带有 perfMetrics 耗时结构
  const normalRes = await publishPost.main({
    schoolId: 'tjarts',
    ss_xx: { nr: '天美正常发帖测试' },
    requestId: 'req_perf_01'
  })
  assert.equal(normalRes.success, true)
  assert.ok(normalRes.data && normalRes.data.id, '应返回帖子 ID')
  assert.ok(normalRes.perfMetrics, '应返回 perfMetrics 观测指标')
  assert.ok(typeof normalRes.perfMetrics.pre_check_ms === 'number', '应包含 pre_check_ms')
  assert.ok(typeof normalRes.perfMetrics.db_write_ms === 'number', '应包含 db_write_ms')
  assert.ok(typeof normalRes.perfMetrics.total_ms === 'number', '应包含 total_ms')
})
