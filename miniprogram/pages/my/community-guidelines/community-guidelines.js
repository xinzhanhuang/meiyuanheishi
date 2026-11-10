const themeService = require('../../../utils/theme');

Page({
  data: {
    themeStyle: ''
  },

  onLoad() {
    try {
      themeService.applyThemeToPage(this);
    } catch (_) {}
  },

  onShow() {
    try {
      themeService.applyThemeToPage(this);
    } catch (_) {}
  },

  // 支持用户点击复制官方反馈信息或申诉建议
  handleCopyContact() {
    wx.setClipboardData({
      data: '集美Hi市管理团队',
      success() {
        wx.showToast({
          title: '已复制',
          icon: 'success'
        });
      }
    });
  }
});
