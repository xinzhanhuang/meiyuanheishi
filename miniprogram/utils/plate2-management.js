const app = getApp()
const { errorMessage } = require('./cloud-call')
const postService = require('../services/post-service')
const adminService = require('../services/admin-service')

module.exports = {

  loadHostMenuAccess() {
    const postId = this.data.id
    const schoolId = this.data.schoolId
    this.setData({ hostMenuAction: '', hostModerationRole: '' })
    return adminService.getContextCached().then(ctx => {
      const v2 = ctx.v2 || {}
      const grant = (v2.schools || []).find(item => item.schoolId === schoolId)
      const isHqAdmin = ctx.role === 'super_admin' || v2.isHqAdmin === true
      const isBigHost = !isHqAdmin && grant && grant.role === 'big_host'
      const isSmallHost = !isHqAdmin && !isBigHost && grant && grant.role === 'small_host'

      // 无任何治理角色，直接返回（普通用户保持举报菜单）
      if (!isHqAdmin && !isBigHost && !isSmallHost) return
      // 帖子已切换，丢弃结果
      if (this.data.id !== postId || this.data.schoolId !== schoolId) return

      const post = this.data.ss_xx || {}
      if (post._id !== postId) return

      const isHidden = ['hidden', 'deleted'].includes(post.status) ||
                       ['hidden', 'deleted'].includes(post.moderationStatus)

      let action = ''
      let role = ''
      if (isHqAdmin || isBigHost) {
        // big_host/hq_admin：正常帖显示隐藏，已隐藏显示恢复
        role = isHqAdmin ? 'hq_admin' : 'big_host'
        if (isHidden) {
          // 已隐藏帖：仅 hq_admin 或帖子是被 big_host 隐藏的才允许恢复
          const hostHiddenByRole = post.hostHiddenByRole || (post.ss_xx && post.ss_xx.hostHiddenByRole)
          if (isHqAdmin || hostHiddenByRole === 'big_host') {
            action = 'restoreHostPost'
          }
          // 否则 action 保持 ''（旧举报封帖，大主持人无恢复权）
        } else {
          action = 'hideHostPost'
        }
      } else if (isSmallHost && !isHidden) {
        // small_host 本校正常帖：建议处理（P0-5 完成前为占位）
        action = 'suggestionHostPost'
        role = 'small_host'
      }

      this.setData({ hostMenuAction: action, hostModerationRole: role })
    }).catch(() => {
      // 角色加载失败，静默降级（普通用户保持举报菜单）
      if (this.data.id === postId && this.data.schoolId === schoolId) {
        this.setData({ hostMenuAction: '', hostModerationRole: '' })
      }
    })
  },

  loadHostHiddenPreview(force) {
    if (!force && !this.data.hostEntry) return Promise.resolve(false)
    const postId = this.data.id
    const schoolId = this.data.schoolId
    return adminService.adminAction('getHostPost', { postId, schoolId }).then(result => {
      if (this.data.id !== postId || this.data.schoolId !== schoolId ||
          !result.post || result.post.moderationStatus !== 'hidden') return false
      this.setData({ ss_xx: 0, hostPostPreview: result.post,
        hostMenuAction: result.canRestore ? 'restoreHostPost' : '', loadingHidden: true, show: false })
      return true
    })
  },

  handleHostMenuAction() {
    const action = this.data.hostMenuAction
    const postId = this.data.id
    const schoolId = this.data.schoolId

    // small_host 建议处理
    if (action === 'suggestionHostPost') {
      this.setData({ show: false })
      wx.showModal({
        title: '建议处理',
        content: '',
        editable: true,
        placeholderText: '请填写建议处理原因（提交大主持人审核）',
        success: modal => {
          if (!modal.confirm) return
          const reason = String(modal.content || '').trim()
          if (!reason) return wx.showToast({ title: '建议原因必填', icon: 'none' })
          adminService.suggestHostPost(postId, schoolId, reason).then(res => {
            if (res && res.duplicate) {
              wx.showToast({ title: '建议已在处理中', icon: 'none' })
            } else {
              wx.showToast({ title: '建议已提交', icon: 'success' })
            }
          }).catch(err => {
            wx.showToast({ title: err && err.message || '提交失败', icon: 'none' })
          })
        }
      })
      return
    }

    if (!['hideHostPost', 'restoreHostPost'].includes(action) || !postId || !schoolId) return
    wx.showModal({ title: action === 'hideHostPost' ? '隐藏帖子' : '恢复帖子',
      content: '请填写处理原因（作者可见）', editable: true, placeholderText: '处理原因',
      success: modal => {
        if (!modal.confirm) return
        const reason = String(modal.content || '').trim()
        if (!reason) return wx.showToast({ title: '原因必填', icon: 'none' })
        adminService.adminAction(action, { postId, schoolId, reason }).then(() => {
          if (this.data.id !== postId || this.data.schoolId !== schoolId) return
          app.shuaxin = true
          this.setData({ show: false, hostMenuAction: '', hostModerationRole: '' })
          if (action === 'hideHostPost') {
            if (this.data.hostEntry) {
              // 管理入口：原地展示管理摘要
              this.loadHostHiddenPreview(true).catch(() => {
                this.setData({ hostPostPreview: null, ss_xx: 0, loadingHidden: true })
                wx.showToast({ title: '已隐藏，管理摘要加载失败', icon: 'none' })
              })
            } else {
              // 普通浏览入口：返回列表
              wx.showToast({ title: '已隐藏', icon: 'none' })
              wx.navigateBack()
            }
          } else {
            this.setData({ hostPostPreview: null })
            this.jiazai(postId)
            wx.showToast({ title: '已恢复', icon: 'none' })
          }
        }).catch(err => {
          wx.showToast({ title: err.message || '处理失败', icon: 'none' })
          this.loadHostMenuAccess()
        })
      } })
  },

  checkuser(e) {
  var id = e.currentTarget.dataset.id;

  // 优化：直接使用 onLoad 中已获取的管理员状态
  var mine = this.data.isAdmin;

  // 自己是管理员
  if (mine == true) {
    wx.navigateTo({
      url: "../checkuser/checkuser?id=" + id
    });
  }
},

  jubao(e) {
  // 判断是否举报过
  // console.log(e)
  var jubao = e.currentTarget.dataset.jubao; // 取到jubao数组
  var id = app.userInfo._id;
  this.setData({
    show: false
  });

  // 未登录
  var ss_xxid = this.data.ss_xx._id;

  if (!this.checkFullLogin()) return;

  var ban = app.userInfo.ban;
  if (ban == true) {
    wx.showToast({
      title: '账号被封！',
      icon: 'none',
      duration: 7000
    });
    return;
  }
  var glid = app.glid;
  if (id != glid) {
    var yn = this.data.ss_xx && this.data.ss_xx.reported === true;
    if (yn) {
      wx.showToast({
        title: "举报过了",
        icon: "none"
      });
      return;
    }
  }

  // console.log("云函数举报")
  var that = this;
  wx.showModal({
    title: '提示',
    content: '确认举报？(恶意举报将会封号)',
    showCancel: true,
    confirmText: '确认举报',
    confirmColor: '#FF4D49',
    cancelText: '取消',
    cancelColor: '#000000',
    async success(res) {
      if (res.confirm) {
        console.log('用户点击确定');
        var ssid = e.currentTarget.dataset.id; // 取到ssid
        var cc = that.data.ss_xx.ss_xx.nr;
        if (cc.length == 0) {
          cc = '分享的' + that.data.ss_xx.ss_xx.tp.length + '张图片';
          // pinglunnr.ywnr='分享的'+this.data.ss_xx.ss_xx.tp.length+'张图片'
        }
        console.log("cc:", cc);
        try {
          await postService.reportPost({
            schoolId: that.data.schoolId,
            id: ssid,
            time: new Date().getTime(), // 发布时间
            ywnr: cc, // 这里没有判断空文本的情况！！！
            jbrid: app.userInfo.userId // 举报人
          });
        } catch (err) {
          console.error('举报失败', err);
          wx.showToast({ title: errorMessage(err, '举报失败'), icon: 'none' });
          return;
        }

        // 更新本地举报
        var ss_xx = that.data.ss_xx;
        ss_xx.reported = true;
        ss_xx.ss_xx.jubao[1]++;
        console.log(ss_xx.ss_xx.jubao);
        that.setData({
          ss_xx: ss_xx
        });

        wx.showToast({
          title: '举报成功',
          icon: "none"
        });

      } else if (res.cancel) {
        console.log('用户点击取消');
      }
    }
  });
},

  async gameover() {
  try {
    const targetIsOver = this.data.ss_xx.ss_xx.isover !== true;
    const result = await postService.managePost('toggleActivity', {
      schoolId: this.data.schoolId,
      postId: this.data.id,
      isover: targetIsOver
    });
    this.setData({ show: false, 'ss_xx.ss_xx.isover': result.isover });
    app.shuaxin = true;
    wx.showToast({ title: result.isover ? '活动结束' : '活动恢复' });
  } catch (err) {
    console.error('修改活动状态失败', err);
    wx.showToast({ title: errorMessage(err, '状态修改失败'), icon: 'none' });
  }
},

  async oderover() {
  try {
    const targetTakeOrder = this.data.ss_xx.ss_xx.orderdetail.takeorder !== true;
    const result = await postService.managePost('toggleOrder', {
      schoolId: this.data.schoolId,
      postId: this.data.id,
      takeorder: targetTakeOrder
    });
    this.setData({
      show: false,
      'ss_xx.ss_xx.orderdetail.takeorder': result.takeorder,
      'ss_xx.ss_xx.orderdetail.takeorderid': result.takeorder ? this.data.ss_xx.ss_xx.orderdetail.takeorderid : '',
      'ss_xx.ss_xx.orderdetail.takeorderphone': result.takeorder ? this.data.ss_xx.ss_xx.orderdetail.takeorderphone : ''
    });
    app.shuaxin = true;
    wx.showToast({ title: result.takeorder ? '结束' : '恢复' });
  } catch (err) {
    console.error('修改派单状态失败', err);
    wx.showToast({ title: errorMessage(err, '状态修改失败'), icon: 'none' });
  }
},

  callphone: function (e) {
  let phone = e.currentTarget.dataset.phone;
  wx.makePhoneCall({
    phoneNumber: phone,
  });
},

  deletethisone() {
  var that = this;
  wx.showModal({
    title: '提示💡',
    content: '删除后无法恢复',
    showCancel: true,
    confirmText: '确认删除',
    confirmColor: '#FF4D49',
    cancelText: '取消',
    cancelColor: '#000000',
    success(res) {
      if (res.confirm) {
        console.log('用户点击确定');
        postService.managePost('deletePost', { postId: that.data.id, schoolId: that.data.schoolId }).then(() => {
          that.setData({ ss_xx: 0 });
          app.shuaxin = true;
          wx.showToast({ title: '已删除', icon: 'none' });
        }).catch((err) => {
          console.error('删除帖子失败', err);
          wx.showToast({ title: errorMessage(err, '删除失败，请重试'), icon: 'none' });
        });

      } else if (res.cancel) {
        console.log('用户点击取消');
        wx.showToast({
          title: '取消删除',
          icon: 'none'
        });
      }
    }
  });
}
}
