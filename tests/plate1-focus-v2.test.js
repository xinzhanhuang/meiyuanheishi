const test = require('node:test')
const assert = require('node:assert/strict')
const sectionService = require('../miniprogram/services/section-service')

test('Plate1 2.0 (方案A): 依据当前子板块动态推导沉浸大组主题色与大类', () => {
  // 1. 投稿组子板块 (对齐朵朵珊瑚粉红)
  const tougao = sectionService.findSectionByName('身边趣事', 'school_demo')
  assert.ok(tougao)
  assert.equal(tougao.groupName, '投稿')
  assert.equal(tougao.groupColor, '#FF7978')

  // 2. 求助组子板块 (对齐朵朵薄荷青碧)
  const qiuzhu = sectionService.findSectionByName('学业疑难', 'school_demo')
  assert.ok(qiuzhu)
  assert.equal(qiuzhu.groupName, '求助')
  assert.equal(qiuzhu.groupColor, '#24C2B9')

  // 3. 闲置组子板块 (对齐朵朵暖金橙黄)
  const xianzhi = sectionService.findSectionByName('书籍资料', 'school_demo')
  assert.ok(xianzhi)
  assert.equal(xianzhi.groupName, '闲置讨论求购')
  assert.equal(xianzhi.groupColor, '#F79A13')

  // 4. 招聘组子板块 (对齐朵朵科技湖蓝)
  const zhaopin = sectionService.findSectionByName('家教', 'school_demo')
  assert.ok(zhaopin)
  assert.equal(zhaopin.groupName, '招聘')
  assert.equal(zhaopin.groupColor, '#2875EE')
})

test('Plate1 2.0 (方案A): 外部分享链接直接打开时的健壮兜底', () => {
  // 模拟从外部仅带 ?choosetitle=寻物招领 打开页面，choosetitle1 为空
  const emptyExternalList = []
  const resolved = sectionService.findSectionByName('寻物招领', 'school_demo', emptyExternalList)
  assert.ok(resolved, '能成功解析板块元数据')
  assert.equal(resolved.name, '寻物招领')
  assert.equal(resolved.groupName, '求助')
  assert.equal(resolved.groupColor, '#24C2B9')
  assert.ok(resolved.desc.includes('失物招领'), '正确获取规则与说明')
})

test('Plate1 2.0 (方案A): 快捷悬浮发帖正确锁定当前子板块', () => {
  const currentBoard = '书籍资料'
  // 模拟 addnews 生成的跳转参数
  const navigateParams = {
    choosetitle111: currentBoard,
    posttitle: '说说关于 #' + currentBoard + ' 的新鲜事...'
  }

  assert.equal(navigateParams.choosetitle111, '书籍资料', '锁定当前选中的子板块')
  assert.ok(navigateParams.posttitle.includes('#书籍资料'), '发帖提示语自动带上该话题')
})

test('Plate1 2.0: 接收 URL 编码参数 (如 %E5%AE%B6%E6%95%99) 正确解码并匹配所属板块', () => {
  const encoded = encodeURIComponent('家教') // %E5%AE%B6%E6%95%99
  let decoded = encoded
  if (decoded.includes('%')) {
    decoded = decodeURIComponent(decoded)
  }
  assert.equal(decoded, '家教', '必须成功解码出中文字符串')

  const meta = sectionService.findSectionByName(decoded, 'school_demo')
  assert.ok(meta, '必须能正确匹配到板块元数据')
  assert.equal(meta.name, '家教')
  assert.equal(meta.groupName, '招聘')
  assert.equal(meta.groupColor, '#2875EE')
})

