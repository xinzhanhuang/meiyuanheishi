const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const root = path.join(__dirname, '..', 'miniprogram', 'pages')
const usages = [
  ['plate2', 'plate2', 'compact-empty-icon'],
  ['plate3', 'plate3', 'empty-image'],
  ['message/index', 'index', 'empty-icon-img'],
  ['message/xiaoxi', 'xiaoxi', 'empty-icon-img']
]

test('all kong.png empty-state icons use 100x135rpx dimensions', () => {
  const messageTemplate = fs.readFileSync(path.join(root, '..', 'templates', 'message-ui.wxml'), 'utf8')
  for (const [directory, page, className] of usages) {
    const base = path.join(root, directory, page)
    const wxml = fs.readFileSync(`${base}.wxml`, 'utf8')
    const wxss = fs.readFileSync(`${base}.wxss`, 'utf8')
    if (directory.startsWith('message/')) {
      // 消息页空状态已抽到共享模板，页面引用模板并传样式类
      assert.ok(wxml.includes('templates/message-ui.wxml'), `${page} should import shared message template`)
      assert.ok(messageTemplate.includes('src="/images/kong.png"'), 'shared message template should render kong.png')
    } else {
      assert.ok(wxml.includes(`class="${className}" src="/images/kong.png"`), `${page} should use kong.png with ${className}`)
    }
    const rule = wxss.match(new RegExp(`\\.${className}\\s*\\{([^}]*)\\}`))
    assert.ok(rule, `${page} should define .${className}`)
    assert.match(rule[1], /width:\s*100rpx;/, `${page} kong.png width should be 100rpx`)
    assert.match(rule[1], /height:\s*135rpx;/, `${page} kong.png height should be 135rpx`)
  }
})
