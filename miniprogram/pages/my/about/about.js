var app=getApp()
const configService = require('../../../services/config-service')
const userService = require('../../../services/user-service')
const themeService = require('../../../utils/theme')
Page({

  data: {
    about:"",
    ID:"",
  },
  onShow(){
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
  },
  onLoad(){
    wx.showLoading({
      title: '加载中...',
      mask:true
    })
    this.huoqu()
    this.setData({
      ID:app.userInfo._id,
      userphoto:app.userInfo.userinfo.userphoto,
      name:app.userInfo.userinfo.username,
      phone: ''
    })
    userService.getSelfContact().then(phone => this.setData({ phone })).catch(err => console.error('获取本人联系方式失败', err))
  },
  //复制邮箱
  fuzhi(e){
    //console.log(e.currentTarget.dataset.item)
    wx.setClipboardData({
      data: e.currentTarget.dataset.item,
      success (res) {
        console.log("成功")
      }
    })
  },
  //获取
  huoqu(){
    console.log(app.system1)
    if(app.system1==""||app.system1==undefined){
      //获取写入
      configService.getClientConfig()
      .then((config)=>{
        app.system1=config
        this.setData({
          about:config.system.about
        })
        wx.hideLoading({})
      }).catch(err => { console.error('获取关于配置失败', err); wx.hideLoading({}) })
    }else{
      this.setData({
        about:app.system1.system.about
      })
      wx.hideLoading({})
    }
  }
})
