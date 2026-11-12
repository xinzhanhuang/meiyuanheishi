const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const commentCount = require('../scripts/cloud-shared/comment-count')

const ROOT = path.resolve(__dirname, '..')
const command = { inc: value => ({ $inc: value }) }

test('postCommentCountPatch：由快照差值生成原子增量，不做绝对值覆盖', () => {
  assert.deepEqual(commentCount.postCommentCountPatch(command, 5, 4), { 'ss_xx.huifunb': { $inc: -1 } })
  assert.deepEqual(commentCount.postCommentCountPatch(command, 0, 2), { 'ss_xx.huifunb': { $inc: 2 } })
  assert.deepEqual(commentCount.postCommentCountPatch(command, 3, 3), { 'ss_xx.huifunb': { $inc: 0 } })
})

test('postCommentCountPatch：非法/缺失快照按 0 处理，避免写出 NaN', () => {
  assert.deepEqual(commentCount.postCommentCountPatch(command, undefined, 2), { 'ss_xx.huifunb': { $inc: 2 } })
  assert.deepEqual(commentCount.postCommentCountPatch(command, null, 1), { 'ss_xx.huifunb': { $inc: 1 } })
  assert.deepEqual(commentCount.postCommentCountPatch(command, 'oops', 1), { 'ss_xx.huifunb': { $inc: 1 } })
})

test('postCommentCountIncrement / replyCountPatch 生成对应字段的原子增量', () => {
  assert.deepEqual(commentCount.postCommentCountIncrement(command, 1), { 'ss_xx.huifunb': { $inc: 1 } })
  assert.deepEqual(commentCount.postCommentCountIncrement(command, -2), { 'ss_xx.huifunb': { $inc: -2 } })
  assert.deepEqual(commentCount.replyCountPatch(command, 3, 4), { replyCount: { $inc: 1 } })
  assert.deepEqual(commentCount.replyCountPatch(command, 0, 0), { replyCount: { $inc: 0 } })
})

test('云函数中不存在 ss_xx.huifunb 的绝对值写入（只允许 inc 或查询投影）', () => {
  const offenders = []
  const functionDirs = fs.readdirSync(path.join(ROOT, 'cloudfunctions'))
    .filter(name => fs.statSync(path.join(ROOT, 'cloudfunctions', name)).isDirectory())

  for (const fn of functionDirs) {
    const dir = path.join(ROOT, 'cloudfunctions', fn)
    const stack = [dir]
    while (stack.length) {
      const current = stack.pop()
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name)
        if (entry.isDirectory()) {
          if (entry.name === 'node_modules') continue
          stack.push(full)
          continue
        }
        if (!entry.name.endsWith('.js')) continue
        if (entry.name === 'comment-count.js') continue
        const lines = fs.readFileSync(full, 'utf8').split('\n')
        lines.forEach((line, index) => {
          if (!line.includes("'ss_xx.huifunb':") && !line.includes('"ss_xx.huifunb":')) return
          // 查询投影（field）里出现 true/false 属于合法用法
          if (/['"]ss_xx\.huifunb['"]:\s*(true|false)\s*[,}]?\s*,?\s*$/.test(line.trim())) return
          if (line.includes('.inc(')) return
          offenders.push(`${path.relative(ROOT, full)}:${index + 1}  ${line.trim()}`)
        })
      }
    }
  }

  assert.deepEqual(offenders, [], `禁止对 ss_xx.huifunb 做绝对值写入，请改用 lib/comment-count 的原子增量：\n${offenders.join('\n')}`)
})

test('comment-count 副本与源文件逐字节一致', () => {
  const source = fs.readFileSync(path.join(ROOT, 'scripts/cloud-shared/comment-count.js'), 'utf8')
  for (const rel of ['cloudfunctions/delete/lib/comment-count.js', 'cloudfunctions/adminAction/lib/comment-count.js']) {
    const file = path.join(ROOT, rel)
    assert.ok(fs.existsSync(file), `${rel} 缺失，请执行 node scripts/sync-cloud-shared.js`)
    assert.equal(fs.readFileSync(file, 'utf8'), source, `${rel} 与源文件不一致`)
  }
})
