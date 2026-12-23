/**
 * 58mm 热敏小票固定模板渲染器（左右 384px 顶满到头 + 弹性高度 + 零二次抖动高清版）
 * - 纸宽 384px，照片左右 0px 留白彻底满幅到头（w = 384）
 * - 高度按原图比例弹性自适应（180 ~ 480px），底部明细与条码自动顺延
 * - photoH <= 240 走原生 1x1 (203dpi)；photoH > 240 在真灰度阶段做垂直 2 合 1 + 一次高质量 Atkinson 抖动，云端无损透传 1x2（彻底消除二次抖动噪点）
 */

const { drawCode128 } = require('./code128')
const { encodeMonoPng } = require('./png1bit')
const { getRealAlmanac } = require('./almanac')

const RECEIPT_WIDTH = 384
const HEADER_HEIGHT = 180
const META_HEIGHT = 136
const ALMANAC_META_HEIGHT = 236 // 加长版真实老黄历区（4 层完整内容，依然 1 包 1x1 高清直出）
const QR_FOOTER_HEIGHT = 232
const FOOTER_HEIGHT = META_HEIGHT + QR_FOOTER_HEIGHT // 默认 368px
const DEFAULT_PHOTO_HEIGHT = 240
const RECEIPT_HEIGHT = HEADER_HEIGHT + DEFAULT_PHOTO_HEIGHT + FOOTER_HEIGHT

const PHOTO_MARGIN_X = 0
const PHOTO_MAX_WIDTH = RECEIPT_WIDTH // 384px 左右彻底顶满到头
const PHOTO_MIN_HEIGHT = 160
const PHOTO_MAX_HEIGHT = 920 // 覆盖 9:16 长竖图与 1.4x 变形拉伸，100% 完整显示零裁剪
const PHOTO_1X1_MAX_HEIGHT = 240 // <=240 行原生 1x1
const PHOTO_1X2_MAX_HEIGHT = 480 // 242~480 行无损 1x2；482~920 行无损 2x2（全部 1 包直出 0 断层）

const RECEIPT_STYLES = [
  { id: 'receipt', label: '超市小票' },
  { id: 'almanac', label: '老黄历' },
  { id: 'exhibit', label: '美术馆展签' },
  { id: 'prescription', label: '情绪处方' },
  { id: 'pixelcam', label: '像素相机' },
  { id: 'stretch', label: '变形拉伸' }
]

const EXHIBIT_TITLES = [
  '《此刻在场》', '《光影切片》', '《关于发呆的研究》',
  '《无题 · 集美》', '《海风与热敏纸》', '《偶然相遇的证明》'
]

const PRESCRIPTIONS = [
  {
    diag: '轻微间歇性发呆 · 审美过于敏锐',
    drug1: '1. 逐鹭艺术展沉浸剂',
    spec1: '58mm × 1卷',
    sig1: 'Sig: 现场观展1次，拍照留念',
    drug2: '2. 冰美式多巴胺片',
    spec2: '500ml × 1杯',
    sig2: 'Sig: 饭后服用，禁止精神内耗'
  },
  {
    diag: '灵感过载综合征 · 轻度文艺发作',
    drug1: '1. 集美海风松弛胶囊',
    spec1: '30min × 1次',
    sig1: 'Sig: 户外散步吸收，即刻生效',
    drug2: '2. 逐鹭限定好心情滴剂',
    spec2: '100% × 1份',
    sig2: 'Sig: 与同好分享，疗效翻倍'
  },
  {
    diag: '日常电量偏低 · 急需多巴胺补给',
    drug1: '1. 当代艺术充电合剂',
    spec1: '1场 × 1剂',
    sig1: 'Sig: 慢慢逛展，切忌赶路',
    drug2: '2. 拒绝焦虑舒缓片',
    spec2: '每日 × 3次',
    sig2: 'Sig: 今晚早睡，明天继续闪耀'
  },
  {
    diag: '间歇性逃离工位 · 渴望自由呼吸',
    drug1: '1. 热敏纸时光定格贴',
    spec1: '限量 × 1张',
    sig1: 'Sig: 夹进书页或贴墙收藏',
    drug2: '2. 无条件开心口服液',
    spec2: '足量 × 1瓶',
    sig2: 'Sig: 保持松弛感，不必事事完美'
  }
]

const RECEIPT_TEMPLATE = {
  width: RECEIPT_WIDTH,
  headerHeight: HEADER_HEIGHT,
  footerHeight: FOOTER_HEIGHT,
  topMark: '****  EXHIBITION RECEIPT  ****',
  title: '逐鹭青年艺术展',
  subtitle: 'ZHU LU YOUTH ART EXHIBITION',
  bottomMark: '****  THANK YOU FOR VISITING  ****'
}

function formatDateTime(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  const y = date.getFullYear()
  const m = pad(date.getMonth() + 1)
  const d = pad(date.getDate())
  const hh = pad(date.getHours())
  const mm = pad(date.getMinutes())
  return {
    display: `${y}.${m}.${d} ${hh}:${mm}`,
    displayCn: `${y}年${m}月${d}日 ${hh}:${mm}`,
    monthDay: `${m}.${d}`,
    codePrefix: `ZL${y}${m}${d}`
  }
}

/**
 * 203dpi 热敏人像/照片写实专用算法：
 * 1) 支持 (scaleX, scaleY) = (1,1) / (1,2) / (2,2)：在真 256 级灰度阶段一次降采样并抖动，避免云端二次抖动糊图
 * 2) 百分位直方图自动色阶（2%~95%）：将浅灰背景干净压白，暗部黑度扎实
 * 3) 3x3 非锐化掩模（Unsharp Mask）：增强五官、发丝与衣料轮廓清晰度
 * 4) 热敏防糊黑伽马提亮 + 蛇形 Atkinson 误差扩散：高光极净、中灰通透
 */
function ditherPhotoRegion(rgba, width, height, verticalScale = 1, gamma = 0.82, horizontalScale = 1) {
  const sx = horizontalScale === 2 ? 2 : 1
  const sy = verticalScale === 2 ? 2 : 1
  const effW = Math.floor(width / sx)
  const effH = Math.floor(height / sy)
  const n = effW * effH
  const rawGray = new Float32Array(n)
  const hist = new Uint32Array(256)

  const sampleLum = (pxIdx) => {
    const a = rgba[pxIdx + 3] / 255
    const r = rgba[pxIdx] * a + 255 * (1 - a)
    const g = rgba[pxIdx + 1] * a + 255 * (1 - a)
    const b = rgba[pxIdx + 2] * a + 255 * (1 - a)
    return 0.299 * r + 0.587 * g + 0.114 * b
  }

  for (let y = 0; y < effH; y += 1) {
    const dstRow = y * effW
    for (let x = 0; x < effW; x += 1) {
      let sum = 0
      const baseY = y * sy
      const baseX = x * sx
      for (let dy = 0; dy < sy; dy += 1) {
        const rowOff = (baseY + dy) * width
        for (let dx = 0; dx < sx; dx += 1) {
          sum += sampleLum((rowOff + baseX + dx) * 4)
        }
      }
      const lum = sum / (sx * sy)
      rawGray[dstRow + x] = lum
      const bin = lum <= 0 ? 0 : (lum >= 255 ? 255 : Math.round(lum))
      hist[bin] += 1
    }
  }

  // 1. 计算 2% 黑场与 95% 白场截断点（自动去灰雾、白底更干净）
  const lowTarget = Math.floor(n * 0.02)
  const highTarget = Math.floor(n * 0.95)
  let acc = 0
  let pLow = 0
  let pHigh = 255
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v]
    if (acc >= lowTarget) {
      pLow = v
      break
    }
  }
  acc = 0
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v]
    if (acc >= highTarget) {
      pHigh = v
      break
    }
  }

  const span = Math.max(48, pHigh - pLow)
  const leveled = new Float32Array(n)
  for (let i = 0; i < n; i += 1) {
    let norm = (rawGray[i] - pLow) / span
    if (norm < 0) norm = 0
    else if (norm > 1) norm = 1
    const lifted = Math.pow(norm, gamma)
    leveled[i] = lifted >= 0.96 ? 255 : lifted * 255
  }

  // 2. 轻量 3x3 非锐化掩模（Unsharp Mask），让五官/轮廓更利落
  const gray = new Float32Array(n)
  const sharpAmount = 0.55
  for (let y = 0; y < effH; y += 1) {
    const row = y * effW
    const yPrev = y > 0 ? y - 1 : 0
    const yNext = y + 1 < effH ? y + 1 : effH - 1
    const rPrev = yPrev * effW
    const rNext = yNext * effW
    for (let x = 0; x < effW; x += 1) {
      const xPrev = x > 0 ? x - 1 : 0
      const xNext = x + 1 < effW ? x + 1 : effW - 1
      const c = leveled[row + x]
      const blur = (
        leveled[rPrev + xPrev] + leveled[rPrev + x] * 2 + leveled[rPrev + xNext] +
        leveled[row + xPrev] * 2 + c * 4 + leveled[row + xNext] * 2 +
        leveled[rNext + xPrev] + leveled[rNext + x] * 2 + leveled[rNext + xNext]
      ) / 16
      let val = c + (c - blur) * sharpAmount
      if (val < 0) val = 0
      else if (val > 255) val = 255
      if (c >= 246 && val >= 232) val = 255
      gray[row + x] = val
    }
  }

  // 3. 蛇形 Atkinson 误差扩散（扩散 6/8 误差，天然抗热敏糊黑、背景极干净）
  const effMono = new Uint8Array(n)
  for (let y = 0; y < effH; y += 1) {
    const row = y * effW
    const ltr = (y & 1) === 0
    const xStart = ltr ? 0 : effW - 1
    const xEnd = ltr ? effW : -1
    const step = ltr ? 1 : -1

    for (let x = xStart; x !== xEnd; x += step) {
      const i = row + x
      const oldVal = gray[i]
      const newVal = oldVal >= 128 ? 255 : 0
      effMono[i] = newVal === 255 ? 1 : 0
      const err = (oldVal - newVal) / 8

      const x1 = x + step
      const x2 = x + step * 2
      const xm1 = x - step

      if (x1 >= 0 && x1 < effW) gray[row + x1] += err
      if (x2 >= 0 && x2 < effW) gray[row + x2] += err

      if (y + 1 < effH) {
        const r1 = row + effW
        if (xm1 >= 0 && xm1 < effW) gray[r1 + xm1] += err
        gray[r1 + x] += err
        if (x1 >= 0 && x1 < effW) gray[r1 + x1] += err
      }
      if (y + 2 < effH) {
        gray[row + effW * 2 + x] += err
      }
    }
  }

  if (sx === 1 && sy === 1) return effMono

  // 还原到完整 width x height（按 sx x sy 块填充，所见即所得，且云端隔行/隔列无损透传）
  const fullMono = new Uint8Array(width * height)
  for (let y = 0; y < effH; y += 1) {
    const srcRow = y * effW
    for (let dy = 0; dy < sy; dy += 1) {
      const dstRow = (y * sy + dy) * width
      if (sx === 1) {
        fullMono.set(effMono.subarray(srcRow, srcRow + effW), dstRow)
      } else {
        for (let x = 0; x < effW; x += 1) {
          const v = effMono[srcRow + x]
          fullMono[dstRow + x * 2] = v
          fullMono[dstRow + x * 2 + 1] = v
        }
      }
    }
  }
  return fullMono
}

/**
 * 90 年代 GameBoy 复古像素相机滤镜（高清晰 Bayer 4x4 有序像素网点 + 人像提亮锐化）
 * 保留 100% 五官辨识度，同时呈现经典规整棋盘格像素质感（与写实 Atkinson 风格区分明显）
 */
function ditherPixelCamRegion(rgba, width, height, verticalScale = 1, horizontalScale = 1) {
  const bayer4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5]
  ]
  const sx = horizontalScale === 2 ? 2 : 1
  const sy = verticalScale === 2 ? 2 : 1
  const effW = Math.floor(width / sx)
  const effH = Math.floor(height / sy)
  const n = effW * effH
  const rawGray = new Float32Array(n)
  const hist = new Uint32Array(256)

  for (let y = 0; y < effH; y += 1) {
    const dstRow = y * effW
    for (let x = 0; x < effW; x += 1) {
      let sum = 0
      for (let dy = 0; dy < sy; dy += 1) {
        const rowOff = (y * sy + dy) * width
        for (let dx = 0; dx < sx; dx += 1) {
          const idx = (rowOff + x * sx + dx) * 4
          const a = rgba[idx + 3] / 255
          sum += 0.299 * (rgba[idx] * a + 255 * (1 - a)) +
            0.587 * (rgba[idx + 1] * a + 255 * (1 - a)) +
            0.114 * (rgba[idx + 2] * a + 255 * (1 - a))
        }
      }
      const lum = sum / (sx * sy)
      rawGray[dstRow + x] = lum
      hist[lum <= 0 ? 0 : (lum >= 255 ? 255 : Math.round(lum))] += 1
    }
  }

  // 2% ~ 95% 自动色阶 + 显著提亮暗部人像 (gamma 0.68)，避免暗背景糊成一片黑
  const lowTarget = Math.floor(n * 0.02)
  const highTarget = Math.floor(n * 0.95)
  let acc = 0
  let pLow = 0
  let pHigh = 255
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v]
    if (acc >= lowTarget) { pLow = v; break }
  }
  acc = 0
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v]
    if (acc >= highTarget) { pHigh = v; break }
  }

  const span = Math.max(48, pHigh - pLow)
  const leveled = new Float32Array(n)
  for (let i = 0; i < n; i += 1) {
    const norm = Math.max(0, Math.min(1, (rawGray[i] - pLow) / span))
    leveled[i] = Math.pow(norm, 0.68) * 255
  }

  // 轻量 3x3 锐化突出五官轮廓 + Bayer 4x4 复古像素网点
  const effMono = new Uint8Array(n)
  for (let y = 0; y < effH; y += 1) {
    const row = y * effW
    const rPrev = (y > 0 ? y - 1 : 0) * effW
    const rNext = (y + 1 < effH ? y + 1 : effH - 1) * effW
    for (let x = 0; x < effW; x += 1) {
      const xPrev = x > 0 ? x - 1 : 0
      const xNext = x + 1 < effW ? x + 1 : effW - 1
      const c = leveled[row + x]
      const blur = (
        leveled[rPrev + xPrev] + leveled[rPrev + x] * 2 + leveled[rPrev + xNext] +
        leveled[row + xPrev] * 2 + c * 4 + leveled[row + xNext] * 2 +
        leveled[rNext + xPrev] + leveled[rNext + x] * 2 + leveled[rNext + xNext]
      ) / 16
      const val = Math.max(0, Math.min(255, c + (c - blur) * 0.65))
      const threshold = ((bayer4[y & 3][x & 3] + 0.5) / 16) * 255
      effMono[row + x] = val >= threshold ? 1 : 0
    }
  }

  if (sx === 1 && sy === 1) return effMono

  const fullMono = new Uint8Array(width * height)
  for (let y = 0; y < effH; y += 1) {
    const srcRow = y * effW
    for (let dy = 0; dy < sy; dy += 1) {
      const dstRow = (y * sy + dy) * width
      if (sx === 1) {
        fullMono.set(effMono.subarray(srcRow, srcRow + effW), dstRow)
      } else {
        for (let x = 0; x < effW; x += 1) {
          const v = effMono[srcRow + x]
          fullMono[dstRow + x * 2] = v
          fullMono[dstRow + x * 2 + 1] = v
        }
      }
    }
  }
  return fullMono
}

/**
 * 变形拉伸 RGBA 像素特效（100% 零裁剪哈哈镜微弧变形）
 * 纵向 1.45 倍拉长已经通过 box.h 完整铺满实现（一像素不裁），这里叠加柔和哈哈镜曲线
 */
function applyStretchEffect(rgba, width, height) {
  const src = new Uint8ClampedArray(rgba)
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2

  for (let y = 0; y < height; y += 1) {
    const ny = (y - cy) / Math.max(1, cy) // -1 .. +1
    // 纵向保持 0..height 完整映射（首尾 100% 保留零裁剪），中部略微舒展拉长
    const syNorm = Math.sign(ny) * Math.pow(Math.abs(ny), 1.12)
    const sy = Math.max(0, Math.min(height - 1, Math.round(cy + syNorm * cy)))
    const srcRowOff = sy * width

    // 哈哈镜轻微横向柔和波浪弧度（不裁边缘）
    const waveX = Math.sin(ny * Math.PI) * 10
    const dstRowOff = y * width

    for (let x = 0; x < width; x += 1) {
      const sx = Math.max(0, Math.min(width - 1, Math.round(x + waveX)))
      const dstI = (dstRowOff + x) * 4
      const srcI = (srcRowOff + sx) * 4
      rgba[dstI] = src[srcI]
      rgba[dstI + 1] = src[srcI + 1]
      rgba[dstI + 2] = src[srcI + 2]
      rgba[dstI + 3] = 255
    }
  }
}

/**
 * 绘制带极细白描边的黑色叠印文字，确保在深色照片区域上依然清晰可读
 */
function fillOverlapText(ctx, text, x, y, align = 'left') {
  ctx.save()
  ctx.textAlign = align
  ctx.textBaseline = 'top'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = '#FFFFFF'
  ctx.strokeText(text, x, y)
  ctx.fillStyle = '#000000'
  ctx.fillText(text, x, y)
  ctx.restore()
}

/**
 * 绘制中式传统竖排文字（用于大字老黄历左右对联）
 */
function drawVerticalText(ctx, text, cx, startY, lineHeight) {
  const chars = Array.from(String(text || ''))
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  for (let i = 0; i < chars.length; i += 1) {
    ctx.fillText(chars[i], cx, startY + i * lineHeight)
  }
  ctx.restore()
}

/**
 * 绘制带中式四角回纹装饰的复古双线边框
 */
function drawChineseFrame(ctx, x, y, w, h) {
  ctx.save()
  ctx.strokeStyle = '#000000'
  ctx.lineWidth = 2.5
  ctx.strokeRect(x, y, w, h)
  ctx.lineWidth = 1
  ctx.strokeRect(x + 4, y + 4, w - 8, h - 8)
  const c = 10
  ctx.lineWidth = 2
  ctx.strokeRect(x, y, c, c)
  ctx.strokeRect(x + w - c, y, c, c)
  ctx.strokeRect(x, y + h - c, c, c)
  ctx.strokeRect(x + w - c, y + h - c, c, c)
  ctx.restore()
}

function drawDashedRule(ctx, x1, x2, y) {
  ctx.save()
  ctx.strokeStyle = '#000000'
  ctx.lineWidth = 1.5
  ctx.setLineDash([6, 4])
  ctx.beginPath()
  ctx.moveTo(x1, y)
  ctx.lineTo(x2, y)
  ctx.stroke()
  ctx.restore()
}

function drawMinimalPlaceholder(ctx, box) {
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2

  ctx.save()
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(box.x, box.y, box.w, box.h)

  ctx.strokeStyle = '#000000'
  ctx.lineWidth = 1.5
  ctx.setLineDash([4, 6])
  ctx.strokeRect(box.x + 8, box.y + 8, box.w - 16, box.h - 16)
  ctx.setLineDash([])

  ctx.lineWidth = 2.5
  ctx.strokeRect(cx - 34, cy - 48, 68, 46)
  ctx.strokeRect(cx - 12, cy - 58, 24, 10)
  ctx.beginPath()
  ctx.arc(cx, cy - 25, 13, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = '#000000'
  ctx.fillRect(cx + 19, cy - 41, 6, 6)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  ctx.font = 'bold 19px sans-serif'
  ctx.fillText('点击自拍或上传照片', cx, cy + 12)
  ctx.font = '14px sans-serif'
  ctx.fillText('横图 / 方图 / 竖图自动满幅适配', cx, cy + 42)
  ctx.restore()
}

/**
 * 左右 384px 彻底顶满到头 + 按原图完整比例弹性计算高度（零裁剪，最高 920px）
 * stretch 模式下在原图完整高度基础上直接纵向拉长 1.45 倍并全部显示
 */
function calcElasticPhotoBox(imgW, imgH, topY, style = 'receipt') {
  let h = DEFAULT_PHOTO_HEIGHT
  if (imgW && imgH) {
    const rawH = Math.round(PHOTO_MAX_WIDTH * (imgH / imgW))
    const targetH = style === 'stretch' ? Math.round(rawH * 1.45) : rawH
    const clamped = Math.max(PHOTO_MIN_HEIGHT, Math.min(PHOTO_MAX_HEIGHT, targetH))
    h = clamped - (clamped % 2)
  } else if (style === 'stretch') {
    h = 380
  }
  return {
    x: PHOTO_MARGIN_X,
    y: topY,
    w: PHOTO_MAX_WIDTH,
    h
  }
}

/**
 * 返回指定风格下最显眼的 3 项可自定义文字（精简克制，底部二维码与分享栏严格锁定）
 */
function getEditableFieldsForStyle(style = 'receipt') {
  if (style === 'almanac') {
    return [
      { key: 'quote', label: '底部金句寄语', defaultValue: '', placeholder: '例如：世间五彩斑斓，愿你始终眼里有光', maxLength: 20 },
      { key: 'yiEgg', label: '「宜」自定义彩蛋', defaultValue: '', placeholder: '例如：看逐鹭展 / 拍打卡照', maxLength: 8 },
      { key: 'jiEgg', label: '「忌」自定义彩蛋', defaultValue: '精神内耗', maxLength: 8 }
    ]
  }
  if (style === 'exhibit') {
    return [
      { key: 'exhibitTitle', label: '作品名称（大标题）', defaultValue: '', placeholder: '例如：《此刻在场》', maxLength: 16 },
      { key: 'artist', label: '创作者', defaultValue: '在场的你', maxLength: 16 },
      { key: 'valuation', label: '作品估价', defaultValue: 'PRICELESS / 无价', maxLength: 18 }
    ]
  }
  if (style === 'prescription') {
    return [
      { key: 'patientName', label: '就诊人姓名', defaultValue: '观展人', maxLength: 10 },
      { key: 'diag', label: '临床诊断', defaultValue: '', placeholder: '例如：轻微间歇性发呆 · 审美过于敏锐', maxLength: 20 },
      { key: 'complaint', label: '主诉（一句话心情）', defaultValue: '在逐鹭展偶遇好心情', maxLength: 18 }
    ]
  }
  if (style === 'pixelcam') {
    return [
      { key: 'title', label: '机身大标题', defaultValue: '逐鹭青年艺术展', maxLength: 14 },
      { key: 'camNote', label: '底部反白标语', defaultValue: 'CAPTURED IN ZHU LU EXHIBITION', maxLength: 26 },
      { key: 'filmName', label: '胶卷型号', defaultValue: 'ZHU LU 400 B&W', maxLength: 20 }
    ]
  }
  // 超市小票 & 变形拉伸：精简为最显眼的 3 项
  return [
    { key: 'title', label: '大标题', defaultValue: '逐鹭青年艺术展', maxLength: 14 },
    { key: 'row1Left', label: '第 1 行（如天气/地点）', defaultValue: '今日天气 · 厦门集美', maxLength: 16 },
    { key: 'row2Left', label: '第 2 行（趣味商品）', defaultValue: '现摘多巴胺 · 甜橙 x1', maxLength: 16 }
  ]
}

/**
 * 渲染完整 58mm 动态高度小票并生成 1-bit PNG
 * 支持 6 种风格：receipt / almanac / exhibit / prescription / pixelcam / stretch
 * @returns {{ pngBytes: Uint8Array, byteLength: number, barcodeText: string, width: number, height: number, metaHeight: number, style: string }}
 */
function renderReceiptToCanvas(canvas, photoImage, options = {}) {
  const tpl = RECEIPT_TEMPLATE
  const W = tpl.width
  const style = options.style || 'receipt'

  const box = photoImage && photoImage.width && photoImage.height
    ? calcElasticPhotoBox(photoImage.width, photoImage.height, tpl.headerHeight, style)
    : calcElasticPhotoBox(0, 0, tpl.headerHeight, style)
  const photoH = box.h

  const isAlmanacStyle = style === 'almanac'
  const metaHeight = isAlmanacStyle ? ALMANAC_META_HEIGHT : META_HEIGHT
  const footerTop = tpl.headerHeight + photoH
  const H = footerTop + metaHeight + QR_FOOTER_HEIGHT

  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')

  const nowDate = options.date || new Date()
  const timeInfo = formatDateTime(nowDate)
  const dateText = options.dateText || timeInfo.display
  const serial = options.serial || String(Date.now()).slice(-4)
  const seedNum = parseInt(serial, 10) || 0
  const barcodeText = options.barcodeText || `${timeInfo.codePrefix}${serial}`
  const almanac = getRealAlmanac(nowDate, seedNum)
  const cf = (options.customFields && typeof options.customFields === 'object') ? options.customFields : {}
  const pickField = (key, fallback) => {
    const v = cf[key]
    return (typeof v === 'string' && v.trim()) ? v.trim() : fallback
  }
  const titleText = pickField('title', tpl.title)
  const subtitleText = tpl.subtitle

  // 1. 纯白纸底
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, W, H)

  // 2. 顶部抬头区（y = 0 .. 180）
  ctx.fillStyle = '#000000'
  ctx.strokeStyle = '#000000'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'

  if (style === 'almanac') {
    // 老黄历版（大字黄历设计）：回纹大框 + 顶栏三格 + 超巨型 92px C 位日期数字 + 左右竖排对联 + 真实农历横幅
    drawChineseFrame(ctx, 2, 4, W - 4, 172)

    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(6, 40); ctx.lineTo(W - 6, 40)
    ctx.moveTo(124, 6); ctx.lineTo(124, 40)
    ctx.moveTo(260, 6); ctx.lineTo(260, 40)
    ctx.stroke()

    ctx.font = 'bold 16px serif'
    ctx.fillText(almanac.monthEn, 66, 15, 108)
    ctx.font = 'bold 28px serif'
    ctx.fillText(almanac.year, W / 2, 9)
    ctx.font = 'bold 17px serif'
    ctx.fillText(almanac.weekdayCn, W - 66, 14, 108)

    // 中央超巨型日历数字（92px 经典老黄历核心！）
    ctx.font = 'bold 92px serif'
    ctx.fillText(almanac.dayStr, W / 2, 44)

    // 左右传统竖排对联
    ctx.font = 'bold 15px serif'
    drawVerticalText(ctx, '逐鹭青年展', 34, 48, 19)
    drawVerticalText(ctx, '今日宜拍照', W - 34, 48, 19)

    // 左右干支竖排小字
    ctx.font = '13px serif'
    drawVerticalText(ctx, almanac.gzYear, 74, 58, 22)
    drawVerticalText(ctx, almanac.gzDay, W - 74, 58, 22)

    ctx.fillStyle = '#000000'
    ctx.fillRect(6, 144, W - 12, 26)
    ctx.fillStyle = '#FFFFFF'
    ctx.font = 'bold 16px sans-serif'
    ctx.fillText(`${titleText} · 农历${almanac.lunarText}`, W / 2, 149, W - 24)
    ctx.fillStyle = '#000000'
  } else if (style === 'exhibit') {
    // 美术馆展签风（极简瑞士平面左对齐骨架：左上巨型展号 + 右上策展小字 + 左对齐作品大标题 + 4px 粗黑短杠）
    ctx.fillStyle = '#000000'
    ctx.textAlign = 'left'
    ctx.font = 'bold 68px sans-serif'
    ctx.fillText(serial.slice(-2), 10, 6)

    ctx.textAlign = 'right'
    ctx.font = 'bold 12px monospace'
    ctx.fillText('MUSEUM ARCHIVE', W - 10, 14)
    ctx.font = '12px monospace'
    ctx.fillText('XIAMEN · JIMEI', W - 10, 32)
    ctx.fillText(timeInfo.display.split(' ')[0], W - 10, 50)

    const rawExhibit = pickField('exhibitTitle', EXHIBIT_TITLES[seedNum % EXHIBIT_TITLES.length])
    const exhibitTitle = (rawExhibit.startsWith('《') || rawExhibit.endsWith('》')) ? rawExhibit : `《${rawExhibit}》`
    ctx.textAlign = 'left'
    ctx.font = 'bold 34px sans-serif'
    ctx.fillText(exhibitTitle, 10, 86, W - 20)

    ctx.font = '14px sans-serif'
    ctx.fillText('逐鹭青年艺术展 · 现场特邀藏品', 10, 132, W - 20)

    // 瑞士平面设计标志性左对齐粗黑短杠
    ctx.fillRect(10, 160, 110, 5)
  } else if (style === 'prescription') {
    // 真实医院处方笺抬头（右上角「普通」黑方章 + 医院双横线 + 姓名性别科别下划线 + 巨型 Rp 符号）
    ctx.fillStyle = '#000000'
    ctx.fillRect(W - 62, 6, 56, 26)
    ctx.fillStyle = '#FFFFFF'
    ctx.textAlign = 'center'
    ctx.font = 'bold 15px sans-serif'
    ctx.fillText('普 通', W - 34, 11)

    ctx.fillStyle = '#000000'
    ctx.textAlign = 'left'
    ctx.font = 'bold 16px serif'
    ctx.fillText('逐鹭青年艺术展 · 情绪诊所', 8, 10, W - 76)

    ctx.textAlign = 'center'
    ctx.font = 'bold 32px serif'
    ctx.fillText('处   方   笺', W / 2, 34)

    ctx.fillRect(6, 72, W - 12, 3)
    ctx.fillRect(6, 78, W - 12, 1)

    ctx.textAlign = 'left'
    ctx.font = '13px serif'
    ctx.fillText(`姓名：${pickField('patientName', '观展人')}`, 8, 86, 128)
    ctx.fillText('性别：自由', 142, 86)
    ctx.fillText(`病历：ZL${serial}`, 254, 86)
    ctx.fillRect(46, 103, 86, 1)
    ctx.fillRect(180, 103, 64, 1)
    ctx.fillRect(292, 103, 84, 1)

    ctx.fillText('科别：当代艺术与发呆科', 8, 110, 220)
    ctx.textAlign = 'right'
    ctx.fillText(`日期：${timeInfo.display.split(' ')[0]}`, W - 8, 110)
    ctx.fillRect(6, 129, W - 12, 1.5)

    const p = PRESCRIPTIONS[seedNum % PRESCRIPTIONS.length]
    ctx.textAlign = 'left'
    ctx.font = 'italic bold 40px serif'
    ctx.fillText('Rp', 8, 134)
    ctx.font = 'bold 13px sans-serif'
    ctx.fillText(`临床诊断：${pickField('diag', p.diag)}`, 68, 140, W - 76)
    ctx.font = '12px sans-serif'
    ctx.fillText(`主诉：${pickField('complaint', '在逐鹭展偶遇好心情')}`, 68, 159, W - 76)
  } else if (style === 'pixelcam') {
    // 全黑底 90 年代掌机相机机身顶部（强反差黑底白字！）
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, W, 178)

    ctx.fillStyle = '#FFFFFF'
    ctx.textAlign = 'left'
    ctx.font = 'bold 14px monospace'
    ctx.fillText('● REC  1998', 10, 12)
    ctx.textAlign = 'center'
    ctx.fillText('GAME CAM', W / 2, 12)
    ctx.textAlign = 'right'
    ctx.fillText('BAT [███]', W - 10, 12)

    for (let x = 10; x < W - 10; x += 12) {
      ctx.fillRect(x, 36, 6, 3)
      ctx.fillRect(x, 120, 6, 3)
    }

    ctx.textAlign = 'center'
    ctx.font = 'bold 46px sans-serif'
    ctx.fillText(titleText, W / 2, 54, W - 20)

    ctx.fillRect(10, 134, W - 20, 32)
    ctx.fillStyle = '#000000'
    ctx.font = 'bold 14px monospace'
    ctx.fillText(`AF-S  |  ISO400  |  1/250  |  #${serial}`, W / 2, 143, W - 30)
    ctx.fillStyle = '#000000'
  } else {
    ctx.font = 'bold 12px monospace'
    ctx.fillText(tpl.topMark, W / 2, 6)

    ctx.font = 'bold 52px sans-serif'
    ctx.fillText(titleText, W / 2, 22, W - 4)

    ctx.font = 'bold 13px monospace'
    ctx.fillText(subtitleText, W / 2, 78, W - 8)

    drawDashedRule(ctx, 2, W - 2, 96)

    ctx.font = '13px monospace'
    ctx.textAlign = 'left'
    ctx.fillText(`NO.${serial}  POS#01`, 4, 102)
    ctx.textAlign = 'right'
    ctx.fillText(dateText, W - 4, 102)

    // 左右撑满到顶的厚实装饰条形码（高 44px）
    drawCode128(ctx, barcodeText, {
      centerX: W / 2,
      y: 122,
      maxWidth: W - 4,
      height: 44
    })
    drawDashedRule(ctx, 2, W - 2, 172)
  }

  // 3. 中间弹性比例照片区（y = 164 .. 164 + photoH，100% 完整绘制原图零裁剪）
  if (photoImage) {
    ctx.save()
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(box.x, box.y, box.w, box.h)
    // 直接将整张原图完整绘制到 box（普通模式等比无裁切，变形拉伸模式整图 1.45x 纵向拉长无裁切）
    ctx.drawImage(photoImage, box.x, box.y, box.w, box.h)
    ctx.restore()

    const photoData = ctx.getImageData(box.x, box.y, box.w, box.h)
    if (style === 'stretch') {
      applyStretchEffect(photoData.data, box.w, box.h)
    }

    const verticalScale = photoH > PHOTO_1X1_MAX_HEIGHT ? 2 : 1
    const horizontalScale = photoH > PHOTO_1X2_MAX_HEIGHT ? 2 : 1
    // 像素相机使用 GameBoy 复古 Bayer 4x4 有序网点；其余走高清 Atkinson
    const monoPhoto = style === 'pixelcam'
      ? ditherPixelCamRegion(photoData.data, box.w, box.h, verticalScale, horizontalScale)
      : ditherPhotoRegion(photoData.data, box.w, box.h, verticalScale, 0.82, horizontalScale)
    for (let i = 0; i < monoPhoto.length; i += 1) {
      const v = monoPhoto[i] ? 255 : 0
      const p = i * 4
      photoData.data[p] = v
      photoData.data[p + 1] = v
      photoData.data[p + 2] = v
      photoData.data[p + 3] = 255
    }
    ctx.putImageData(photoData, box.x, box.y)
  } else {
    drawMinimalPlaceholder(ctx, box)
  }

  // 3.5 特殊风格的叠加装饰层
  if (style === 'pixelcam') {
    // 像素相机：左右黑底电影胶片齿孔 + 中心十字对焦点 + 四角取景准星 + 右下角日期戳
    ctx.save()
    const railW = 16
    ctx.fillStyle = '#000000'
    ctx.fillRect(box.x, box.y, railW, box.h)
    ctx.fillRect(box.x + box.w - railW, box.y, railW, box.h)
    ctx.fillStyle = '#FFFFFF'
    for (let py = box.y + 8; py < box.y + box.h - 12; py += 22) {
      ctx.fillRect(box.x + 4, py, 8, 12)
      ctx.fillRect(box.x + box.w - railW + 4, py, 8, 12)
    }

    // 四角取景准星
    const m = 24
    const l = 20
    const corners = [
      [box.x + m, box.y + 12, 1, 1],
      [box.x + box.w - m, box.y + 12, -1, 1],
      [box.x + m, box.y + box.h - 12, 1, -1],
      [box.x + box.w - m, box.y + box.h - 12, -1, -1]
    ]
    ctx.strokeStyle = '#FFFFFF'
    ctx.lineWidth = 4
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath()
      ctx.moveTo(cx, cy + dy * l); ctx.lineTo(cx, cy); ctx.lineTo(cx + dx * l, cy)
      ctx.stroke()
    }
    ctx.strokeStyle = '#000000'
    ctx.lineWidth = 2
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath()
      ctx.moveTo(cx, cy + dy * l); ctx.lineTo(cx, cy); ctx.lineTo(cx + dx * l, cy)
      ctx.stroke()
    }
    ctx.font = 'bold 16px monospace'
    fillOverlapText(ctx, `'${almanac.year.slice(-2)} ${timeInfo.monthDay.replace('.', ' ')}`, W - 26, box.y + box.h - 28, 'right')
    ctx.restore()
  } else if (style === 'prescription') {
    // 处方照片右上角印一个紧凑复古确诊标签
    ctx.save()
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(W - 116, box.y + 8, 108, 24)
    ctx.strokeStyle = '#000000'
    ctx.lineWidth = 2
    ctx.strokeRect(W - 116, box.y + 8, 108, 24)
    ctx.fillStyle = '#000000'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.font = 'bold 13px serif'
    ctx.fillText('已确诊·宜看展', W - 62, box.y + 13)
    ctx.restore()
  }

  // 4. 照片下方明细区（y = footerTop .. footerTop + 136）
  ctx.fillStyle = '#000000'
  ctx.strokeStyle = '#000000'
  ctx.textBaseline = 'top'

  if (isAlmanacStyle) {
    // 加长版真实老黄历古典格（高 236px：4 层完整传统黄历内容 + 逐鹭展小彩蛋）
    const boxY = footerTop + 6
    const boxH = 224
    drawChineseFrame(ctx, 2, boxY, W - 4, boxH)

    // 上部三栏区高度 162px（左右宜/忌各 4 项 + 中间十二时辰/农历/冲煞吉神纳音）
    const upperEndY = boxY + 162
    const leftEnd = 96
    const rightStart = 288
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(leftEnd, boxY); ctx.lineTo(leftEnd, upperEndY)
    ctx.moveTo(rightStart, boxY); ctx.lineTo(rightStart, upperEndY)
    ctx.moveTo(4, upperEndY); ctx.lineTo(W - 4, upperEndY)
    ctx.stroke()

    // 左栏：黑圆反白「宜」印章 + 4 行真实传统宜事（含 1 条逐鹭展小彩蛋）
    ctx.beginPath()
    ctx.arc(50, boxY + 30, 20, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#FFFFFF'
    ctx.textAlign = 'center'
    ctx.font = 'bold 24px serif'
    ctx.fillText('宜', 50, boxY + 16)

    ctx.fillStyle = '#000000'
    const yiItems = almanac.yiList.slice()
    yiItems[3] = pickField('yiEgg', yiItems[3] || '看逐鹭展')
    for (let i = 0; i < 4; i += 1) {
      ctx.font = i === 3 ? 'bold 15px sans-serif' : 'bold 16px serif'
      ctx.fillText(yiItems[i] || '', 50, boxY + 58 + i * 24, 82)
    }

    // 右栏：黑圆反白「忌」印章 + 4 行真实传统忌事
    ctx.beginPath()
    ctx.arc(334, boxY + 30, 20, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#FFFFFF'
    ctx.font = 'bold 24px serif'
    ctx.fillText('忌', 334, boxY + 16)

    ctx.fillStyle = '#000000'
    const jiItems = almanac.jiList.slice()
    jiItems[3] = pickField('jiEgg', jiItems[3] || '精神内耗')
    for (let i = 0; i < 4; i += 1) {
      ctx.font = i === 3 ? '14px sans-serif' : 'bold 16px serif'
      ctx.fillText(jiItems[i] || '', 334, boxY + 58 + i * 24, 82)
    }

    // 中栏第 1 行：十二时辰
    ctx.font = 'bold 12px serif'
    ctx.fillText('子 丑 寅 卯 辰 巳 午 未 申 酉 戌 亥', W / 2, boxY + 10, 184)
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(leftEnd, boxY + 28); ctx.lineTo(rightStart, boxY + 28)
    ctx.moveTo(leftEnd, boxY + 56); ctx.lineTo(rightStart, boxY + 56)
    ctx.moveTo(leftEnd, boxY + 128); ctx.lineTo(rightStart, boxY + 128)
    ctx.stroke()

    // 中栏第 2 行：真实农历 + 干支日 + 值神
    ctx.font = 'bold 13px serif'
    ctx.fillText(`农历${almanac.lunarText} · ${almanac.jianchuName}`, W / 2, boxY + 35, 184)

    // 中栏第 3 层：三格反白卡（冲煞 / 喜神 / 纳音）
    const badges = [
      ['今日冲煞', almanac.chongSha],
      ['喜神方位', `喜神${almanac.xishen}`],
      ['五行纳音', almanac.nayin]
    ]
    const colW = (rightStart - leftEnd) / 3
    for (let i = 0; i < 3; i += 1) {
      const cx = leftEnd + colW * i + colW / 2
      if (i > 0) {
        ctx.beginPath()
        ctx.moveTo(leftEnd + colW * i, boxY + 56)
        ctx.lineTo(leftEnd + colW * i, boxY + 128)
        ctx.stroke()
      }
      const [badgeTitle, badgeVal] = badges[i]
      ctx.fillStyle = '#000000'
      ctx.fillRect(cx - 27, boxY + 62, 54, 18)
      ctx.fillStyle = '#FFFFFF'
      ctx.font = 'bold 11px sans-serif'
      ctx.fillText(badgeTitle, cx, boxY + 65, 50)

      ctx.fillStyle = '#000000'
      ctx.font = 'bold 13px serif'
      if (badgeVal.length >= 4) {
        ctx.fillText(badgeVal.slice(0, 2), cx, boxY + 86)
        ctx.fillText(badgeVal.slice(2), cx, boxY + 104)
      } else {
        ctx.fillText(badgeVal, cx, boxY + 94)
      }
    }

    // 中栏第 4 行：财神方位
    ctx.fillStyle = '#000000'
    ctx.font = 'bold 12px serif'
    ctx.fillText(`财神方位：${almanac.caishen} · 诸事顺遂`, W / 2, boxY + 138, 184)

    // 下部通栏：彭祖百忌 + 青年艺术展金句
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(6, upperEndY + 30); ctx.lineTo(W - 6, upperEndY + 30)
    ctx.stroke()

    ctx.font = 'bold 13px serif'
    ctx.fillText(`彭祖百忌：${almanac.pengzu}`, W / 2, upperEndY + 8, W - 24)

    ctx.font = 'bold 13px sans-serif'
    ctx.fillText(`「 ${pickField('quote', almanac.quote)} 」`, W / 2, upperEndY + 38, W - 24)
  } else if (style === 'exhibit') {
    // 美术馆展签下方：无边框！极简瑞士左对齐白墙铭牌，大留白高质感
    ctx.fillStyle = '#000000'
    ctx.textAlign = 'left'
    const labelRows = [
      ['ARTIST', pickField('artist', '在场的你')],
      ['MEDIUM', '热敏纸、光影与偶然相遇'],
      ['ARCHIVE', `逐鹭青年艺术展 · CAT.${serial}`],
      ['VALUE', pickField('valuation', 'PRICELESS / 无价')]
    ]
    for (let i = 0; i < labelRows.length; i += 1) {
      const ly = footerTop + 18 + i * 28
      ctx.font = 'bold 13px monospace'
      ctx.fillText(labelRows[i][0], 10, ly)
      ctx.font = i === 3 ? 'bold 15px monospace' : '14px sans-serif'
      ctx.fillText(labelRows[i][1], 92, ly, W - 102)
    }
  } else if (style === 'prescription') {
    // 真实医院处方药品剂量表 + 用法用量 Sig + 医师/药师双签章（136px）
    const p = PRESCRIPTIONS[seedNum % PRESCRIPTIONS.length]
    ctx.fillStyle = '#000000'
    ctx.fillRect(6, footerTop + 2, W - 12, 1.5)

    ctx.textAlign = 'left'
    ctx.font = 'bold 14px serif'
    ctx.fillText(p.drug1, 8, footerTop + 10, 240)
    ctx.textAlign = 'right'
    ctx.font = '13px monospace'
    ctx.fillText(p.spec1, W - 8, footerTop + 11)
    ctx.textAlign = 'left'
    ctx.font = '12px sans-serif'
    ctx.fillText(p.sig1, 18, footerTop + 29, W - 26)

    ctx.font = 'bold 14px serif'
    ctx.fillText(p.drug2, 8, footerTop + 50, 240)
    ctx.textAlign = 'right'
    ctx.font = '13px monospace'
    ctx.fillText(p.spec2, W - 8, footerTop + 51)
    ctx.textAlign = 'left'
    ctx.font = '12px sans-serif'
    ctx.fillText(p.sig2, 18, footerTop + 69, W - 26)

    drawDashedRule(ctx, 8, W - 8, footerTop + 92)
    ctx.font = '12px serif'
    ctx.fillText('医师：逐鹭主治', 8, footerTop + 104)
    ctx.fillText('发药：集美Hi市', 132, footerTop + 104)

    ctx.lineWidth = 1.8
    ctx.strokeRect(W - 92, footerTop + 98, 82, 26)
    ctx.textAlign = 'center'
    ctx.font = 'bold 13px serif'
    ctx.fillText('准予开心章', W - 51, footerTop + 104, 76)
  } else if (style === 'pixelcam') {
    // 纯黑底反白掌机控制底栏（与顶部黑机身首尾呼应！）
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, footerTop, W, 134)

    ctx.fillStyle = '#FFFFFF'
    ctx.textAlign = 'left'
    ctx.font = 'bold 14px monospace'
    ctx.fillText(`FILM: ${pickField('filmName', 'ZHU LU 400 B&W')}`, 12, footerTop + 14, 260)
    ctx.textAlign = 'right'
    ctx.fillText('203 DPI', W - 12, footerTop + 14)

    ctx.fillRect(12, footerTop + 42, W - 24, 34)
    ctx.fillStyle = '#000000'
    ctx.textAlign = 'center'
    ctx.font = 'bold 16px sans-serif'
    ctx.fillText(pickField('camNote', 'CAPTURED IN ZHU LU EXHIBITION'), W / 2, footerTop + 50, W - 36)

    ctx.fillStyle = '#FFFFFF'
    ctx.font = 'bold 14px monospace'
    ctx.fillText('◀  PREV     [ ● PRINT OK ]     NEXT  ▶', W / 2, footerTop + 96, W - 20)
    ctx.fillStyle = '#000000'
  } else {
    const metaRows = [
      [pickField('row1Left', '今日天气 · 厦门集美'), '晴  22°C'],
      [pickField('row2Left', '现摘多巴胺 · 甜橙 x1'), '¥0.00'],
      ['逐鹭限定 · 灵感青提 x1', '¥0.00'],
      ['TOTAL · 合计 (2件)', '¥0.00']
    ]
    let rowY = footerTop + 14
    for (let i = 0; i < metaRows.length; i += 1) {
      const [leftText, rightText] = metaRows[i]
      const isTotal = i === metaRows.length - 1
      if (isTotal) {
        drawDashedRule(ctx, 2, W - 2, rowY + 4)
        rowY += 14
      }
      ctx.font = isTotal ? 'bold 18px monospace' : '15px monospace'
      ctx.textAlign = 'left'
      ctx.fillText(leftText, 4, rowY, 260)
      ctx.textAlign = 'right'
      ctx.fillText(rightText, W - 4, rowY, 110)
      rowY += isTotal ? 28 : 26
    }
  }

  // 5. 底部小程序码分享区（y = qrSectionTop .. H = 232px，全部风格统一）
  const qrSectionTop = footerTop + metaHeight
  drawDashedRule(ctx, 2, W - 2, qrSectionTop + 4)

  const qrSize = 160
  const qrX = 4
  const qrY = qrSectionTop + 16
  if (options.qrImage) {
    ctx.save()
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(options.qrImage, qrX, qrY, qrSize, qrSize)
    ctx.restore()
  } else {
    ctx.save()
    ctx.strokeStyle = '#000000'
    ctx.lineWidth = 2
    ctx.strokeRect(qrX + 4, qrY + 4, qrSize - 8, qrSize - 8)
    ctx.textAlign = 'center'
    ctx.font = 'bold 14px monospace'
    ctx.fillText('小程序码', qrX + qrSize / 2, qrY + 70)
    ctx.restore()
  }

  // 右侧文案完全还原设计稿：两行主文案 + 底部品牌信息栏
  const textX = qrX + qrSize + 12
  const textMaxW = W - 4 - textX
  ctx.fillStyle = '#000000'
  ctx.textAlign = 'left'
  ctx.font = 'bold 25px sans-serif'
  ctx.fillText('来扫一扫看看大家', textX, qrY + 20, textMaxW)
  ctx.fillText('的小票吧', textX, qrY + 56, textMaxW)

  ctx.font = 'bold 15px sans-serif'
  ctx.fillText(`集美Hi市 | 青年艺术展 | ${timeInfo.monthDay}`, textX, qrY + 122, textMaxW)

  drawDashedRule(ctx, 2, W - 2, qrSectionTop + 190)

  ctx.textAlign = 'center'
  ctx.font = 'bold 12px monospace'
  ctx.fillText(tpl.bottomMark, W / 2, qrSectionTop + 204)

  // 5. 打包为 1-bit PNG
  const fullData = ctx.getImageData(0, 0, W, H).data
  const fullMono = new Uint8Array(W * H)
  for (let i = 0; i < W * H; i += 1) {
    const p = i * 4
    const lum = 0.299 * fullData[p] + 0.587 * fullData[p + 1] + 0.114 * fullData[p + 2]
    fullMono[i] = lum >= 165 ? 1 : 0
  }

  const pngBytes = encodeMonoPng(fullMono, W, H)
  return {
    pngBytes,
    byteLength: pngBytes.byteLength,
    barcodeText,
    width: W,
    height: H,
    metaHeight,
    style
  }
}

module.exports = {
  RECEIPT_WIDTH,
  RECEIPT_HEIGHT,
  RECEIPT_TEMPLATE,
  RECEIPT_STYLES,
  getEditableFieldsForStyle,
  ditherPhotoRegion,
  renderReceiptToCanvas
}
