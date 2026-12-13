function checkTipModal(deps, topic) {
  if (!topic || !topic.name) return

    let themeService = deps && deps.themeService
    if (!themeService) {
      try {
        themeService = require('../../../utils/theme')
      } catch (_) {}
    }
    const currentTheme = themeService && typeof themeService.getCurrentTheme === 'function' ? themeService.getCurrentTheme() : null
    const sysColor = (currentTheme && currentTheme.primary) ? currentTheme.primary : '#384f8f'

    const storageKey = 'hasReadTopicReleaseInfo'
    let hasRead = {}
    try {
      hasRead = wx.getStorageSync(storageKey) || {}
      if (typeof hasRead !== 'object' || Array.isArray(hasRead)) {
        hasRead = {}
      }
    } catch (e) {
      hasRead = {}
    }

    const topicKey = String(topic.id || topic.name)
    const isFreeGift = topic.name === '免费赠送' || topic.id === 'xz_mfzs' || topic.id === 24
    const isIdleGroup = topic.groupId === 4 || topic.groupId === 'xianzhi' || (topic.groupName && topic.groupName.includes('闲置'))
    const isAppealGroup = topic.groupId === 2 || topic.groupId === 'qiuzhu' || (topic.groupName && topic.groupName.includes('求助'))

    // 1. 若此前已读过该板块的介绍
    if (hasRead[topicKey]) {
      // 闲置讨论求购大组自查要求 (朵朵同款：4 === a.belong_group && 24 !== a.id，排除免费赠送)
      if (isIdleGroup && !isFreeGift) {
        const saleTips = [
          '如实描述物品成色与瑕疵，不玩文字游戏',
          '请务必主动标明真实价格，拒绝“私聊询价”',
          '禁止标价高于商品原购入价以牟利（黄牛勿扰）',
          '转让价格不得高于你在其他二手平台的挂牌价',
          '同一件闲置请勿短期内重复发帖刷屏',
          '虚假交易或欺诈行为一经核实直接封号'
        ]

        if (this && typeof this.setData === 'function') {
          if (this._topicIntroTimer) {
            clearInterval(this._topicIntroTimer)
            this._topicIntroTimer = null
          }
          this.setData({
            showTopicIntroModal: true,
            topicIntroCountdown: 0,
            topicIntroTimingText: '',
            topicIntroModalData: {
              title: '闲置类发帖的自查要求',
              subTitle: '为了维护良好的市场秩序,请在发帖前知悉:',
              listItems: saleTips,
              content: saleTips.join('\n\n'),
              color: sysColor,
              showCancel: true,
              cancelText: '放弃发帖',
              confirmText: '我同意并继续',
              cancelAction: 'back'
            }
          })
        } else {
          wx.showModal({
            title: '闲置类发帖的自查要求',
            content: '为了维护良好的市场秩序,请在发帖前知悉:\n' + saleTips.join('\n'),
            confirmText: '我同意并继续',
            cancelText: '放弃发帖',
            confirmColor: sysColor,
            success: (res) => {
              if (res.cancel) wx.navigateBack({ delta: 1 })
            }
          })
        }
      } else if (isAppealGroup) {
        // 求助大组自查要求 (朵朵同款 appealTips 原文)
        const appealTips = [
          '是否在公开网络上自行搜索过基础信息',
          '是否在社区内搜索过往期类似历史贴文',
          '是否尝试过换个关键词组合搜搜看'
        ]

        if (this && typeof this.setData === 'function') {
          if (this._topicIntroTimer) {
            clearInterval(this._topicIntroTimer)
            this._topicIntroTimer = null
          }
          this.setData({
            showTopicIntroModal: true,
            topicIntroCountdown: 0,
            topicIntroTimingText: '',
            topicIntroModalData: {
              title: '求助类发帖的自查要求',
              subTitle: '为了维护良好的社区氛围,请在发帖前确认:',
              listItems: appealTips,
              content: appealTips.join('\n\n'),
              color: sysColor,
              showCancel: true,
              cancelText: '前往搜索',
              confirmText: '都做了,继续发帖',
              cancelAction: 'search'
            }
          })
        } else {
          wx.showModal({
            title: '求助类发帖的自查要求',
            content: '为了维护良好的社区氛围,请在发帖前确认:\n' + appealTips.join('\n'),
            confirmText: '都做了,继续发帖',
            cancelText: '前往搜索',
            confirmColor: sysColor,
            success: (res) => {
              if (res.cancel) wx.navigateTo({ url: '/pages/plate4/plate4' })
            }
          })
        }
      }
    } else {
      // 2. 首次选择该板块：弹出板块介绍与规则卡片弹窗
      hasRead[topicKey] = 1
      try {
        wx.setStorageSync(storageKey, hasRead)
      } catch (e) {}

      let subTitle = topic.subTitle || ''
      let content = topic.introduction || topic.desc || '遵守校园社区规范，友善交流，禁止发布违规有害与虚假信息。'
      
      // 若 introduction 首段为概括小标题，将其独立展示在浅灰框顶部
      if (topic.introduction && topic.introduction.includes('\n')) {
        const parts = topic.introduction.split('\n')
        const firstLine = (parts[0] || '').trim()
        if (firstLine && parts.length > 1) {
          subTitle = firstLine
          content = parts.slice(1).join('\n').trim()
        }
      } else if (!subTitle && topic.desc) {
        subTitle = topic.desc
      }

      // 弹窗确定按钮统一跟随系统品牌主色 (根据 themeService 动态获取)
      const color = sysColor

      if (this && typeof this.setData === 'function') {
        if (this._topicIntroTimer) {
          clearInterval(this._topicIntroTimer)
          this._topicIntroTimer = null
        }
        // 板块介绍 3s 倒计时完读保护
        let remain = 3
        this.setData({
          showTopicIntroModal: true,
          topicIntroCountdown: remain,
          topicIntroTimingText: `请确保完整阅读上述内容 (${remain}s)`,
          topicIntroModalData: {
            title: `${topic.name} · 版块介绍`,
            name: topic.name,
            subTitle: subTitle,
            content: content,
            color: color,
            showCancel: false,
            confirmText: '确定'
          }
        })
        this._topicIntroTimer = setInterval(() => {
          if (remain > 1) {
            remain -= 1
            this.setData({
              topicIntroCountdown: remain,
              topicIntroTimingText: `请确保完整阅读上述内容 (${remain}s)`
            })
          } else {
            clearInterval(this._topicIntroTimer)
            this._topicIntroTimer = null
            this.setData({
              topicIntroCountdown: 0,
              topicIntroTimingText: ''
            })
          }
        }, 1000)
        if (this._topicIntroTimer && typeof this._topicIntroTimer.unref === 'function') {
          this._topicIntroTimer.unref()
        }
      } else {
        wx.showModal({
          title: `${topic.name} · 版块介绍`,
          content: content,
          confirmText: '确定',
          showCancel: false,
          confirmColor: sysColor
        })
      }
    }
}

function addOptionImage(deps, e) {
  const app = getApp()
  const {  } = deps || {}
    if (!this.data.votebutton) return
    const that = this
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {}
    const rawIdx = ds.optionIndex !== undefined ? ds.optionIndex : (ds.optionindex !== undefined ? ds.optionindex : ds.index)
    const optionIndex = Number(rawIdx)
    if (!Number.isInteger(optionIndex) || optionIndex < 0) return

    const handleAuthFail = (err) => {
      wx.hideLoading()
      if (err && err.errMsg && (err.errMsg.includes('cancel') || err.errMsg.includes('fail cancel'))) {
        return
      }
      const msg = (err && err.errMsg) || ''
      if (msg.includes('auth deny') || msg.includes('authorize:fail') || msg.includes('deny') || msg.includes('privacy')) {
        wx.showModal({
          title: '相册/相机权限提示',
          content: '需要您的相册或相机权限才能上传选项图片，请在设置中开启',
          confirmText: '去设置',
          success: (mRes) => {
            if (mRes.confirm) wx.openSetting()
          }
        })
      } else {
        wx.showToast({
          title: '无法打开相册或相机，请重试',
          icon: 'none'
        })
      }
    }

    const setOptionFilePath = async (filePath) => {
      if (!filePath) return
      wx.showLoading({ title: '处理图片中...', mask: true })
      try {
        const imageInfo = await new Promise((resolve, reject) => {
          wx.getImageInfo({ src: filePath, success: resolve, fail: reject })
        })
        if (imageInfo.type !== 'gif') {
          const compressed = await that.yasuo(filePath, 0.6, 800)
          if (compressed != -1) filePath = compressed
        }
      } catch (_) {}
      wx.hideLoading()
      const key = `vote.options[${optionIndex}].image`
      that.setData({
        [key]: { path: filePath, url: '' }
      })
    }

    if (wx.chooseMedia) {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        sizeType: ['original'],
        success: (res) => {
          const tempFiles = (res && res.tempFiles) || []
          if (!tempFiles.length) return
          setOptionFilePath(tempFiles[0].tempFilePath)
        },
        fail: (err) => {
          if (err && err.errMsg && (err.errMsg.includes('cancel') || err.errMsg.includes('fail cancel'))) {
            return
          }
          if (wx.chooseImage) {
            wx.chooseImage({
              count: 1,
              sizeType: ['original'],
              sourceType: ['album', 'camera'],
              success: (res2) => {
                if (res2.tempFilePaths && res2.tempFilePaths.length) {
                  setOptionFilePath(res2.tempFilePaths[0])
                }
              },
              fail: handleAuthFail
            })
          } else {
            handleAuthFail(err)
          }
        }
      })
    } else if (wx.chooseImage) {
      wx.chooseImage({
        count: 1,
        sizeType: ['original'],
        sourceType: ['album', 'camera'],
        success: (res) => {
          if (res.tempFilePaths && res.tempFilePaths.length) {
            setOptionFilePath(res.tempFilePaths[0])
          }
        },
        fail: handleAuthFail
      })
    }
}

function chooseImg(deps, e) {
  const app = getApp()
  const {  } = deps || {}
    var that = this;
    var imgs = this.data.imgs || [];
    var ktj = 9 - imgs.length;
    if (ktj <= 0) {
      wx.showToast({
        title: '最多添加九张',
        icon: 'none',
        duration: 2000,
      });
      return;
    }

    const processFiles = async (tempFiles) => {
      if (!tempFiles || !tempFiles.length) return;
      var curImgs = (that.data.imgs || []).slice();

      wx.showLoading({
        title: '处理图片中...',
        mask: true
      });

      const MAX_GIF_SIZE = 2 * 1024 * 1024;
      let gifTooLargeSkipped = false;

      for (var i = 0; i < tempFiles.length; i++) {
        if (curImgs.length >= 9) break;

        let filePath = tempFiles[i].tempFilePath || tempFiles[i].path || tempFiles[i];
        let fileSize = Number(tempFiles[i] && tempFiles[i].size) || 0;
        let isGif = false;

        try {
          const imageInfo = await new Promise((resolve, reject) => {
            wx.getImageInfo({
              src: filePath,
              success: resolve,
              fail: reject
            });
          });

          isGif = imageInfo.type === 'gif';
        } catch (err) {
          let ext = String(filePath).substring(String(filePath).lastIndexOf(".") + 1).toLowerCase();
          isGif = ext === 'gif';
        }

        if (isGif) {
          if (fileSize > MAX_GIF_SIZE) {
            gifTooLargeSkipped = true;
            continue;
          }
        } else {
          let compressedPath = await that.yasuo(filePath, 0.6, 800);
          if (compressedPath != -1) {
            filePath = compressedPath;
          }
        }

        curImgs.push(filePath);
      }

      that.setData({
        imgs: curImgs
      });
      wx.hideLoading();
      if (gifTooLargeSkipped) {
        wx.showToast({ title: '单张动图不能超过2MB，已自动跳过', icon: 'none' });
      }
    };

    const handleAuthFail = (err) => {
      wx.hideLoading();
      if (err && err.errMsg && (err.errMsg.includes('cancel') || err.errMsg.includes('fail cancel'))) {
        return;
      }
      const msg = (err && err.errMsg) || '';
      if (msg.includes('auth deny') || msg.includes('authorize:fail') || msg.includes('deny') || msg.includes('privacy')) {
        wx.showModal({
          title: '相册/相机权限提示',
          content: '需要您的相册或相机权限才能上传图片，请在设置中开启',
          confirmText: '去设置',
          success: (mRes) => {
            if (mRes.confirm) wx.openSetting();
          }
        });
      } else {
        wx.showToast({
          title: '无法打开相册或相机，请重试',
          icon: 'none'
        });
      }
    };

    if (wx.chooseMedia) {
      wx.chooseMedia({
        count: ktj,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        sizeType: ['original'],
        success: (res) => {
          processFiles(res.tempFiles || []);
        },
        fail: (err) => {
          if (err && err.errMsg && (err.errMsg.includes('cancel') || err.errMsg.includes('fail cancel'))) {
            return;
          }
          if (wx.chooseImage) {
            wx.chooseImage({
              count: ktj,
              sizeType: ['original'],
              sourceType: ['album', 'camera'],
              success: (res2) => {
                const files = (res2.tempFilePaths || []).map(p => ({ tempFilePath: p }));
                processFiles(files);
              },
              fail: handleAuthFail
            });
          } else {
            handleAuthFail(err);
          }
        }
      });
    } else if (wx.chooseImage) {
      wx.chooseImage({
        count: ktj,
        sizeType: ['original'],
        sourceType: ['album', 'camera'],
        success: (res) => {
          const files = (res.tempFilePaths || []).map(p => ({ tempFilePath: p }));
          processFiles(files);
        },
        fail: handleAuthFail
      });
    }
}

async function yasuo(deps, media, number, max) {
  const app = getApp()
  const {  } = deps || {}
    var that = this
    // GIF 动图免压缩保护：严禁将动图压成静态第一帧
    if (typeof media === 'string' && /\.gif(\?.*)?$/i.test(media)) {
      return media
    }
    if (typeof wx !== 'undefined' && typeof wx.getImageInfo === 'function') {
      const imgType = await new Promise((resolve) => {
        try {
          wx.getImageInfo({
            src: media,
            success: (info) => resolve(String((info && info.type) || '').toLowerCase()),
            fail: () => resolve('')
          })
        } catch (_) {
          resolve('')
        }
      })
      if (imgType === 'gif') return media
    }
    // 优先使用微信原生 wx.compressImage（C++ 层压缩，比 Canvas 2D 快 5~10 倍且更省内存）
    if (typeof wx !== 'undefined' && typeof wx.compressImage === 'function') {
      const nativeResult = await new Promise((resolve) => {
        try {
          wx.compressImage({
            src: media,
            quality: Math.max(30, Math.min(90, Math.round((Number(number) || 0.6) * 100))),
            compressedWidth: Number(max) || 800,
            success: (res) => resolve((res && res.tempFilePath) || ''),
            fail: () => resolve('')
          })
        } catch (_) {
          resolve('')
        }
      })
      if (nativeResult) return nativeResult
    }
    return new Promise((resolve) => {
      wx.getImageInfo({
        src: media,
        success(res) {
          var canvasWidth = res.width //图片原始长宽
          var canvasHeight = res.height
          //不管长或者宽，限制最长的边等于max
          if (canvasWidth > canvasHeight) {
            canvasHeight = Math.trunc(max * canvasHeight / canvasWidth)
            canvasWidth = max
          } else {
            canvasWidth = Math.trunc(max * canvasWidth / canvasHeight)
            canvasHeight = max
          }
          that.setData({
            Cwidth: canvasWidth,
            Cheight: canvasHeight
          })

          // 使用 Canvas 2D API
          const query = wx.createSelectorQuery()
          query.select('#huabu')
            .fields({ node: true, size: true })
            .exec((res) => {
              const canvas = res[0].node
              const ctx = canvas.getContext('2d')

              // 设置 canvas 宽高
              canvas.width = canvasWidth
              canvas.height = canvasHeight

              // 创建图片对象
              const img = canvas.createImage()
              img.src = media
              img.onload = () => {
                // 清除画布并绘制图片
                ctx.clearRect(0, 0, canvasWidth, canvasHeight)
                ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight)

                // 导出图片
                setTimeout(() => {
                  wx.canvasToTempFilePath({
                    canvas: canvas, // 传入 canvas 实例
                    fileType: 'jpg',
                    quality: number,
                    destWidth: canvasWidth,
                    destHeight: canvasHeight,
                    success: function (res) {
                      console.log("压缩成功", res.tempFilePath)
                      resolve(res.tempFilePath)
                    },
                    fail: function (res) {
                      console.log("压缩失败：", res.errMsg)
                      resolve(-1)
                    }
                  })
                }, 300)
              }
              img.onerror = (err) => {
                console.log("图片加载失败", err)
                resolve(-1)
              }
            })
        },
        fail(err) {
          console.log("获取图片信息失败", err)
          resolve(-1)
        }
      })
    })
}

module.exports = { checkTipModal, addOptionImage, chooseImg, yasuo }
