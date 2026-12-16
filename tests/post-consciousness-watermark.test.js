const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')

function readText(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8')
}

test('publishPost 仅在开启主页展示个人信息且非派单、非马甲、非匿名时写入作者意识代码快照并拒绝前端伪造', () => {
  const src = readText('cloudfunctions/publishPost/index.js')
  assert.match(src, /delete cleanSsXx\.authorConsciousnessCodes/)
  assert.match(src, /const allowPublicPersonalInfo = actor\.showPersonalInfo !== false && profile\.showPersonalInfo !== false/)
  assert.match(src, /allowPublicPersonalInfo && postType !== 'order' && !matchedMask && !ss_xx\.niming1 && cleanAuthorCodes\.length > 0/)
  assert.match(src, /ss_xx\.authorConsciousnessCodes = cleanAuthorCodes/)
})

test('getPublicContent 通过统一辅助函数仅在非马甲、非匿名、非派单时透出 authorConsciousnessCodes', () => {
  const src = readText('cloudfunctions/getPublicContent/index.js')
  assert.match(src, /function pickPublicAuthorConsciousnessCodes\(detail, isMask\)/)
  assert.match(src, /if \(isMask \|\| safeDetail\.niming1 \|\| isOrder \|\| !Array\.isArray\(safeDetail\.authorConsciousnessCodes\)\)/)
  const calls = src.match(/=\s*pickPublicAuthorConsciousnessCodes\(detail, isMask\)/g) || []
  assert.equal(calls.length, 2, 'publicPost 与 detailPost 两处均应复用统一脱敏函数')
})

test('post-item 视图与样式满足固定起点、86rpx 原字号、溢出裁剪与活动结束优先互斥', () => {
  const wxml = readText('miniprogram/components/post-item/post-item.wxml')
  const wxss = readText('miniprogram/components/post-item/post-item.wxss')

  assert.match(wxml, /class="activity-over-watermark">活动结束<\/view>/)
  assert.match(wxml, /wx:if="\{\{!item\.ss_xx\.isover && authorCcWatermarks\.length > 0 && !item\.ss_xx\.orderdetail\.openlocationtitle && !item\.ss_xx\.niming1 && !item\.isMask && !item\.ss_xx\.isMask\}\}"\s+class="author-cc-watermark">/)
  assert.match(wxml, /class="author-cc-watermark-dot"/)
  assert.match(wxml, /class="author-cc-watermark-text">\{\{ccLabel\}\}<\/text>/)

  const ccBlock = wxss.match(/\.author-cc-watermark\s*\{[\s\S]*?\}/)
  assert.ok(ccBlock, '缺少 .author-cc-watermark 样式块')
  assert.match(ccBlock[0], /font-size:\s*\d+rpx;/)
  assert.match(ccBlock[0], /left:\s*-?\d+rpx;/)
  assert.doesNotMatch(ccBlock[0], /\bright\s*:/)
  assert.match(ccBlock[0], /white-space:\s*nowrap;/)
  assert.match(wxss, /\.author-cc-watermark-dot\s*\{[\s\S]*?border-radius:\s*50%;/)
  assert.match(wxss, /\.B\s*\{[\s\S]*?overflow:\s*hidden;/)
})

test('plate2 帖子详情页独立展示作者意识标签水印且与活动结束互斥', () => {
  const wxml = readText('miniprogram/pages/plate2/plate2.wxml')
  const wxss = readText('miniprogram/pages/plate2/plate2.wxss')

  assert.match(wxml, /class="activity-over-watermark">活动结束<\/view>/)
  assert.match(wxml, /wx:if="\{\{!ss_xx\.ss_xx\.isover && authorCcWatermarks\.length > 0 && !ss_xx\.ss_xx\.orderdetail\.openlocationtitle && !ss_xx\.ss_xx\.niming1 && !ss_xx\.isMask && !ss_xx\.ss_xx\.isMask\}\}"\s+class="author-cc-watermark">/)
  assert.match(wxml, /class="author-cc-watermark-dot"/)
  assert.match(wxss, /\.author-cc-watermark\s*\{[\s\S]*?width:\s*max-content;/)
  assert.match(wxss, /\.author-cc-watermark-dot\s*\{[\s\S]*?border-radius:\s*50%;/)
})

test('consciousness-code-service 支持并发请求去重与同步读缓存', async () => {
  const servicePath = path.join(ROOT, 'miniprogram/services/consciousness-code-service.js')
  const userServicePath = path.join(ROOT, 'miniprogram/services/user-service.js')

  let callCount = 0
  const fakeUserService = {
    runUserAction: async () => {
      callCount += 1
      await new Promise(r => setTimeout(r, 10))
      return {
        success: true,
        version: '9',
        items: [
          { codeId: 'cc_1', name: '松节油信徒' },
          { codeId: 'cc_2', name: '赛博漫游者' }
        ]
      }
    }
  }

  const origUserCache = require.cache[userServicePath]
  const origServiceCache = require.cache[servicePath]
  require.cache[userServicePath] = { id: userServicePath, filename: userServicePath, loaded: true, exports: fakeUserService }
  delete require.cache[servicePath]

  try {
    const ccService = require(servicePath)
    assert.equal(ccService.getCachedCatalog('test_school_cc'), null)

    const [a, b, c] = await Promise.all([
      ccService.getCatalog('test_school_cc'),
      ccService.getCatalog('test_school_cc'),
      ccService.getCatalog('test_school_cc')
    ])
    assert.equal(callCount, 1, '并发请求应合并为 1 次云端拉取')
    assert.equal(a.items.length, 2)
    assert.equal(b.items.length, 2)
    assert.equal(c.items.length, 2)

    const syncHit = ccService.getCachedCatalog('test_school_cc')
    assert.ok(syncHit && syncHit.items.length === 2, '命中内存缓存后应可同步读取')

    // 真实行为验证：普通帖稳定抽取 2 个不重复标签，派单/结束/马甲/匿名均返回空
    const normalRes = ccService.resolvePostWatermarkLabels({
      _id: 'post_normal_1',
      schoolId: 'test_school_cc',
      isMask: false,
      ss_xx: {
        isover: false,
        niming1: false,
        orderdetail: { openlocationtitle: '' },
        authorConsciousnessCodes: ['cc_1', 'cc_2', 'cc_1']
      }
    }, { maxCount: 2 })
    assert.equal(normalRes.pending, false)
    assert.equal(normalRes.syncLabels.length, 2)
    assert.equal(new Set(normalRes.syncLabels).size, 2)

    const cases = [
      { label: '派单帖', post: { _id: 'p1', schoolId: 'test_school_cc', ss_xx: { orderdetail: { openlocationtitle: '食堂' }, authorConsciousnessCodes: ['cc_1'] } } },
      { label: '活动结束帖', post: { _id: 'p2', schoolId: 'test_school_cc', ss_xx: { isover: true, authorConsciousnessCodes: ['cc_1'] } } },
      { label: '马甲帖', post: { _id: 'p3', schoolId: 'test_school_cc', isMask: true, ss_xx: { authorConsciousnessCodes: ['cc_1'] } } },
      { label: '匿名帖', post: { _id: 'p4', schoolId: 'test_school_cc', ss_xx: { niming1: true, authorConsciousnessCodes: ['cc_1'] } } }
    ]
    for (const c of cases) {
      const r = ccService.resolvePostWatermarkLabels(c.post, { maxCount: 2 })
      assert.deepEqual(r.syncLabels, [], `${c.label}不应展示意识标签水印`)
    }
  } finally {
    if (origUserCache) require.cache[userServicePath] = origUserCache
    else delete require.cache[userServicePath]
    if (origServiceCache) require.cache[servicePath] = origServiceCache
    else delete require.cache[servicePath]
  }
})
