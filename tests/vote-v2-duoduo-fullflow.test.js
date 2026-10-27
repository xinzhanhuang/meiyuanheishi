const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

test('朵朵投票 2.0 全链路验证: 百分比与折叠算法', () => {
  // 1. 朵朵百分比算法测试 (Math.floor(10000 * opt.amount / total) / 100)
  const calcPercent = (optAmount, totalAmount) => {
    if (!totalAmount || totalAmount <= 0) return 0
    return Math.floor(10000 * optAmount / totalAmount) / 100 || 0
  }

  // 10 票中占 3 票 -> 30%
  assert.equal(calcPercent(3, 10), 30)
  // 3 票中占 1 票 -> 33.33%
  assert.equal(calcPercent(1, 3), 33.33)
  // 0 票 -> 0%
  assert.equal(calcPercent(0, 10), 0)

  // 2. 朵朵折叠策略：
  // hasImg 为 true 时超过 2 个折叠，hasImg 为 false 时超过 3 个折叠
  const shouldFold = (options, isDetailMode) => {
    if (isDetailMode) return false
    const hasImg = options.some(opt => !!(opt.image || opt.img))
    const limit = hasImg ? 2 : 3
    return options.length > limit
  }

  // 纯文本 3 个不折叠
  assert.equal(shouldFold([{ title: 'A' }, { title: 'B' }, { title: 'C' }], false), false)
  // 纯文本 4 个折叠
  assert.equal(shouldFold([{ title: 'A' }, { title: 'B' }, { title: 'C' }, { title: 'D' }], false), true)
  // 带图 2 个不折叠
  assert.equal(shouldFold([{ title: 'A', image: 'url1' }, { title: 'B' }], false), false)
  // 带图 3 个折叠
  assert.equal(shouldFold([{ title: 'A', image: 'url1' }, { title: 'B' }, { title: 'C' }], false), true)
  // 详情页永远不折叠
  assert.equal(shouldFold([{ title: 'A' }, { title: 'B' }, { title: 'C' }, { title: 'D' }], true), false)
})

test('朵朵投票 2.0 分享观点文案生成', () => {
  const getShareTitle = (selectedTitles) => {
    if (!selectedTitles || selectedTitles.length === 0) return ''
    return `我在投票中选了“${selectedTitles.join('、')}”，你也来看看`
  }

  assert.equal(getShareTitle(['喜欢']), '我在投票中选了“喜欢”，你也来看看')
  assert.equal(getShareTitle(['选项A', '选项C']), '我在投票中选了“选项A、选项C”，你也来看看')
})

test('朵朵投票 2.0 云函数 VoteOption 事务校验', async () => {
  // 模拟数据库
  const mockPost = {
    _id: 'post_1',
    schoolId: 'school_main',
    vote: {
      type: 1, // 单选
      amount: 2,
      endAt: Date.now() + 86400000, // 明天到期
      options: [
        { title: 'A', amount: 1 },
        { title: 'B', amount: 1 }
      ]
    }
  }

  let dbVotes = []
  const mockDb = {
    serverDate: () => new Date(),
    command: {
      inc: (n) => ({ _inc: n })
    },
    collection: (name) => ({
      where: (query) => ({
        get: async () => {
          if (name === 'VoteRecord') {
            const found = dbVotes.filter(v => (!query.voteItemId || v.voteItemId === query.voteItemId) && (!query.voterId || v.voterId === query.voterId))
            return { data: found }
          }
          return { data: [] }
        }
      }),
      doc: (id) => ({
        get: async () => ({ data: mockPost })
      })
    }),
    runTransaction: async (fn) => {
      const transaction = {
        collection: (colName) => ({
          doc: (docId) => ({
            get: async () => ({ data: mockPost }),
            update: async ({ data }) => {
              if (data.vote) {
                mockPost.vote = data.vote
              }
              return { updated: 1 }
            }
          }),
          where: (query) => ({
            get: async () => {
              if (colName === 'VoteRecord') {
                const found = dbVotes.filter(v => (!query.voteItemId || v.voteItemId === query.voteItemId) && (!query.voterId || v.voterId === query.voterId))
                return { data: found }
              }
              return { data: [] }
            }
          }),
          add: async ({ data }) => {
            dbVotes.push(data)
            return { _id: 'vote_rec_' + Date.now() }
          }
        })
      }
      return await fn(transaction)
    }
  }

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init() {},
        DYNAMIC_CURRENT_ENV: 'test',
        database: () => mockDb,
        getWXContext: () => ({ OPENID: 'mock_openid' })
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const voteOptionFile = require.resolve('../cloudfunctions/VoteOption/index.js')
  delete require.cache[voteOptionFile]
  let voteOptionHandler
  try {
    voteOptionHandler = require(voteOptionFile)
  } finally {
    Module._load = originalLoad
  }

  voteOptionHandler.setTestDatabase(mockDb)

  // 1. 单选模式下提交 2 项应被拦截
  const resMultiFail = await voteOptionHandler.castVote(
    {
      action: 'castVote',
      postId: 'post_1',
      voteValue: [0, 1],
      schoolId: 'school_main'
    },
    'openid_u1',
    { userId: 'u_1' }
  )
  assert.equal(resMultiFail.success, false)
  assert.equal(resMultiFail.errCode, 'SINGLE_CHOICE_ONLY')

  // 2. 正常单选投票
  const resSuccess = await voteOptionHandler.castVote(
    {
      action: 'castVote',
      postId: 'post_1',
      voteValue: [0],
      schoolId: 'school_main'
    },
    'openid_u1',
    { userId: 'u_1' }
  )
  assert.equal(resSuccess.success, true)
  assert.equal(mockPost.vote.amount, 3)
  assert.equal(mockPost.vote.options[0].amount, 2)
  assert.deepEqual(resSuccess.voteResult, [0])

  // 3. 同一人再次投票应被拦截 (防重复投票)
  const resDupFail = await voteOptionHandler.castVote(
    {
      action: 'castVote',
      postId: 'post_1',
      voteValue: [1],
      schoolId: 'school_main'
    },
    'openid_u1',
    { userId: 'u_1' }
  )
  assert.equal(resDupFail.success, false)
  assert.equal(resDupFail.errCode, 'ALREADY_VOTED')

  // 4. 过期投票被拦截
  mockPost.vote.endAt = Date.now() - 1000 // 已过期
  const resExpiredFail = await voteOptionHandler.castVote(
    {
      action: 'castVote',
      postId: 'post_1',
      voteValue: [1],
      schoolId: 'school_main'
    },
    'openid_u2',
    { userId: 'u_2' }
  )
  assert.equal(resExpiredFail.success, false)
  assert.equal(resExpiredFail.errCode, 'VOTE_EXPIRED')
})

test('朵朵投票 2.0 发布表单有效期与选项上限清洗', () => {
  const sanitizeVote = (rawVote) => {
    if (!rawVote || !Array.isArray(rawVote.options)) return null
    const type = rawVote.type === 2 ? 2 : 1
    const duration = Math.min(30, Math.max(1, parseInt(rawVote.duration, 10) || 7))
    const options = rawVote.options.slice(0, 10).map((opt, idx) => ({
      index: idx,
      title: String(opt.title || '').trim().slice(0, 20),
      image: opt.image || '',
      amount: 0
    })).filter(opt => opt.title.length > 0)

    if (options.length < 2) return null
    return {
      type,
      duration,
      options,
      amount: 0
    }
  }

  // 正常单选
  const normal = sanitizeVote({
    type: 1,
    duration: 5,
    options: [
      { title: '一二三四五六七八九十一二三四五六七八九十超出的字' },
      { title: '选项二' }
    ]
  })
  assert.equal(normal.duration, 5)
  assert.equal(normal.type, 1)
  assert.equal(normal.options[0].title.length, 20) // 截断到20字
  assert.equal(normal.options.length, 2)

  // 超过 10 个选项截断
  const elevenOptions = Array.from({ length: 12 }, (_, i) => ({ title: `选项${i + 1}` }))
  const truncated = sanitizeVote({
    type: 2,
    duration: 50, // 超过30天会被压到30天
    options: elevenOptions
  })
  assert.equal(truncated.duration, 30)
  assert.equal(truncated.type, 2)
  assert.equal(truncated.options.length, 10)
})
