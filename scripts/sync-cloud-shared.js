#!/usr/bin/env node
/**
 * 把 scripts/cloud-shared/*.js 同步到各云函数的 lib/ 目录。
 *
 * 背景：微信云函数按目录独立部署，无法 require 到函数目录之外的文件。
 * 因此以 scripts/cloud-shared 为唯一源文件，同步出各函数的本地副本。
 * scripts/verify.js 会校验副本与源文件完全一致，防止再次出现"复制粘贴后又各自演化"。
 *
 * 用法：
 *   node scripts/sync-cloud-shared.js          # 写入副本
 *   node scripts/sync-cloud-shared.js --check  # 只校验，不写入（CI 用）
 */
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..')
const SOURCE_DIR = path.join(ROOT, 'scripts/cloud-shared')

// 目前接入共享鉴权的函数；后续迁移其它函数时在此追加
const TARGETS = [
  'cloudfunctions/getComments',
  'cloudfunctions/getPublicContent',
  'cloudfunctions/delete'
]

function sourceFiles() {
  return fs.readdirSync(SOURCE_DIR).filter(name => name.endsWith('.js')).sort()
}

function targetPath(fnDir, name) {
  return path.join(ROOT, fnDir, 'lib', name)
}

function readIfExists(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch (_) {
    return null
  }
}

const checkOnly = process.argv.includes('--check')
const names = sourceFiles()
const problems = []
let written = 0

for (const fnDir of TARGETS) {
  for (const name of names) {
    const source = fs.readFileSync(path.join(SOURCE_DIR, name), 'utf8')
    const dest = targetPath(fnDir, name)
    const existing = readIfExists(dest)

    if (checkOnly) {
      if (existing !== source) problems.push(`${path.relative(ROOT, dest)} 与源文件不一致`)
      continue
    }

    if (existing === source) continue
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, source)
    written += 1
    console.log(`sync ${path.relative(ROOT, dest)}`)
  }
}

if (checkOnly) {
  if (problems.length) {
    console.error(`✖ 云函数共享模块未同步（${problems.length} 项），请执行 node scripts/sync-cloud-shared.js`)
    for (const line of problems) console.error(`  ${line}`)
    process.exit(1)
  }
  console.log(`✔ 云函数共享模块已同步（${TARGETS.length} 个函数 × ${names.length} 个文件）`)
} else {
  console.log(written ? `✔ 已同步 ${written} 个文件` : '✔ 所有副本已是最新')
}
