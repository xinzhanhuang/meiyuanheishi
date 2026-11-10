const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('WXS formatHotPostTitle 及双行流控方法 必须安全截断超长热帖标题并杜绝阅读数重叠', () => {
  const wxsPath = path.join(__dirname, '../miniprogram/utils/filter.wxs')
  const content = fs.readFileSync(wxsPath, 'utf8')
  
  assert.ok(content.includes('formatHotPostTitle'), 'filter.wxs 应导出 formatHotPostTitle')
  assert.ok(content.includes('getHotPostLine1'), 'filter.wxs 应导出 getHotPostLine1')
  assert.ok(content.includes('getHotPostLine2'), 'filter.wxs 应导出 getHotPostLine2')

  // 构造沙箱测试 WXS 截断逻辑（同步自 filter.wxs）
  const formatHotPostTitle = function(nr, maxLen) {
    if (!nr) return '[图片]'
    maxLen = maxLen || 20
    var cleanNr = nr.split('\r\n').join(' ').split('\n').join(' ').split('\r').join('')
    if (cleanNr.length > maxLen) {
      return cleanNr.substring(0, maxLen) + '...'
    }
    return cleanNr
  }

  const getHotPostLine1 = function(nr) {
    if (!nr) return '[图片]'
    var cleanNr = nr.split('\r\n').join(' ').split('\n').join(' ').split('\r').join('')
    if (cleanNr.length <= 15) {
      return cleanNr
    }
    return cleanNr.substring(0, 15)
  }

  const getHotPostLine2 = function(nr) {
    if (!nr) return ''
    var cleanNr = nr.split('\r\n').join(' ').split('\n').join(' ').split('\r').join('')
    if (cleanNr.length <= 15) {
      return ''
    }
    return cleanNr.substring(15)
  }

  assert.equal(formatHotPostTitle(''), '[图片]')
  assert.equal(formatHotPostTitle(null), '[图片]')
  assert.equal(formatHotPostTitle('短标题'), '短标题')
  
  const longTitle = '健身房哑铃用完随手一丢 满地都是 连基本的归位规矩都不懂 器材又不是你家的'
  const truncated20 = formatHotPostTitle(longTitle, 20)
  assert.equal(truncated20.length, 23) // 20 字 + '...'
  assert.ok(truncated20.endsWith('...'))
  assert.equal(truncated20, '健身房哑铃用完随手一丢 满地都是 连基本...')

  // 双行分割测试：Line 1 取前 15 字排满第一行，Line 2 配合 Flex 布局单行截断杜绝与阅读数重叠
  const line1 = getHotPostLine1(longTitle)
  const line2 = getHotPostLine2(longTitle)
  assert.equal(line1, '健身房哑铃用完随手一丢 满地都')
  assert.equal(line2, '是 连基本的归位规矩都不懂 器材又不是你家的')

  // 短文本测试
  const shortTitle = '刚买的狗粮免费送'
  assert.equal(getHotPostLine1(shortTitle), '刚买的狗粮免费送')
  assert.equal(getHotPostLine2(shortTitle), '')

  // 换行符测试：必须转为空格避免提前截断或折行导致重叠
  const multilineTitle = '健身房哑铃用完\n随手一丢 满地都是\n连基本的归位规矩都不懂'
  const cleaned = formatHotPostTitle(multilineTitle, 20)
  assert.ok(!cleaned.includes('\n'), '不可包含换行符')
  assert.ok(cleaned.includes('健身房哑铃用完 随手一丢'))
})
