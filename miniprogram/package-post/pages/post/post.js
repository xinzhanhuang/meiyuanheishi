const postService = require('../../../services/post-service')
const userService = require('../../../services/user-service')
const identityService = require('../../../services/identity-service')
const identityMaskSheet = require('../../../utils/identity-mask-sheet')
const createIdentityMaskMethods = (identityMaskSheet && typeof identityMaskSheet.createIdentityMaskMethods === 'function')
  ? identityMaskSheet.createIdentityMaskMethods
  : () => ({})
const sectionService = require('../../../services/section-service')
const themeService = require('../../../utils/theme')

const app = getApp()

function safeDecodeParam(val) {
  if (typeof val !== 'string' || !val) return ''
  let res = val
  try {
    for (let i = 0; i < 2; i++) {
      if (typeof res === 'string' && res.includes('%')) {
        const decoded = decodeURIComponent(res)
        if (decoded === res) break
        res = decoded
      } else {
        break
      }
    }
    return res
  } catch (_) {
    return res
  }
}

Page({
  data: {
    activeIdentity: null,
    primaryIdentity: null,
    maskList: [],
    isOrderMode: false,
    showIdentitySheet: false,
    showCreateMaskModal: false,
    newMaskNickname: '',
    newMaskAvatar: '',
    selectedEmoji: '😄',
    emojiPickerList: identityService.EMOJI_LIST || [],
    createMaskLoading: false,
    topicGroupList: [],
    selectedSection: null,
    selectedTags: [],
    availableTags: [],
    imgs: [], // 图片路径数组
    wbnr: "", // 文本内容
    index: [0, 0], // 索引
    openlocation: false, // 是否开启位置选择
    posttitle: "", // 帖子标题
    sy: "0/599", // 剩余字数
    Cheight: 800, // 画布高度
    Cwidth: 800, // 画布宽度
    pixe: 0, // 像素比
    imginfo: {}, // 图片信息
    openlocationtitle: "", // 位置标题
    locationName: "", // 发帖选中的位置名称
    receiver_address: "", // 地址

    // 投票相关配置
    publish: {
      voteNumberPerPerson: 1, // 每人投票数
      voteOption: [] // 投票选项
    },
    vote: {
      options: [
        { image: { path: '', url: '' }, text: '' },
        { image: { path: '', url: '' }, text: '' }
      ],
      duration: 0,
      type: 1
    },
    voteDuration: '',
    maxVoteLength: 10,
    publishState: 'idle',
    votebutton: false, // 投票按钮状态

    // gao:750,
  },









  /**
   * 图片压缩
   * @param {String} media - 图片路径
   * @param {Number} number - 压缩质量
   * @param {Number} max - 最大尺寸
   */
  /**
   * 图片压缩
   * @param {String} media - 图片路径
   * @param {Number} number - 压缩质量
   * @param {Number} max - 最大尺寸
   */
  async yasuo(media, number, max) {
    var that = this
    return new Promise((resolve) => {
      wx.getImageInfo({
        src: media,
        success(res) {
          that.setData({
            imginfo: {
              width: res.width,
              height: res.height
            }
          })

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
  },


  // 获取课程信息


  /**
   * 提交表单
   */
  async tijiao(e) {

    wx.getSystemInfo({
      success: (result) => {
        this.setData({
          pixe: result.pixelRatio
        })
      },
    })
    // 检查登录及发帖必填资料（头像、昵称、电话、学校）
    if (!await this.checkPostProfileRequirements()) {
      return
    }
    //检测账号是否被封
    var ban = app.userInfo.ban
    if (ban == true) {
      wx.showToast({
        title: '账号被封！',
        icon: 'none',
        duration: 7000
      })
      return
    } else {
      var biaodan = e.detail.value //整个表单数据
      var text = biaodan.wbnr //临时text。文本内容
      var publish = this.data.publish
      var choosetitle = this.data.choosetitle111
      var ordertitle = biaodan.ordertitle
      var phone = biaodan.lianxi
      var jg = biaodan.jg
      var openlocationtitle = this.data.openlocationtitle
      var weixin = biaodan.weixin


      if (this.data.choosetitle) {

        if (this.data.votebutton) {
          if (!text || text.trim().length === 0) {
            wx.showToast({
              title: '请填写投票主题内容',
              icon: 'none',
              duration: 1500
            })
            return
          }
          const options = (this.data.vote && this.data.vote.options) || []
          if (options.length < 2) {
            wx.showToast({
              title: '投票选项不能少于2个',
              icon: 'none',
              duration: 1500
            })
            return
          }
          const hasEmpty = options.some(opt => {
            const val = String((opt && (opt.text || opt.title)) || '').trim()
            return !val
          })
          if (hasEmpty) {
            wx.showToast({
              title: '请完整填写投票选项',
              icon: 'none',
              duration: 1500
            })
            return
          }
          let duration = parseInt(this.data.voteDuration, 10)
          if (isNaN(duration)) {
            duration = 7
          } else if (duration < 1 || duration > 30) {
            wx.showToast({
              title: '投票有效期为1-30天',
              icon: 'none',
              duration: 1500
            })
            return
          }
        } else if (text.length == 0 && this.data.imgs.length == 0) {
          wx.showToast({
            title: '再多说点吧！',
            icon: 'none',
            duration: 800,
          })
          return //这个return返回，停止继续执行
        } else if (publish.voteOption && publish.voteOption.length == 1) {
          wx.showToast({
            title: '选项至少2个',
            icon: 'none',
            duration: 800,
          })
          return //这个return返回，停止继续执行
        } else if (!choosetitle || choosetitle == "请选择话题") {
          wx.showToast({
            title: '请选择发布版块',
            icon: 'none',
            duration: 800,
          })
          return //这个return返回，停止继续执行
        }

        var _this = this
        var schoolName = this.data.publishSchoolName || ''
        var schoolTip = schoolName ? ('发布到：' + schoolName + '\n') : ''
        var tagTip = (this.data.selectedTags && this.data.selectedTags.length > 0)
          ? ('\n关联标签：' + this.data.selectedTags.map(t => '#' + t).join(' '))
          : ''
        wx.showModal({
          title: '发布确认💡',
          content: schoolTip + '版块：“' + choosetitle + '”' + tagTip,
          showCancel: true,
          confirmText: '是滴',
          confirmColor: '#FF4D49',
          cancelText: '考虑一下',
          cancelColor: '#8b8b8b',
          success(res) {
            if (res.confirm) {
              //console.log('用户点击确定')
              _this.tijiao2(biaodan)
              return true
            } else if (res.cancel) {
              //console.log('用户点击取消')
              return false
            }
          }
        })

      }


      if (this.data.neworder) {

        if (!phone && !weixin) {
          wx.showToast({
            title: '至少一个联系方式',
            icon: 'none',
            duration: 800,
          })
          return //这个return返回，停止继续执行
        } else if (openlocationtitle == "请选择派单类型") {
          wx.showToast({
            title: '请选择类型',
            icon: 'none',
            duration: 800,
          })
          return //这个return返回，停止继续执行
        } else if (ordertitle.length < 1) {
          wx.showToast({
            title: '标题',
            icon: 'none',
            duration: 800,
          })
          return //这个return返回，停止继续执行
        } else if (jg <= 2 && jg == "") {
          wx.showToast({
            title: '赏金不小于2元',
            icon: 'none',
            duration: 800,
          })
          return //这个return返回，停止继续执行
        }

        var _this = this
        wx.showModal({
          title: '提示💡',
          content: '即将发送此帖到“' + openlocationtitle + '”',
          showCancel: true,
          confirmText: '是滴',
          confirmColor: '#FF4D49',
          cancelText: '考虑一下',
          cancelColor: '#8b8b8b',
          success(res) {
            if (res.confirm) {
              //console.log('用户点击确定')
              _this.tijiao2(biaodan)
              return true
            } else if (res.cancel) {
              //console.log('用户点击取消')
              return false
            }
          }
        })

      }
    }

  },



  /**
   * 提交处理逻辑
   */
  tijiao2(biaodan) {

    if (this._publishStarted) return
    this._publishStarted = true
    const form = Object.assign({}, biaodan)
    const imgs = Array.isArray(this.data.imgs) ? this.data.imgs.slice() : []
    let activeVote = null
    if (this.data.votebutton && this.data.vote) {
      let duration = parseInt(this.data.voteDuration, 10)
      if (isNaN(duration) || duration < 1 || duration > 30) {
        duration = 7
      }
      activeVote = {
        type: Number(this.data.vote.type) || 1,
        duration: duration,
        options: (this.data.vote.options || []).map((o, idx) => {
          const val = String((o && (o.text || o.title)) || '').trim()
          return {
            text: val,
            title: val,
            image: o.image || { path: '', url: '' }
          }
        })
      }
    }
    const pageData = {
      mode: this.data.neworder ? 'order' : 'post',
      imgs,
      wbnr: this.data.wbnr,
      index: form.fenlei || this.data.index,
      lianxi: form.lianxi || this.data.lianxi || '',
      weixin: form.weixin || this.data.weixin || '',
      starPOINT: form.starPOINT || this.data.starPOINT || '',
      endPOINT: form.endPOINT || this.data.endPOINT || '',
      ordertitle: form.ordertitle || this.data.ordertitle || '',
      jg: form.jg || this.data.jg || '',
      openlocation: this.data.openlocation,
      openlocationtitle: this.data.openlocationtitle,
      choosetitle111: this.data.choosetitle111,
      choosetitle: this.data.choosetitle,
      selectedTags: Array.isArray(this.data.selectedTags) ? this.data.selectedTags.slice() : [],
      tags: Array.isArray(this.data.selectedTags) ? this.data.selectedTags.slice() : [],
      selectedSection: this.data.selectedSection || null,
      neworder: this.data.neworder,
      vote: activeVote,
      publish: Object.assign({}, this.data.publish, {
        voteOption: Array.isArray(this.data.publish && this.data.publish.voteOption)
          ? this.data.publish.voteOption.slice()
          : []
      }),
      voteOption: this.data.voteOption
    }
    const requestId = this._publishRequestId || `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const userInfo = {
      _id: app.userInfo._id,
      userinfo: Object.assign({}, app.userInfo.userinfo)
    }
    const snapshot = {
      schoolId: this.publishSchoolId,
      schoolName: this.data.publishSchoolName || '',
      form,
      pageData,
      vote: activeVote,
      imgs,
      format: imgs[0] && imgs[0].toLowerCase().endsWith('.gif') ? 'GIF' : 'png',
      imageCheckEnabled: !!(app.system1 && app.system1.system && app.system1.system.tpcheck),
      userInfo,
      voteNumberPerPerson: pageData.publish.voteNumberPerPerson,
      voteOption: pageData.publish.voteOption.slice(),
      identityId: this.data.isOrderMode ? '' : (this.data.activeIdentity ? this.data.activeIdentity.identityId : ''),
      requestId
    }
    this._publishRequestId = requestId
    postService.saveDraft('post', { mode: pageData.mode, form, pageData, requestId })
    app.setPublishState({
      status: 'loading', phase: 'checking', progress: 25, message: '准备发送...',
      thumbnail: imgs[0] || '/images/postnr.png'
    })
    this.setData({ publishState: 'loading' })
    const task = postService.runPublishTask(snapshot, progress => {
      app.setPublishState({ status: 'loading', phase: progress.phase, progress: progress.progress, message: progress.message })
    })
    wx.switchTab({ url: '/pages/index/index' })
    return task.then(result => {
      app.shuaxin = true
      // 安全容错：即便 app.userInfo 尚未初始化就绪，也绝不抛错阻断发帖成功主流程
      try {
        if (result && result.record && app && app.userInfo) {
          if (!Array.isArray(app.userInfo.wenzhang)) app.userInfo.wenzhang = []
          app.userInfo.wenzhang = app.userInfo.wenzhang.concat([result.record]).slice(-50)
        }
      } catch (cacheErr) {
        console.warn('本地缓存已发布帖子记录异常（不影响云端成功）:', cacheErr)
      }
      postService.clearDraft('post')
      this._publishRequestId = null
      this._publishStarted = false
      app.setPublishState({ status: 'success', phase: 'done', progress: 100, message: '发送成功' })
    }).catch(err => {
      console.error('发布帖子失败', err)
      this._publishStarted = false
      const isReviewFailed = err && (err.code === 'TEXT_REVIEW_FAILED' || err.code === 'IMAGE_REVIEW_FAILED')
      const statusMessage = isReviewFailed ? '审核未通过，帖子已存草稿' : '发布未完成，帖子已存草稿'
      app.setPublishState({ status: 'failed', phase: 'failed', progress: 100, message: statusMessage, detail: err && err.message })

      try {
        const isOrder = Boolean(pageData.isOrderMode || pageData.mode === 'order' || (this.data && this.data.isOrderMode))
        let failReason = '发布未成功，草稿已妥善保存'
        let noticeType = isReviewFailed ? 'post_audit_fail' : 'post_network_retry'
        let noticeName = isOrder ? '派单发布未通过' : '发帖审核未通过'

        if (err && err.code === 'TEXT_REVIEW_FAILED') {
          failReason = '文字含有敏感或违规内容，未通过审核'
        } else if (err && err.code === 'IMAGE_REVIEW_FAILED') {
          failReason = '图片含有不符合社区规范的内容，未通过审核'
        } else {
          noticeName = isOrder ? '派单未完成提示' : '发帖未完成提示'
          failReason = (err && (err.message || err.errMsg)) || '网络异常或响应超时，帖子已存入草稿箱'
        }

        const draftText = (form && form.wbnr) || (this.data && this.data.wbnr) || ''
        const rawTitle = (form && form.posttitle) || (this.data && this.data.posttitle) || ''
        const isPlaceholder = ['说说今天的新鲜事', '说说今天新鲜事', '说说你需要什么帮助', '说说你需要什么帮助（好好选填）'].some(p => rawTitle.includes(p))
        const customTitle = isPlaceholder ? '' : rawTitle.trim()

        const failNotice = {
          id: 'post_fail_' + Date.now(),
          type: 'post_audit_fail',
          name: isOrder ? '派单发布未通过' : '发帖审核未通过',
          photo: '/images/menu/msg_system.png',
          time: Date.now(),
          read: false,
          isorder: isOrder,
          postType: isOrder ? 'order' : 'post',
          schoolId: snapshot.schoolId || (app && app.getCurrentSchoolId && app.getCurrentSchoolId()) || '',
          moderationReason: failReason,
          reason: failReason,
          isReviewFailed: Boolean(isReviewFailed),
          draftText: draftText.slice(0, 300),
          postTitle: customTitle,
          ywnr: customTitle || draftText.slice(0, 60),
          content: draftText.slice(0, 300),
          imgs: snapshot.imgs || []
        }
        if (app && typeof app.addAuditFailNotice === 'function') {
          app.addAuditFailNotice(failNotice)
        }
      } catch (noticeErr) {
        console.warn('记录发帖派单失败系统通知异常:', noticeErr)
      }
    })
  },

  /**
   * 实时获取文本输入
   */
  wbnr(e) {
    var s = e.detail.value.length
    var y = s + "/" + 599
    // console.log(y) 
    this.setData({
      wbnr: e.detail.value,
      sy: y
    })
  },
  /**
   * 选择图片
   */
  /**
    * 选择图片
   */
  chooseImg: function (e) {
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
  },


  /**
   * 删除图片
   */
  deleteImg: function (e) {
    var imgs = this.data.imgs;
    var index = e.currentTarget.dataset.index;
    imgs.splice(index, 1);
    this.setData({
      imgs: imgs
    });
  },




  /**
   * 预览图片
   */
  previewImg: function (e) {
    //获取当前图片的下标
    var index = e.currentTarget.dataset.index;
    //所有图片
    var imgs = this.data.imgs;
    wx.previewImage({
      //当前显示图片
      current: imgs[index],
      //所有图片
      urls: imgs
    })
  },
  onReady: function () {
  },
  /**
   * 生命周期函数--监听页面加载
   */
  onLoad: function (options) {
    const publishSchoolId = app.getCurrentSchoolId()
    if (!publishSchoolId) {
      wx.showToast({ title: '请先选择学校', icon: 'none' })
      wx.navigateTo({ url: '/pages/school-selector/school-selector' })
      return
    }
    this.publishSchoolId = publishSchoolId
    const school = app.getSchools()[publishSchoolId]
    this.setData({ publishSchoolName: school ? school.name : publishSchoolId })

    if (options.neworder) {
      wx.setNavigationBarTitle({ title: '发布派单' })
      var neworder = options.neworder
      var posttitle = safeDecodeParam(options.posttitle)
      var tctitle = safeDecodeParam(options.tctitle)
      var lianxi = ''
      var openlocationtitle = "请选择派单类型"
      // var dinyuetitle="接单提醒1次"// 订阅通知提示语
      var tmplIds = ['ZVDufG3eOY6D9c9JOJe_81ADKqBGf0-TVuALiqUTd58']
      this.setData({

        tmplIds,
        neworder,
        posttitle,
        tctitle,
        lianxi,
        openlocationtitle,
        isOrderMode: true
      })
      const { primary } = identityService.buildIdentities(app.userInfo)
      this.setData({ activeIdentity: primary, primaryIdentity: primary })
      userService.getSelfContact().then(phone => {
        if (!this.data.lianxi) this.setData({ lianxi: phone })
      }).catch(err => console.error('获取本人联系方式失败', err))

    } else {
      // 普通帖子模式：基于当前院校与 sectionService 初始化朵朵板块分组
      const schoolId = (app.currentSchool && (app.currentSchool.schoolId || app.currentSchool.name)) ||
        (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
      let rawChoosetitle = []
      if (options.choosetitle) {
        try {
          const decodedChoose = safeDecodeParam(options.choosetitle)
          rawChoosetitle = JSON.parse(decodedChoose)
        } catch (e) {
          rawChoosetitle = Array.isArray(app.choosetitle1) ? app.choosetitle1 : []
        }
      } else if (Array.isArray(app.choosetitle1)) {
        rawChoosetitle = app.choosetitle1
      }

      const topicGroupList = sectionService.getGroupedSections(schoolId, rawChoosetitle)
      const choosetitle = sectionService.getFlatSections(schoolId, rawChoosetitle)

      let choosetitle111 = safeDecodeParam(options.choosetitle111) || '请选择话题'
      const hasExplicitTopic = Boolean(choosetitle111 && choosetitle111 !== '请选择话题')
      let selectedSection = null
      let availableTags = []
      if (hasExplicitTopic) {
        selectedSection = sectionService.findSectionByName(choosetitle111, schoolId, rawChoosetitle)
        if (selectedSection) {
          choosetitle111 = selectedSection.name
          availableTags = Array.isArray(selectedSection.subList)
            ? selectedSection.subList.slice()
            : (Array.isArray(selectedSection.tags) ? selectedSection.tags.slice() : [])
        }
      }

      var posttitle = safeDecodeParam(options.posttitle) || '说说今天的新鲜事...'
      var tctitle = safeDecodeParam(options.tctitle) || '选择发布版块'
      let publish = this.data.publish
      var tmplIds = ['hs60e8rl8z2e_dMIRqBgT5izdt7qw_e9O3Y8xWFh9pY']

      this.setData({
        tmplIds,
        choosetitle111,
        publish,
        posttitle,
        tctitle,
        choosetitle,
        topicGroupList,
        selectedSection,
        availableTags,
        selectedTags: selectedSection ? [selectedSection.name] : [],
        isOrderMode: false
      })
      this.loadIdentityState()
    }

    if (!options.isEdit) {
      const draft = postService.getDraft('post')
      const draftModeMatches = !draft || !draft.mode || draft.mode === (options.neworder ? 'order' : 'post')
      if (draft && draft.pageData && draftModeMatches) {
        const restoredData = Object.assign({}, draft.pageData)
        if (typeof restoredData.choosetitle111 === 'string' && restoredData.choosetitle111.includes('%')) {
          restoredData.choosetitle111 = safeDecodeParam(restoredData.choosetitle111)
        }
        const explicitTopic = safeDecodeParam(options.choosetitle111)
        if (!options.neworder && explicitTopic && explicitTopic !== '请选择话题') {
          delete restoredData.choosetitle111
          delete restoredData.selectedSection
          delete restoredData.availableTags
          delete restoredData.selectedTags
          delete restoredData.posttitle
        }
        this.setData(restoredData)
        if (draft.requestId) {
          this._publishRequestId = draft.requestId
        }
      }
    }

    // 订阅通知
    var _this = this
    wx.showModal({
      title: '🤖️',
      content: '建立一个友善、信任的校内互助平台，共同遵守社区规范',

      confirmText: 'ok',
      confirmColor: '#FF4D49',
      showCancel: false,
      success(res) {
        if (res.confirm) {
          //console.log('用户点击确定')
          _this.allowup()
          return true
        } else if (res.cancel) {
          //console.log('用户点击取消')
          return false
        }
      }
    })

  },


  // 订阅通知
  /**
   * 订阅通知授权
   */
  allowup(e) {

    var diyi = 'ZVDufG3eOY6D9c9JOJe_81ADKqBGf0-TVuALiqUTd58'
    var dier = 'hs60e8rl8z2e_dMIRqBgT5izdt7qw_e9O3Y8xWFh9pY'
    var tmplIds = this.data.tmplIds
    var msgnb = [app.userInfo.msgnb[0], app.userInfo.msgnb[1]]



    var that = this
    wx.requestSubscribeMessage({
      tmplIds: tmplIds,
      success(res) {






        if (res[diyi] == 'accept') {
          //第一个接单模板,回复
          msgnb[0]++

        } else if (res[dier] == 'accept') {
          //第二个回复模板,
          msgnb[1]++

        } else if (res[diyi] == 'reject') {
          wx.showToast({
            title: '您拒绝派单通知',
            icon: 'none',
            duration: 1000
          })
        } else if (res[dier] == 'reject') {
          wx.showToast({
            title: '您拒绝评论通知',
            icon: 'none',
            duration: 1000
          })
        }



        that.setData({

          msgnb: msgnb
        })



        userService.runUserAction('setMessageBadge', { msgnb }).catch(err => {
          console.error('保存订阅消息状态失败', err)
        })
      },



      fail(res) {
        var errCode = res.errCode
        if (errCode == 20004) {
          wx.showToast({
            title: '您拒绝接收消息',
            icon: 'none'
          })
          this.turrenoff()
        }
      }
    })
  },





  //   投票//////////////////


  bindInput(e) {
    if (e && e.currentTarget && e.currentTarget.dataset && (e.currentTarget.dataset.optionIndex !== undefined || e.currentTarget.dataset.index !== undefined)) {
      return this.bindVoteInput(e)
    }
    var voteOption = e.detail && e.detail.value
    this.setData({
      voteOption
    })
  },

  bindVoteInput(e) {
    const rawIdx = e && e.currentTarget && e.currentTarget.dataset &&
      (e.currentTarget.dataset.optionIndex !== undefined ? e.currentTarget.dataset.optionIndex : e.currentTarget.dataset.index)
    const idx = Number(rawIdx)
    if (!Number.isInteger(idx) || idx < 0) return
    const val = (e.detail && e.detail.value) || ''
    this.setData({
      [`vote.options[${idx}].text`]: val,
      [`vote.options[${idx}].title`]: val
    })
  },

  addVoteOption() {
    if (this.data.vote && Array.isArray(this.data.vote.options)) {
      const maxLen = Number(this.data.maxVoteLength || 10)
      const options = this.data.vote.options.slice()
      if (options.length >= maxLen) {
        wx.showToast({
          title: `投票选项最多${maxLen}个`,
          icon: 'none'
        })
        return
      }
      options.push({ image: { path: '', url: '' }, text: '' })
      this.setData({ 'vote.options': options })
    }
  },

  deleteVoteOption(e) {
    const optionIndex = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.optionIndex
    if (optionIndex !== undefined && this.data.vote && Array.isArray(this.data.vote.options)) {
      const idx = Number(optionIndex)
      if (Number.isInteger(idx) && idx >= 2 && idx < this.data.vote.options.length) {
        const options = this.data.vote.options.slice()
        options.splice(idx, 1)
        this.setData({ 'vote.options': options })
      }
      return
    }
    let item = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.src
    let publish = this.data.publish
    let voteOption = this.data.publish.voteOption
    let index = voteOption.indexOf(item)
    if (voteOption[index] == item) {
      voteOption.splice(index, 1)
      publish.voteOption = voteOption
      this.setData({
        publish
      })
    }
  },

  addOptionImage(e) {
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
  },

  deleteOptionImage(e) {
    const optionIndex = Number(e.currentTarget.dataset.optionIndex)
    if (!Number.isInteger(optionIndex) || optionIndex < 0) return
    const key = `vote.options[${optionIndex}].image`
    this.setData({
      [key]: { path: '', url: '' }
    })
  },

  previewVoteImage(e) {
    const optionIndex = Number(e.currentTarget.dataset.optionIndex)
    if (!Number.isInteger(optionIndex) || !this.data.vote || !Array.isArray(this.data.vote.options)) return
    const opt = this.data.vote.options[optionIndex]
    const current = opt && opt.image && (opt.image.path || opt.image.url)
    if (!current) return
    wx.previewImage({
      current,
      urls: [current]
    })
  },

  voteTimeTip() {
    wx.showModal({
      title: '投票有效期',
      content: '投票有效期是指您的帖子发布后可投票的有效期，最短1天，最长为30天',
      showCancel: false,
      confirmText: '我知道了',
      confirmColor: '#384f8f'
    })
  },

  bindSwitchMulti(e) {
    const type = e && e.detail && e.detail.value ? 2 : 1
    this.setData({ 'vote.type': type })
  },

  bindVoteDuration(e) {
    const raw = e && e.detail ? String(e.detail.value || '').trim() : ''
    const num = parseInt(raw, 10)
    let days = ''
    if (Number.isInteger(num) && num > 0) {
      days = num > 30 ? 30 : num
    }
    const duration = days ? days * 24 * 60 * 60 : 0
    this.setData({
      'vote.duration': duration,
      voteDuration: days === '' ? '' : String(days)
    })
  },

  votebutton() {
    var votebutton = this.data.votebutton
    if (!votebutton) {
      const currentOpts = this.data.vote && Array.isArray(this.data.vote.options) && this.data.vote.options.length >= 2
        ? this.data.vote.options
        : [
            { image: { path: '', url: '' }, text: '' },
            { image: { path: '', url: '' }, text: '' }
          ]
      this.setData({
        votebutton: true,
        'vote.options': currentOpts
      });
    } else if (votebutton) {
      this.setData({
        votebutton: false,
        vote: {
          options: [
            { image: { path: '', url: '' }, text: '' },
            { image: { path: '', url: '' }, text: '' }
          ],
          duration: 0,
          type: 1
        },
        voteDuration: '',
        publish: {
          voteNumberPerPerson: 1,
          voteOption: []
        },
      });
    }
  },



  /**
   * 选择话题
   */
  choosetitle() {

    this.setData({

      istrue: true
    })

  },

  /**
   * 选择派单类型
   */
  openlocation(e) {

    let ordertype = e.currentTarget.dataset.ordertype
    if (ordertype == "1") {

      this.setData({

        openlocation: true,
        openlocationtitle: "帮拿带取",
        istrue: false

      })

    } else if (ordertype == "2") {

      this.setData({

        openlocation: false,
        openlocationtitle: "二手求购",
        istrue: false

      })

    } else if (ordertype == "3") {

      this.setData({

        openlocation: false,
        openlocationtitle: "其他任务",
        istrue: false

      })

    }

  },





  /**
   * 生命周期函数--监听页面显示
   */
  onShow: function () {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
    this.checkTopicFromSelectPage()
    this.loadIdentityState()
  },

  checkTopicFromSelectPage() {
    if (app.selectedTopicItemRelease) {
      const t = app.selectedTopicItemRelease
      const subList = Array.isArray(t.subList) ? t.subList : []
      this.setData({
        selectedSection: t,
        choosetitle111: t.name,
        availableTags: subList,
        selectedTags: [t.name]
      })
      app.selectedTopicItemRelease = null

      // 朵朵同款：选择版块返回后触发提示弹窗（板块规则/自查要求）
      this.checkTipModal(t)
    }
  },

  /**
   * 检查并弹出版块介绍或发帖自查要求提示弹窗 (朵朵同款)
   */
  checkTipModal(topic) {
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
  },

  /**
   * 跳转到朵朵风格选择版块独立全屏页
   */
  navigateToSelectTopic() {
    const cur = this.data.choosetitle111 || ''
    wx.navigateTo({
      url: './select-topic/select-topic?currentTopic=' + encodeURIComponent(cur)
    })
  },

  /**
   * 点击定位图标，选择位置 (朵朵 1:1)
   */
  onChooseLocationTap() {
    const that = this
    wx.chooseLocation({
      success(res) {
        if (res && res.name) {
          that.setData({
            locationName: res.name,
            receiver_address: res.name,
            latitude: res.latitude,
            longitude: res.longitude
          })
          wx.showToast({ title: '已定位：' + res.name, icon: 'none' })
        }
      },
      fail(err) {
        console.log('用户取消或未授权定位', err)
      }
    })
  },

  /**
   * 清除已选位置
   */
  removeLocation() {
    this.setData({
      locationName: '',
      receiver_address: ''
    })
  },

  /**
   * 点击表情图标
   */
  onFaceTap() {
    const emojis = ['😄', '😂', '🤣', '👍', '❤️', '🎉', '🔥', '👀', '💯', '✨']
    const randomEmoji = emojis[Math.floor(Math.random() * emojis.length)]
    const newText = (this.data.wbnr || '') + randomEmoji
    this.setData({
      wbnr: newText,
      sy: newText.length + '/599'
    })
    wx.showToast({ title: '已插入 ' + randomEmoji, icon: 'none', duration: 800 })
  },

  /**
   * 点击录音图标
   */
  onRecordTap() {
    wx.showToast({
      title: '语音录入功能即将上线',
      icon: 'none'
    })
  },

  /**
   * 关闭弹窗
   */
  closeDialog: function () {
    this.setData({
      istrue: false
    })
  },

  checkFullLogin() {
    if (!app.userInfo || !app.userInfo.userinfo || !app.userInfo.userinfo.login) {
      if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({ title: '请先登录', icon: 'none' })
      }
      return false
    }
    return true
  },

  async resolveActiveUser() {
    let user = (app && app.userInfo) || (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function' && wx.getStorageSync('cached_user_profile')) || {}
    const isUnready = !user.userId || !user.userinfo || user.userinfo.login === '未知' || user.userinfo.username === '未登陆'
    if (isUnready && app && typeof app.ensureCurrentUser === 'function') {
      try {
        const fetched = await app.ensureCurrentUser({ create: true })
        if (fetched) user = fetched
      } catch (_) {}
    }
    return user
  },

  async checkPostProfileRequirements() {
    const user = await this.resolveActiveUser()
    const info = (user && user.userinfo) || {}
    if (!info.login || info.login === '未知') {
      if (typeof wx !== 'undefined' && typeof wx.showModal === 'function') {
        wx.showModal({
          title: '提示',
          content: '请先登录并完善个人资料，完成后即可发帖',
          confirmText: '去完善',
          confirmColor: '#384f8f',
          showCancel: true,
          cancelText: '取消',
          cancelColor: '#8d8d8d',
          success(res) {
            if (res.confirm && typeof wx.navigateTo === 'function') {
              wx.navigateTo({ url: '/pages/my/set/set' })
            }
          }
        })
      } else if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({ title: '请先登录', icon: 'none' })
      }
      return false
    }

    const profileStatus = (userService && typeof userService.checkRequiredProfile === 'function')
      ? userService.checkRequiredProfile(user)
      : { isComplete: true }

    if (!profileStatus.isComplete) {
      // 自动保存草稿！避免用户去完善资料后因页面重载丢失已编辑内容
      try {
        if (postService && typeof postService.saveDraft === 'function') {
          postService.saveDraft('post', {
            mode: this.data.isOrderMode ? 'order' : 'post',
            pageData: Object.assign({}, this.data)
          })
        }
      } catch (err) {
        console.warn('发帖拦截自动存草稿异常:', err)
      }

      if (typeof wx !== 'undefined' && typeof wx.showModal === 'function') {
        wx.showModal({
          title: '提示',
          content: `发帖前请先完善必填信息【${profileStatus.missingText || '头像、昵称、电话、学校'}】，完成后即可发布`,
          showCancel: true,
          confirmText: '去完善',
          confirmColor: '#384f8f',
          cancelText: '取消',
          cancelColor: '#8d8d8d',
          success(res) {
            if (res.confirm && typeof wx.navigateTo === 'function') {
              wx.navigateTo({
                url: '/pages/my/set/set'
              })
            }
          }
        })
      } else if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({ title: `请完善：${profileStatus.missingText}`, icon: 'none' })
      }
      return false
    }

    return true
  },

  ...createIdentityMaskMethods({
    getApp: () => app,
    pageName: 'post',
    isOrderMode: (ctx) => Boolean(ctx && ctx.data && (ctx.data.isOrderMode || ctx.data.neworder))
  }),

  onOrderIdentityTap() {
    wx.showToast({ title: '派单涉及线下履约，必须使用主号身份', icon: 'none' })
  },

  preventTouchMove() {}

})
