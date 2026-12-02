/**
 * miniprogram/components/custom-modal/custom-modal.js
 * 集美Hi市 2.0 全局统一自定义弹窗组件
 */
const themeService = require('../../utils/theme');

Component({
  properties: {},

  data: {
    visible: false,
    animateShow: false,
    isDark: false,
    mode: 'modal', // 'modal' | 'actionSheet' | 'drawer'

    // Modal 参数
    title: '',
    content: '',
    imageUrl: '',
    showCancel: true,
    cancelText: '取消',
    confirmText: '确定',
    cancelColor: '',
    confirmColor: '',
    isDanger: false,
    editable: false,
    placeholderText: '',
    inputValue: '',

    // ActionSheet 参数
    itemList: [],
    itemColor: '',

    // Drawer 参数
    showDrawerFooter: false,
    showClose: true,
    tapClose: false,

    // 回调钩子
    _resolve: null,
    _reject: null
  },

  lifetimes: {
    attached() {
      this.syncTheme();
    }
  },

  pageLifetimes: {
    show() {
      this.syncTheme();
    }
  },

  methods: {
    noop() {},

    _clearCloseTimer() {
      if (this._closeTimer) {
        clearTimeout(this._closeTimer);
        this._closeTimer = null;
      }
    },

    _nextSession() {
      this._clearCloseTimer();
      this._sessionToken = (this._sessionToken || 0) + 1;
      return this._sessionToken;
    },

    async _resolveCloudUrl(rawUrl) {
      if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.startsWith('cloud://')) {
        return rawUrl || '';
      }
      try {
        if (typeof wx !== 'undefined' && wx.cloud && typeof wx.cloud.getTempFileURL === 'function') {
          const res = await wx.cloud.getTempFileURL({ fileList: [rawUrl] });
          if (res && res.fileList && res.fileList[0] && res.fileList[0].tempFileURL) {
            return res.fileList[0].tempFileURL;
          }
        }
      } catch (err) {
        console.warn('[custom-modal] getTempFileURL error:', err);
      }
      return rawUrl;
    },

    syncTheme() {
      try {
        const isDark = Boolean(themeService && typeof themeService.isDarkMode === 'function' && themeService.isDarkMode());
        this.setData({ isDark });
      } catch (_) {}
    },

    /**
     * 打开对话框 (Modal 模式)
     */
    openModal(options = {}) {
      this.syncTheme();
      const currentSession = this._nextSession();
      return new Promise((resolve, reject) => {
        const defaultConfirmColor = this.data.isDark ? '#60a5fa' : '#384f8f';
        const defaultCancelColor = this.data.isDark ? '#9ca3af' : '#6b7280';
        const rawImageUrl = options.imageUrl || options.image || '';
        const isCloudUrl = typeof rawImageUrl === 'string' && rawImageUrl.startsWith('cloud://');

        // 如果是 cloud:// 开头，初始设为空字符串，避免小程序渲染层在自定义组件内拼接相对路径引发 500
        const initialImageUrl = isCloudUrl ? '' : rawImageUrl;

        this.setData({
          visible: true,
          mode: 'modal',
          title: options.title || '',
          content: options.content || '',
          imageUrl: initialImageUrl,
          showCancel: options.showCancel !== false,
          cancelText: options.cancelText || '取消',
          confirmText: options.confirmText || '确定',
          cancelColor: options.cancelColor || defaultCancelColor,
          confirmColor: options.confirmColor || (options.isDanger ? '#ef4444' : defaultConfirmColor),
          isDanger: Boolean(options.isDanger || (options.confirmColor && (options.confirmColor.includes('#DC') || options.confirmColor.includes('red') || options.confirmColor.includes('#ef') || options.confirmColor.includes('#e53e3e')))),
          editable: Boolean(options.editable),
          placeholderText: options.placeholderText || '请输入内容',
          inputValue: options.inputValue || '',
          _resolve: resolve,
          _reject: reject
        }, () => {
          setTimeout(() => {
            this.setData({ animateShow: true });
          }, 30);

          if (isCloudUrl) {
            this._resolveCloudUrl(rawImageUrl).then(realUrl => {
              if (this.data.visible && this._sessionToken === currentSession) {
                this.setData({ imageUrl: realUrl });
              }
            }).catch(() => {
              if (this.data.visible && this._sessionToken === currentSession) {
                this.setData({ imageUrl: rawImageUrl });
              }
            });
          }
        });
      });
    },

    /**
     * 打开操作菜单 (ActionSheet 模式)
     */
    openActionSheet(options = {}) {
      this.syncTheme();
      this._nextSession();
      return new Promise((resolve, reject) => {
        const rawList = Array.isArray(options.itemList) ? options.itemList : [];
        const itemList = rawList.map(item => {
          if (typeof item === 'string') {
            const isDanger = item === '违规删除' || item === '举报' || item.includes('违规') || item.includes('举报') || item.includes('封禁') || item.includes('禁言');
            return { name: item, danger: isDanger };
          }
          if (item && typeof item === 'object') {
            const name = item.name || item.text || '';
            const isDanger = Boolean(item.danger || item.isDanger || item.type === 'warn' || name === '违规删除' || name === '举报' || name.includes('违规') || name.includes('举报'));
            return {
              ...item,
              name,
              danger: isDanger
            };
          }
          return { name: String(item || ''), danger: false };
        });
        this.setData({
          visible: true,
          mode: 'actionSheet',
          title: options.title || '',
          itemList: itemList,
          itemColor: options.itemColor || '',
          showCancel: options.showCancel !== false,
          cancelText: options.cancelText || '取消',
          _resolve: resolve,
          _reject: reject
        }, () => {
          setTimeout(() => {
            this.setData({ animateShow: true });
          }, 30);
        });
      });
    },

    /**
     * 打开半屏抽屉 (Drawer 模式)
     */
    openDrawer(options = {}) {
      this.syncTheme();
      const currentSession = this._nextSession();
      return new Promise((resolve, reject) => {
        const rawImageUrl = options.imageUrl || options.image || '';
        const isCloudUrl = typeof rawImageUrl === 'string' && rawImageUrl.startsWith('cloud://');
        const initialImageUrl = isCloudUrl ? '' : rawImageUrl;

        this.setData({
          visible: true,
          mode: 'drawer',
          title: options.title || '',
          content: options.content || '',
          imageUrl: initialImageUrl,
          showClose: options.showClose !== false && Boolean(options.showClose),
          showDrawerFooter: Boolean(options.showFooter || options.showDrawerFooter),
          showCancel: options.showCancel !== false,
          cancelText: options.cancelText || '关闭',
          confirmText: options.confirmText || '确定',
          _resolve: resolve,
          _reject: reject
        }, () => {
          setTimeout(() => {
            this.setData({ animateShow: true });
          }, 30);

          if (isCloudUrl) {
            this._resolveCloudUrl(rawImageUrl).then(realUrl => {
              if (this.data.visible && this._sessionToken === currentSession) {
                this.setData({ imageUrl: realUrl });
              }
            }).catch(() => {
              if (this.data.visible && this._sessionToken === currentSession) {
                this.setData({ imageUrl: rawImageUrl });
              }
            });
          }
        });
      });
    },

    /**
     * 快捷打开极简纯净半屏图片/二维码抽屉 (无标题、无提示文字、无关闭按钮、无操作底栏，顶部单小横杠，轻触遮罩关闭)
     * @param {string} imageUrl 图片链接或 cloud:// FileID
     */
    openImageDrawer(imageUrl) {
      return this.openDrawer({
        title: '',
        content: '',
        imageUrl: imageUrl,
        showClose: false,
        showFooter: false
      });
    },

    onInput(e) {
      this.setData({ inputValue: e.detail.value });
    },

    onConfirm() {
      const resolve = this.data._resolve;
      const content = this.data.inputValue;
      this.close({ confirm: true, cancel: false, content });
      if (resolve) {
        resolve({ confirm: true, cancel: false, content });
      }
      this.triggerEvent('confirm', { content });
    },

    onCancel() {
      const resolve = this.data._resolve;
      this.close({ confirm: false, cancel: true });
      if (resolve) {
        resolve({ confirm: false, cancel: true });
      }
      this.triggerEvent('cancel');
    },

    onTapMask() {
      // 点击遮罩默认行为：等同于取消
      this.onCancel();
    },

    onSelectSheetItem(e) {
      const index = Number(e.currentTarget.dataset.index);
      const resolve = this.data._resolve;
      this.close({ tapIndex: index });
      if (resolve) {
        resolve({ tapIndex: index });
      }
      this.triggerEvent('select', { tapIndex: index });
    },

    close(result) {
      const session = this._sessionToken;
      this.setData({ animateShow: false });
      this._clearCloseTimer();
      this._closeTimer = setTimeout(() => {
        this._closeTimer = null;
        if (this._sessionToken === session) {
          this.setData({
            visible: false,
            _resolve: null,
            _reject: null
          });
        }
      }, 220);
    }
  }
});
