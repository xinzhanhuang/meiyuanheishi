const postService = require('../../services/post-service')
const userService = require('../../services/user-service')
const identityService = require('../../services/identity-service')
const sectionService = require('../../services/section-service')

const app = getApp()

Page({
  data: {
    activeIdentity: null,
    primaryIdentity: null,
    maskList: [],
    identityList: [],
    isOrderMode: false,
    showIdentitySheet: false,
    showCreateMaskModal: false,
    newMaskNickname: '',
    newMaskAvatar: '',
    selectedEmoji: '😄',
    selectedEmojiBg: '#FFEDD5',
    emojiPickerList: identityService.EMOJI_LIST || [],
    createMaskLoading: false,
    topicGroupList: [],
    selectedSection: null,
    selectedTags: [],
    availableTags: [],
    // showModal: false,
    niming: false, // 是否匿名
    imgs: [], // 图片路径数组
    Imgs: [], // 临时图片数组
    fileID: [], // 云存储文件ID
    wbnr: "", // 文本内容
    index: [0, 0], // 索引
    openlocation: false, // 是否开启位置选择
    posttitle: "", // 帖子标题
    sy: "0/599", // 剩余字数
    Cheight: 800, // 画布高度
    Cwidth: 800, // 画布宽度
    pixe: 0, // 像素比
    imginfo: {}, // 图片信息
    // xianshi:false,
    // switch1Checked:false,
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
    voteOption: '', // 当前输入的投票选项
    maxNumberOptions: 10, // 最大选项数
    dateTime: null, // 时间
    publishSuccess: false, // 发布成功标志
    publishState: 'idle',
    votepeopleNumber: 0, // 投票人数
    votebutton: false, // 投票按钮状态

    // 订阅通知
    allow: 'true',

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
    console.log("要压缩的地址", media)
    var that = this
    return new Promise((resolve) => {
      wx.getImageInfo({
        src: media,
        success(res) {
          console.log("图片宽高：", res.width, res.height)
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
          console.log("画布宽高：", canvasWidth, canvasHeight)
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
        console.log(result)
        this.setData({
          pixe: result.pixelRatio
        })
      },
    })
    console.log(e.detail.value)
    //若未登录，直接到登录页面
    if (app.userInfo.userinfo.login != true) {
      wx.switchTab({
        url: '/pages/my/wd/wd'
      })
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
      //console.log(e.detail.value)//bankuai/zilei/niming2匿名内容/niming1是否匿名/wbnr/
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

        console.log(biaodan, "hhhhhh")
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
    console.log("表单：", biaodan)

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
    postService.saveDraft('post', { mode: pageData.mode, form, pageData })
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
      if (result && result.record) {
        if (!app.userInfo.wenzhang) app.userInfo.wenzhang = []
        app.userInfo.wenzhang = app.userInfo.wenzhang.concat([result.record]).slice(-50)
      }
      postService.clearDraft('post')
      app.setPublishState({ status: 'success', phase: 'done', progress: 100, message: '发送成功' })
    }).catch(err => {
      console.error('发布帖子失败', err)
      app.setPublishState({ status: 'failed', phase: 'failed', progress: 100, message: '发布失败，帖子已存草稿', detail: err && err.message })
    })
  },

  /**
   * 实时获取文本输入
   */
  wbnr(e) {
    //console.log(e.detail.value)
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
      var neworder = options.neworder
      var posttitle = options.posttitle
      var tctitle = options.tctitle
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
          rawChoosetitle = JSON.parse(options.choosetitle)
        } catch (e) {
          rawChoosetitle = []
        }
      } else if (Array.isArray(app.choosetitle1)) {
        rawChoosetitle = app.choosetitle1
      }

      const topicGroupList = sectionService.getGroupedSections(schoolId, rawChoosetitle)
      const choosetitle = sectionService.getFlatSections(schoolId, rawChoosetitle)

      let choosetitle111 = options.choosetitle111 || '请选择话题'
      let selectedSection = null
      let availableTags = []
      if (choosetitle111 && choosetitle111 !== '请选择话题') {
        selectedSection = sectionService.findSectionByName(choosetitle111, schoolId, rawChoosetitle)
        if (selectedSection) {
          choosetitle111 = selectedSection.name
          availableTags = Array.isArray(selectedSection.tags) ? selectedSection.tags.slice() : []
        }
      }

      var posttitle = options.posttitle || '说说今天的新鲜事...'
      var tctitle = options.tctitle || '选择发布版块'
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
        selectedTags: [],
        isOrderMode: false
      })
      this.loadIdentityState()
    }

    if (!options.isEdit) {
      const draft = postService.getDraft('post')
      const draftModeMatches = !draft || !draft.mode || draft.mode === (options.neworder ? 'order' : 'post')
      if (draft && draft.pageData && draftModeMatches) this.setData(draft.pageData)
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

    console.log("xxxpppppp", tmplIds)


    var that = this
    wx.requestSubscribeMessage({
      tmplIds: tmplIds,
      success(res) {
        console.log("订阅消息API调⽤成功：", res, "up")


        console.log([dier])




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



        console.log(msgnb)
        that.setData({

          msgnb: msgnb
        })


        console.log("加到数据库")

        userService.runUserAction('setMessageBadge', { msgnb }).catch(err => {
          console.error('保存订阅消息状态失败', err)
        })
        console.log('增加了所有授权')
      },



      fail(res) {
        console.log("订阅消息API调⽤失败：", res)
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



  onCheck() {
    let publish = this.data.publish;
    publish.isShow = !publish.isShow
    this.setData({
      publish
    });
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
   * 选择具体话题（旧版及备用弹窗触发）
   */
  choosetitledetil(e) {
    let choosetitle111 = e.currentTarget.dataset.choosetitle
    const schoolId = (app.currentSchool && (app.currentSchool.schoolId || app.currentSchool.name)) || ''
    const matched = sectionService.findSectionByName(choosetitle111, schoolId, this.data.choosetitle)
    if (matched) {
      this.setData({
        selectedSection: matched,
        choosetitle111: matched.name,
        availableTags: Array.isArray(matched.tags) ? matched.tags.slice() : [],
        istrue: false
      })
    } else {
      this.setData({
        choosetitle111: choosetitle111,
        istrue: false
      })
    }
  },

  /**
   * 朵朵风格选择板块 (Duo-style)
   */
  onSelectDuoSection(e) {
    const topic = e.currentTarget.dataset.topic
    const group = e.currentTarget.dataset.group || {}
    if (!topic) return
    const selectedSection = Object.assign({}, topic, {
      groupName: group.name || '校园板块',
      groupColor: group.color || '#4E6EF2'
    })
    const availableTags = Array.isArray(topic.tags) ? topic.tags.slice() : []
    const newSelectedTags = (this.data.selectedTags || []).filter(t => availableTags.includes(t))

    this.setData({
      selectedSection,
      choosetitle111: topic.name,
      availableTags,
      selectedTags: newSelectedTags,
      istrue: false
    })
  },

  /**
   * 切换/选择细分子标签
   */
  onToggleTag(e) {
    const tag = e.currentTarget.dataset.tag
    if (!tag) return
    let selectedTags = (this.data.selectedTags || []).slice()
    const idx = selectedTags.indexOf(tag)
    if (idx > -1) {
      selectedTags.splice(idx, 1)
    } else {
      if (selectedTags.length >= 3) {
        wx.showToast({ title: '最多选择3个标签', icon: 'none' })
        return
      }
      selectedTags.push(tag)
    }
    this.setData({ selectedTags })
  },

  /**
   * 添加自定义标签
   */
  onAddCustomTag() {
    if ((this.data.selectedTags || []).length >= 3) {
      wx.showToast({ title: '最多选择3个标签', icon: 'none' })
      return
    }
    wx.showModal({
      title: '添加个性标签',
      editable: true,
      placeholderText: '例如：考研打卡、期末冲刺 (2-8字)',
      success: (res) => {
        if (!res.confirm || !res.content) return
        let customTag = res.content.trim().replace(/^#+/, '')
        if (customTag.length < 2 || customTag.length > 8) {
          wx.showToast({ title: '标签字数须在2-8字之间', icon: 'none' })
          return
        }
        let availableTags = (this.data.availableTags || []).slice()
        let selectedTags = (this.data.selectedTags || []).slice()
        if (!availableTags.includes(customTag)) {
          availableTags.push(customTag)
        }
        if (!selectedTags.includes(customTag)) {
          selectedTags.push(customTag)
        }
        this.setData({ availableTags, selectedTags })
      }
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
   * 点击添加视频
   */
  onAddVideoTap() {
    wx.showToast({
      title: '视频上传功能即将上线',
      icon: 'none'
    })
  },

  /**
   * 点击横滑栏切换子板块 (SubTopic Tab)
   */
  onSelectSubTopic(e) {
    const tag = e.currentTarget.dataset.tag
    if (!tag) return
    this.setData({
      choosetitle111: tag,
      selectedTags: [tag]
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


  /**
   * 增加话题
   */
  addtitle(e) {

    this.setData({

      istrue: false

    })

    wx.showModal({
      title: "创建话题",
      editable: true, //显示输入框
      placeholderText: '请输入话题（小于10字）', //显示输入框提示信息
      maxlength: 5,


      success: res => {
        if (res.confirm) { //点击了确认
          var choosetitle111 = res.content
          if (choosetitle111.length < 10) {
            this.setData({
              choosetitle111: "#" + choosetitle111,
            })
            console.log(res.content) //用户输入的值
          } else {
            wx.showToast({
              title: '标签小于10字',
              icon: 'none',
              duration: 1000,
            })

          }

        } else {
          console.log('用户点击了取消')
        }
      }
    })
  },



  //   获取位置

  // $chooselocation: function () {
  //   var that = this;
  //   // wx.showModal({
  //   //   title: '温馨提示：',
  //   //   content: '为了保护个人信息安全，请不要填写宿舍号。',
  //   //   success (res){

  //           wx.chooseLocation(
  //             {
  //               success: function (res) {
  //                 that.setData({
  //                   receiver_address: res.name,
  //                   latitude:res.latitude,
  //                   longitude:res.longitude
  //                 })
  //                 if (res.name==''){
  //                   wx:wx.showToast({
  //                     title: '未选择位置',
  //                     icon: 'fail',
  //                     image: '/Icon/logo/error.png',
  //                     duration: 2000,
  //                   })
  //                 }else{
  //                   wx.showToast({
  //                     title: '位置成功',
  //                     icon: 'success',
  //                     duration: 1000,
  //                   })
  //                 }
  //               },
  //               fail: function (res) {
  //                 wx.showToast({
  //                   title: '位置失败',
  //                   icon: 'fail',
  //                   image: '/Icon/logo/error.png',
  //                   duration: 1000,
  //                 })
  //                 wx.showModal({
  //                   title: '用户未授权',
  //                   content: '请开启相关权限,以便更好使用小程序',
  //                   showCancel: true,
  //                   success: function (res) {
  //                     if (res.confirm) {
  //                       wx.openSetting({
  //                         success: function(res) {
  //                          console.log(res.authSetting)
  //                           if (res.authSetting){
  //                               wx.chooseLocation({
  //                                 success: function(res) {
  //                                   that.setData({
  //                                     receiver_address: res.name
  //                                   })
  //                                   if (res.name == '') {
  //                                     wx: wx.showToast({
  //                                       title: '未选择位置',
  //                                       icon: 'fail',
  //                                       image: '/Icon/logo/error.png',
  //                                       duration: 2000,
  //                                     })
  //                                   }else{
  //                                     wx.showToast({
  //                                       title: '位置成功',
  //                                       icon: 'success',
  //                                       duration: 1000,
  //                                     })
  //                                   }
  //                                 },
  //                                 fail(res){
  //                                   wx.showToast({
  //                                     title: '位置失败',
  //                                     icon: 'fail',
  //                                     image: '/Icon/logo/error.png',
  //                                     duration: 1000,
  //                                   })
  //                                 }
  //                               })
  //                           }else{
  //                             wx.showToast({
  //                               title: '位置失败',
  //                               icon: 'fail',
  //                               image: '/Icon/logo/error.png',
  //                               duration: 1000,
  //                             })
  //                           }
  //                         },
  //                         fail: function(res) {
  //                           wx.showToast({
  //                             title: '位置失败',
  //                             icon: 'fail',
  //                             image: '/Icon/logo/error.png',
  //                             duration: 1000,
  //                           })
  //                         },
  //                       })
  //                     } else if (res.cancel) {
  //                       wx.switchTab({
  //                         url: '/pages/index/index',
  //                       })
  //                     }
  //                   },
  //                   fail: function (res) {
  //                     wx.showToast({
  //                       title: '位置失败',
  //                       icon: 'fail',
  //                       image: '/Icon/logo/error.png',
  //                       duration: 1000,
  //                     })
  //                   },
  //                 })
  //               },
  //             }
  //           )

  //     },
  //     fail (res){
  //       wx.showToast({
  //         title: '服务器异常',
  //         icon:'fail',
  //         image: '/Icon/logo/error.png',
  //         duration:2000,
  //       })
  //   //   }
  //   // }) 
  // },

  checkFullLogin() {
    if (!app.userInfo || !app.userInfo.userinfo || !app.userInfo.userinfo.login) {
      wx.showToast({ title: '请先登录', icon: 'none' })
      return false
    }
    return true
  },

  loadIdentityState() {
    const { primary, masks, all } = identityService.buildIdentities(app.userInfo)
    if (this.data.isOrderMode || this.data.neworder) {
      // 派单模式强制使用主号
      this.setData({
        activeIdentity: primary,
        identityList: all,
        primaryIdentity: primary,
        maskList: masks
      })
      return
    }
    const activeIdentity = identityService.getActiveIdentity()
    this.setData({
      activeIdentity: activeIdentity || primary,
      identityList: all,
      primaryIdentity: primary,
      maskList: masks
    })
  },

  openIdentitySheet() {
    const t0 = Date.now()
    if (this.data.isOrderMode || this.data.neworder) {
      wx.showToast({ title: '派单必须使用主号身份', icon: 'none' })
      return
    }
    if (!this.checkFullLogin()) return

    // 1. 同步从内存/本地缓存准备身份列表
    const activeIdentity = identityService.getActiveIdentity()
    const { primary, masks, all } = identityService.buildIdentities(app.userInfo)
    const t1 = Date.now()

    this._identitySheetOpenCount = (this._identitySheetOpenCount || 0) + 1
    const openCount = this._identitySheetOpenCount
    const isFirstOpen = openCount === 1

    // 2. 单次 setData 立即唤起弹窗并更新身份状态
    const t2 = Date.now()
    this.setData({
      showIdentitySheet: true,
      activeIdentity: activeIdentity || primary,
      identityList: all,
      primaryIdentity: primary,
      maskList: masks
    }, () => {
      const t3 = Date.now()
      console.log('[PERF][post][openIdentitySheet]', {
        page: 'post',
        openCount,
        isFirstOpen,
        clickStartTime: t0,
        dataReadyTime: t1,
        setDataStartTime: t2,
        renderCompleteTime: t3,
        prepDurationMs: t1 - t0,
        setDataWaitMs: t2 - t1,
        renderDurationMs: t3 - t2,
        totalDurationMs: t3 - t0
      })
    })

    // 3. 后台 SWR 静默拉取最新马甲列表（非阻塞校验与局部纠偏）
    identityService.fetchMyIdentities().then(() => {
      if (!this.data.showIdentitySheet) return
      const latestActive = identityService.getActiveIdentity()
      const { primary: p, masks: m, all: a } = identityService.buildIdentities(app.userInfo)
      const currentMasksJson = JSON.stringify(this.data.maskList || [])
      const newMasksJson = JSON.stringify(m || [])
      const currentActiveId = this.data.activeIdentity && this.data.activeIdentity.identityId
      const latestActiveId = latestActive && latestActive.identityId

      if (currentMasksJson !== newMasksJson || currentActiveId !== latestActiveId) {
        this.setData({
          activeIdentity: latestActive || p,
          identityList: a,
          primaryIdentity: p,
          maskList: m
        })
      }
    }).catch(e => {
      console.warn('[post] 后台静默刷新马甲列表失败（使用本地缓存降级）:', e)
    })
  },


  closeIdentitySheet() {
    this.setData({ showIdentitySheet: false })
  },

  selectIdentity(e) {
    const identityId = e.currentTarget.dataset.identityId
    if (!identityId) return
    identityService.setActiveIdentityId(identityId)
    const { primary, masks, all } = identityService.buildIdentities(app.userInfo)
    const target = all.find(item => item.identityId === identityId) || primary
    this.setData({
      activeIdentity: target,
      identityList: all,
      primaryIdentity: primary,
      maskList: masks,
      showIdentitySheet: false
    })
    wx.showToast({
      title: '已切换为 ' + (target ? target.nickname : ''),
      icon: 'none',
      duration: 1500
    })
  },

  openCreateMaskModal() {
    if (this.data.maskList && this.data.maskList.length >= 2) {
      wx.showToast({ title: '最多只能创建2个马甲', icon: 'none' })
      return
    }
    const setup = identityService.getRandomEmojiSetup()
    this.setData({
      showCreateMaskModal: true,
      selectedEmoji: setup.emoji,
      selectedEmojiBg: setup.bg,
      newMaskNickname: setup.nickname,
      newMaskAvatar: setup.avatar,
      emojiPickerList: identityService.EMOJI_LIST,
      createMaskLoading: false
    })
  },

  randomizeMaskEmoji() {
    const setup = identityService.getRandomEmojiSetup()
    this.setData({
      selectedEmoji: setup.emoji,
      selectedEmojiBg: setup.bg,
      newMaskNickname: setup.nickname,
      newMaskAvatar: setup.avatar
    })
  },

  selectEmoji(e) {
    const emoji = e.currentTarget.dataset.emoji
    if (!emoji) return
    const avatar = identityService.generateEmojiAvatar(emoji, this.data.selectedEmojiBg)
    this.setData({
      selectedEmoji: emoji,
      newMaskAvatar: avatar
    })
  },

  closeCreateMaskModal() {
    this.setData({ showCreateMaskModal: false, createMaskLoading: false })
  },

  onMaskNicknameInput(e) {
    this.setData({ newMaskNickname: e.detail.value })
  },

  async submitCreateMask() {
    const nickname = (this.data.newMaskNickname || '').trim()
    if (!nickname) {
      wx.showToast({ title: '请填写马甲昵称', icon: 'none' })
      return
    }
    this.setData({ createMaskLoading: true })
    try {
      wx.showLoading({ title: '创建中...', mask: true })
      await identityService.createMask(nickname, this.data.newMaskAvatar)
      wx.hideLoading()
      this.loadIdentityState()
      this.setData({
        showCreateMaskModal: false,
        showIdentitySheet: false,
        createMaskLoading: false
      })
      wx.showToast({ title: '创建成功并已切换', icon: 'success' })
    } catch (err) {
      wx.hideLoading()
      this.setData({ createMaskLoading: false })
      wx.showToast({ title: (err && err.message) || '创建失败，请重试', icon: 'none' })
    }
  },

  deleteMaskItem(e) {
    const identityId = e.currentTarget.dataset.identityId
    if (!identityId) return
    const that = this
    wx.showModal({
      title: '提示',
      content: '确定要删除此马甲吗？',
      success: async (res) => {
        if (res.confirm) {
          try {
            wx.showLoading({ title: '删除中...', mask: true })
            await identityService.deleteMask(identityId)
            wx.hideLoading()
            that.loadIdentityState()
            wx.showToast({ title: '已删除', icon: 'success' })
          } catch (err) {
            wx.hideLoading()
            wx.showToast({ title: (err && err.message) || '删除失败', icon: 'none' })
          }
        }
      }
    })
  },

  onOrderIdentityTap() {
    wx.showToast({ title: '派单涉及线下履约，必须使用主号身份', icon: 'none' })
  },

  preventTouchMove() {}

})
