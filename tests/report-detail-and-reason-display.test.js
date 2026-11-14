const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

function createInMemoryCloud(initialData = {}, currentOpenid = 'test-openid') {
  const dbData = {
    ss: (initialData.ss || []).map(d => JSON.parse(JSON.stringify(d))),
    tianmeizhoubian: (initialData.tianmeizhoubian || []).map(d => JSON.parse(JSON.stringify(d))),
    schools: (initialData.schools || [{ _id: 'tjarts', name: '天津美院' }]).map(d => JSON.parse(JSON.stringify(d))),
    users: (initialData.users || []).map(d => JSON.parse(JSON.stringify(d))),
    admin_roles: (initialData.admin_roles || []).map(d => JSON.parse(JSON.stringify(d))),
    user_restrictions: (initialData.user_restrictions || []).map(d => JSON.parse(JSON.stringify(d))),
    comment_reports: (initialData.comment_reports || []).map(d => JSON.parse(JSON.stringify(d))),
    post_comments: (initialData.post_comments || []).map(d => JSON.parse(JSON.stringify(d))),
    appeals: (initialData.appeals || []).map(d => JSON.parse(JSON.stringify(d))),
    moderation_suggestions: (initialData.moderation_suggestions || []).map(d => JSON.parse(JSON.stringify(d))),
    host_applications: (initialData.host_applications || []).map(d => JSON.parse(JSON.stringify(d))),
    host_assessments: (initialData.host_assessments || []).map(d => JSON.parse(JSON.stringify(d))),
    admin_logs: (initialData.admin_logs || []).map(d => JSON.parse(JSON.stringify(d))),
    system: (initialData.system && initialData.system.length ? initialData.system : [{ _id: 'system01', system: { glids: [] } }]).map(d => JSON.parse(JSON.stringify(d)))
  }

  let activeOpenid = currentOpenid

  const db = {
    command: {
      inc: (n) => ({ $type: 'inc', value: n }),
      in: (arr) => ({ $type: 'in', values: arr }),
      gt: (val) => ({ $type: 'gt', value: val }),
      gte: (val) => ({ $type: 'gte', value: val }),
      lt: (val) => ({ $type: 'lt', value: val }),
      lte: (val) => ({ $type: 'lte', value: val }),
      and: (arr) => ({ $type: 'and', values: arr }),
      or: (arr) => ({ $type: 'or', values: arr }),
      eq: (val) => ({ $type: 'eq', value: val }),
      exists: (val) => ({ $type: 'exists', value: val })
    },
    collection(name) {
      if (!dbData[name]) dbData[name] = []
      const list = dbData[name]
      return {
        doc(id) {
          return {
            async get() {
              const found = list.find(r => r._id === id)
              if (!found) {
                const err = new Error('DOCUMENT_NOT_FOUND')
                err.code = 'DOCUMENT_NOT_FOUND'
                throw err
              }
              return { data: JSON.parse(JSON.stringify(found)) }
            },
            async update({ data }) {
              const item = list.find(r => r._id === id)
              if (!item) throw new Error('DOCUMENT_NOT_FOUND')
              applyUpdates(item, data)
              return { stats: { updated: 1 } }
            },
            async set({ data }) {
              const idx = list.findIndex(r => r._id === id)
              const docToSet = Object.assign({ _id: id }, JSON.parse(JSON.stringify(data)))
              if (idx >= 0) list[idx] = docToSet
              else list.push(docToSet)
              return { _id: id }
            }
          }
        },
        where(criteria) {
          return createQueryChain(list, criteria)
        }
      }
    },
    runTransaction: async (handler) => {
      const tx = {
        collection: (name) => {
          if (!dbData[name]) dbData[name] = []
          const list = dbData[name]
          return {
            doc(id) {
              return {
                async get() {
                  const found = list.find(r => r._id === id)
                  if (!found) throw new Error('DOCUMENT_NOT_FOUND')
                  return { data: JSON.parse(JSON.stringify(found)) }
                },
                async update({ data }) {
                  const item = list.find(r => r._id === id)
                  if (!item) throw new Error('DOCUMENT_NOT_FOUND')
                  applyUpdates(item, data)
                }
              }
            },
            where(criteria) {
              return createQueryChain(list, criteria)
            },
            async add({ data }) {
              const _id = (data && data._id) || `log_${list.length + 1}_${Date.now()}`
              list.push(Object.assign({}, data, { _id }))
              return { _id }
            }
          }
        }
      }
      return await handler(tx)
    }
  }

  function createQueryChain(list, criteria) {
    let limitCount = null
    const chain = {
      limit(count) {
        limitCount = count
        return chain
      },
      skip() { return chain },
      orderBy() { return chain },
      async count() {
        let filtered = list.filter(r => matchCriteria(r, criteria))
        return { total: filtered.length }
      },
      async get() {
        let filtered = list.filter(r => matchCriteria(r, criteria))
        if (limitCount !== null) filtered = filtered.slice(0, limitCount)
        return { data: filtered.map(r => JSON.parse(JSON.stringify(r))) }
      }
    }
    return chain
  }

  function applyUpdates(target, updates) {
    for (const key of Object.keys(updates)) {
      const val = updates[key]
      const parts = key.split('.')
      let curr = target
      for (let i = 0; i < parts.length - 1; i++) {
        if (!curr[parts[i]]) curr[parts[i]] = {}
        curr = curr[parts[i]]
      }
      curr[parts[parts.length - 1]] = val
    }
  }

  function matchCriteria(record, criteria) {
    if (!criteria) return true
    if (criteria.$type === 'and' && Array.isArray(criteria.values)) {
      return criteria.values.every(subCriteria => matchCriteria(record, subCriteria))
    }
    if (criteria.$type === 'or' && Array.isArray(criteria.values)) {
      return criteria.values.some(subCriteria => matchCriteria(record, subCriteria))
    }
    for (const key of Object.keys(criteria)) {
      const val = criteria[key]
      let recVal
      if (key.includes('.')) {
        const parts = key.split('.')
        recVal = record
        for (const part of parts) {
          if (recVal === undefined || recVal === null) break
          recVal = recVal[part]
        }
      } else {
        recVal = record[key]
      }

      if (val && typeof val === 'object' && val.$type) {
        if (val.$type === 'eq' && recVal !== val.value) return false
        if (val.$type === 'gt' && !(recVal > val.value)) return false
        if (val.$type === 'in' && !val.values.includes(recVal)) return false
        if (val.$type === 'exists' && (recVal !== undefined) !== val.value) return false
      } else if (val && typeof val === 'object' && !Array.isArray(val)) {
        if (!matchCriteria(recVal, val)) return false
      } else {
        if (recVal !== val) return false
      }
    }
    return true
  }

  const cloud = {
    DYNAMIC_CURRENT_ENV: 'test',
    init() {},
    database: () => db,
    getWXContext: () => ({ OPENID: activeOpenid })
  }

  return { cloud, dbData, setOpenid: (oid) => { activeOpenid = oid } }
}

function loadCloudModules(cloud) {
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return cloud
    return originalLoad.call(this, request, parent, isMain)
  }

  delete require.cache[require.resolve('../cloudfunctions/adminAction/index.js')]
  delete require.cache[require.resolve('../cloudfunctions/jubao/index.js')]

  const adminAction = require('../cloudfunctions/adminAction/index.js')
  const jubao = require('../cloudfunctions/jubao/index.js')

  Module._load = originalLoad

  return { adminAction, jubao }
}

test('【举报待办】普通用户举报帖子支持提取正文、配图、发帖人、真实理由与跳转详情信息', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_admin', userId: 'user_admin', _openid: 'admin_openid', schoolId: 'tjarts' },
      { _id: 'u_author', userId: 'user_author', _openid: 'author_openid', schoolId: 'tjarts' }
    ],
    admin_roles: [
      { _id: 'r_admin', userId: 'user_admin', role: 'hq_admin', schoolId: '*', subjectIdType: 'userId', active: true, schemaVersion: 2 }
    ],
    ss: [
      {
        _id: 'post_violating_1',
        schoolId: 'tjarts',
        time: '2026-11-01 20:00:00',
        ss_xx: {
          lzid: 'user_author',
          username: '违规小张',
          userphoto: 'https://example.com/avatar.png',
          nr: '这是涉嫌散布不实兼职广告的帖子正文内容',
          tp: ['https://example.com/img1.png', 'https://example.com/img2.png'],
          jubao: [['user_reporter'], 1],
          lastReportReason: '涉嫌发布虚假广告营销',
          lastReportTime: 1730462400000,
          reportStatus: 'pending'
        }
      }
    ]
  }, 'admin_openid')

  const { adminAction } = loadCloudModules(env.cloud)

  // 调用 listReports
  const res = await adminAction.main({
    action: 'listReports',
    schoolId: 'tjarts'
  })

  if (!res.success) console.error('adminAction failure:', res)
  assert.equal(res.success, true)
  assert.ok(Array.isArray(res.data.reports))
  const reportItem = res.data.reports.find(r => r.postId === 'post_violating_1')
  assert.ok(reportItem, '应当能查询到被举报的帖子待办')

  // 校验详细字段完整性
  assert.equal(reportItem.postId, 'post_violating_1')
  assert.equal(reportItem.collectionName, 'ss')
  assert.equal(reportItem.schoolId, 'tjarts')
  assert.equal(reportItem.reportCount, 1)
  assert.equal(reportItem.authorName, '违规小张')
  assert.equal(reportItem.postText, '这是涉嫌散布不实兼职广告的帖子正文内容')
  assert.deepEqual(reportItem.postImages, ['https://example.com/img1.png', 'https://example.com/img2.png'])
  assert.equal(reportItem.reason, '涉嫌发布虚假广告营销')
  assert.equal(reportItem.postTime, '2026-11-01 20:00:00')
  assert.ok(reportItem.postSummary)
  assert.equal(reportItem.postSummary.nr, '这是涉嫌散布不实兼职广告的帖子正文内容')
})

test('【举报提交与回显】jubao 云函数记录理由并在待办中完整回显', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_admin', userId: 'user_admin', _openid: 'admin_openid', schoolId: 'tjarts' },
      { _id: 'u_user1', userId: 'user_one', _openid: 'user1_openid', schoolId: 'tjarts' },
      { _id: 'u_user2', userId: 'user_two', _openid: 'user2_openid', schoolId: 'tjarts' }
    ],
    admin_roles: [
      { _id: 'r_admin', userId: 'user_admin', role: 'hq_admin', schoolId: '*', subjectIdType: 'userId', active: true, schemaVersion: 2 }
    ],
    ss: [
      {
        _id: 'post_new_1',
        schoolId: 'tjarts',
        time: '2026-11-01 22:00:00',
        ss_xx: {
          lzid: 'user_two',
          username: '测试小李',
          nr: '这是刚发布的争议帖子正文',
          tp: [],
          jubao: [[], 0]
        }
      }
    ]
  }, 'user1_openid')

  const { jubao, adminAction } = loadCloudModules(env.cloud)

  // 1. 用户举报并附带具体理由
  const reportRes = await jubao.main({
    id: 'post_new_1',
    schoolId: 'tjarts',
    type: 'ss',
    reason: '人身攻击与恶意中伤',
    time: 1730463000000
  })
  if (!reportRes.success) console.error('jubao failure:', reportRes)
  assert.equal(reportRes.success, true)

  // 2. 切换为大主持人读取待办列表
  env.setOpenid('admin_openid')
  const listRes = await adminAction.main({
    action: 'listReports',
    schoolId: 'tjarts'
  })
  if (!listRes.success) console.error('adminAction 2 failure:', listRes)
  assert.equal(listRes.success, true)
  const item = listRes.data.reports.find(r => r.postId === 'post_new_1')
  assert.ok(item)
  assert.equal(item.reportCount, 1)
  assert.equal(item.reason, '人身攻击与恶意中伤')
  assert.equal(item.postText, '这是刚发布的争议帖子正文')
})

test('【申诉待办】listAppeals 自动补充被下架原帖的正文、配图与发帖人信息', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_admin', userId: 'user_admin', _openid: 'admin_openid', schoolId: 'tjarts' },
      { _id: 'u_appellant', userId: 'user_appellant', _openid: 'appellant_openid', schoolId: 'tjarts' }
    ],
    admin_roles: [
      { _id: 'r_admin', userId: 'user_admin', role: 'hq_admin', schoolId: '*', subjectIdType: 'userId', active: true, schemaVersion: 2 }
    ],
    appeals: [
      {
        _id: 'appeal_001',
        postId: 'post_appealed_1',
        schoolId: 'tjarts',
        status: 'pending',
        targetType: 'post',
        reason: '我的帖子只是日常分享，没有任何广告违规，申请解封恢复展示',
        createdAt: 1730464000000
      }
    ],
    ss: [
      {
        _id: 'post_appealed_1',
        schoolId: 'tjarts',
        status: 'hidden',
        moderationStatus: 'hidden',
        ss_xx: {
          lzid: 'user_appellant',
          username: '申诉同学小陈',
          nr: '这是被误判隐藏的原帖正文内容，记录美术馆布展经历',
          tp: ['https://example.com/art1.png']
        }
      }
    ]
  }, 'admin_openid')

  const { adminAction } = loadCloudModules(env.cloud)

  // 1. 调用 listAppeals 查询待办申诉
  const res = await adminAction.main({
    action: 'listAppeals',
    schoolId: 'tjarts',
    status: 'pending'
  })

  assert.equal(res.success, true)
  assert.ok(Array.isArray(res.data.appeals))
  const appealItem = res.data.appeals.find(a => a._id === 'appeal_001')
  assert.ok(appealItem)
  assert.equal(appealItem.postId, 'post_appealed_1')
  assert.equal(appealItem.authorName, '申诉同学小陈')
  assert.equal(appealItem.postText, '这是被误判隐藏的原帖正文内容，记录美术馆布展经历')
  assert.deepEqual(appealItem.postImages, ['https://example.com/art1.png'])
  assert.ok(appealItem.postSummary)
  assert.equal(appealItem.postSummary.nr, '这是被误判隐藏的原帖正文内容，记录美术馆布展经历')
})

test('【评论举报待办】listReports 自动联查并呈现被举报评论正文及原帖正文', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_admin', userId: 'user_admin', _openid: 'admin_openid', schoolId: 'tjarts' }
    ],
    admin_roles: [
      { _id: 'r_admin', userId: 'user_admin', role: 'hq_admin', schoolId: '*', subjectIdType: 'userId', active: true, schemaVersion: 2 }
    ],
    comment_reports: [
      {
        _id: 'cr_101',
        commentId: 'comm_bad_88',
        postId: 'post_main_99',
        schoolId: 'tjarts',
        reason: '涉嫌侮辱他人',
        status: 'pending',
        createdAt: 1730465000000
      }
    ],
    post_comments: [
      {
        _id: 'comm_bad_88',
        postId: 'post_main_99',
        schoolId: 'tjarts',
        content: '这是被其他同学举报的恶意辱骂评论文本',
        authorUserId: 'user_trouble',
        username: '匿名同学A'
      }
    ],
    ss: [
      {
        _id: 'post_main_99',
        schoolId: 'tjarts',
        ss_xx: {
          username: '楼主小吴',
          nr: '这是被评论的校园主帖正文'
        }
      }
    ]
  }, 'admin_openid')

  const { adminAction } = loadCloudModules(env.cloud)

  const res = await adminAction.main({
    action: 'listReports',
    schoolId: 'tjarts'
  })

  assert.equal(res.success, true)
  assert.ok(Array.isArray(res.data.reports))
  const commRep = res.data.reports.find(r => r.targetType === 'comment' && r.commentId === 'comm_bad_88')
  assert.ok(commRep, '应当包含评论举报项')
  assert.equal(commRep.targetContent, '违规评论：这是被其他同学举报的恶意辱骂评论文本')
  assert.equal(commRep.postText, '这是被评论的校园主帖正文')
  assert.equal(commRep.authorName, '匿名同学A')
})

test('HQ Overview returns school breakdown of hidden posts, host suggestions and appeals', async () => {
  const env = createInMemoryCloud({
    users: [
      {
        _id: 'u_hq',
        userId: 'user_hq',
        _openid: 'hq_openid',
        homeSchoolId: 'tjarts',
        registrationCompleted: true
      }
    ],
    admin_roles: [
      {
        schemaVersion: 2,
        subjectIdType: 'userId',
        userId: 'user_hq',
        schoolId: '*',
        role: 'hq_admin',
        active: true
      }
    ],
    schools: [
      { _id: 'tjarts', name: '天津美院', status: 'active' },
      { _id: 'nankai', name: '南开大学', status: 'active' }
    ],
    ss: [
      {
        _id: 'post_hid_1',
        schoolId: 'tjarts',
        status: 'hidden',
        moderationStatus: 'hidden',
        ss_xx: { nr: '已下架帖子1' }
      },
      {
        _id: 'post_hid_2',
        schoolId: 'tjarts',
        status: 'hidden',
        moderationStatus: 'hidden',
        ss_xx: { nr: '已下架帖子2' }
      }
    ],
    moderation_suggestions: [
      {
        _id: 'sug_1',
        schoolId: 'tjarts',
        status: 'pending',
        sourceType: 'small_host_suggestion',
        reason: '涉及违规推广'
      }
    ],
    appeals: [
      {
        _id: 'app_1',
        schoolId: 'tjarts',
        status: 'pending',
        reason: '被误封了请求解封'
      }
    ]
  }, 'hq_openid')

  const { adminAction } = loadCloudModules(env.cloud)

  const res = await adminAction.main({
    action: 'getHqHome',
    skip: 0,
    limit: 6
  })
  if (!res.success) {
    console.error('getHqHome failed:', res)
  }

  assert.equal(res.success, true)
  assert.ok(Array.isArray(res.data.schools))
  const tj = res.data.schools.find(s => s.schoolId === 'tjarts')
  assert.ok(tj, '应当包含天津美院')
  assert.equal(tj.hiddenPostsCount, 2, '已下架帖子数统计应为2')
  assert.equal(tj.pendingSuggestions, 1, '小主持建议待办应为1')
  assert.equal(tj.pendingAppeals, 1, '申诉待办应为1')
  assert.ok(tj.currentPinSummary, '应当包含各校置顶概况')
})

test('listHostPinHistory returns pin seat and past logs with author and post details', async () => {
  const now = Date.now()
  const env = createInMemoryCloud({
    users: [
      {
        _id: 'u_small',
        userId: 'user_small_1',
        _openid: 'small_openid',
        userinfo: { username: '小主持阿强' }
      },
      {
        _id: 'u_big',
        userId: 'user_big_1',
        _openid: 'big_openid',
        userinfo: { username: '大主持老李' }
      }
    ],
    admin_roles: [
      {
        _id: 'grant_small_1',
        schemaVersion: 2,
        subjectIdType: 'userId',
        userId: 'user_small_1',
        schoolId: 'tjarts',
        role: 'small_host',
        active: true
      },
      {
        _id: 'grant_big_1',
        schemaVersion: 2,
        subjectIdType: 'userId',
        userId: 'user_big_1',
        schoolId: 'tjarts',
        role: 'big_host',
        active: true
      },
      {
        _id: 'home_pin_school_tjarts',
        recordType: 'home_pin_school_seat',
        schoolId: 'tjarts',
        postId: 'post_pin_1',
        pinnedByUserId: 'user_small_1',
        startedAt: now - 3600000,
        expiresAt: now + 80000000
      }
    ],
    schools: [
      { _id: 'tjarts', id: 'tjarts', name: '天津美院', status: 'active' }
    ],
    ss: [
      {
        _id: 'post_pin_1',
        schoolId: 'tjarts',
        ss_xx: { nr: '这是当前正在置顶的校园官方活动', tp: ['http://img1.png'] }
      }
    ],
    admin_logs: [
      {
        _id: 'log_pin_1',
        schoolId: 'tjarts',
        action: 'pinHostPost',
        actorId: 'user_small_1',
        actorRole: { role: 'small_host' },
        target: { postId: 'post_pin_1' },
        result: { hours: 24, expiresAt: now + 80000000 },
        createdAt: now - 3600000
      }
    ]
  }, 'small_openid')

  const { adminAction } = loadCloudModules(env.cloud)

  const res = await adminAction.main({
    action: 'listHostPinHistory',
    schoolId: 'tjarts'
  })
  if (!res.success) {
    console.error('listHostPinHistory failed:', res)
  }

  assert.equal(res.success, true)
  assert.ok(res.data.currentPin, '应当返回当前生效的置顶')
  assert.equal(res.data.currentPin.postId, 'post_pin_1')
  assert.equal(res.data.currentPin.pinnedByName, '小主持阿强')
  assert.equal(res.data.currentPin.postText, '这是当前正在置顶的校园官方活动')
  assert.ok(Array.isArray(res.data.history))
  assert.equal(res.data.history.length, 1)
  assert.equal(res.data.history[0].actorName, '小主持阿强')
  assert.equal(res.data.history[0].status, 'active')
})

test('HQ pin overview removed; small host pin reuses school home', async () => {
  const fs = require('fs')
  const path = require('path')
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-governance/admin-governance.wxml'), 'utf8')
  const home = fs.readFileSync(path.join(__dirname, '../miniprogram/package-admin/pages/admin-school-home/admin-school-home.wxml'), 'utf8')
  assert.match(wxml, /scroll-view class="nav-tabs-scroll/, '工作台导航必须支持横向滑动')
  assert.equal(wxml.includes('hq-pin-school-card'), false, '总部置顶大盘已迁到院校首页')
  assert.equal(wxml.includes("currentTab === 10"), false, '治理页不再保留重复置顶 Tab')
  assert.ok(home.includes('sh-pin-section'), '小主持置顶统一复用院校首页')
})

test('listMyHostSuggestions and suggestHostPost graceful fallback when moderation_suggestions table does not exist', async () => {
  const env = createInMemoryCloud({
    users: [
      {
        _id: 'u_small',
        userId: 'user_small_1',
        _openid: 'small_openid',
        userinfo: { username: '小主持阿强' }
      }
    ],
    admin_roles: [
      {
        _id: 'r_small',
        userId: 'user_small_1',
        role: 'small_host',
        schoolId: 'tjarts',
        active: true,
        schemaVersion: 2,
        subjectIdType: 'userId'
      }
    ],
    schools: [
      {
        _id: 'tjarts',
        id: 'tjarts',
        schoolId: 'tjarts',
        name: '天津美院',
        status: 'active'
      }
    ]
  }, 'small_openid')

  // 模拟未创建表时抛出 -502005 错误
  const origCollection = env.cloud.database().collection
  let createCalled = false
  env.cloud.database().createCollection = async (name) => {
    createCalled = true
    return { errMsg: 'createCollection:ok' }
  }
  env.cloud.database().collection = function (name) {
    if (name === 'moderation_suggestions' && !createCalled) {
      const err = new Error('Db or Table not exist: moderation_suggestions')
      err.errCode = -502005
      throw err
    }
    return origCollection.call(this, name)
  }

  const { adminAction } = loadCloudModules(env.cloud)
  const res = await adminAction.main({
    action: 'listMyHostSuggestions',
    schoolId: 'tjarts'
  })

  assert.equal(res.success, true, '即使底层集合不存在，也应安全降级返回成功')
  assert.deepEqual(res.data.suggestions, [], '应安全返回空建议数组')
  assert.equal(createCalled, true, '应自动触发底层建表创建 moderation_suggestions')
})

test('【普通举报列表】1 次举报可见，下架后移出并转入违规内容', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_admin', userId: 'user_admin', _openid: 'admin_openid', schoolId: 'tjarts' },
      { _id: 'u_author', userId: 'user_author', _openid: 'author_openid', schoolId: 'tjarts' }
    ],
    admin_roles: [
      { _id: 'r_admin', userId: 'user_admin', role: 'hq_admin', schoolId: '*', subjectIdType: 'userId', active: true, schemaVersion: 2 }
    ],
    ss: [
      {
        _id: 'post_one_report',
        schoolId: 'tjarts',
        status: 'active',
        moderationStatus: 'active',
        ss_xx: {
          lzid: 'user_author', nr: '仅被举报一次的帖子',
          jubao: [['reporter_1'], 1], reportStatus: 'pending'
        }
      },
      {
        _id: 'post_auto_hidden',
        schoolId: 'tjarts',
        status: 'hidden',
        moderationStatus: 'hidden',
        ss_xx: {
          lzid: 'user_author', nr: '已被自动隐藏的帖子',
          jubao: [['r1', 'r2'], 10], reportStatus: 'auto_hidden'
        }
      }
    ]
  }, 'admin_openid')

  const { adminAction } = loadCloudModules(env.cloud)
  const res = await adminAction.main({ action: 'listReports', schoolId: 'tjarts' })
  assert.equal(res.success, true)
  const ids = res.data.reports.map(item => item.postId)
  assert.ok(ids.includes('post_one_report'), '被打过一次的帖子应显示在普通举报')
  assert.equal(ids.includes('post_auto_hidden'), false, '已下架帖子不应再显示在普通举报')
})

test('【普通举报】大主持可查看本校举报并忽略，但看不到举报人字段', async () => {
  const env = createInMemoryCloud({
    users: [
      { _id: 'u_big', userId: 'big_user', _openid: 'big_openid', schoolId: 'tjarts' },
      { _id: 'u_author', userId: 'author_user', _openid: 'author_openid', schoolId: 'tjarts' }
    ],
    admin_roles: [
      { _id: 'r_big', userId: 'big_user', role: 'big_host', schoolId: 'tjarts', active: true, schemaVersion: 2, subjectIdType: 'userId' }
    ],
    schools: [
      { _id: 'tjarts', id: 'tjarts', schoolId: 'tjarts', name: '天津美院', status: 'active' }
    ],
    ss: [
      { _id: 'post_report_big', schoolId: 'tjarts', status: 'active', moderationStatus: 'active',
        ss_xx: { lzid: 'author_user', nr: '被普通举报的帖子', jubao: [['reporter_1'], 1], reportStatus: 'pending' } }
    ]
  }, 'big_openid')

  const { adminAction } = loadCloudModules(env.cloud)
  const listRes = await adminAction.main({ action: 'listReports', schoolId: 'tjarts' })
  assert.equal(listRes.success, true)
  assert.ok(listRes.data.reports.some(item => item.postId === 'post_report_big'))
  assert.equal(JSON.stringify(listRes.data.reports).includes('reporter_1'), false, '不应暴露举报人')

  const ignoreRes = await adminAction.main({
    action: 'resolveReport', postId: 'post_report_big', schoolId: 'tjarts',
    status: 'ignored', reason: '核实无违规'
  })
  assert.equal(ignoreRes.success, true)
  assert.equal(ignoreRes.data.reportStatus, 'dismissed')
  const after = await adminAction.main({ action: 'listReports', schoolId: 'tjarts' })
  assert.equal(after.data.reports.some(item => item.postId === 'post_report_big'), false)
})
