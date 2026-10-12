#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const testsDir = path.join(root, 'tests')
const reportPath = path.join(root, 'docs', 'BLACKMARKET_2_0_AUTOMATED_TEST_V1_REPORT.md')
const files = fs.readdirSync(testsDir).filter(name => name.endsWith('.test.js')).sort()

if (!files.length) {
  process.stderr.write('未发现 tests/*.test.js，未执行测试。\n')
  process.exit(1)
}

const startedAt = new Date()
const failures = []
const totals = { tests: 0, pass: 0, fail: 0, skipped: 0 }
const runErrors = []
for (const file of files) {
  // Node 16's --test mode can count files without running their internal tests.
  // Running each node:test file directly works on the project's current runtime.
  const result = spawnSync(process.execPath, [path.join(testsDir, file)], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024
  })
  const output = `${result.stdout || ''}${result.stderr || ''}`
  const lines = output.split(/\r?\n/)
  const count = label => {
    const match = output.match(new RegExp(`^# ${label} (\\d+)$`, 'm'))
    return match ? Number(match[1]) : null
  }
  for (const label of Object.keys(totals)) {
    const value = count(label)
    if (value === null) runErrors.push(`${file}：缺少 ${label} 汇总`)
    else totals[label] += value
  }
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(/^not ok \d+ - (.+)$/)
    if (!match) continue
    const details = []
    for (let j = i + 1; j < lines.length && !/^(?:ok|not ok) \d+ - |^1\.\.\d+|^# (?:tests|pass|fail|skipped|cancelled|todo|duration_ms)\b/.test(lines[j]); j += 1) {
      if (lines[j].trim()) details.push(lines[j])
    }
    failures.push({ name: `${file}: ${match[1]}`, details: details.join('\n').slice(0, 5000) })
  }
  if (result.error || result.status !== 0) {
    runErrors.push(`${file}：${result.error ? result.error.message : `退出码 ${result.status}`}；${output.slice(-3000)}`)
  }
  process.stdout.write(`${file}: ${count('pass') || 0} 通过，${count('fail') || 0} 失败，${count('skipped') || 0} 跳过\n`)
}
const successful = runErrors.length === 0 && totals.fail === 0 && totals.tests > 0
const report = [
  '# 黑市 2.0 自动化测试 V1 本地执行报告',
  '',
  `- 执行时间：${startedAt.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京时间）`,
  `- 执行命令：\`node tools/run-local-tests.js\``,
  `- Node.js：${process.version}`,
  `- 测试文件：${files.length}`,
  `- 测试总数：${totals.tests}`,
  `- 通过：${totals.pass}`,
  `- 失败：${totals.fail}`,
  `- 跳过：${totals.skipped}`,
  `- 结果：${successful ? '本地测试通过' : '本地测试失败或执行异常'}`,
  '',
  '## 失败项目',
  '',
  ...(failures.length ? failures.flatMap(item => [
    `### ${item.name}`,
    '',
    '```text',
    item.details || '测试进程未提供详细错误。',
    '```',
    ''
  ]) : [totals.fail ? '测试进程未输出可解析的失败项目；请查看终端原始输出。' : '无。', '']),
  ...(runErrors.length ? ['## 执行异常', '', ...runErrors.map(error => `- ${error.replace(/\n/g, ' ')}`), ''] : []),
  '## 当前覆盖范围',
  '',
  '现有测试覆盖身份和学校上下文、普通帖子与派单、评论与互动、投票、内容读取、消息监听、管理员及主持人权限、学校主页等本地模拟与静态回归。测试文件清单由执行器每次自动发现，不代表全部场景均已覆盖。',
  '',
  '## 尚未进行的云端测试',
  '',
  '本命令不连接云端。真实微信身份、云端集合与权限规则、业务写入、跨账号通知、跨校管理员及真机体验仍待独立验收。',
  ''
].join('\n')

fs.writeFileSync(reportPath, report, 'utf8')
process.stdout.write(`\n报告：${reportPath}\n`)
process.exit(successful ? 0 : 1)
