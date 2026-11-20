const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')

const sectionService = require('../miniprogram/services/section-service')
const postService = require('../miniprogram/services/post-service')

test('朵朵 1:1 发帖二级分类胶囊与规则警示条全链路测试', async (t) => {
  await t.test('1. sectionService 能正确检索板块详情，并包含 warning, hint, introduction 与 subCategories', () => {
    // 身边趣事
    const funSection = sectionService.findSectionByName('身边趣事')
    assert.ok(funSection, '应能检索到身边趣事板块')
    assert.ok(funSection.warning.includes('恶意跟拍') || funSection.warning.includes('偷拍'), '身边趣事应包含警示条')
    assert.ok(funSection.introduction.includes('日常乐子 / 野生人类观察'), '身边趣事应包含详细介绍')

    // 书籍资料 (闲置大类)
    const bookSection = sectionService.findSectionByName('书籍资料')
    assert.ok(bookSection, '应能检索到书籍资料板块')
    assert.ok(Array.isArray(bookSection.subCategories), '书籍资料应包含二级子分类')
    assert.strictEqual(bookSection.subCategories.length, 3, '应包含3个子分类：闲置/讨论/求购')
    assert.strictEqual(bookSection.subCategories[0].name, '闲置')
    assert.strictEqual(bookSection.subCategories[1].name, '讨论')
    assert.strictEqual(bookSection.subCategories[2].name, '求购')
    assert.ok(bookSection.subCategories[0].hint.includes('格式') || bookSection.subCategories[0].hint.includes('价格'), '闲置分类应有格式提醒')
  })

  await t.test('2. buildPublishRecord 能够稳定透传并保存 subTopic', () => {
    const record = postService.buildPublishRecord({
      form: { wbnr: '出大一高数课本', ordertitle: '' },
      pageData: {
        choosetitle111: '书籍资料',
        subTopic: '闲置',
        tags: ['考研资料'],
        schoolId: 'school_1',
        schoolName: '测试院校'
      },
      userInfo: { userId: 'u_1001', userinfo: { username: '小黑' } },
      schoolId: 'school_1',
      schoolName: '测试院校'
    })

    assert.strictEqual(record.choosetitle, '书籍资料')
    assert.strictEqual(record.subTopic, '闲置', 'subTopic 必须被正确记录在帖子实体中')
    assert.strictEqual(record.lzid, 'u_1001')
    assert.strictEqual(record.schoolId, 'school_1')
  })

  await t.test('3. post.wxml 与 post.wxss 结构完整覆盖朵朵发帖规范', () => {
    const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/post.wxml'), 'utf8')
    const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/post.wxss'), 'utf8')

    // 警示条与子分类胶囊结构
    assert.ok(wxml.includes('duo-post-warning-strip'), 'WXML 必须包含警示条结构')
    assert.ok(wxml.includes('duo-sub-capsule-row'), 'WXML 必须包含二级胶囊栏')
    assert.ok(wxml.includes('duo-sub-capsule-item'), 'WXML 必须包含胶囊选项')
    assert.ok(!wxml.includes('duo-post-law-notice'), 'WXML 已对齐朵朵纯净发布页，不应包含常驻底部红字')
    assert.ok(wxml.includes('duo-tip-container'), 'WXML 必须包含朵朵 1:1 tip-container 容器')
    assert.ok(wxml.includes('{{selectedSection ? postPlaceholder : \'版块格式说明\'}}'), '格式说明必须动态绑定 postPlaceholder')
    assert.ok(wxml.includes('placeholder="在此处输入正文"'), '正文输入框占位符保持朵朵原版 在此处输入正文')

    // 样式规范
    assert.ok(wxss.includes('.duo-post-warning-strip'), 'WXSS 必须包含警示条样式')
    assert.ok(wxss.includes('.duo-sub-capsule-item-active'), 'WXSS 必须包含选中高亮样式')
    assert.ok(!wxss.includes('.duo-post-law-notice'), 'WXSS 移除冗余常驻底部法律文字样式')
    assert.ok(wxss.includes('#fa5051'), '警示文字必须使用朵朵原版规范红 #fa5051')
  })

  await t.test('4. post-item.wxml 与 plate2.wxml 均支持 subTopic 标签呈现', () => {
    const postItemWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-item/post-item.wxml'), 'utf8')
    const plate2Wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')

    assert.ok(postItemWxml.includes('item.ss_xx.subTopic'), 'post-item 必须支持 subTopic 微标签展示')
    assert.ok(plate2Wxml.includes('ss_xx.ss_xx.subTopic'), 'plate2 详情页必须支持 subTopic 展示')
  })

  await t.test('5. 美妆护肤板块介绍与 1:1 自定义居中弹窗结构验证', () => {
    const beautySection = sectionService.findSectionByName('美妆护肤')
    assert.ok(beautySection, '应能检索到美妆护肤板块')
    assert.strictEqual(beautySection.subTitle, '色号踩雷自救，闲置香氛与护肤品出清', '副标题与幽默版一致')
    assert.ok(beautySection.introduction.includes('颜值回血'), '正文包含颜值回血说明')
    assert.ok(beautySection.introduction.includes('安全省心'), '正文包含交易提示')

    const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/post.wxml'), 'utf8')
    const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/post.wxss'), 'utf8')
    assert.ok(wxml.includes('duo-topic-intro-modal'), 'WXML 必须包含自定义弹窗')
    assert.ok(wxml.includes('duo-topic-intro-card'), 'WXML 必须包含浅灰色内嵌卡片')
    assert.ok(wxml.includes('duo-topic-intro-subtitle'), 'WXML 必须包含副标题容器')
    assert.ok(wxml.includes('style="background-color: {{topicIntroModalData.color'), '弹窗按钮必须通过 style 动态绑定系统色')
    assert.ok(wxss.includes('.duo-topic-intro-modal'), 'WXSS 必须包含弹窗样式')
    assert.ok(wxss.includes('.duo-topic-intro-card'), 'WXSS 必须包含浅灰卡片样式')
    assert.ok(wxss.includes('--color-primary'), 'WXSS 确认按钮必须以系统色 --color-primary 为准')
  })

  await t.test('6. 免费赠送板块介绍完整且已读后严格排除闲置买卖自查弹窗', () => {
    const giftSection = sectionService.findSectionByName('免费赠送')
    assert.ok(giftSection, '应能检索到免费赠送板块')
    assert.strictEqual(giftSection.subTitle, '零元购（合法版）：扔了可惜，免费送有缘人')
    assert.ok(giftSection.introduction.includes('零元渡让 / 赛博菩萨专区'))

    const postImageFlow = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/utils/post-image-flow.js'), 'utf8')
    assert.ok(postImageFlow.includes('isFreeGift'), '必须包含免费赠送排除闲置买卖自查的逻辑 (对齐朵朵 24 !== a.id)')
    assert.ok(postImageFlow.includes('let remain = 3'), '必须将板块介绍倒计时设为 3s')
    assert.ok(postImageFlow.includes('请确保完整阅读上述内容'), '必须包含 3s 完读倒计时提示文案')

    const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/package-post/pages/post/post.wxss'), 'utf8')
    assert.ok(wxss.includes('width: 686rpx'), '弹窗宽度必须对齐 popup.wxss 的 686rpx')
  })

  await t.test('7. 全量 18 个激活板块与 27 个基底字典完整性保护', () => {
    const flat = sectionService.getFlatSections('school_1')
    assert.strictEqual(flat.length, 18, '默认激活官方板块应为 18 个')
    const allFlat = sectionService.getFlatSections('school_1', [], { includeDisabled: true })
    assert.strictEqual(allFlat.length, 27, '全量基底字典应保留 27 个')

    const rentSection = sectionService.findSectionByName('租房合租')
    assert.ok(rentSection, '必须包含租房合租板块')
    assert.strictEqual(rentSection.warning, '仅限个人真实房源，黑中介与职业二房东发现即刻封号')
    assert.ok(rentSection.introduction.includes('安心落脚 / 找室友与转租'))

    const importFile = fs.readFileSync(path.join(__dirname, '../docs/topics_import_for_wxcloud_v2.json'), 'utf8')
    const lines = importFile.trim().split('\n')
    assert.strictEqual(lines.length, 27, '微信云数据库导入文件必须完整包含全部 27 条记录')
    assert.ok(importFile.includes('租房合租'), '导入文件必须包含租房合租')
  })
})
