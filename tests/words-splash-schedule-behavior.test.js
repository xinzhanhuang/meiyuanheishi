const test = require('node:test')
const assert = require('node:assert/strict')

test('words-splash 开屏行为专项：1.5秒门槛、有内容才关闭与动图静止定格', async (t) => {
  // 模拟 Page 上下文与调度逻辑
  function createMockIndexPage() {
    return {
      data: {
        showWordSplash: true,
        splashLoadingPaused: false,
        isPostsLoading: true,
        ss_xx: []
      },
      _wordSplashMinTimePassed: false,
      _wordSplashMaxTimer: null,
      setData(updates) {
        Object.assign(this.data, updates)
      },

      _initWordSplashSchedule(delayMs = 1500, maxTimeoutMs = 5000) {
        this._wordSplashMinTimePassed = false
        this.setData({ splashLoadingPaused: false })
        this._minTimer = setTimeout(() => {
          this._wordSplashMinTimePassed = true
          this._tryDismissWordSplash()
        }, delayMs)

        this._wordSplashMaxTimer = setTimeout(() => {
          if (this.data.showWordSplash && (!this.data.ss_xx || !this.data.ss_xx.length)) {
            this.setData({ splashLoadingPaused: true })
          }
        }, maxTimeoutMs)
      },

      _tryDismissWordSplash() {
        if (!this.data.showWordSplash) return
        const hasContent = Boolean(this.data.ss_xx && this.data.ss_xx.length > 0)
        if (this._wordSplashMinTimePassed && hasContent) {
          this.setData({
            showWordSplash: false,
            splashLoadingPaused: false
          })
          if (this._wordSplashMaxTimer) {
            clearTimeout(this._wordSplashMaxTimer)
            this._wordSplashMaxTimer = null
          }
        }
      },

      onSplashRetry() {
        if (!this.data.showWordSplash) return
        this.setData({ splashLoadingPaused: false })
      }
    }
  }

  await t.test('1. 1.5 秒门槛：未满 1.5 秒前即便数据已到达，开屏屏保绝不提前关闭', () => {
    const page = createMockIndexPage()
    page._initWordSplashSchedule(1500, 1500)

    // 假设 200ms 内数据极速返回
    page.setData({ ss_xx: [{ _id: 'post_1' }] })
    page._tryDismissWordSplash()

    // 验证：未满 1.5 秒，屏保必须牢牢保持开启
    assert.equal(page.data.showWordSplash, true, '未满 1.5 秒不得关闭屏保')
    clearTimeout(page._minTimer)
    clearTimeout(page._wordSplashMaxTimer)
  })

  await t.test('2. 1.5 秒后有内容：自动平滑关闭屏保', async () => {
    const page = createMockIndexPage()
    page._initWordSplashSchedule(30, 60) // 缩短用于单测

    page.setData({ ss_xx: [{ _id: 'post_1' }] })
    await new Promise(r => setTimeout(r, 60))

    assert.equal(page.data.showWordSplash, false, '满 1.5 秒且有内容，屏保自动关闭')
    assert.equal(page.data.splashLoadingPaused, false)
    clearTimeout(page._minTimer)
    clearTimeout(page._wordSplashMaxTimer)
  })

  await t.test('3. 1.5 秒后无内容：继续保持屏保，等待数据到达后才关闭', async () => {
    const page = createMockIndexPage()
    page._initWordSplashSchedule(30, 60)

    // 此时 ss_xx 仍为空
    await new Promise(r => setTimeout(r, 60))
    assert.equal(page.data.showWordSplash, true, '无内容时必须继续展示屏保')

    // 后续数据终于返回并注入
    page.setData({ ss_xx: [{ _id: 'post_delayed' }] })
    page._tryDismissWordSplash()
    assert.equal(page.data.showWordSplash, false, '延迟数据到达后，屏保顺畅关闭')
    clearTimeout(page._minTimer)
    clearTimeout(page._wordSplashMaxTimer)
  })

  await t.test('4. 极端情况（加载失败/无信号）：屏保不关闭，动图切换为静止', () => {
    const page = createMockIndexPage()
    page._initWordSplashSchedule(1500, 1500)

    // 模拟网络请求报错 catch
    const hasContent = Boolean(page.data.ss_xx && page.data.ss_xx.length > 0)
    page.setData({
      isPostsLoading: false,
      splashLoadingPaused: !hasContent
    })

    assert.equal(page.data.showWordSplash, true, '极端情况屏保绝不关闭')
    assert.equal(page.data.splashLoadingPaused, true, '动图切换为静止帧')

    // 用户轻触动图重试
    page.onSplashRetry()
    assert.equal(page.data.splashLoadingPaused, false, '轻触后恢复旋转尝试重连')
    clearTimeout(page._minTimer)
    clearTimeout(page._wordSplashMaxTimer)
  })
})
