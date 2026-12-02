const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const sharedIdentity = require('../cloudfunctions/login/lib/identity')
const vm = require('node:vm')

const loginIndexSource = fs.readFileSync(path.join(__dirname, '../cloudfunctions/login/index.js'), 'utf8')
const userHomeWxmlSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
const userHomeWxssSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/user-home/user-home.wxss'), 'utf8')
const userHomeJsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/user-home/user-home.js'), 'utf8')

function createLoginSandbox(dbData) {
  const db = {
    command: {
      or: (...args) => ({ $or: Array.isArray(args[0]) ? args[0] : args }),
      in: arr => ({ $in: arr })
    },
    collection: name => {
      const rows = dbData[name] || []
      return {
        add: async ({ data }) => {
          rows.push(data)
          return { _id: data._id || 'gen-id' }
        },
        doc: id => ({
          get: async () => {
            const found = rows.find(r => r._id === id || r.id === id)
            if (!found) throw new Error('NOT_FOUND')
            return { data: found }
          },
          update: async ({ data }) => {
            const found = rows.find(r => r._id === id || r.id === id)
            if (!found) throw new Error('NOT_FOUND')
            Object.assign(found, data)
            return { stats: { updated: 1 } }
          }
        }),
        where: query => ({
          limit: () => ({
            get: async () => {
              const matched = rows.filter(r => {
                if (query.$or) {
                  return query.$or.some(sub => {
                    for (const k of Object.keys(sub)) {
                      if (r[k] === sub[k]) return true
                    }
                    return false
                  })
                }
                for (const k of Object.keys(query)) {
                  if (k === 'masks.identityId') {
                    const masks = Array.isArray(r.masks) ? r.masks : []
                    if (!masks.some(m => m && m.identityId === query[k])) return false
                    continue
                  }
                  if (r[k] !== query[k]) return false
                }
                return true
              })
              return { data: matched }
            }
          })
        })
      }
    }
  }

  let currentOpenid = 'visitor-openid'
  const cloud = {
    init: () => {},
    DYNAMIC_CURRENT_ENV: 'test',
    database: () => db,
    getWXContext: () => ({ OPENID: currentOpenid })
  }

  let handler
  vm.runInNewContext(loginIndexSource, {
    cloud,
    exports: {
      set main(fn) { handler = fn }
    },
    require: name => {
      if (name === 'wx-server-sdk') return cloud
      if (name.includes('referral')) return { bindReferral: async () => ({}) }
      if (name === './lib/identity') return sharedIdentity
      if (name.includes('identity')) return {
        newUserId: () => 'uid_' + Date.now(),
        newUserDocumentId: () => 'doc_' + Date.now(),
        reserveUserId: async () => 'uid_' + Date.now()
      }
      return {}
    },
    console: { log() {}, warn() {}, error() {} }
  })

  return { handler, dbData, setCallerOpenid: id => { currentOpenid = id } }
}

test('1. WXML & WXSS contain exact DuoDuo profile layout (popularity + visitor bubble + drawer)', () => {
  const currentWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  const currentWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/user-home/user-home.wxss'), 'utf8')

  assert.equal(currentWxml.includes('duo-visitor-bubble'), true)
  assert.equal(currentWxml.includes('最近访客'), true)
  assert.equal(currentWxml.includes('人气值'), true)
  assert.equal(currentWxml.includes('avatar-stack'), true)
  assert.equal(currentWxml.includes('visitor-sheet-mask'), true)
  assert.equal(currentWxml.includes('visitor-sheet-panel'), true)
  assert.equal(currentWxml.includes('openVisitorSheet'), true)
  assert.equal(currentWxml.includes('closeVisitorSheet'), true)

  assert.equal(currentWxss.includes('.duo-visitor-bubble'), true)
  assert.equal(currentWxss.includes('.popularity-val'), true)
  assert.equal(currentWxss.includes('.avatar-stack'), true)
  assert.equal(currentWxss.includes('.stack-avatar'), true)
  assert.equal(currentWxss.includes('.visitor-sheet-panel'), true)
  assert.equal(currentWxss.includes('.visitor-row-avatar'), true)
})

test('2. CloudFunction login: recordProfileVisit records visitor and merges duplicate visits', async () => {
  const dbData = {
    users: [
      {
        _id: 'u-target',
        userId: 'target-001',
        _openid: 'target-openid',
        username: '被访问者',
        userphoto: 'target.png',
        recentVisitors: [],
        visitorCount: 0
      },
      {
        _id: 'u-visitor',
        userId: 'visitor-001',
        _openid: 'visitor-openid',
        username: '小明同学',
        userphoto: 'visitor.png',
        gender: '男生♂'
      }
    ]
  }

  const { handler, setCallerOpenid } = createLoginSandbox(dbData)
  setCallerOpenid('visitor-openid')

  // 1. 访客访问目标主页
  const visitRes1 = await handler({
    action: 'recordProfileVisit',
    targetUserId: 'target-001',
    schoolId: 'S1'
  })

  assert.equal(visitRes1.success, true)
  assert.equal(visitRes1.visitorCount, 1)
  assert.equal(visitRes1.recentVisitors.length, 1)
  assert.equal(visitRes1.recentVisitors[0].visitorUserId, 'visitor-001')
  assert.equal(visitRes1.recentVisitors[0].visitorName, '小明同学')
  assert.equal(visitRes1.recentVisitors[0].visitCount, 1)

  // 2. 目标主页查询公开资料，应包含访客
  setCallerOpenid('other-openid')
  const profileRes = await handler({
    action: 'getPublicProfile',
    targetUserId: 'target-001'
  })

  assert.equal(profileRes.success, true)
  assert.equal(profileRes.profile.visitorCount, 1)
  assert.equal(profileRes.profile.recentVisitors.length, 1)

  // 3. 同一访客再次访问，应更新时间戳与频次（去重合并防刷）
  setCallerOpenid('visitor-openid')
  const visitRes2 = await handler({
    action: 'recordProfileVisit',
    targetUserId: 'target-001',
    schoolId: 'S1'
  })

  assert.equal(visitRes2.success, true)
  assert.equal(visitRes2.visitorCount, 1) // 独立访客数不重复递增
  assert.equal(visitRes2.recentVisitors.length, 1)
  assert.equal(visitRes2.recentVisitors[0].visitCount, 2)
})

test('3. CloudFunction login: self visit does not record into recentVisitors', async () => {
  const dbData = {
    users: [
      {
        _id: 'u-self',
        userId: 'user-self-001',
        _openid: 'self-openid',
        username: '本人',
        recentVisitors: [],
        visitorCount: 0
      }
    ]
  }

  const { handler, setCallerOpenid } = createLoginSandbox(dbData)
  setCallerOpenid('self-openid')
  const res = await handler({
    action: 'recordProfileVisit',
    targetUserId: 'user-self-001'
  })

  assert.equal(res.success, true)
  assert.equal(res.isSelf, true)
  assert.equal(dbData.users[0].recentVisitors.length, 0)
  assert.equal(dbData.users[0].visitorCount, 0)
})

test('4. user-home.js formats visitor relative time and handles visitor avatar tap and sheet', () => {
  let pageDef
  const navigations = []
  const currentJsSource = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/user-home/user-home.js'), 'utf8')
  vm.runInNewContext(currentJsSource, {
    Page: def => { pageDef = def },
    getApp: () => ({ userInfo: { userId: 'u-me' } }),
    require: () => ({}),
    wx: {
      navigateTo: opt => navigations.push(opt)
    },
    console: { log() {}, warn() {}, error() {} }
  })

  // 1. 相对时间测试
  const now = Date.now()
  assert.equal(pageDef.formatVisitorTime(now - 30 * 1000), '刚刚')
  assert.equal(pageDef.formatVisitorTime(now - 10 * 60 * 1000), '10分钟前')
  assert.equal(pageDef.formatVisitorTime(now - 3 * 3600 * 1000), '3小时前')
  assert.equal(pageDef.formatVisitorTime(now - 2 * 86400 * 1000), '2天前')

  // 2. 抽屉打开与关闭
  const ctx = {
    data: { ...pageDef.data },
    setData(patch) { Object.assign(this.data, patch) }
  }
  pageDef.openVisitorSheet.call(ctx)
  assert.equal(ctx.data.showVisitorSheet, true)
  pageDef.closeVisitorSheet.call(ctx)
  assert.equal(ctx.data.showVisitorSheet, false)

  // 3. 点击访客头像跳转并关闭抽屉测试
  ctx.data.showVisitorSheet = true
  pageDef.onVisitorTap.call(ctx, {
    currentTarget: {
      dataset: { userId: 'visitor-xyz' }
    }
  })

  assert.equal(ctx.data.showVisitorSheet, false)
  assert.equal(navigations.length, 1)
  assert.match(navigations[0].url, /\/pages\/user-home\/user-home\?userId=visitor-xyz/)
})

test('5. CloudFunction login: mask profile records independent visitors without leaking main account', async () => {
  const dbData = {
    users: [
      {
        _id: 'u-owner',
        userId: 'owner-001',
        _openid: 'owner-openid',
        username: '真实主账号',
        userphoto: 'owner.png',
        recentVisitors: [],
        visitorCount: 0,
        masks: [
          {
            identityId: 'mask-alpha',
            nickname: '神秘小猫',
            avatar: 'cat.png'
          }
        ]
      },
      {
        _id: 'u-visitor',
        userId: 'visitor-002',
        _openid: 'visitor-openid-2',
        username: '路人甲',
        userphoto: 'v2.png',
        gender: '女生♀'
      }
    ]
  }

  const { handler, setCallerOpenid } = createLoginSandbox(dbData)

  // 1. 本人访问自己的马甲主页：不计入访客
  setCallerOpenid('owner-openid')
  const selfRes = await handler({
    action: 'recordProfileVisit',
    maskId: 'mask-alpha'
  })
  assert.equal(selfRes.success, true)
  assert.equal(selfRes.isSelf, true)
  assert.equal(dbData.users[0].masks[0].visitorCount, undefined)

  // 2. 他人访问马甲主页：只记录在马甲上，不污染主账号访客
  setCallerOpenid('visitor-openid-2')
  const visitRes = await handler({
    action: 'recordProfileVisit',
    maskId: 'mask-alpha',
    schoolId: 'S1'
  })
  assert.equal(visitRes.success, true)
  assert.equal(visitRes.visitorCount, 1)
  assert.equal(visitRes.recentVisitors[0].visitorUserId, 'visitor-002')
  assert.equal(dbData.users[0].visitorCount, 0)
  assert.equal(dbData.users[0].recentVisitors.length, 0)

  // 3. 查询马甲公开资料：返回马甲访客，且绝不泄露主账号 userId/username
  const profileRes = await handler({
    action: 'getPublicProfile',
    maskId: 'mask-alpha'
  })
  assert.equal(profileRes.success, true)
  assert.equal(profileRes.profile.userId, '')
  assert.equal(profileRes.profile.username, '神秘小猫')
  assert.equal(profileRes.profile.visitorCount, 1)
  assert.equal(profileRes.profile.recentVisitors.length, 1)

  // 4. 主页 WXML 不展示暴露马甲身份的头像面具角标
  const currentWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/user-home/user-home.wxml'), 'utf8')
  assert.equal(currentWxml.includes('profile-avatar-badge'), false)
})

test('6. CloudFunction login: AI profile records visitors and returns them on getPublicProfile', async () => {
  const dbData = {
    users: [
      {
        _id: 'u-visitor',
        userId: 'visitor-003',
        _openid: 'visitor-openid-3',
        username: '美术生小王',
        userphoto: 'v3.png',
        gender: '男生♂'
      }
    ],
    ai_auto_post_state: []
  }

  const { handler, setCallerOpenid } = createLoginSandbox(dbData)
  setCallerOpenid('visitor-openid-3')

  const visitRes = await handler({
    action: 'recordProfileVisit',
    targetUserId: 'ai:xiamen_arts:akai',
    schoolId: 'xiamen_arts'
  })
  assert.equal(visitRes.success, true)
  assert.equal(visitRes.visitorCount, 1)
  assert.equal(visitRes.recentVisitors[0].visitorName, '美术生小王')

  const profileRes = await handler({
    action: 'getPublicProfile',
    targetUserId: 'ai:xiamen_arts:akai'
  })
  assert.equal(profileRes.success, true)
  assert.equal(profileRes.profile.visitorCount, 1)
  assert.equal(profileRes.profile.recentVisitors.length, 1)
})

test('7. CloudFunction login: AI profile mixes 4-9 deterministic peer AI visitors with real visitors', async () => {
  const roles = {}
  for (let i = 1; i <= 12; i++) {
    roles[`r${i}`] = {
      name: `同学${i}`,
      gender: i % 2 === 0 ? '女' : '男',
      avatar: `cloud://env/ai_avatars/ai_avatar_0${i}.png`,
      enabled: true
    }
  }
  const dbData = {
    users: [
      {
        _id: 'u-real-1',
        _openid: 'real-openid-1',
        userId: 'u_real_1',
        homeSchoolId: 'artfzu',
        userinfo: { username: '真人访客', userphoto: '/img/real.png', gender: '女生♀' }
      }
    ],
    schools: [
      { _id: 'artfzu', schoolId: 'artfzu', name: '厦门工艺美术学院', status: 'active', aiAutoPost: { roles } }
    ],
    ai_auto_post_state: []
  }

  const { handler, setCallerOpenid } = createLoginSandbox(dbData)
  setCallerOpenid('real-openid-1')

  const p1 = await handler({ action: 'getPublicProfile', targetUserId: 'ai:artfzu:r1' })
  assert.equal(p1.success, true)
  assert.ok(p1.profile.recentVisitors.length >= 4 && p1.profile.recentVisitors.length <= 9)
  assert.equal(p1.profile.recentVisitors.some(v => v.visitorUserId === 'ai:artfzu:r1'), false)
  assert.ok(['男生♂', '女生♀'].includes(p1.profile.recentVisitors[0].visitorGender))

  const v1 = await handler({ action: 'recordProfileVisit', targetUserId: 'ai:artfzu:r1', schoolId: 'artfzu' })
  assert.equal(v1.success, true)
  assert.equal(v1.recentVisitors[0].visitorName, '真人访客')
  assert.equal(v1.visitorCount, p1.profile.visitorCount + 1)
})
