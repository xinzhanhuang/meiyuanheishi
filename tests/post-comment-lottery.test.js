const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('module')

// 1. 静态结构与规范校验
test('发帖页、详情页及 lottery-box 静态结构 1:1 对齐朵朵', () => {
  // A. 发帖页 post.wxml
  const postWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/post.wxml'), 'utf8')
  assert.ok(postWxml.includes('/images/post/icon_gift.png'), '发帖页必须包含 🎁 默认未激活灰色礼物图标')
  assert.ok(postWxml.includes('/images/post/icon_gift_on.png'), '发帖页必须包含 🎁 激活高亮蓝色礼物图标')
  assert.ok(!postWxml.includes('icon_mic.png'), '发帖页必须移除 🎤 录音图标')
  assert.ok(!postWxml.includes('onRecordTap'), '发帖页必须移除录音事件')
  assert.ok(postWxml.includes('onToggleLottery'), '发帖页必须绑定抽奖切换事件')
  assert.ok(postWxml.includes('duo-vote-module-container duo-post-lottery-card'), '发帖页抽奖卡片必须与投票卡片容器规范完全对齐')
  const postWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/post.wxss'), 'utf8')
  assert.ok(postWxss.includes('margin: 0 36rpx 28rpx 36rpx !important;'), '投票与抽奖卡片左右留白必须统一为 36rpx')
  assert.ok(postWxml.includes('奖品名称'), '必须包含奖品名称输入')
  assert.ok(postWxml.includes('中奖份数'), '必须包含中奖份数步进器')
  assert.ok(postWxml.includes('开奖时间'), '必须包含开奖时间选择')

  // B. 发帖提交逻辑
  const flowCode = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/utils/post-submit-flow.js'), 'utf8')
  assert.ok(flowCode.includes('请填写抽奖奖品名称'), '必须前置校验抽奖奖品名称不可为空')
  assert.ok(flowCode.includes('activeLottery'), '必须组装 activeLottery 对象')

  // C. 抽奖卡片组件 lottery-box
  const boxWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/lottery-box/lottery-box.wxml'), 'utf8')
  assert.ok(boxWxml.includes('开奖时间：'), '必须展示开奖时间')
  assert.ok(boxWxml.includes('抽奖条件：') && boxWxml.includes('评论本帖'), '必须展示抽奖条件')
  assert.ok(boxWxml.includes('未参与') && boxWxml.includes('待开奖'), '未开奖时必须展示参与状态角标')
  assert.ok(boxWxml.includes('查看中奖名单'), '开奖后必须展示查看中奖名单')
  assert.ok(boxWxml.includes('中奖用户将从所有评论本帖的用户中随机抽取'), '必须包含朵朵 1:1 抽奖说明')
  assert.ok(boxWxml.includes('若发生拒绝发放奖品等行为'), '必须包含履约保障与处罚声明')

  // D. 详情页 plate2
  const plate2Json = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.json'), 'utf8')
  const plate2Wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
  assert.ok(plate2Json.includes('"lottery-box"'), 'plate2.json 必须注册 lottery-box 组件')
  assert.ok(plate2Wxml.includes('<lottery-box'), 'plate2.wxml 必须渲染 lottery-box 组件')
})

// 2. 云函数抽奖逻辑测试：joinLottery 与 drawLottery
test('云函数 joinLottery 参与门槛与防刷校验', async () => {
  let currentOpenid = 'author_openid'
  let postDb = {
    _id: 'post_100',
    _openid: 'author_openid',
    authorId: 'usr_author',
    lottery: {
      enabled: true,
      prizeName: '奶茶一杯',
      prizeCount: 2,
      drawTime: Date.now() + 86400000,
      condition: 'comment',
      isEnd: false,
      joinUserIds: [],
      winners: []
    },
    ss_xx: {
      huifu: [
        { authorId: 'usr_commenter1', userId: 'usr_commenter1', nr: '我要抽奖' },
        { authorId: 'usr_commenter2', userId: 'usr_commenter2', nr: '冲冲冲' }
      ]
    }
  }

  const users = [
    { _openid: 'author_openid', userId: 'usr_author', userinfo: { username: '发帖楼主' } },
    { _openid: 'user1_openid', userId: 'usr_commenter1', userinfo: { username: '小红' } },
    { _openid: 'user2_openid', userId: 'usr_commenter2', userinfo: { username: '小李' } },
    { _openid: 'user3_openid', userId: 'usr_silent', userinfo: { username: '路人没评论' } }
  ]

  const mockDb = {
    command: {
      nin: (arr) => ({ $nin: arr }),
      in: (arr) => ({ $in: arr }),
      pull: (val) => ({ $pull: val }),
      addToSet: (val) => ({ $addToSet: val }),
      or: (arr) => ({ $or: arr }),
      and: (arr) => ({ $and: arr })
    },
    collection: (coll) => ({
      where: (query) => ({
        limit: () => ({
          get: async () => {
            if (coll === 'users') {
              const u = users.filter(x => (!query._openid || x._openid === query._openid) &&
                (!query.userId || (query.userId.$in && query.userId.$in.includes(x.userId))))
              return { data: u }
            }
            return { data: [] }
          }
        }),
        count: async () => ({ total: 0 })
      }),
      doc: (id) => ({
        get: async () => ({ data: postDb }),
        update: async ({ data }) => {
          if (data['lottery.joinUserIds']) {
            if (data['lottery.joinUserIds'].$addToSet) {
              const uid = data['lottery.joinUserIds'].$addToSet
              if (!postDb.lottery.joinUserIds.includes(uid)) postDb.lottery.joinUserIds.push(uid)
            } else if (data['lottery.joinUserIds'].$pull) {
              const uid = data['lottery.joinUserIds'].$pull
              postDb.lottery.joinUserIds = postDb.lottery.joinUserIds.filter(x => x !== uid)
            }
          }
          if (data['lottery.isEnd']) {
            postDb.lottery.isEnd = true
            postDb.lottery.winners = data['lottery.winners']
          }
          return { stats: { updated: 1 } }
        }
      })
    })
  }

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init() {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => mockDb,
        getWXContext: () => ({ OPENID: currentOpenid })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const cloudFile = require.resolve('../cloudfunctions/getPublicContent/index.js')
  delete require.cache[cloudFile]

  try {
    const cloudModule = require(cloudFile)
    const { joinLottery, drawLottery } = cloudModule._private

    // A. 发帖人本人不能参与自己的抽奖
    currentOpenid = 'author_openid'
    const authorRes = await joinLottery({ postId: 'post_100', op: 'join' }, currentOpenid)
    assert.equal(authorRes.errCode, 'AUTHOR_CANNOT_JOIN', '楼主本人不得参与抽奖')

    // B. 未在评论区留言的用户被拦截
    currentOpenid = 'user3_openid'
    const silentRes = await joinLottery({ postId: 'post_100', op: 'join' }, currentOpenid)
    assert.equal(silentRes.errCode, 'NOT_COMMENTED', '未发表评论的用户必须被拦截')

    // C. 评论区真实留言过的用户成功参与
    currentOpenid = 'user1_openid'
    const joinRes1 = await joinLottery({ postId: 'post_100', op: 'join' }, currentOpenid)
    assert.equal(joinRes1.success, true, '留过言的用户参与成功')
    assert.equal(joinRes1.hasJoin, true)
    assert.ok(postDb.lottery.joinUserIds.includes('usr_commenter1'))

    // 用户2也参与
    currentOpenid = 'user2_openid'
    await joinLottery({ postId: 'post_100', op: 'join' }, currentOpenid)
    assert.ok(postDb.lottery.joinUserIds.includes('usr_commenter2'))

    // D. 取消参与
    currentOpenid = 'user1_openid'
    const cancelRes = await joinLottery({ postId: 'post_100', op: 'cancel' }, currentOpenid)
    assert.equal(cancelRes.success, true)
    assert.equal(cancelRes.hasJoin, false)
    assert.ok(!postDb.lottery.joinUserIds.includes('usr_commenter1'))

    // 用户1再次参与
    await joinLottery({ postId: 'post_100', op: 'join' }, currentOpenid)

    // E. 开奖测试：未到时间且非楼主开奖被拒
    currentOpenid = 'user1_openid'
    const earlyDraw = await drawLottery({ postId: 'post_100' }, currentOpenid)
    assert.equal(earlyDraw.errCode, 'NOT_TIME_YET', '未到开奖时间非楼主不可开奖')

    // F. 发帖人提前开奖或到期开奖
    currentOpenid = 'author_openid'
    const drawRes = await drawLottery({ postId: 'post_100' }, currentOpenid)
    assert.equal(drawRes.success, true)
    assert.equal(drawRes.isEnd, true)
    assert.equal(drawRes.winners.length, 2, '中奖份数为2且候选人充足时中奖2人')
    assert.ok(!drawRes.winners.some(w => w.userId === 'usr_author'), '中奖名单必须严格排除发帖楼主')

    // G. 详情与列表必须透传 lottery 供详情页 plate2 展示
    const { detailPost, publicPost } = cloudModule._private
    const projectedDetail = detailPost(postDb, 'user1_openid', false, null)
    assert.ok(projectedDetail.lottery, 'detailPost 必须返回 lottery 对象')
    assert.equal(projectedDetail.lottery.prizeName, '奶茶一杯')
    assert.ok(projectedDetail.ss_xx.lottery, 'detailPost.ss_xx 必须包含 lottery 兼容字段')

    const projectedPublic = publicPost(postDb, 'user1_openid', 'school', null, null, null)
    assert.ok(projectedPublic.lottery, 'publicPost 必须返回 lottery 对象')
  } finally {
    Module._load = originalLoad
    delete require.cache[cloudFile]
  }
})
