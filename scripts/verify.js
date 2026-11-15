#!/usr/bin/env node
/**
 * 轻量工程自检（无第三方依赖）。
 *
 * 1. 语法：用 vm.Script 编译 miniprogram / cloudfunctions 下所有 .js
 * 2. 配置：JSON.parse miniprogram / cloudfunctions 下所有 .json
 * 3. 清单：app.json 注册的页面与实际文件一一对应
 *
 * 用法：node scripts/verify.js
 */
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const ROOT = path.resolve(__dirname, '..')
const SCAN_DIRS = ['miniprogram', 'cloudfunctions']
const SKIP_DIRS = new Set(['node_modules', '.git', '.backups', '.legacy-archive', 'legacy-data', 'reference'])

function walk(dir, out = []) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    return out
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

const files = SCAN_DIRS.flatMap(dir => walk(path.join(ROOT, dir)))
const jsFiles = files.filter(file => file.endsWith('.js'))
const jsonFiles = files.filter(file => file.endsWith('.json'))
const failures = []

for (const file of jsFiles) {
  try {
    // 仅编译不执行：可捕获语法错误
    new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file })
  } catch (error) {
    failures.push(`[syntax] ${path.relative(ROOT, file)}: ${error.message}`)
  }
}

for (const file of jsonFiles) {
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    failures.push(`[json] ${path.relative(ROOT, file)}: ${error.message}`)
  }
}

// 顶层函数重复声明检查：Node 允许同名 function 重复声明，但微信小程序编译器会直接报错
try {
  for (const file of jsFiles) {
    const lines = fs.readFileSync(file, 'utf8').split('\n')
    const seen = new Map()
    lines.forEach((line, index) => {
      const match = line.match(/^function\s+([A-Za-z_$][\w$]*)\s*\(/)
      if (!match) return
      const name = match[1]
      if (seen.has(name)) {
        failures.push(`[duplicate] ${path.relative(ROOT, file)}:${index + 1} 顶层函数 ${name} 重复声明（首次在第 ${seen.get(name)} 行）`)
      } else {
        seen.set(name, index + 1)
      }
    })
  }
} catch (_) {}

// 云函数依赖必须锁定精确版本：禁止 latest / ^ / ~ / * 等漂移写法
try {
  const fnRoot = path.join(ROOT, 'cloudfunctions')
  for (const name of fs.readdirSync(fnRoot)) {
    const pkgPath = path.join(fnRoot, name, 'package.json')
    if (!fs.existsSync(pkgPath)) continue
    let pkg = null
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
    } catch (_) {
      continue // JSON 语法错误已在上一步报告
    }
    for (const [dep, range] of Object.entries(pkg.dependencies || {})) {
      if (!/^\d+\.\d+\.\d+/.test(String(range))) {
        failures.push(`[deps] cloudfunctions/${name}/package.json: ${dep} 必须锁定精确版本，当前为 "${range}"`)
      }
    }
  }
} catch (_) {}

// app.json 页面注册完整性
let pageCount = 0
try {
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'miniprogram/app.json'), 'utf8'))
  const pages = [...(appJson.pages || [])]
  for (const sub of appJson.subpackages || []) {
    for (const page of sub.pages || []) pages.push(`${sub.root}/${page}`)
  }
  pageCount = pages.length
  for (const page of pages) {
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      const file = path.join(ROOT, 'miniprogram', `${page}.${ext}`)
      if (!fs.existsSync(file)) failures.push(`[manifest] 缺少页面文件: ${page}.${ext}`)
    }
  }
} catch (error) {
  failures.push(`[manifest] 无法解析 miniprogram/app.json: ${error.message}`)
}

// WXS 不支持正则字面量（replace(/.../, ...) 会在开发者工具编译期报错）
let wxsCount = 0
try {
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) { walk(full); continue }
      if (!entry.name.endsWith('.wxs')) continue
      wxsCount++
      const source = fs.readFileSync(full, 'utf8')
      const relative = path.relative(ROOT, full)
      if (/(?:replace|match|test|search|split)\(\s*\//.test(source)) {
        failures.push(`[wxs] ${relative} 使用了正则字面量，WXS 不支持，请改为手写字符串处理`)
      }
    }
  }
  walk(path.join(ROOT, 'miniprogram'))
} catch (error) {
  failures.push(`[wxs] 扫描失败: ${error.message}`)
}

// WXML 语法完整性：严禁出现孤立的 wx:else / wx:elif（前面缺少 wx:if）
let wxmlCount = 0
try {
  const walkWxml = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walkWxml(full)
        continue
      }
      if (!entry.name.endsWith('.wxml')) continue
      wxmlCount++
      const content = fs.readFileSync(full, 'utf8')
      const clean = content.replace(/<!--[\s\S]*?-->/g, '')
      const tagRegex = /<(\/)?([a-zA-Z0-9_\-]+)([^>]*?)(\/)?>/g
      let match
      const stack = [{ tag: 'root', siblings: [] }]
      while ((match = tagRegex.exec(clean)) !== null) {
        const [, isClosing, tagName, attrs, isSelfClosing] = match
        const lower = tagName.toLowerCase()
        const selfClose = isSelfClosing === '/' || ['input'].includes(lower)
        if (isClosing) {
          for (let i = stack.length - 1; i > 0; i--) {
            if (stack[i].tag === tagName) {
              stack.splice(i)
              break
            }
          }
        } else {
          const parent = stack[stack.length - 1]
          const hasIf = /\bwx:if\s*=/.test(attrs)
          const hasElif = /\bwx:elif\s*=/.test(attrs)
          const hasElse = /\bwx:else\b/.test(attrs)
          if (hasElse || hasElif) {
            const prev = parent.siblings[parent.siblings.length - 1]
            if (!prev || (!prev.hasIf && !prev.hasElif)) {
              failures.push(`[wxml] ${path.relative(ROOT, full)}: <${tagName}${attrs}> 缺少前置匹配的 wx:if/wx:elif`)
            }
          }
          parent.siblings.push({ tagName, hasIf, hasElif, hasElse })
          if (!selfClose) {
            stack.push({ tag: tagName, siblings: [] })
          }
        }
      }
    }
  }
  walkWxml(path.join(ROOT, 'miniprogram'))
} catch (error) {
  failures.push(`[wxml] 扫描失败: ${error.message}`)
}

if (failures.length) {
  console.error(`✖ 自检失败（${failures.length} 项）`)
  for (const line of failures) console.error(`  ${line}`)
  process.exit(1)
}

console.log(`✔ 自检通过：${jsFiles.length} 个 JS 语法正常、${jsonFiles.length} 个 JSON 可解析、${wxmlCount} 个 WXML 语法合规、${wxsCount} 个 WXS 无正则字面量、${pageCount} 个页面文件齐全`)
