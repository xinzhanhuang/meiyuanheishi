const {
  RECEIPT_WIDTH,
  RECEIPT_HEIGHT,
  RECEIPT_STYLES,
  getEditableFieldsForStyle,
  renderReceiptToCanvas
} = require('../../utils/receipt-renderer')

let themeUtil = null
try {
  themeUtil = require('../../../utils/theme')
} catch (e) {
  themeUtil = null
}

const MAX_PNG_BYTES = 58 * 1024 // 留出余量，严格低于商为 60 KB 上限

function parsePrinterId(options = {}) {
  if (options.printerId) {
    return String(options.printerId).trim().slice(0, 64)
  }
  if (options.scene) {
    const raw = decodeURIComponent(String(options.scene)).trim()
    const match = raw.match(/(?:^|&)p=([^&]+)/)
    if (match && match[1]) return match[1].trim().slice(0, 64)
    return raw.slice(0, 64)
  }
  return 'default'
}

function parseOnsiteMode(options = {}) {
  // 只有扫描现场专属太阳码（带 scene）或显式带 onsite=1 时，才开启真机实体打印
  if (options.scene && decodeURIComponent(String(options.scene)).trim()) {
    return true
  }
  if (String(options.onsite || '') === '1') {
    return true
  }
  return false
}

Page({
  data: {
    themeStyle: '',
    isOnsite: false,
    printerId: 'default',
    printerOnline: true,
    canvasCssWidth: 230,
    canvasCssHeight: Math.round(230 * (RECEIPT_HEIGHT / RECEIPT_WIDTH)),
    previewImageUrl: '',
    previewScrollTop: 0,
    styleList: RECEIPT_STYLES,
    activeStyle: 'receipt',
    showTextEditor: false,
    editorFields: [],
    hasCustomText: false,
    hasPhoto: false,
    isRendering: false,
    isPrinting: false,
    printStageText: '正在发送到打印机...',
    lastResultMsg: '',
    lastResultType: ''
  },

  onLoad(options) {
    if (themeUtil && typeof themeUtil.applyThemeToPage === 'function') {
      try {
        themeUtil.applyThemeToPage(this)
      } catch (e) {}
    }

    const printerId = parsePrinterId(options)
    const isOnsite = parseOnsiteMode(options)
    this._winW = 375
    this._winH = 667
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
      this._winH = info.windowHeight || 667
      this._winW = info.windowWidth || 375
    } catch (e) {}

    const size = this.calcPreviewSize(RECEIPT_WIDTH, RECEIPT_HEIGHT)
    this.setData({
      isOnsite,
      printerId,
      canvasCssWidth: size.cssW,
      canvasCssHeight: size.cssH
    })

    this._canvas = null
    this._photoImg = null
    this._qrImg = null
    this._preparedPngBytes = null
    this._lastBarcodeText = ''
    this._lastMetaHeight = 136
    this._customFieldsByStyle = {}
    this._draftEditorValues = {}

    if (isOnsite) {
      this.fetchPrinterStatus()
    }
  },

  calcPreviewSize(receiptW, receiptH) {
    const maxH = Math.max(300, Math.floor((this._winH || 667) - 240))
    const byHeight = Math.floor(maxH * (receiptW / receiptH))
    const byWidth = Math.floor((this._winW || 375) - 64)
    // 超长小票保证最小可读宽度 210px，避免缩成一条细丝，可自然上下滚动查看完整小票
    const cssW = Math.min(276, byWidth, Math.max(210, byHeight))
    return {
      cssW,
      cssH: Math.round(cssW * (receiptH / receiptW))
    }
  },

  onReady() {
    this.initCanvas()
  },

  initCanvas() {
    const query = wx.createSelectorQuery().in(this)
    query
      .select('#receiptCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        const node = res && res[0] && res[0].node
        if (!node) return
        this._canvas = node
        // 加载分包内预处理好的 1-bit 锐利小程序码，加载完成后自动刷新预览
        const qrImg = node.createImage()
        qrImg.onload = () => {
          this._qrImg = qrImg
          this.rerenderPreview()
        }
        qrImg.onerror = () => {
          this.rerenderPreview()
        }
        qrImg.src = '/package-print/assets/wxacode.png'
        // 首次进入先绘制初始预览
        const rendered = renderReceiptToCanvas(node, null, {
          style: this.data.activeStyle,
          qrImage: this._qrImg,
          customFields: this.getActiveCustomFields()
        })
        this.updatePreviewImage(rendered.pngBytes)
      })
  },

  updatePreviewImage(pngBytes) {
    if (!pngBytes) return
    try {
      const buffer = pngBytes.buffer.slice(
        pngBytes.byteOffset,
        pngBytes.byteOffset + pngBytes.byteLength
      )
      const base64 = wx.arrayBufferToBase64(buffer)
      this.setData({ previewImageUrl: `data:image/png;base64,${base64}` })
    } catch (e) {
      console.warn('[receipt-print] preview base64 failed:', e)
    }
  },

  async fetchPrinterStatus() {
    try {
      const res = await wx.cloud.callFunction({
        name: 'receiptPrint',
        data: {
          action: 'getStatus',
          printerId: this.data.printerId
        }
      })
      const result = res && res.result
      if (result && result.success) {
        this.setData({
          printerOnline: result.printerOnline !== false
        })
      }
    } catch (err) {
      // 网络波动时不阻塞页面预览，打印时服务端仍会强校验
      console.warn('[receipt-print] getStatus failed:', err)
    }
  },

  onUploadImage() {
    if (this.data.isPrinting || this.data.isRendering) return
    // 同时传入 album 与 camera，触发微信官方原生半屏弹窗（拍摄 / 从手机相册选择）
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        const file = res && res.tempFiles && res.tempFiles[0]
        if (!file || !file.tempFilePath) return
        this.renderSelectedPhoto(file.tempFilePath)
      },
      fail: (err) => {
        if (err && /cancel/i.test(err.errMsg || '')) return
        wx.showToast({ title: '未能获取图片，请重试', icon: 'none' })
      }
    })
  },

  noop() {},

  getActiveCustomFields(styleId) {
    const key = styleId || this.data.activeStyle
    return (this._customFieldsByStyle && this._customFieldsByStyle[key]) || {}
  },

  computeHasCustomText(styleId) {
    const map = this.getActiveCustomFields(styleId)
    return Object.keys(map).some((k) => typeof map[k] === 'string' && map[k].trim().length > 0)
  },

  onOpenTextEditor() {
    if (this.data.isPrinting || this.data.isRendering) return
    const saved = this.getActiveCustomFields()
    const defs = getEditableFieldsForStyle(this.data.activeStyle)
    const draft = {}
    const fields = defs.map((f) => {
      const val = Object.prototype.hasOwnProperty.call(saved, f.key) ? saved[f.key] : f.defaultValue
      draft[f.key] = val
      return Object.assign({}, f, { value: val })
    })
    this._draftEditorValues = draft
    this.setData({
      editorFields: fields,
      showTextEditor: true
    })
  },

  onCloseTextEditor() {
    this.setData({ showTextEditor: false })
  },

  onEditorFieldInput(e) {
    const key = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key
    if (!key) return
    const val = (e && e.detail && e.detail.value) || ''
    this._draftEditorValues[key] = val
  },

  onResetTextEditor() {
    const defs = getEditableFieldsForStyle(this.data.activeStyle)
    const draft = {}
    const fields = defs.map((f) => {
      draft[f.key] = f.defaultValue
      return Object.assign({}, f, { value: f.defaultValue })
    })
    this._draftEditorValues = draft
    delete this._customFieldsByStyle[this.data.activeStyle]
    this.setData({
      editorFields: fields,
      hasCustomText: false
    }, () => {
      this.rerenderPreview()
    })
  },

  onConfirmTextEditor() {
    const defs = getEditableFieldsForStyle(this.data.activeStyle)
    const nextMap = {}
    for (let i = 0; i < defs.length; i += 1) {
      const f = defs[i]
      const val = String(this._draftEditorValues[f.key] || '').trim()
      if (val && val !== f.defaultValue) {
        nextMap[f.key] = val
      }
    }
    this._customFieldsByStyle[this.data.activeStyle] = nextMap
    this.setData({
      showTextEditor: false,
      hasCustomText: this.computeHasCustomText()
    }, () => {
      this.rerenderPreview()
    })
  },

  async onShareToCommunity() {
    if (!this.data.hasPhoto || !this._preparedPngBytes) {
      wx.showToast({ title: '请先上传照片生成小票', icon: 'none' })
      return
    }
    let savePath = ''
    try {
      savePath = await this.writePngToTempFile(this._preparedPngBytes)
      // 1. 先将黑白电子小票保存到用户手机相册
      await new Promise((resolve) => {
        wx.saveImageToPhotosAlbum({
          filePath: savePath,
          success: () => {
            wx.showToast({ title: '小票已存相册', icon: 'success', duration: 900 })
            resolve(true)
          },
          fail: (err) => {
            const msg = (err && err.errMsg) || ''
            if (/auth deny|authorize/i.test(msg)) {
              wx.showToast({ title: '未授权相册，可直接逛社区', icon: 'none', duration: 1000 })
            }
            resolve(false)
          }
        })
      })
      this.cleanupTempFile(savePath)
      savePath = ''

      // 2. 新扫码用户未选校时默认切到福州大学，跳过选校直接逛首页
      const app = getApp()
      if (app) {
        const curSchoolId = typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : ''
        if (!curSchoolId && typeof app.setCurrentSchoolId === 'function') {
          const catalog = (typeof app.getSchools === 'function' && app.getSchools()) || {}
          const list = Object.values(catalog)
          const fzu = list.find(s => s && s.status === 'active' && /福州大学/.test(s.name || ''))
            || list.find(s => s && s.status === 'active')
          app.setCurrentSchoolId((fzu && fzu.id) || 'artfzu', { reason: 'receipt-visit-home' })
        }
      }

      // 3. 稍作停顿让“已存相册”提示可见，随后切换到集美Hi市首页
      setTimeout(() => {
        wx.switchTab({ url: '/pages/index/index' })
      }, 700)
    } catch (err) {
      this.cleanupTempFile(savePath)
      console.error('[receipt-print] save & visit home failed:', err)
      wx.switchTab({ url: '/pages/index/index' })
    }
  },

  onSelectStyle(e) {
    if (this.data.isPrinting || this.data.isRendering) return
    const nextStyle = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.style
    if (!nextStyle || nextStyle === this.data.activeStyle) return
    this._scrollResetTick = !this._scrollResetTick
    this.setData({
      activeStyle: nextStyle,
      hasCustomText: this.computeHasCustomText(nextStyle),
      previewScrollTop: this._scrollResetTick ? 0 : 0.01
    }, () => {
      this.rerenderPreview()
    })
  },

  rerenderPreview() {
    if (!this._canvas) return
    try {
      const rendered = renderReceiptToCanvas(this._canvas, this._photoImg, {
        style: this.data.activeStyle,
        qrImage: this._qrImg,
        customFields: this.getActiveCustomFields()
      })
      if (this._photoImg) {
        this._preparedPngBytes = rendered.pngBytes
        this._lastBarcodeText = rendered.barcodeText
        this._lastMetaHeight = rendered.metaHeight || 136
      }
      const size = this.calcPreviewSize(rendered.width || RECEIPT_WIDTH, rendered.height || RECEIPT_HEIGHT)
      this.updatePreviewImage(rendered.pngBytes)
      this.setData({
        canvasCssWidth: size.cssW,
        canvasCssHeight: size.cssH
      })
    } catch (err) {
      console.error('[receipt-print] rerender failed:', err)
      wx.showToast({ title: '切换风格失败，请重试', icon: 'none' })
    }
  },

  renderSelectedPhoto(tempFilePath) {
    if (!this._canvas) {
      wx.showToast({ title: '画布初始化中，请稍候', icon: 'none' })
      return
    }

    this.setData({
      isRendering: true,
      lastResultMsg: '',
      lastResultType: ''
    })

    const img = this._canvas.createImage()
    img.onload = () => {
      try {
        this._photoImg = img
        const rendered = renderReceiptToCanvas(this._canvas, img, {
          style: this.data.activeStyle,
          qrImage: this._qrImg,
          customFields: this.getActiveCustomFields()
        })
        this._preparedPngBytes = rendered.pngBytes
        this._lastBarcodeText = rendered.barcodeText
        this._lastMetaHeight = rendered.metaHeight || 136
        const size = this.calcPreviewSize(rendered.width || RECEIPT_WIDTH, rendered.height || RECEIPT_HEIGHT)
        this.updatePreviewImage(rendered.pngBytes)
        this._scrollResetTick = !this._scrollResetTick
        this.setData({
          canvasCssWidth: size.cssW,
          canvasCssHeight: size.cssH,
          previewScrollTop: this._scrollResetTick ? 0 : 0.01,
          hasPhoto: true,
          isRendering: false
        })
      } catch (err) {
        console.error('[receipt-print] render failed:', err)
        this.setData({ isRendering: false })
        wx.showToast({ title: '图片处理失败，请换一张', icon: 'none' })
      }
    }
    img.onerror = () => {
      this.setData({ isRendering: false })
      wx.showToast({ title: '图片加载失败，请重试', icon: 'none' })
    }
    img.src = tempFilePath
  },

  writePngToTempFile(uint8Array) {
    return new Promise((resolve, reject) => {
      const fs = wx.getFileSystemManager()
      const filePath = `${wx.env.USER_DATA_PATH}/receipt_${Date.now()}.png`
      const buffer = uint8Array.buffer.slice(
        uint8Array.byteOffset,
        uint8Array.byteOffset + uint8Array.byteLength
      )
      fs.writeFile({
        filePath,
        data: buffer,
        success: () => resolve(filePath),
        fail: reject
      })
    })
  },

  cleanupTempFile(filePath) {
    if (!filePath) return
    try {
      wx.getFileSystemManager().unlink({ filePath, fail: () => {} })
    } catch (e) {}
  },

  async onSubmitPrint() {
    if (this.data.isPrinting || this.data.isRendering) return

    if (!this.data.hasPhoto || !this._preparedPngBytes) {
      wx.showToast({ title: '请先自拍或选择一张照片', icon: 'none' })
      return
    }

    // 线上直接进入模式：不调用真机打印，仅播模拟出纸动画并生成电子小票
    if (!this.data.isOnsite) {
      this.setData({
        isPrinting: true,
        printStageText: '正在生成电子小票...',
        lastResultMsg: '',
        lastResultType: ''
      })
      setTimeout(() => {
        this.setData({
          isPrinting: false,
          lastResultMsg: '电子小票已生成！30号开幕可到现场扫码打印实体版',
          lastResultType: 'success'
        })
        wx.showModal({
          title: '电子小票已生成',
          content: '可先保存到相册分享，30号开幕到现场扫码即可免费自助打印实体小票！',
          cancelText: '留在当前',
          confirmText: '保存逛逛',
          success: (modalRes) => {
            if (modalRes && modalRes.confirm) {
              setTimeout(() => {
                this.onShareToCommunity()
              }, 120)
            }
          }
        })
      }, 900)
      return
    }

    if (this._preparedPngBytes.byteLength > MAX_PNG_BYTES) {
      wx.showToast({ title: '图片体积偏大，请换一张简洁照片', icon: 'none' })
      return
    }

    this.setData({
      isPrinting: true,
      printStageText: '正在上传小票...',
      lastResultMsg: '',
      lastResultType: ''
    })

    let tempPngPath = ''
    try {
      // 1. 写入本地临时 PNG 文件并极速上传云存储（约 10~25 KB）
      tempPngPath = await this.writePngToTempFile(this._preparedPngBytes)
      const cloudPath = `receipt-prints/${Date.now()}_${Math.floor(Math.random() * 10000)}.png`
      const uploadRes = await wx.cloud.uploadFile({
        cloudPath,
        filePath: tempPngPath
      })
      this.cleanupTempFile(tempPngPath)
      tempPngPath = ''

      const fileID = uploadRes && uploadRes.fileID
      if (!fileID) throw new Error('图片上传失败')

      // 2. 调用云函数校验额度并推送到 EMQX 打印机
      this.setData({ printStageText: '正在发送给打印机...' })
      const callRes = await wx.cloud.callFunction({
        name: 'receiptPrint',
        data: {
          action: 'print',
          printerId: this.data.printerId,
          fileID,
          barcodeText: this._lastBarcodeText || '',
          metaHeight: this._lastMetaHeight || 136,
          byteLength: this._preparedPngBytes.byteLength
        }
      })

      const result = callRes && callRes.result
      if (!result || !result.success) {
        const code = result && result.code
        const msg = (result && result.message) || '发送失败，请稍后重试'
        if (code === 'QUOTA_EXCEEDED') {
          wx.showModal({
            title: '今日额度已用完',
            content: msg,
            showCancel: false,
            confirmText: '知道了'
          })
        } else {
          wx.showToast({ title: msg, icon: 'none', duration: 2500 })
        }
        this.setData({
          isPrinting: false,
          lastResultMsg: msg,
          lastResultType: 'error'
        })
        return
      }

      this.setData({
        isPrinting: false,
        lastResultMsg: '已开始出纸，请在打印机下方取票！',
        lastResultType: 'success'
      })
      wx.showModal({
        title: '正在出纸中...',
        content: '把小票存进相册，顺便去Hi市首页逛逛大家的小票吧！',
        cancelText: '暂不',
        confirmText: '保存逛逛',
        success: (modalRes) => {
          if (modalRes && modalRes.confirm) {
            setTimeout(() => {
              this.onShareToCommunity()
            }, 120)
          }
        }
      })
    } catch (err) {
      this.cleanupTempFile(tempPngPath)
      console.error('[receipt-print] submit failed:', err)
      this.setData({
        isPrinting: false,
        lastResultMsg: '网络波动，发送失败，请重试',
        lastResultType: 'error'
      })
      wx.showToast({ title: '发送失败，请重试', icon: 'none' })
    }
  },

  onShareAppMessage() {
    // 分享出去的链接始终不携带现场扫码参数，防止远程误触发真机出纸
    return {
      title: '快来生成你的逐鹭青年艺术展专属小票',
      path: '/package-print/pages/receipt-print/receipt-print'
    }
  }
})
