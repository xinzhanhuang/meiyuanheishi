const subscribeService = require('../../services/subscribe-service')

function allowup(deps, e) {
  const tmplIds = (this.data && Array.isArray(this.data.tmplIds) && this.data.tmplIds.length > 0)
    ? this.data.tmplIds
    : (this.data && this.data.neworder
      ? [subscribeService.SUBSCRIBE_ORDER]
      : [subscribeService.SUBSCRIBE_MESSAGE, subscribeService.SUBSCRIBE_CHECK])
  const subscribeBack = (typeof this.selectComponent === 'function')
    ? this.selectComponent('#subscribe_back')
    : null
  return subscribeService.promiseRequestSubscribe(tmplIds, subscribeBack, {}, this)
}

function tijiao2(deps, biaodan) {
  const app = getApp()
  const { postService, userService, createIdentityMaskMethods } = deps || {}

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
    let activeLottery = null
    if (this.data.lotteryButton && this.data.lottery && this.data.lottery.prizeName) {
      const prizeName = String(this.data.lottery.prizeName).trim()
      const prizeCount = Math.min(Math.max(Number(this.data.lottery.prizeCount) || 1, 1), 10)
      const durationHours = Number(this.data.lottery.durationHours) || 24
      const durationDays = Math.min(Math.max(Math.round(durationHours / 24) || 1, 1), 7)
      const contact = String(this.data.lottery.contact || '').trim().slice(0, 50)
      const bjOffset = 8 * 3600 * 1000
      const bjNow = new Date(Date.now() + bjOffset)
      const fixedDrawTime = Date.UTC(bjNow.getUTCFullYear(), bjNow.getUTCMonth(), bjNow.getUTCDate() + durationDays, 21, 0, 0, 0) - bjOffset
      activeLottery = {
        enabled: true,
        prizeName,
        prizeCount,
        durationHours: durationDays * 24,
        durationDays,
        contact,
        drawTime: fixedDrawTime,
        condition: 'comment',
        isEnd: false,
        joinUserIds: [],
        winners: []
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
      subTopic: this.data.activeSubCategoryName || '',
      location: (this.data.location && this.data.location.name) ? this.data.location : (this.data.locationName ? {
        name: this.data.locationName,
        address: this.data.receiver_address || this.data.locationName,
        latitude: Number(this.data.latitude) || 0,
        longitude: Number(this.data.longitude) || 0
      } : null),
      locationName: this.data.locationName || '',
      selectedTags: Array.isArray(this.data.selectedTags) ? this.data.selectedTags.slice() : [],
      tags: Array.isArray(this.data.selectedTags) ? this.data.selectedTags.slice() : [],
      selectedSection: this.data.selectedSection || null,
      neworder: this.data.neworder,
      vote: activeVote,
      lottery: activeLottery,
      publish: Object.assign({}, this.data.publish, {
        voteOption: Array.isArray(this.data.publish && this.data.publish.voteOption)
          ? this.data.publish.voteOption.slice()
          : []
      }),
      voteOption: this.data.voteOption
    }
    const requestId = this._publishRequestId || `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const resolvedUserId = (app && app.userInfo && (app.userInfo.userId || app.userInfo._id || app.userInfo._openid)) || 'visitor_user'
    const userInfo = {
      _id: (app && app.userInfo && app.userInfo._id) || resolvedUserId,
      userId: (app && app.userInfo && app.userInfo.userId) || resolvedUserId,
      userinfo: Object.assign({}, (app && app.userInfo && app.userInfo.userinfo) || {})
    }
    const snapshot = {
      schoolId: this.publishSchoolId,
      schoolName: this.data.publishSchoolName || '',
      form,
      pageData,
      vote: activeVote,
      lottery: activeLottery,
      imgs,
      format: imgs[0] && imgs[0].toLowerCase().endsWith('.gif') ? 'GIF' : 'png',
      imageCheckEnabled: false,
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
          type: noticeType,
          name: noticeName,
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
}

async function tijiao(deps, e) {
  const app = getApp()
  const { postService, userService, createIdentityMaskMethods } = deps || {}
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
        }
        if (this.data.lotteryButton) {
          const prize = this.data.lottery && String(this.data.lottery.prizeName || '').trim()
          const contact = this.data.lottery && String(this.data.lottery.contact || '').trim()
          if (!prize) {
            wx.showToast({
              title: '请填写抽奖奖品名称',
              icon: 'none',
              duration: 1500
            })
            return
          }
          if (!contact) {
            wx.showToast({
              title: '请填写开奖后领奖联系方式',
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
        if (_this._publishPrompting || _this._publishStarted) return
        _this._publishPrompting = true
        const subPromise = typeof _this.allowup === 'function'
          ? _this.allowup()
          : subscribeService.promiseRequestSubscribe(
            [subscribeService.SUBSCRIBE_MESSAGE, subscribeService.SUBSCRIBE_CHECK],
            typeof _this.selectComponent === 'function' ? _this.selectComponent('#subscribe_back') : null,
            {},
            _this
          )
        Promise.resolve(subPromise).catch(() => ({})).then((subRes) => {
          _this._publishPrompting = false
          if (subRes && subRes.openedSetting) {
            if (subRes.enabled && typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
              wx.showToast({ title: '通知已开启，请再次点击发布', icon: 'none', duration: 2000 })
            }
            return
          }
          _this.tijiao2(biaodan)
        })
        return true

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
        if (_this._publishPrompting || _this._publishStarted) return
        _this._publishPrompting = true
        const subPromise = typeof _this.allowup === 'function'
          ? _this.allowup()
          : subscribeService.promiseRequestSubscribe(
            [subscribeService.SUBSCRIBE_ORDER],
            typeof _this.selectComponent === 'function' ? _this.selectComponent('#subscribe_back') : null,
            {},
            _this
          )
        Promise.resolve(subPromise).catch(() => ({})).then((subRes) => {
          _this._publishPrompting = false
          if (subRes && subRes.openedSetting) {
            if (subRes.enabled && typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
              wx.showToast({ title: '通知已开启，请再次点击发布', icon: 'none', duration: 2000 })
            }
            return
          }
          _this.tijiao2(biaodan)
        })
        return true

      }
    }

}

module.exports = { allowup, tijiao2, tijiao }
