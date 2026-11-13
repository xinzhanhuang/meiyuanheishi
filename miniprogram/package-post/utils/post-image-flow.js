function checkTipModal(deps, topic) {
  const app = getApp()
  const {  } = deps || {}
    if (!topic || !topic.name) return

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

    // 1. 若此前已读过该板块的介绍
    if (hasRead[topicKey]) {
      // 闲置讨论求购大组自查要求 (朵朵同款 saleTips 原文)
      if (topic.groupId === 4 || (topic.groupName && topic.groupName.includes('闲置'))) {
        const saleContent = [
          '为了维护良好的市场秩序,请在发帖前知悉:',
          '1. 请务必填写真实完整商品信息',
          '2. 请务必主动填写价格',
          '3. 禁止标价高于商品原购入价以牟利',
          '4. 禁止标价高于你在其他平台的标价',
          '5. 禁止重复以及变相重复发闲置',
          '6. 违反规则将受到不同程度的封禁'
        ].join('\n')

        wx.showModal({
          title: '闲置类发帖的自查要求',
          content: saleContent,
          confirmText: '我同意并继续',
          cancelText: '放弃发帖',
          confirmColor: '#384F8F',
          success: (res) => {
            if (res.cancel) {
              wx.navigateBack({ delta: 1 })
            }
          }
        })
      } else if (topic.groupId === 2 || (topic.groupName && topic.groupName.includes('求助'))) {
        // 求助大组自查要求 (朵朵同款 appealTips 原文)
        const appealContent = [
          '为了维护良好的社区氛围,请在发帖前确认:',
          '1. 是否在公开网络上自行搜索过',
          '2. 是否搜索过历史贴文',
          '3. 是否尝试过不同的关键词组合'
        ].join('\n')

        wx.showModal({
          title: '求助类发帖的自查要求',
          content: appealContent,
          confirmText: '都做了,继续发帖',
          cancelText: '前往搜索',
          confirmColor: '#384F8F',
          success: (res) => {
            if (res.cancel) {
              wx.navigateTo({
                url: '/pages/plate4/plate4'
              })
            }
          }
        })
      }
    } else {
      // 2. 首次选择该板块：弹出板块介绍与规则弹窗
      hasRead[topicKey] = 1
      try {
        wx.setStorageSync(storageKey, hasRead)
      } catch (e) {}

      const desc = topic.desc || '遵守校园社区规范，友善交流，禁止发布违规有害与虚假信息。'
      wx.showModal({
        title: `${topic.name} · 版块介绍`,
        content: desc,
        confirmText: '确定',
        showCancel: false,
        confirmColor: '#384F8F'
      })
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
        sizeType: ['compressed'],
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
              sizeType: ['compressed'],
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
        sizeType: ['compressed'],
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

      for (var i = 0; i < tempFiles.length; i++) {
        if (curImgs.length >= 9) break;

        let filePath = tempFiles[i].tempFilePath || tempFiles[i].path || tempFiles[i];

        try {
          const imageInfo = await new Promise((resolve, reject) => {
            wx.getImageInfo({
              src: filePath,
              success: resolve,
              fail: reject
            });
          });

          if (imageInfo.type !== 'gif') {
            let compressedPath = await that.yasuo(filePath, 0.6, 800);
            if (compressedPath != -1) {
              filePath = compressedPath;
            }
          }
        } catch (err) {
          let ext = filePath.substring(filePath.lastIndexOf(".") + 1).toLowerCase();
          if (ext !== 'gif') {
            let compressedPath = await that.yasuo(filePath, 0.6, 800);
            if (compressedPath != -1) {
              filePath = compressedPath;
            }
          }
        }

        curImgs.push(filePath);
      }

      that.setData({
        imgs: curImgs
      });
      wx.hideLoading();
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
        sizeType: ['compressed'],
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
              sizeType: ['compressed'],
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
        sizeType: ['compressed'],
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
