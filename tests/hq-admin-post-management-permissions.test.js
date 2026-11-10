const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

function createInMemoryCloud(initialData = {}, openid = 'user-openid-1') {
  const dbData = {
    ss: (initialData.ss || []).map(d => JSON.parse(JSON.stringify(d))),
    tianmeizhoubian: (initialData.tianmeizhoubian || []).map(d => JSON.parse(JSON.stringify(d))),
    users: (initialData.users || []).map(d => JSON.parse(JSON.stringify(d))),
    admin_roles: (initialData.admin_roles || []).map(d => JSON.parse(JSON.stringify(d))),
    admin_logs: (initialData.admin_logs || []).map(d => JSON.parse(JSON.stringify(d))),
    user_restrictions: (initialData.user_restrictions || []).map(d => JSON.parse(JSON.stringify(d)))
  }

  function applyFieldUpdate(target, key, val) {
    if (val && val.$type === 'pull') {
      const fieldVal = target[key]
      if (Array.isArray(fieldVal)) {
        target[key] = fieldVal.filter(item => {
          if (typeof val.value === 'object' && val.value !== null) {
            for (const subKey of Object.keys(val.value)) {
              const subMatcher = val.value[subKey]
              if (subMatcher && subMatcher.$type === 'eq') {
                if (item && item[subKey] === subMatcher.value) return false
              } else if (item && item[subKey] === subMatcher) {
                return false
              }
            }
            return true
          }
          return item !== val.value
        })
      }
      return
    }

    if (key.includes('.')) {
      const parts = key.split('.')
      let curr = target
      for (let i = 0; i < parts.length - 1; i++) {
        if (!curr[parts[i]]) curr[parts[i]] = {}
        curr = curr[parts[i]]
      }
      curr[parts[parts.length - 1]] = val
    } else {
      target[key] = val
    }
  }

  function applyUpdates(item, data) {
    for (const k of Object.keys(data)) {
      applyFieldUpdate(item, k, data[k])
    }
  }

  function matchCriteria(record, criteria) {
    for (const k of Object.keys(criteria)) {
      if (criteria[k] && criteria[k].$type === 'in') {
        if (!criteria[k].values.includes(record[k])) return false
      } else if (record[k] !== criteria[k]) {
        return false
      }
    }
    return true
  }

  const db = {
    command: {
      pull: (val) => ({ $type: 'pull', value: val }),
      eq: (val) => ({ $type: 'eq', value: val })
    },
    collection(name) {
      if (!dbData[name]) dbData[name] = []
      const list = dbData[name]
      return {
        doc(id) {
          return {
            async get() {
              const found = list.find(r => r._id === id)
              return { data: found ? JSON.parse(JSON.stringify(found)) : null }
            },
            async update({ data }) {
              const item = list.find(r => r._id === id)
              if (!item) throw new Error('DOC_NOT_FOUND')
              applyUpdates(item, data)
              return { stats: { updated: 1 } }
            },
            async set({ data }) {
              const idx = list.findIndex(r => r._id === id)
              const docToSet = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
              if (idx >= 0) list[idx] = docToSet
              else list.push(docToSet)
              return { _id: id }
            },
            async remove() {
              const idx = list.findIndex(r => r._id === id)
              if (idx >= 0) list.splice(idx, 1)
              return { stats: { removed: idx >= 0 ? 1 : 0 } }
            }
          }
        },
        where(criteria) {
          return {
            limit(count) {
              return {
                async get() {
                  const filtered = list.filter(r => matchCriteria(r, criteria)).slice(0, count)
                  return { data: filtered.map(r => JSON.parse(JSON.stringify(r))) }
                }
              }
            },
            async get() {
              const filtered = list.filter(r => matchCriteria(r, criteria))
              return { data: filtered.map(r => JSON.parse(JSON.stringify(r))) }
            }
          }
        },
        async add({ data }) {
          const docId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
          const doc = Object.assign({ _id: docId }, JSON.parse(JSON.stringify(data)))
          list.push(doc)
          return { _id: docId }
        }
      }
    },
    async runTransaction(handler) {
      return handler({
        collection(name) {
          return db.collection(name)
        }
      })
    }
  }

  let activeOpenid = openid
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init() {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => db,
        getWXContext: () => ({ OPENID: activeOpenid }),
        deleteFile: async () => ({ fileList: [] })
      }
    }
    return originalLoad.apply(this, arguments)
  }

  const deletePath = path.resolve(__dirname, '../cloudfunctions/delete/index.js')
  delete require.cache[deletePath]
  const deleteFunction = require(deletePath)

  function restore() {
    Module._load = originalLoad
    delete require.cache[deletePath]
  }

  function setOpenid(id) {
    activeOpenid = id
  }

  return { deleteFunction, dbData, setOpenid, restore }
}

test('普通用户无权修改或删除他人帖子', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u1', _openid: 'author-openid', userId: 'author_001' },
      { _id: 'u2', _openid: 'other-openid', userId: 'user_002' }
    ],
    ss: [
      {
        _id: 'post_101',
        schoolId: 'tjarts',
        userId: 'author_001',
        ss_xx: {
          lzid: 'author_001',
          schoolId: 'tjarts',
          nr: '原作者帖子内容',
          isover: false,
          orderdetail: { openlocationtitle: false }
        }
      }
    ]
  }, 'other-openid')

  try {
    // 他人尝试修改
    const editRes = await env.deleteFunction.main({
      action: 'editPost',
      postId: 'post_101',
      schoolId: 'tjarts',
      nr: '恶意篡改'
    })
    assert.equal(editRes.success, false)
    assert.equal(editRes.errCode, 'PERMISSION_DENIED')

    // 他人尝试结束活动
    const toggleActRes = await env.deleteFunction.main({
      action: 'toggleActivity',
      postId: 'post_101',
      schoolId: 'tjarts',
      isover: true
    })
    assert.equal(toggleActRes.success, false)
    assert.equal(toggleActRes.errCode, 'PERMISSION_DENIED')

    // 他人尝试删除帖子
    const delRes = await env.deleteFunction.main({
      action: 'deletePost',
      postId: 'post_101',
      schoolId: 'tjarts'
    })
    assert.equal(delRes.success, false)
    assert.equal(delRes.errCode, 'PERMISSION_DENIED')

    // 确认未被篡改与删除
    assert.equal(env.dbData.ss.length, 1)
    assert.equal(env.dbData.ss[0].ss_xx.nr, '原作者帖子内容')
  } finally {
    env.restore()
  }
})

test('总部管理员有权修改他人帖子，并产生审计日志', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u1', _openid: 'author-openid', userId: 'author_001' },
      { _id: 'u_admin', _openid: 'admin-openid', userId: 'hq_admin_001' }
    ],
    admin_roles: [
      {
        _id: 'role_hq_1',
        userId: 'hq_admin_001',
        role: 'hq_admin',
        schoolId: '*',
        active: true
      }
    ],
    ss: [
      {
        _id: 'post_201',
        schoolId: 'tjarts',
        userId: 'author_001',
        ss_xx: {
          lzid: 'author_001',
          schoolId: 'tjarts',
          nr: '原内容',
          orderdetail: {
            openlocationtitle: true,
            ordertitle: '跑腿取件',
            lianxi: '13800000000',
            jg: 10,
            weixin: 'wx_old'
          }
        }
      }
    ]
  }, 'admin-openid')

  try {
    const res = await env.deleteFunction.main({
      action: 'editPost',
      postId: 'post_201',
      schoolId: 'tjarts',
      nr: '管理员修正违规内容',
      ordertitle: '跑腿取件-已审核',
      lianxi: '13999999999',
      jg: 15,
      weixin: 'wx_new'
    })

    assert.equal(res.success, true)
    assert.equal(res.action, 'editPost')

    // 数据库帖子内容已更新
    const updatedPost = env.dbData.ss.find(p => p._id === 'post_201')
    assert.equal(updatedPost.ss_xx.nr, '管理员修正违规内容')
    assert.equal(updatedPost.ss_xx.orderdetail.ordertitle, '跑腿取件-已审核')
    assert.equal(updatedPost.ss_xx.orderdetail.lianxi, '13999999999')

    // 审计日志正确记录
    assert.equal(env.dbData.admin_logs.length, 1)
    const log = env.dbData.admin_logs[0]
    assert.equal(log.actorId, 'hq_admin_001')
    assert.equal(log.actorRole, 'hq_admin')
    assert.equal(log.action, 'managePost_editPost')
    assert.equal(log.target.postId, 'post_201')
  } finally {
    env.restore()
  }
})

test('总部管理员有权更改他人帖子的活动状态和派单状态', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u1', _openid: 'author-openid', userId: 'author_001' },
      { _id: 'u_admin', _openid: 'admin-openid', userId: 'hq_admin_001' }
    ],
    admin_roles: [
      {
        _id: 'role_hq_1',
        userId: 'hq_admin_001',
        role: 'hq_admin',
        schoolId: '*',
        active: true
      }
    ],
    ss: [
      {
        _id: 'post_301',
        schoolId: 'tjarts',
        userId: 'author_001',
        ss_xx: {
          lzid: 'author_001',
          schoolId: 'tjarts',
          isover: false,
          orderdetail: {
            takeorder: false,
            openlocationtitle: true
          }
        }
      }
    ]
  }, 'admin-openid')

  try {
    // 1. 更改活动结束状态
    const actRes = await env.deleteFunction.main({
      action: 'toggleActivity',
      postId: 'post_301',
      schoolId: 'tjarts',
      isover: true
    })
    assert.equal(actRes.success, true)
    assert.equal(actRes.isover, true)
    assert.equal(env.dbData.ss[0].ss_xx.isover, true)

    // 2. 更改派单状态
    const orderRes = await env.deleteFunction.main({
      action: 'toggleOrder',
      postId: 'post_301',
      schoolId: 'tjarts',
      takeorder: true
    })
    assert.equal(orderRes.success, true)
    assert.equal(orderRes.takeorder, true)
    assert.equal(env.dbData.ss[0].ss_xx.orderdetail.takeorder, true)

    // 3. 再次重新开放派单
    const reopenRes = await env.deleteFunction.main({
      action: 'toggleOrder',
      postId: 'post_301',
      schoolId: 'tjarts',
      takeorder: false
    })
    assert.equal(reopenRes.success, true)
    assert.equal(reopenRes.takeorder, false)
    assert.equal(env.dbData.ss[0].ss_xx.orderdetail.takeorder, false)

    // 审计日志已记录每次管理员操作
    assert.equal(env.dbData.admin_logs.length, 3)
  } finally {
    env.restore()
  }
})

test('总部管理员可强制删除违规派单（即使派单处于被接单状态）', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u1', _openid: 'author-openid', userId: 'author_001', wenzhang: [{ id: 'post_401' }] },
      { _id: 'u_admin', _openid: 'admin-openid', userId: 'hq_admin_001' }
    ],
    admin_roles: [
      {
        _id: 'role_hq_1',
        userId: 'hq_admin_001',
        role: 'hq_admin',
        schoolId: '*',
        active: true
      }
    ],
    ss: [
      {
        _id: 'post_401',
        schoolId: 'tjarts',
        userId: 'author_001',
        ss_xx: {
          lzid: 'author_001',
          schoolId: 'tjarts',
          orderdetail: {
            takeorder: true, // 已被接单
            takeorderid: 'taker_999'
          }
        }
      }
    ]
  }, 'author-openid')

  try {
    // 原作者删单会被阻断
    const authorDel = await env.deleteFunction.main({
      action: 'deletePost',
      postId: 'post_401',
      schoolId: 'tjarts'
    })
    assert.equal(authorDel.success, false)
    assert.equal(authorDel.errCode, 'ORDER_IN_PROGRESS')

    // 总部管理员介入强制删除
    env.setOpenid('admin-openid')
    const adminDel = await env.deleteFunction.main({
      action: 'deletePost',
      postId: 'post_401',
      schoolId: 'tjarts'
    })
    assert.equal(adminDel.success, true)
    assert.equal(adminDel.deleted, 'post')

    // 数据库中文档已被删除，用户文章列表已被移除
    assert.equal(env.dbData.ss.length, 0)
    assert.equal(env.dbData.users[0].wenzhang.length, 0)

    // 审计日志记录
    const delLog = env.dbData.admin_logs.find(l => l.action === 'managePost_deletePost')
    assert.ok(delLog)
    assert.equal(delLog.actorId, 'hq_admin_001')
  } finally {
    env.restore()
  }
})

test('总部管理员跨校治理他人帖子放行且不会发生 SCHOOL_MISMATCH', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u1', _openid: 'author-openid', userId: 'author_001' },
      { _id: 'u_admin', _openid: 'admin-openid', userId: 'hq_admin_001' }
    ],
    admin_roles: [
      {
        _id: 'role_hq_1',
        userId: 'hq_admin_001',
        role: 'hq_admin',
        schoolId: '*',
        active: true
      }
    ],
    ss: [
      {
        _id: 'post_501',
        schoolId: 'school_b',
        userId: 'author_001',
        ss_xx: {
          lzid: 'author_001',
          schoolId: 'school_b',
          nr: 'B校内容'
        }
      }
    ]
  }, 'admin-openid')

  try {
    // 总部管理员跨校治理（传入的上下文与帖子所属校不同）
    const res = await env.deleteFunction.main({
      action: 'editPost',
      postId: 'post_501',
      schoolId: 'school_a', // 跨校请求
      nr: 'B校内容-已被总部管理员修正'
    })

    assert.equal(res.success, true)
    assert.equal(env.dbData.ss[0].ss_xx.nr, 'B校内容-已被总部管理员修正')
  } finally {
    env.restore()
  }
})

test('前端详情页：总部管理员从信息流带着 autoEdit=1 跳转他人帖子时，正常唤起修改弹窗而不被误拦截', async () => {
  const adminService = require('../miniprogram/services/admin-service')
  const origGetContextCached = adminService.getContextCached
  const origGetContextSync = adminService.getContextSync

  try {
    // 模拟总部管理员身份
    adminService.getContextCached = async () => ({ v2: { isHqAdmin: true } })
    adminService.getContextSync = () => ({ v2: { isHqAdmin: true } })

    // 读取并测试 plate2 中的 openchangeinformation 逻辑
    const plate2File = path.resolve(__dirname, '../miniprogram/pages/plate2/plate2.js')
    let registeredPageConfig = null
    const origPage = global.Page
    const origWx = global.wx
    const origApp = global.getApp

    global.getApp = () => ({ userInfo: { userId: 'hq_admin_999' } })
    global.Page = (cfg) => { registeredPageConfig = cfg }

    let toastShown = null
    global.wx = {
      showToast: (opt) => { toastShown = opt.title }
    }

    delete require.cache[plate2File]
    require(plate2File)

    const pageInstance = Object.assign({}, registeredPageConfig, {
      data: {
        isAdmin: false, // 模拟页面刚进入，权限尚未同步到 data
        hostModerationRole: '',
        hostMenuAction: '',
        isOwner: false,
        ss_xx: {
          ss_xx: {
            lzid: 'other_author_user_id', // 他人的帖子
            nr: '他人帖子的正文'
          }
        }
      },
      setData(updates, cb) {
        Object.assign(this.data, updates)
        if (typeof cb === 'function') cb()
      }
    })

    await pageInstance.openchangeinformation()

    // 验证：成功唤起修改弹窗（istrue 为 true），且没有弹出“不是你的帖子”
    assert.equal(pageInstance.data.istrue, true)
    assert.equal(pageInstance.data.istrue1, true)
    assert.equal(pageInstance.data.isAdmin, true)
    assert.equal(toastShown, null)

    // 恢复全局环境
    global.Page = origPage
    global.wx = origWx
    global.getApp = origApp
  } finally {
    adminService.getContextCached = origGetContextCached
    adminService.getContextSync = origGetContextSync
  }
})

