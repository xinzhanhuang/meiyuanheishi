const themeService = require('../../../utils/theme');
const userService = require('../../../services/user-service');

const APPEARANCE_OPTIONS = [
  { key: 'light', name: '浅色模式' }
];

Page({
  data: {
    themeStyle: '',
    currentTheme: {},
    presetThemes: [],
    showThemeDrawer: false,

    // 外观模式（锁定为浅色）
    appearanceMode: 'light',
    appearanceName: '浅色模式',
    appearanceOptions: APPEARANCE_OPTIONS,

    // 收到消息震动
    messageVibrate: true,

    // 本地存储占用
    cacheSizeText: '0 KB',

    // 小程序版本号
    appVersion: '2.0.0-rc.2'
  },

  onLoad() {
    this.initSettings();
  },

  onShow() {
    this.refreshThemeAndAppearance();
    this.calculateStorageSize();
  },

  initSettings() {
    // 1. 初始化外观与主题
    const currentTheme = themeService.getCurrentTheme();
    const appearanceMode = themeService.getAppearanceMode();
    const activeOpt = APPEARANCE_OPTIONS.find(o => o.key === appearanceMode) || APPEARANCE_OPTIONS[0];

    // 2. 初始化收到消息震动开关
    let messageVibrate = true;
    try {
      const stored = wx.getStorageSync('messageVibrate');
      if (stored === false) {
        messageVibrate = false;
      }
    } catch (_) {}

    this.setData({
      currentTheme,
      presetThemes: themeService.PRESET_THEMES || [],
      appearanceMode,
      appearanceName: activeOpt.name,
      messageVibrate,
      themeStyle: themeService.getThemeCssVariables(currentTheme)
    });

    themeService.applyThemeToPage(this);
    this.calculateStorageSize();
  },

  refreshThemeAndAppearance() {
    const currentTheme = themeService.getCurrentTheme();
    const appearanceMode = themeService.getAppearanceMode();
    const activeOpt = APPEARANCE_OPTIONS.find(o => o.key === appearanceMode) || APPEARANCE_OPTIONS[0];

    this.setData({
      currentTheme,
      appearanceMode,
      appearanceName: activeOpt.name,
      themeStyle: themeService.getThemeCssVariables(currentTheme)
    });
    themeService.applyThemeToPage(this);
  },

  // 1. 外观模式（已统一锁定浅色，优雅提示）
  onAppearanceChange() {
    this.setData({
      appearanceMode: 'light',
      appearanceName: '浅色模式'
    });
    wx.showToast({
      title: '当前已锁定纯粹浅色模式',
      icon: 'none'
    });
  },

  // 2. 主题调色盘抽屉控制
  openThemeDrawer() {
    this.setData({ showThemeDrawer: true });
  },

  closeThemeDrawer() {
    this.setData({ showThemeDrawer: false });
  },

  selectTheme(e) {
    const themeId = e.currentTarget.dataset.id;
    if (!themeId) return;

    const newTheme = themeService.setTheme(themeId);
    this.setData({
      currentTheme: newTheme,
      themeStyle: themeService.getThemeCssVariables(newTheme),
      showThemeDrawer: false
    });

    wx.showToast({
      title: `已应用「${newTheme.name}」`,
      icon: 'success',
      duration: 1500
    });
  },

  // 3. 收到消息震动开关
  onToggleMessageVibrate(e) {
    const checked = !!e.detail.value;
    try {
      wx.setStorageSync('messageVibrate', checked);
    } catch (_) {}

    this.setData({ messageVibrate: checked });

    if (checked) {
      try {
        wx.vibrateShort({ type: 'light' });
      } catch (_) {}
    }

    wx.showToast({
      title: checked ? '已开启消息震动' : '已关闭消息震动',
      icon: 'none'
    });
  },

  // 4. 计算本地缓存占用
  calculateStorageSize() {
    try {
      if (typeof wx.getStorageInfoSync === 'function') {
        const info = wx.getStorageInfoSync();
        const kb = info.currentSize || 0;
        let text = `${kb} KB`;
        if (kb >= 1024) {
          text = `${(kb / 1024).toFixed(1)} MB`;
        }
        this.setData({ cacheSizeText: text });
      }
    } catch (_) {
      this.setData({ cacheSizeText: '未知' });
    }
  },

  // 清理本地缓存 (保留账号与关键设置)
  handleClearStorage() {
    const that = this;
    wx.showModal({
      title: '清理缓存',
      content: '将清理本地临时图片、页面缓存与草稿数据，不影响您的账号登录态与主题设置。是否继续？',
      confirmText: '清理',
      confirmColor: '#DC2626',
      cancelText: '取消',
      success(res) {
        if (!res.confirm) return;

        wx.showLoading({ title: '清理中...' });
        try {
          // 白名单保护项 (身份、会话、核心外观与系统配置)
          const protectedKeys = [
            'openId',
            'userInfo',
            'cached_user_profile',
            'userHomeSchoolId',
            'activeIdentityId',
            'adminRole',
            'settingThemeType',
            'app_theme_id',
            'messageVibrate',
            'currentSchoolId',
            'sysInfo',
            'subscriptionsSetting',
            'showPersonalInfo',
            'showIdOnProfile',
            'ADD-MYAPP'
          ];
          const backup = {};
          protectedKeys.forEach(k => {
            try {
              const val = wx.getStorageSync(k);
              if (val !== undefined && val !== '') {
                backup[k] = val;
              }
            } catch (_) {}
          });

          // 执行清除
          wx.clearStorageSync();

          // 恢复关键凭据
          Object.keys(backup).forEach(k => {
            try {
              wx.setStorageSync(k, backup[k]);
            } catch (_) {}
          });

          that.calculateStorageSize();
          wx.hideLoading();
          wx.showToast({
            title: '缓存已清理',
            icon: 'success'
          });
        } catch (err) {
          wx.hideLoading();
          wx.showToast({
            title: '清理失败，请重试',
            icon: 'none'
          });
        }
      }
    });
  },

  // 5. 检查更新
  handleCheckUpdate() {
    if (typeof wx.getUpdateManager !== 'function') {
      wx.showToast({ title: '已是最新版本', icon: 'success' });
      return;
    }

    const updateManager = wx.getUpdateManager();
    wx.showLoading({ title: '检查更新中...' });

    updateManager.onCheckForUpdate(res => {
      wx.hideLoading();
      if (res.hasUpdate) {
        updateManager.onUpdateReady(() => {
          wx.showModal({
            title: '更新提示',
            content: '新版本已经准备好，是否重启小程序体验？',
            success(modalRes) {
              if (modalRes.confirm) {
                updateManager.applyUpdate();
              }
            }
          });
        });
        updateManager.onUpdateFailed(() => {
          wx.showModal({
            title: '更新失败',
            content: '新版本下载失败，请检查网络或稍后重试',
            showCancel: false
          });
        });
      } else {
        wx.showToast({
          title: '已是最新版本',
          icon: 'success'
        });
      }
    });
  },

  // 6. 退出登录
  handleLogout() {
    wx.showModal({
      title: '退出登录',
      content: '退出登录后，需重新授权或验证才能使用个人主页与发布功能。确定退出？',
      confirmText: '退出',
      confirmColor: '#DC2626',
      cancelText: '取消',
      success(res) {
        if (!res.confirm) return;

        try {
          const app = getApp();
          if (app && typeof app.clearCurrentUser === 'function') {
            app.clearCurrentUser();
          } else if (app) {
            app.userInfo = null;
          }
          wx.removeStorageSync('userInfo');
          wx.removeStorageSync('cached_user_profile');
          wx.removeStorageSync('user_profile');
          wx.removeStorageSync('userHomeSchoolId');
          wx.removeStorageSync('activeIdentityId');
          wx.removeStorageSync('badgeCount');
          wx.removeStorageSync('local_audit_fail_notices');
          wx.removeStorageSync('adminRole');
        } catch (_) {}

        wx.showToast({
          title: '已退出登录',
          icon: 'success',
          duration: 1200
        });

        setTimeout(() => {
          wx.navigateBack({ delta: 1 });
        }, 1200);
      }
    });
  },

  // 7. 注销账号 (合规要求：高危操作二次确认 + 云端彻底删除账号数据 + 清理本地全部缓存)
  handleDeleteAccount() {
    wx.showModal({
      title: '注销账号警告',
      content: '注销账号是不可逆操作！\n注销后，您在集美Hi市发布的帖子、派单、评论与收藏等所有资产记录将被永久注销且无法恢复。是否确认申请注销？',
      confirmText: '确认注销',
      confirmColor: '#DC2626',
      cancelText: '再想想',
      success(res) {
        if (!res.confirm) return;

        // 二次确认（微信 showModal 规定 confirmText 最多 4 个字）
        wx.showModal({
          title: '最终确认',
          content: '请再次确认：您是否放弃本账号的一切权益并立即注销？',
          confirmText: '确定注销',
          confirmColor: '#DC2626',
          cancelText: '取消',
          success: async (finalRes) => {
            if (!finalRes.confirm) return;

            wx.showLoading({ title: '注销处理中...', mask: true });
            try {
              const delRes = await userService.runUserAction('deleteAccount', {});
              if (!delRes || !delRes.success) {
                wx.hideLoading();
                wx.showToast({
                  title: (delRes && delRes.errMsg) || '注销失败，请重试',
                  icon: 'none',
                  duration: 2500
                });
                return;
              }

              try {
                const app = getApp();
                if (app && typeof app.clearCurrentUser === 'function') {
                  app.clearCurrentUser();
                } else if (app) {
                  app.userInfo = null;
                  app.homeSchoolId = '';
                  app.mainSchoolId = '';
                }
                if (userService && typeof userService.setCachedSelfContact === 'function') {
                  userService.setCachedSelfContact('');
                }
                if (userService && typeof userService.bindCurrentUser === 'function') {
                  userService.bindCurrentUser('');
                }
                wx.clearStorageSync();
              } catch (_) {}

              wx.hideLoading();
              wx.showModal({
                title: '注销成功',
                content: '您的账号及云端与本地关联信息已彻底注销。感谢您曾使用集美Hi市。',
                showCancel: false,
                confirmText: '我知道了',
                success() {
                  wx.reLaunch({
                    url: '/pages/index/index'
                  });
                }
              });
            } catch (err) {
              wx.hideLoading();
              console.error('[settings] 注销账号失败:', err);
              wx.showToast({
                title: (err && err.message) || '网络异常，注销失败',
                icon: 'none',
                duration: 2500
              });
            }
          }
        });
      }
    });
  },

  noop() {}
});
