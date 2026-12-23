const http = require('http')
const https = require('https')
const net = require('net')
const zlib = require('zlib')
const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const DAILY_LIMIT = Math.max(1, Number(process.env.DAILY_PRINT_LIMIT) || 999)
const MIN_DEVICE_INTERVAL_MS = 1500
const MAX_PNG_BYTES = 60 * 1024
const ESC_CHUNK_ROWS = 100 // 每片 100 行 = 4800 字节 (~6.4 KB Base64)，稳在 4G 模组安全缓冲区内

// MQTT 通道类型：
// - tcp：标准 MQTT 3.1.1 TCP 直连（支持 OneNET 1883 / 自建 EMQX 1883 / 测试 Broker 1883）
// - emqx：EMQX v5 REST API
// - bemfa：巴法云 HTTP API
const MQTT_PROVIDER = (process.env.MQTT_PROVIDER || 'tcp').trim().toLowerCase()

const DEFAULT_EMQX_ENDPOINT = (
  process.env.EMQX_API_ENDPOINT || 'https://c1f3bea1.ala.cn-shenzhen.emqxsl.cn:8443/api/v5'
).replace(/\/+$/, '')

const DEFAULT_PRINTER = {
  printerId: 'default',
  sn: process.env.DEFAULT_PRINTER_SN || 'SW264900318',
  name: process.env.DEFAULT_PRINTER_NAME || '集美Hi市 · 逐鹭展览1号机',
  downTopic: process.env.DEFAULT_PRINTER_TOPIC || 'swtest264900318/down',
  pWidth: 58,
  pType: 1,
  schoolId: process.env.DEFAULT_PRINTER_SCHOOL_ID || ''
}

function fail(code, message, extra = {}) {
  return Object.assign({ success: false, code, message: message || '' }, extra)
}

function ok(data = {}) {
  return Object.assign({ success: true, code: 'OK', message: '' }, data)
}

function getBeijingDateKey(nowMs = Date.now()) {
  const bj = new Date(nowMs + 8 * 3600 * 1000)
  const y = bj.getUTCFullYear()
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0')
  const d = String(bj.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function generateBaseTaskId() {
  // 留出 20 个连续 ID 空间给分片，确保仍在 uint32 范围内且不碰撞
  const sec = Math.floor(Date.now() / 1000) % 100000000
  const rand = Math.floor(Math.random() * 20) + 1
  return ((sec * 20 + rand) * 20) >>> 0 || 100
}

/**
 * 将一段 1:1 原始像素区域打包为 ESC/POS GS v 0 (mode=0x00 高清)
 */
function buildNormalRasterChunk(raster, rowBytes, yStart, yEnd, isFirst, isLast) {
  const rows = yEnd - yStart
  const slice = raster.subarray(yStart * rowBytes, yEnd * rowBytes)
  const parts = []
  if (isFirst) parts.push(Buffer.from([0x1b, 0x40])) // ESC @ 初始化
  const hdr = Buffer.alloc(8)
  hdr[0] = 0x1d; hdr[1] = 0x76; hdr[2] = 0x30; hdr[3] = 0x00 // GS v 0 normal (1x1)
  hdr.writeUInt16LE(rowBytes, 4)
  hdr.writeUInt16LE(rows, 6)
  parts.push(hdr, slice)
  if (isLast) parts.push(Buffer.from([0x1b, 0x64, 0x05])) // 走纸 5 行方便撕票
  return Buffer.concat(parts).toString('base64')
}

/**
 * 将 >240 行满宽照片区无损透传为 1x2 (mode=0x02)
 * 前端已在真 256 级灰度上做完一次高精度 Atkinson 抖动并成对写入偶数/奇数行，
 * 这里直接隔行原样提取，彻底消除 1-bit 二次抖动带来的噪点和模糊！
 */
function buildDoubleHeightPhotoChunk(raster, width, rowBytes, yStart, yEnd) {
  const outH = Math.floor((yEnd - yStart) / 2)
  const outBuf = Buffer.alloc(rowBytes * outH)
  for (let oy = 0; oy < outH; oy += 1) {
    const sy = yStart + oy * 2
    raster.copy(outBuf, oy * rowBytes, sy * rowBytes, (sy + 1) * rowBytes)
  }

  const hdr = Buffer.alloc(8)
  hdr[0] = 0x1d; hdr[1] = 0x76; hdr[2] = 0x30; hdr[3] = 0x02 // GS v 0 normal width + double height (1x2)
  hdr.writeUInt16LE(rowBytes, 4)
  hdr.writeUInt16LE(outH, 6)
  return Buffer.concat([hdr, outBuf]).toString('base64')
}

/**
 * 将 >480 行超长满宽照片区无损透传为 2x2 (mode=0x03)
 * 前端已在真 256 级灰度 192 x (photoH/2) 上做完一次高精度 Atkinson 抖动并按 2x2 块写入，
 * 这里隔行隔列无损提取，确保超长 9:16 竖图与 1.45x 拉伸长图依然 1 包直出、零断层！
 */
function buildQuadPhotoChunk(raster, width, rowBytes, yStart, yEnd) {
  const outW = Math.floor(width / 2)
  const outH = Math.floor((yEnd - yStart) / 2)
  const outRowBytes = Math.ceil(outW / 8)
  const outBuf = Buffer.alloc(outRowBytes * outH)

  for (let oy = 0; oy < outH; oy += 1) {
    const sy = yStart + oy * 2
    const srcRow = sy * rowBytes
    const dstRow = oy * outRowBytes
    for (let ox = 0; ox < outW; ox += 1) {
      const sx = ox * 2
      const bit = (raster[srcRow + (sx >> 3)] >> (7 - (sx & 7))) & 1
      if (bit) outBuf[dstRow + (ox >> 3)] |= (0x80 >> (ox & 7))
    }
  }

  const hdr = Buffer.alloc(8)
  hdr[0] = 0x1d; hdr[1] = 0x76; hdr[2] = 0x30; hdr[3] = 0x03 // GS v 0 quadruple (2x2)
  hdr.writeUInt16LE(outRowBytes, 4)
  hdr.writeUInt16LE(outH, 6)
  return Buffer.concat([hdr, outBuf]).toString('base64')
}

/**
 * 将照片区域按高度自适应无损打包：
 * - <=240 行（或对称去白边后 <=11800B）：1x1 原生 203dpi (mode=0x00)
 * - 242~480 行：无损透传 1x2 (mode=0x02)
 * - 482~920 行（超长竖图/拉伸图）：无损透传 2x2 (mode=0x03)
 * 全部确保 1 包直出、0 二次抖动、0 白缝断层！
 */
function buildSmartPhotoChunk(raster, width, rowBytes, yStart, yEnd) {
  const rows = yEnd - yStart
  if (rows > 480) {
    return buildQuadPhotoChunk(raster, width, rowBytes, yStart, yEnd)
  }

  let minCol = rowBytes
  let maxCol = -1
  for (let y = yStart; y < yEnd; y += 1) {
    const base = y * rowBytes
    for (let c = 0; c < rowBytes; c += 1) {
      if (raster[base + c] !== 0) {
        if (c < minCol) minCol = c
        if (c > maxCol) maxCol = c
      }
    }
  }

  // 对称裁掉左右等宽纯白字节，既省流量又保证原图构图不偏移
  const padBytes = maxCol >= minCol
    ? Math.min(minCol, rowBytes - 1 - maxCol)
    : 0
  const cropBytes = rowBytes - padBytes * 2

  if (cropBytes > 0 && cropBytes * rows <= 11800) {
    const cropped = Buffer.alloc(cropBytes * rows)
    for (let y = 0; y < rows; y += 1) {
      const srcOff = (yStart + y) * rowBytes + padBytes
      raster.copy(cropped, y * cropBytes, srcOff, srcOff + cropBytes)
    }
    const parts = []
    if (padBytes > 0) parts.push(Buffer.from([0x1b, 0x61, 0x01])) // ESC a 1 居中
    const hdr = Buffer.alloc(8)
    hdr[0] = 0x1d; hdr[1] = 0x76; hdr[2] = 0x30; hdr[3] = 0x00 // GS v 0 原生 1x1 (203dpi)
    hdr.writeUInt16LE(cropBytes, 4)
    hdr.writeUInt16LE(rows, 6)
    parts.push(hdr, cropped)
    if (padBytes > 0) parts.push(Buffer.from([0x1b, 0x61, 0x00])) // 恢复左对齐
    return Buffer.concat(parts).toString('base64')
  }

  return buildDoubleHeightPhotoChunk(raster, width, rowBytes, yStart, yEnd)
}
function png1BitToEscPosBase64Chunks(pngBuf, metaHeightHint = 136) {
  if (!Buffer.isBuffer(pngBuf) || pngBuf.length < 33) {
    throw new Error('INVALID_PNG_BUFFER')
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  if (!pngBuf.subarray(0, 8).equals(sig)) {
    throw new Error('INVALID_PNG_SIGNATURE')
  }

  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  const idatParts = []

  let offset = 8
  while (offset + 12 <= pngBuf.length) {
    const len = pngBuf.readUInt32BE(offset)
    const type = pngBuf.subarray(offset + 4, offset + 8).toString('ascii')
    const dataStart = offset + 8
    const dataEnd = dataStart + len
    if (dataEnd + 4 > pngBuf.length) break

    if (type === 'IHDR' && len >= 13) {
      width = pngBuf.readUInt32BE(dataStart)
      height = pngBuf.readUInt32BE(dataStart + 4)
      bitDepth = pngBuf[dataStart + 8]
      colorType = pngBuf[dataStart + 9]
    } else if (type === 'IDAT') {
      idatParts.push(pngBuf.subarray(dataStart, dataEnd))
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }

  if (!width || !height || bitDepth !== 1 || colorType !== 0 || idatParts.length === 0) {
    throw new Error(`UNSUPPORTED_PNG_${width}x${height}_d${bitDepth}_c${colorType}`)
  }

  const rowBytes = Math.ceil(width / 8)
  const inflated = zlib.inflateSync(Buffer.concat(idatParts))
  if (inflated.length < (rowBytes + 1) * height) {
    throw new Error('PNG_INFLATE_TRUNCATED')
  }

  // 去除每行开头的 1 字节 PNG filter，并按位取反（PNG: 1=白,0=黑 -> ESC/POS: 1=黑,0=白）
  const raster = Buffer.alloc(rowBytes * height)
  const lastByteMask = (width % 8) ? (0xff << (8 - (width % 8))) & 0xff : 0xff
  for (let y = 0; y < height; y += 1) {
    const srcStart = y * (rowBytes + 1) + 1
    const dstStart = y * rowBytes
    for (let x = 0; x < rowBytes; x += 1) {
      let b = inflated[srcStart + x] ^ 0xff
      if (x === rowBytes - 1) b &= lastByteMask
      raster[dstStart + x] = b
    }
  }

  // 新版统一模板（width=384, header=180, photoH=160..920, meta=136 或 老黄历 236, qrFooter=232）
  // 按天然留白区精准拆 4 包（顶部 / 整张照片 / 明细或老黄历 / 小程序码底栏），全部 <=15.2KB、0 断层！
  const metaH = (metaHeightHint === 236) ? 236 : 136
  if (width === 384 && height >= 700 && height <= 1580) {
    const photoStart = 180
    const qrStart = height - 232
    const metaStart = qrStart - metaH
    if (metaStart - photoStart >= 150) {
      return [
        buildNormalRasterChunk(raster, rowBytes, 0, photoStart, true, false),
        buildSmartPhotoChunk(raster, width, rowBytes, photoStart, metaStart),
        buildNormalRasterChunk(raster, rowBytes, metaStart, qrStart, false, false),
        buildNormalRasterChunk(raster, rowBytes, qrStart, height, false, true)
      ]
    }
  }

  // 兼容旧版 3 段模板（header=164, footer=240）
  if (width === 384 && height >= 560 && height <= 1340) {
    const photoStart = 164
    const photoEnd = height - 240
    const photoChunk = buildSmartPhotoChunk(raster, width, rowBytes, photoStart, photoEnd)
    return [
      buildNormalRasterChunk(raster, rowBytes, 0, photoStart, true, false),
      photoChunk,
      buildNormalRasterChunk(raster, rowBytes, photoEnd, height, false, true)
    ]
  }

  // 其他自定义尺寸兜底
  const chunks = []
  const totalChunks = Math.ceil(height / ESC_CHUNK_ROWS)
  for (let idx = 0; idx < totalChunks; idx += 1) {
    const y0 = idx * ESC_CHUNK_ROWS
    const y1 = Math.min(height, y0 + ESC_CHUNK_ROWS)
    chunks.push(buildNormalRasterChunk(raster, rowBytes, y0, y1, idx === 0, idx === totalChunks - 1))
  }
  return chunks
}

function encodeMqttString(str) {
  const buf = Buffer.from(String(str), 'utf8')
  const out = Buffer.alloc(2 + buf.length)
  out.writeUInt16BE(buf.length, 0)
  buf.copy(out, 2)
  return out
}

function encodeMqttRemLen(x) {
  const bytes = []
  let n = x
  do {
    let digit = n % 128
    n = Math.floor(n / 128)
    if (n > 0) digit |= 0x80
    bytes.push(digit)
  } while (n > 0)
  return Buffer.from(bytes)
}

/**
 * 在单条 MQTT 3.1.1 TCP 连接上按顺序连续发布多个分片（等待每片 PUBACK + 间隔防溢出）
 */
function publishBatchViaMqttTcp(topic, payloadStrList, gapMs = 220) {
  const host = (process.env.MQTT_HOST || 'broker.emqx.io').trim()
  const port = Number(process.env.MQTT_PORT) || 1883
  const username = process.env.MQTT_USERNAME || ''
  const password = process.env.MQTT_PASSWORD || ''
  const clientId = `wx_cf_${Date.now().toString(36)}_${Math.floor(Math.random() * 9999)}`

  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port })
    let stage = 'connect'
    let sendIdx = 0
    let settled = false

    const done = (err, val) => {
      if (settled) return
      settled = true
      try { socket.end() } catch (e) {}
      try { socket.destroy() } catch (e) {}
      if (err) reject(err)
      else resolve(val)
    }

    const sendNext = () => {
      if (sendIdx >= payloadStrList.length) {
        try { socket.write(Buffer.from([0xe0, 0x00])) } catch (e) {}
        done(null, { ok: true, count: payloadStrList.length })
        return
      }
      const pktId = sendIdx + 1
      const packetIdBuf = Buffer.alloc(2)
      packetIdBuf.writeUInt16BE(pktId, 0)
      const pubBody = Buffer.concat([
        encodeMqttString(topic),
        packetIdBuf,
        Buffer.from(payloadStrList[sendIdx], 'utf8')
      ])
      const pubPkt = Buffer.concat([Buffer.from([0x32]), encodeMqttRemLen(pubBody.length), pubBody])
      socket.write(pubPkt)
    }

    socket.setTimeout(12000, () => done(new Error('MQTT_TCP_TIMEOUT')))
    socket.on('error', (err) => done(err))

    socket.on('connect', () => {
      let flags = 0x02
      const parts = [encodeMqttString(clientId)]
      if (username) {
        flags |= 0x80
        parts.push(encodeMqttString(username))
      }
      if (password) {
        flags |= 0x40
        parts.push(encodeMqttString(password))
      }
      const varHeader = Buffer.concat([
        encodeMqttString('MQTT'),
        Buffer.from([0x04, flags, 0x00, 0x3c])
      ])
      const body = Buffer.concat([varHeader, ...parts])
      const connectPkt = Buffer.concat([Buffer.from([0x10]), encodeMqttRemLen(body.length), body])
      socket.write(connectPkt)
    })

    socket.on('data', (chunk) => {
      if (stage === 'connect') {
        if (chunk.length >= 4 && chunk[0] === 0x20 && chunk[3] === 0x00) {
          stage = 'publish'
          sendNext()
        } else {
          done(new Error(`MQTT_CONNACK_FAILED_${chunk.toString('hex')}`))
        }
      } else if (stage === 'publish') {
        if (chunk.length >= 4 && chunk[0] === 0x40) {
          sendIdx += 1
          if (sendIdx >= payloadStrList.length) {
            sendNext()
          } else {
            setTimeout(sendNext, gapMs)
          }
        }
      }
    })
  })
}

function requestJson(method, urlStr, bodyObj, extraHeaders = {}) {
  const fullUrl = new URL(urlStr)
  const client = fullUrl.protocol === 'http:' ? http : https
  const payload = bodyObj ? JSON.stringify(bodyObj) : ''

  return new Promise((resolve, reject) => {
    const req = client.request(
      {
        hostname: fullUrl.hostname,
        port: fullUrl.port || (fullUrl.protocol === 'http:' ? 80 : 443),
        path: `${fullUrl.pathname}${fullUrl.search}`,
        method,
        timeout: 8000,
        headers: Object.assign(
          {
            'Content-Type': 'application/json; charset=utf-8',
            ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
          },
          extraHeaders
        )
      },
      (res) => {
        let raw = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => { raw += chunk })
        res.on('end', () => {
          let parsed = null
          try {
            parsed = raw ? JSON.parse(raw) : {}
          } catch (e) {
            parsed = { raw }
          }
          resolve({ statusCode: res.statusCode || 0, data: parsed })
        })
      }
    )

    req.on('timeout', () => req.destroy(new Error('HTTP_TIMEOUT')))
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

function requestEmqx(method, path, bodyObj) {
  const appId = process.env.EMQX_APP_ID || ''
  const appSecret = process.env.EMQX_APP_SECRET || ''
  if (!appId || !appSecret) return Promise.reject(new Error('CREDENTIALS_MISSING'))
  const auth = Buffer.from(`${appId}:${appSecret}`).toString('base64')
  return requestJson(method, `${DEFAULT_EMQX_ENDPOINT}${path}`, bodyObj, {
    Authorization: `Basic ${auth}`
  })
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function resolveActor(db, openid) {
  try {
    const res = await db.collection('users').where({ _openid: openid }).limit(1).get()
    const user = res.data && res.data[0]
    if (user && user.userId) {
      return {
        actorKey: user.userId,
        userId: user.userId,
        schoolId: user.homeSchoolId || user.schoolId || ''
      }
    }
  } catch (e) {}
  return {
    actorKey: `openid:${openid}`,
    userId: '',
    schoolId: ''
  }
}

async function resolvePrinter(db, requestedId) {
  const printerId = typeof requestedId === 'string' && requestedId.trim()
    ? requestedId.trim().slice(0, 64)
    : 'default'

  try {
    const byId = await db.collection('printers').where({ printerId }).limit(1).get()
    if (byId.data && byId.data[0]) {
      const doc = byId.data[0]
      const sn = doc.sn || DEFAULT_PRINTER.sn
      return {
        printerId,
        sn,
        name: doc.name || DEFAULT_PRINTER.name,
        downTopic: doc.downTopic || DEFAULT_PRINTER.downTopic,
        pWidth: Number(doc.pWidth) || 58,
        pType: Number(doc.pType) || 1,
        schoolId: doc.schoolId || DEFAULT_PRINTER.schoolId,
        enabled: doc.enabled !== false
      }
    }
  } catch (e) {}

  return Object.assign({}, DEFAULT_PRINTER, { enabled: true })
}

async function countTodayUsed(db, actorKey, dateKey) {
  try {
    const res = await db.collection('print_jobs').where({
      actorKey,
      dateKey,
      status: 'sent'
    }).count()
    return Number(res.total) || 0
  } catch (e) {
    return 0
  }
}

async function checkPrinterOnline(printer) {
  if (MQTT_PROVIDER === 'tcp') return true
  if (!process.env.EMQX_APP_ID || !process.env.EMQX_APP_SECRET) return true
  try {
    const res = await requestEmqx('GET', `/clients/${encodeURIComponent(printer.sn)}`)
    if (res.statusCode === 200 && res.data) return res.data.connected === true
    if (res.statusCode === 404) return false
  } catch (e) {}
  return true
}

async function isDeviceRateLimited(db, printerSn) {
  try {
    const since = Date.now() - MIN_DEVICE_INTERVAL_MS
    const res = await db.collection('print_jobs')
      .where({
        printerSn,
        status: 'sent',
        createdAt: db.command.gte(since)
      })
      .limit(1)
      .get()
    return Boolean(res.data && res.data.length > 0)
  } catch (e) {
    return false
  }
}

async function handleGetStatus(db, actor, event) {
  const dateKey = getBeijingDateKey()
  const [printer, usedCount] = await Promise.all([
    resolvePrinter(db, event.printerId),
    countTodayUsed(db, actor.actorKey, dateKey)
  ])
  const printerOnline = await checkPrinterOnline(printer)
  const remaining = Math.max(0, DAILY_LIMIT - usedCount)

  return ok({
    printerId: printer.printerId,
    printerName: printer.name,
    printerOnline,
    dailyLimit: DAILY_LIMIT,
    usedCount,
    remaining,
    dateKey
  })
}

async function handlePrint(db, actor, event) {
  const fileID = typeof event.fileID === 'string' ? event.fileID.trim() : ''
  if (!fileID || !fileID.startsWith('cloud://')) {
    return fail('INVALID_ARGUMENT', '图片文件无效，请重新选择')
  }

  const byteLength = Number(event.byteLength) || 0
  if (byteLength > MAX_PNG_BYTES) {
    return fail('IMAGE_TOO_LARGE', '图片体积超出打印机上限，请更换照片')
  }

  const dateKey = getBeijingDateKey()
  const [printer, usedCount] = await Promise.all([
    resolvePrinter(db, event.printerId),
    countTodayUsed(db, actor.actorKey, dateKey)
  ])

  if (!printer.enabled) {
    return fail('PRINTER_DISABLED', '该打印机暂未开放使用')
  }

  if (usedCount >= DAILY_LIMIT) {
    return fail(
      'QUOTA_EXCEEDED',
      `今日免费打印额度（${DAILY_LIMIT} 份）已用完，明天再来试试吧~`,
      { dailyLimit: DAILY_LIMIT, usedCount, remaining: 0 }
    )
  }

  const rateLimited = await isDeviceRateLimited(db, printer.sn)
  if (rateLimited) {
    return fail('TOO_FAST', '打印机正在出票中，请 2 秒后再试')
  }

  // 1. 从云存储直接下载刚刚上传的 1-bit PNG（同机房内网速度极快，仅 ~14 KB）
  let pngBuffer
  try {
    const dlRes = await cloud.downloadFile({ fileID })
    pngBuffer = dlRes && dlRes.fileContent
  } catch (err) {
    console.error('[receiptPrint] downloadFile failed:', err)
    return fail('FILE_DOWNLOAD_FAILED', '读取小票图片失败，请重试')
  }
  if (!pngBuffer || !pngBuffer.length) {
    return fail('FILE_DOWNLOAD_FAILED', '读取小票图片为空，请重试')
  }

  // 2. 解码 1-bit PNG 并转换为无缝 ESC/POS GS v 0 光栅分片（每片 ~6.4 KB Base64）
  let escBase64Chunks
  try {
    escBase64Chunks = png1BitToEscPosBase64Chunks(pngBuffer, Number(event.metaHeight) || 136)
  } catch (err) {
    console.error('[receiptPrint] png decode failed:', err)
    return fail('PNG_DECODE_FAILED', '小票图片解析失败，请重新选图')
  }

  const baseTaskId = generateBaseTaskId()
  const payloads = escBase64Chunks.map((b64, i) => JSON.stringify({
    id: (baseTaskId + i) >>> 0,
    type: 1,
    contents: b64,
    pWidth: printer.pWidth || 58,
    pCopy: 1,
    pType: printer.pType || 1
  }))

  // 3. 连续无缝推送全部分片到打印机
  if (MQTT_PROVIDER === 'tcp') {
    try {
      await publishBatchViaMqttTcp(printer.downTopic, payloads, 220)
    } catch (err) {
      console.error('[receiptPrint] tcp batch publish failed:', err)
      return fail('MQTT_SEND_FAILED', '连接打印服务失败（未扣除额度），请稍后重试')
    }
  } else {
    for (let i = 0; i < payloads.length; i += 1) {
      let publishRes
      try {
        publishRes = await requestEmqx('POST', '/publish', {
          topic: printer.downTopic,
          qos: 1,
          retain: false,
          payload: payloads[i]
        })
      } catch (err) {
        const code = err && err.message === 'CREDENTIALS_MISSING' ? 'CONFIG_MISSING' : 'MQTT_SEND_FAILED'
        return fail(code, code === 'CONFIG_MISSING' ? '云函数尚未配置 EMQX 环境变量' : '连接打印服务失败（未扣除额度），请稍后重试')
      }
      if (publishRes.statusCode === 202 && publishRes.data && Number(publishRes.data.reason_code) === 16) {
        return fail('PRINTER_OFFLINE', '打印机当前未在线（未扣除今日额度），请检查设备电源或稍后再试')
      }
      if (publishRes.statusCode < 200 || publishRes.statusCode >= 300) {
        return fail('MQTT_REJECTED', '打印指令发送失败（未扣除额度），请稍后重试')
      }
      if (i < payloads.length - 1) await sleep(220)
    }
  }

  // 4. 记录成功下发任务，计入今日额度
  const now = Date.now()
  try {
    await db.collection('print_jobs').add({
      data: {
        taskId: baseTaskId,
        chunkCount: payloads.length,
        actorKey: actor.actorKey,
        userId: actor.userId,
        schoolId: printer.schoolId || actor.schoolId || '',
        printerId: printer.printerId,
        printerSn: printer.sn,
        fileID,
        barcodeText: typeof event.barcodeText === 'string' ? event.barcodeText.slice(0, 64) : '',
        byteLength,
        dateKey,
        status: 'sent',
        createdAt: now
      }
    })
  } catch (e) {
    console.warn('[receiptPrint] write print_jobs failed:', e)
  }

  const nextUsed = usedCount + 1
  return ok({
    taskId: baseTaskId,
    chunkCount: payloads.length,
    printerName: printer.name,
    dailyLimit: DAILY_LIMIT,
    usedCount: nextUsed,
    remaining: Math.max(0, DAILY_LIMIT - nextUsed)
  })
}

async function handleGenerateQrCode(event = {}) {
  const printerId = String(event.printerId || 'default').trim().slice(0, 24) || 'default'
  const envVersion = ['release', 'trial', 'develop'].includes(event.envVersion) ? event.envVersion : 'release'
  const width = Math.min(1280, Math.max(280, Number(event.width) || 800))
  const scene = `p=${printerId}`
  const page = 'package-print/pages/receipt-print/receipt-print'
  const checkPath = event.checkPath === true

  try {
    const res = await cloud.openapi.wxacode.getUnlimited({
      scene,
      page,
      width,
      checkPath,
      envVersion,
      autoColor: false,
      isHyaline: false
    })
    if (!res || !res.buffer) {
      return fail('QR_EMPTY', '未能获取小程序码数据')
    }
    const cloudPath = `receipt-prints/onsite_qr_${printerId}_${envVersion}.png`
    const uploadRes = await cloud.uploadFile({
      cloudPath,
      fileContent: res.buffer
    })
    return ok({
      printerId,
      scene,
      page,
      envVersion,
      width,
      fileID: uploadRes.fileID,
      cloudPath
    })
  } catch (err) {
    return fail('QR_FAILED', err && (err.errMsg || err.message) ? (err.errMsg || err.message) : String(err))
  }
}

exports.main = async (event = {}) => {
  const action = event.action || 'getStatus'
  if (action === 'generateQrCode') {
    return handleGenerateQrCode(event)
  }

  const openid = cloud.getWXContext().OPENID
  if (!openid) {
    return fail('UNAUTHENTICATED', '请先打开微信小程序重试')
  }

  const db = cloud.database()
  const actor = await resolveActor(db, openid)

  if (action === 'getStatus') {
    return handleGetStatus(db, actor, event)
  }
  if (action === 'print') {
    return handlePrint(db, actor, event)
  }
  return fail('UNKNOWN_ACTION', `不支持的操作类型: ${action}`)
}
