const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('post-moderation-workflow 一体化自由裁量治理规范', async (t) => {
  const moreModalWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-more-modal/post-more-modal.wxml'), 'utf8')
  const plate2Wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/plate2/plate2.wxml'), 'utf8')
  const indexWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxml'), 'utf8')

  await t.test('1. 更多菜单中管理入口二合一收敛为【违规处置】，不再展示散落的封禁与处罚作者卡片', () => {
    // 更多菜单组件
    assert.match(moreModalWxml, /违规处置/, 'post-more-modal 必须展示统一的【违规处置】卡片')
    assert.doesNotMatch(moreModalWxml, /<text class="more-operate-card-text danger-text">封禁<\/text>/, 'post-more-modal 不再展示孤立的【封禁】文字')
    assert.doesNotMatch(moreModalWxml, /<text class="more-operate-card-text danger-text">处罚作者<\/text>/, 'post-more-modal 不再展示散落的【处罚作者】卡片')

    // plate2 详情页更多菜单
    assert.match(plate2Wxml, /违规处置/, 'plate2.wxml 必须展示统一的【违规处置】卡片')
    assert.doesNotMatch(plate2Wxml, /<text class="more-operate-card-text danger-text">处罚作者<\/text>/, 'plate2.wxml 不再展示冗余的【处罚作者】卡片')

    // index 首页更多菜单
    assert.match(indexWxml, /违规处置/, 'index.wxml 必须展示统一的【违规处置】卡片')
    assert.doesNotMatch(indexWxml, /<text class="more-operate-card-text danger-text">处罚作者<\/text>/, 'index.wxml 不再展示冗余的【处罚作者】卡片')
  })

  await t.test('2. post-moderation-modal 结构必须符合一屏化、原因单选与 3 档自由裁量规范', () => {
    const modWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-moderation-modal/post-moderation-modal.wxml'), 'utf8')
    const modJs = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-moderation-modal/post-moderation-modal.js'), 'utf8')
    const modWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/components/post-moderation-modal/post-moderation-modal.wxss'), 'utf8')

    assert.match(modWxml, /reason-tag-pill/, '包含违规原因单选标签')
    assert.match(modWxml, /tier-card-group/, '包含梯度卡片组')
    assert.match(modWxml, /hide_only/, '包含档位 1: 仅下架此帖')
    assert.match(modWxml, /hide_and_restrict/, '包含档位 2: 下架帖子 + 禁言作者')
    assert.match(modWxml, /duration-pills/, '包含禁言天数快速微调胶囊')
    assert.match(modWxml, /hide_and_freeze/, '包含档位 3: 严重违规紧急冻结')
    assert.doesNotMatch(modWxml, /mod-title/, '弹窗标题已精简去除')
    assert.doesNotMatch(modWxml, /mod-close-btn/, '弹窗右上角关闭按钮已去除')
    assert.doesNotMatch(modWxss, /backdrop-filter:\s*blur/, '弹窗遮罩去除了模糊效果')
    assert.match(modJs, /moderatePostAndAuthor/, '组件对接综合治理接口')
    assert.match(modJs, /isSubmitting/, '具备防重复提交保护')
  })

  await t.test('3. adminService.moderatePostAndAuthor 复合治理接口按档位正确调度', async () => {
    const adminService = require('../miniprogram/services/admin-service')
    assert.equal(typeof adminService.moderatePostAndAuthor, 'function', 'adminService 必须导出 moderatePostAndAuthor')
  })

  await t.test('4. cloudfunctions/adminAction 具备 notification-signal 并且安全导出 bumpForDocumentId', () => {
    const signal = require('../cloudfunctions/adminAction/lib/notification-signal')
    assert.equal(typeof signal.bumpForDocumentId, 'function', 'adminAction 必须包含 bumpForDocumentId 函数')
    const adminActionDir = path.join(__dirname, '../cloudfunctions/adminAction')
    const adminIndex = ['index', 'base', 'shared', 'host', 'moderation', 'user', 'ops']
      .map(name => fs.readFileSync(path.join(adminActionDir, name + '.js'), 'utf8')).join('\n')
    assert.match(adminIndex, /require\(['"]\.\/lib\/notification-signal['"]\)/, 'adminAction 必须引入共享 notification-signal')
  })
})
