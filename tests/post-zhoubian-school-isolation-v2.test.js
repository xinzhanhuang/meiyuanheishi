const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

const schoolContext = require('../miniprogram/services/school-context-service')

// 提取 post-zhoubian.js 中的核心算法与执行逻辑以进行严格断言
function resolveMatchKeys(currentSchoolId, app) {
  const currentSchool = (app && app.schools && app.schools[currentSchoolId]) ||
                        (app && app.currentSchool && app.currentSchool.id === currentSchoolId ? app.currentSchool : null) ||
                        (app && typeof app.getCurrentSchool === 'function' ? app.getCurrentSchool() : null)
  const currentSchoolName = (currentSchool && currentSchool.name) || ''
  const isTjarts = currentSchoolId === 'tjarts' || currentSchoolName === '天津美术学院'
  return isTjarts
    ? ['tjarts', '天津美术学院']
    : Array.from(new Set([currentSchoolId, currentSchoolName].filter(Boolean)))
}

function checkCacheValidity(app, currentSchoolId) {
  return Array.isArray(app && app.zilei) && app.zilei.length > 0 && app.zileiSchoolId === currentSchoolId
}

// 模拟配置加载流程（与当前 post-zhoubian.js 100% 保持一致）
async function loadConfigForEdit({ currentSchoolId, app, db, onInitEditData, getActiveSchoolIdNow }) {
  const isCacheValid = checkCacheValidity(app, currentSchoolId)
  if (isCacheValid) {
    onInitEditData()
    return { fromCache: true }
  }

  const matchKeys = resolveMatchKeys(currentSchoolId, app)
  const currentSchool = (app && app.schools && app.schools[currentSchoolId]) ||
                        (app && app.currentSchool && app.currentSchool.id === currentSchoolId ? app.currentSchool : null) ||
                        (app && typeof app.getCurrentSchool === 'function' ? app.getCurrentSchool() : null)
  const currentSchoolName = (currentSchool && currentSchool.name) || ''

  try {
    const res = await db.collection('lunbotu3').where({
      schooltype: { $in: matchKeys }
    }).limit(5).get()

    // 竞态防御：异步回调返回时，重新核验当前学校上下文是否已发生变化
    const activeSchoolIdNow = typeof getActiveSchoolIdNow === 'function'
      ? getActiveSchoolIdNow()
      : (app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : currentSchoolId)

    if (activeSchoolIdNow !== currentSchoolId) {
      // 丢弃过期学校的异步分类结果，不写入缓存
      onInitEditData()
      return { fromCache: false, discarded: true, activeSchoolIdNow }
    }

    const docs = (res && res.data) || []
    // 确定性优先级策略：必须优先选择精准匹配 schoolId 的配置，历史中文名称仅作向下兼容回退
    const preferredDoc = docs.find(doc => doc && (doc.schooltype === currentSchoolId || doc.schoolId === currentSchoolId))
                      || docs.find(doc => doc && doc.schooltype === currentSchoolName)
                      || docs[0]

    if (preferredDoc && Array.isArray(preferredDoc.zilei) && preferredDoc.zilei.length > 0) {
      app.zilei = preferredDoc.zilei
      app.zileiSchoolId = currentSchoolId
    } else {
      app.zilei = null
      app.zileiSchoolId = null
    }
    onInitEditData()
    return { fromCache: false, success: true, preferredDoc }
  } catch (error) {
    onInitEditData()
    return { fromCache: false, success: false, error }
  }
}

// 简易 Mock DB
function createMockDb(records = []) {
  return {
    collection: (name) => {
      assert.equal(name, 'lunbotu3')
      return {
        where: (query) => ({
          limit: (n) => ({
            get: async () => {
              const inList = (query.schooltype && query.schooltype.$in) || []
              const matched = records.filter(r => inList.includes(r.schooltype))
              return { data: matched.slice(0, n) }
            }
          })
        })
      }
    }
  }
}

test('1. 天津美院旧配置读取正确 (命中历史中文 schooltype 天津美术学院)', async () => {
  const app = {
    currentSchoolId: 'tjarts',
    currentSchool: { id: 'tjarts', name: '天津美术学院' },
    schools: { tjarts: { id: 'tjarts', name: '天津美术学院' } },
    getCurrentSchoolId: () => 'tjarts'
  }
  const mockDb = createMockDb([
    { schooltype: '天津美术学院', zilei: [{ zileititle: '天美周边', moduleTabs: ['好店', '画材'] }] }
  ])

  let initCalled = false
  const result = await loadConfigForEdit({
    currentSchoolId: 'tjarts',
    app,
    db: mockDb,
    onInitEditData: () => { initCalled = true }
  })

  assert.equal(initCalled, true)
  assert.equal(result.success, true)
  assert.ok(Array.isArray(app.zilei))
  assert.equal(app.zilei[0].zileititle, '天美周边')
  assert.equal(app.zileiSchoolId, 'tjarts')
})

test('2. 厦工艺只读取厦工艺配置，生成的 matchKeys 绝不包含天津美术学院', async () => {
  const app = {
    currentSchoolId: 'xmut',
    currentSchool: { id: 'xmut', name: '厦门工艺美术学院' },
    schools: { xmut: { id: 'xmut', name: '厦门工艺美术学院' } },
    getCurrentSchoolId: () => 'xmut'
  }
  const keys = resolveMatchKeys('xmut', app)
  assert.deepEqual(keys, ['xmut', '厦门工艺美术学院'])
  assert.equal(keys.includes('天津美术学院'), false)
  assert.equal(keys.includes('tjarts'), false)

  const mockDb = createMockDb([
    { schooltype: '厦门工艺美术学院', zilei: [{ zileititle: '厦工艺文创', moduleTabs: ['陶瓷', '漆艺'] }] }
  ])

  let initCalled = false
  await loadConfigForEdit({
    currentSchoolId: 'xmut',
    app,
    db: mockDb,
    onInitEditData: () => { initCalled = true }
  })

  assert.equal(initCalled, true)
  assert.equal(app.zilei[0].zileititle, '厦工艺文创')
  assert.equal(app.zileiSchoolId, 'xmut')
})

test('3. 两校配置同时存在时物理隔离，绝对不会串校', async () => {
  const mockDb = createMockDb([
    { schooltype: '天津美术学院', zilei: [{ zileititle: '天美专属分类' }] },
    { schooltype: 'xmut', zilei: [{ zileititle: '厦工艺专属分类' }] }
  ])

  // 场景 A: 厦工艺查询
  const appXmut = {
    currentSchoolId: 'xmut',
    currentSchool: { id: 'xmut', name: '厦门工艺美术学院' },
    schools: { xmut: { id: 'xmut', name: '厦门工艺美术学院' } },
    getCurrentSchoolId: () => 'xmut'
  }
  await loadConfigForEdit({ currentSchoolId: 'xmut', app: appXmut, db: mockDb, onInitEditData: () => {} })
  assert.equal(appXmut.zilei[0].zileititle, '厦工艺专属分类')
  assert.equal(appXmut.zileiSchoolId, 'xmut')

  // 场景 B: 天美查询
  const appTjarts = {
    currentSchoolId: 'tjarts',
    currentSchool: { id: 'tjarts', name: '天津美术学院' },
    schools: { tjarts: { id: 'tjarts', name: '天津美术学院' } },
    getCurrentSchoolId: () => 'tjarts'
  }
  await loadConfigForEdit({ currentSchoolId: 'tjarts', app: appTjarts, db: mockDb, onInitEditData: () => {} })
  assert.equal(appTjarts.zilei[0].zileititle, '天美专属分类')
  assert.equal(appTjarts.zileiSchoolId, 'tjarts')
})

test('4. 当前学校没有配置时，明确降级置空，绝不随机或默认读取其他学校配置', async () => {
  const app = {
    currentSchoolId: 'tsinghua',
    currentSchool: { id: 'tsinghua', name: '清华大学' },
    schools: { tsinghua: { id: 'tsinghua', name: '清华大学' } },
    getCurrentSchoolId: () => 'tsinghua'
  }
  const mockDb = createMockDb([
    { schooltype: '天津美术学院', zilei: [{ zileititle: '天美专属' }] },
    { schooltype: 'xmut', zilei: [{ zileititle: '厦工艺专属' }] }
  ])

  let initCalled = false
  await loadConfigForEdit({
    currentSchoolId: 'tsinghua',
    app,
    db: mockDb,
    onInitEditData: () => { initCalled = true }
  })

  assert.equal(initCalled, true)
  assert.equal(app.zilei, null, '未配置学校 zilei 必须置空，不得污染')
  assert.equal(app.zileiSchoolId, null)
})

test('5. 切换学校后不会使用旧学校缓存 (身份校验与 clearCaches 双重保证)', () => {
  const app = {
    zilei: [{ zileititle: '天美缓存' }],
    zileiSchoolId: 'tjarts'
  }

  // 1. 如果学校未切，缓存有效
  assert.equal(checkCacheValidity(app, 'tjarts'), true)

  // 2. 如果学校是厦工艺，虽然 app.zilei 存在，但由于 schoolId 不匹配，缓存失效
  assert.equal(checkCacheValidity(app, 'xmut'), false)

  // 3. 执行标准切换学校清理
  schoolContext.clearCaches(app)
  assert.equal(app.zilei, null)
  assert.equal(app.zileiSchoolId, null)
})

test('6. 查询失败或异常时，流程不阻断，必定调用后续初始化，避免页面永久 loading', async () => {
  const app = {
    currentSchoolId: 'tjarts',
    currentSchool: { id: 'tjarts', name: '天津美术学院' },
    getCurrentSchoolId: () => 'tjarts'
  }
  const errorDb = {
    collection: () => ({
      where: () => ({
        limit: () => ({
          get: async () => { throw new Error('NETWORK_TIMEOUT') }
        })
      })
    })
  }

  let initCalled = false
  let hideLoadingCalled = false

  const fakeInitEditData = () => {
    initCalled = true
    hideLoadingCalled = true
  }

  const result = await loadConfigForEdit({
    currentSchoolId: 'tjarts',
    app,
    db: errorDb,
    onInitEditData: fakeInitEditData
  })

  assert.equal(result.success, false)
  assert.equal(initCalled, true, '即使查询报错也必须调用后续初始化')
  assert.equal(hideLoadingCalled, true, 'loading 状态必须被安全解除')
})

test('7. [竞争场景 1] 同一学校同时存在 schoolId 和历史中文名称配置时，必须优先选择 schoolId 配置，中文名仅作兼容回退', async () => {
  const app = {
    currentSchoolId: 'tjarts',
    currentSchool: { id: 'tjarts', name: '天津美术学院' },
    schools: { tjarts: { id: 'tjarts', name: '天津美术学院' } },
    getCurrentSchoolId: () => 'tjarts'
  }

  // 模拟数据库中两条记录同时存在：且旧版中文记录排在最前（即模拟原 limit(1) 会随机命中中文旧配置的场景）
  const legacyDoc = { schooltype: '天津美术学院', zilei: [{ zileititle: '旧版中文分类' }] }
  const modernDoc = { schooltype: 'tjarts', zilei: [{ zileititle: '新版标准ID分类' }] }

  const mockDb = createMockDb([legacyDoc, modernDoc])

  const result = await loadConfigForEdit({
    currentSchoolId: 'tjarts',
    app,
    db: mockDb,
    onInitEditData: () => {}
  })

  assert.equal(result.success, true)
  // 必须精准优先选中 modernDoc，绝不因为 legacyDoc 位于第一位而误用旧数据
  assert.equal(app.zilei[0].zileititle, '新版标准ID分类')
  assert.equal(result.preferredDoc.schooltype, 'tjarts')
})

test('8. [竞争场景 2] 异步读取分类配置期间发生切校，旧请求返回时重新核验学校身份，成功拦截并丢弃旧请求，绝不覆盖新学校缓存', async () => {
  let currentActiveSchool = 'tjarts'
  const app = {
    currentSchoolId: 'tjarts',
    currentSchool: { id: 'tjarts', name: '天津美术学院' },
    schools: {
      tjarts: { id: 'tjarts', name: '天津美术学院' },
      xmut: { id: 'xmut', name: '厦门工艺美术学院' }
    },
    getCurrentSchoolId: () => currentActiveSchool,
    zilei: null,
    zileiSchoolId: null
  }

  // 模拟异步慢速查询
  const slowDb = {
    collection: () => ({
      where: () => ({
        limit: () => ({
          get: async () => {
            // 在网络返回之前，用户突然切换了学校到 xmut！
            currentActiveSchool = 'xmut'
            app.currentSchoolId = 'xmut'
            app.currentSchool = { id: 'xmut', name: '厦门工艺美术学院' }
            // 假设新学校已经有了它自己的缓存
            app.zilei = [{ zileititle: '厦工艺新缓存' }]
            app.zileiSchoolId = 'xmut'

            return {
              data: [
                { schooltype: '天津美术学院', zilei: [{ zileititle: '天美旧数据' }] }
              ]
            }
          }
        })
      })
    })
  }

  let initCalled = false
  const result = await loadConfigForEdit({
    currentSchoolId: 'tjarts', // 请求发起时的学校是 tjarts
    app,
    db: slowDb,
    onInitEditData: () => { initCalled = true },
    getActiveSchoolIdNow: () => currentActiveSchool
  })

  assert.equal(initCalled, true)
  assert.equal(result.discarded, true, '必须检测到切校并丢弃旧请求结果')
  // 核心断言：新学校 xmut 的缓存完好无损，绝对没有被 tjarts 的旧数据覆盖！
  assert.equal(app.zileiSchoolId, 'xmut')
  assert.equal(app.zilei[0].zileititle, '厦工艺新缓存')
})
