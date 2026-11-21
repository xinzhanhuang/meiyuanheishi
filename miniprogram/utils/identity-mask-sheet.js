const identityService = require('../services/identity-service');
const { errorMessage } = require('./cloud-call');

/**
 * 统一身份/马甲切换抽屉与新建马甲弹窗公共交互模块
 * 供 pages/plate2/plate2、pages/post/post、pages/user-home/user-home 复用
 */
function createIdentityMaskMethods(options = {}) {
  const {
    getApp = () => (typeof global !== 'undefined' && global.getApp ? global.getApp() : {}),
    pageName = 'page',
    isOrderMode = () => false,
    beforeOpenSheet = null,
    getOpenSheetExtraData = () => ({}),
    onSelectIdentityCustom = null,
    closeSheetOnCreate = true,
    createSuccessToast = '创建成功并已切换',
    onAfterDeleteMask = null
  } = options;

  return {
    loadIdentityState() {
      const app = getApp();
      const { primary, masks, all } = identityService.buildIdentities(app && app.userInfo);
      if (isOrderMode(this)) {
        this.setData({
          activeIdentity: primary,
          identityList: all,
          primaryIdentity: primary,
          maskList: masks
        });
        return;
      }
      const activeIdentity = identityService.getActiveIdentity();
      this.setData({
        activeIdentity: activeIdentity || primary,
        identityList: all,
        primaryIdentity: primary,
        maskList: masks
      });
    },

    syncIdentitiesQuietly() {
      if (typeof identityService !== 'undefined' && typeof identityService.fetchMyIdentities === 'function') {
        identityService.fetchMyIdentities(false).then(() => {
          if (!this._isPageUnloaded && typeof this.loadIdentityState === 'function') {
            this.loadIdentityState();
          }
        }).catch(() => {});
      }
    },

    openIdentitySheet() {
      const t0 = Date.now();
      if (isOrderMode(this)) {
        wx.showToast({ title: '派单必须使用主号身份', icon: 'none' });
        return;
      }
      if (typeof this.checkFullLogin === 'function' && !this.checkFullLogin()) return;
      if (typeof beforeOpenSheet === 'function' && beforeOpenSheet.call(this) === false) return;

      if (typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
        try { wx.hideKeyboard(); } catch (_) {}
      }

      const app = getApp();
      const activeIdentity = identityService.getActiveIdentity();
      const { primary, masks, all } = identityService.buildIdentities(app && app.userInfo);
      const t1 = Date.now();

      this._identitySheetOpenCount = (this._identitySheetOpenCount || 0) + 1;
      const openCount = this._identitySheetOpenCount;
      const isFirstOpen = openCount === 1;

      const t2 = Date.now();
      const extraPatch = typeof getOpenSheetExtraData === 'function' ? (getOpenSheetExtraData.call(this) || {}) : {};
      this.setData(Object.assign({
        showIdentitySheet: true,
        activeIdentity: activeIdentity || primary,
        identityList: all,
        primaryIdentity: primary,
        maskList: masks
      }, extraPatch), () => {
        const t3 = Date.now();
        console.log(`[PERF][${pageName}][openIdentitySheet]`, {
          page: pageName,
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
        });
      });

      identityService.fetchMyIdentities().then(() => {
        if (!this.data.showIdentitySheet) return;
        const latestActive = identityService.getActiveIdentity();
        const { primary: p, masks: m, all: a } = identityService.buildIdentities(app && app.userInfo);
        const currentMasksJson = JSON.stringify(this.data.maskList || []);
        const newMasksJson = JSON.stringify(m || []);
        const currentActiveId = this.data.activeIdentity && this.data.activeIdentity.identityId;
        const latestActiveId = latestActive && latestActive.identityId;

        if (currentMasksJson !== newMasksJson || currentActiveId !== latestActiveId) {
          this.setData({
            activeIdentity: latestActive || p,
            identityList: a,
            primaryIdentity: p,
            maskList: m
          });
        }
      }).catch(e => {
        console.warn(`[${pageName}] 后台静默刷新马甲列表失败（使用本地缓存降级）:`, e);
      });
    },

    closeIdentitySheet() {
      this.setData({ showIdentitySheet: false });
    },

    selectIdentity(e) {
      const identityId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.identityId;
      if (!identityId) return;
      if (typeof onSelectIdentityCustom === 'function') {
        return onSelectIdentityCustom.call(this, identityId);
      }
      const app = getApp();
      identityService.setActiveIdentityId(identityId);
      const { primary, masks, all } = identityService.buildIdentities(app && app.userInfo);
      const target = all.find(item => item.identityId === identityId) || primary;
      this.setData({
        activeIdentity: target,
        identityList: all,
        primaryIdentity: primary,
        maskList: masks,
        showIdentitySheet: false
      });
      wx.showToast({
        title: '已切换为 ' + (target ? target.nickname : ''),
        icon: 'none',
        duration: 1500
      });
    },

    openCreateMaskModal() {
      if (this.data.maskList && this.data.maskList.length >= 2) {
        wx.showToast({ title: '最多只能创建2个马甲', icon: 'none' });
        return;
      }
      const setup = identityService.getRandomEmojiSetup();
      this.setData({
        showCreateMaskModal: true,
        selectedEmoji: setup.emoji,
        selectedEmojiBg: setup.bg,
        newMaskNickname: setup.nickname,
        newMaskAvatar: setup.avatar,
        isCustomMaskAvatar: false,
        emojiPickerList: identityService.EMOJI_LIST,
        createMaskLoading: false
      });
    },

    chooseCustomMaskAvatar() {
      const that = this;
      const doUpload = (tempFilePath, fileSize = 0) => {
        if (!tempFilePath) return;
        if (fileSize > 8 * 1024 * 1024) {
          wx.showToast({ title: '动图或图片大小不能超过8MB', icon: 'none' });
          return;
        }
        wx.showLoading({ title: '上传头像中...', mask: true });
        let ext = 'png';
        const dotIdx = tempFilePath.lastIndexOf('.');
        if (dotIdx !== -1) {
          ext = tempFilePath.slice(dotIdx + 1).toLowerCase();
        }
        const cloudPath = 'userphoto/mask_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.' + ext;
        wx.cloud.uploadFile({
          cloudPath: cloudPath,
          filePath: tempFilePath,
          success: res => {
            wx.hideLoading();
            const fileID = res.fileID;
            that.setData({
              newMaskAvatar: fileID,
              isCustomMaskAvatar: true
            });
            wx.showToast({ title: '头像已就绪', icon: 'success', duration: 1200 });
          },
          fail: err => {
            wx.hideLoading();
            console.error('上传马甲头像失败:', err);
            wx.showToast({ title: '头像上传失败，请重试', icon: 'none' });
          }
        });
      };

      if (wx.chooseMedia) {
        wx.chooseMedia({
          count: 1,
          mediaType: ['image'],
          sizeType: ['original'], // 原图模式，保护动图 GIF 帧不被系统二次压缩
          sourceType: ['album', 'camera'],
          success: res => {
            const file = res.tempFiles && res.tempFiles[0];
            const tempFilePath = (file && file.tempFilePath) || '';
            const size = (file && file.size) || 0;
            doUpload(tempFilePath, size);
          }
        });
      } else if (wx.chooseImage) {
        wx.chooseImage({
          count: 1,
          sizeType: ['original'],
          sourceType: ['album', 'camera'],
          success: res => {
            const tempFilePath = (res.tempFilePaths && res.tempFilePaths[0]) || '';
            doUpload(tempFilePath);
          }
        });
      }
    },

    randomizeMaskEmoji() {
      const setup = identityService.getRandomEmojiSetup();
      this.setData({
        selectedEmoji: setup.emoji,
        selectedEmojiBg: setup.bg,
        newMaskNickname: setup.nickname,
        newMaskAvatar: setup.avatar,
        isCustomMaskAvatar: false
      });
    },

    selectEmoji(e) {
      const emoji = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.emoji;
      if (!emoji) return;
      const avatar = identityService.generateEmojiAvatar(emoji, this.data.selectedEmojiBg);
      this.setData({
        selectedEmoji: emoji,
        newMaskAvatar: avatar,
        isCustomMaskAvatar: false
      });
    },

    closeCreateMaskModal() {
      this.setData({ showCreateMaskModal: false, createMaskLoading: false });
    },

    onMaskNicknameInput(e) {
      this.setData({ newMaskNickname: (e.detail.value || '').slice(0, 10) });
    },

    async submitCreateMask() {
      const nickname = (this.data.newMaskNickname || '').trim().slice(0, 10);
      if (!nickname) {
        wx.showToast({ title: '请填写马甲昵称', icon: 'none' });
        return;
      }
      if (nickname.length > 10) {
        wx.showToast({ title: '马甲昵称不能超过10个字', icon: 'none' });
        return;
      }
      this.setData({ createMaskLoading: true });
      try {
        wx.showLoading({ title: '创建中...', mask: true });
        const res = await identityService.createMask(nickname, this.data.newMaskAvatar);
        wx.hideLoading();
        const app = getApp();
        if (app && app.userInfo) {
          if (res && res.masks) {
            app.userInfo.masks = res.masks;
          } else if (res && res.mask && !Array.isArray(app.userInfo.masks)) {
            app.userInfo.masks = [res.mask];
          }
        }
        this.loadIdentityState();
        const patch = {
          showCreateMaskModal: false,
          createMaskLoading: false
        };
        if (closeSheetOnCreate) {
          patch.showIdentitySheet = false;
        }
        this.setData(patch);
        wx.showToast({ title: createSuccessToast, icon: 'success' });
      } catch (err) {
        wx.hideLoading();
        this.setData({ createMaskLoading: false });
        wx.showToast({ title: errorMessage(err, '创建失败，请重试'), icon: 'none' });
      }
    },

    deleteMaskItem(e) {
      const identityId = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.identityId;
      if (!identityId) return;
      const that = this;
      wx.showModal({
        title: '提示',
        content: '确定要删除此马甲吗？',
        success: async (res) => {
          if (res.confirm) {
            try {
              wx.showLoading({ title: '删除中...', mask: true });
              await identityService.deleteMask(identityId);
              wx.hideLoading();
              if (typeof onAfterDeleteMask === 'function') {
                onAfterDeleteMask.call(that, identityId);
              }
              that.loadIdentityState();
              wx.showToast({ title: '已删除', icon: 'success' });
            } catch (err) {
              wx.hideLoading();
              wx.showToast({ title: errorMessage(err, '删除失败'), icon: 'none' });
            }
          }
        }
      });
    }
  };
}

module.exports = {
  createIdentityMaskMethods
};
