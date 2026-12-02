/**
 * miniprogram/utils/ui-modal.js
 * 集美Hi市 2.0 全局统一弹窗调度与拦截管理服务 (Global UI Modal Service)
 * 恪守 KISS 原则，提供中心化弹窗调度、全局 API 代理与无缝深浅色自适应。
 */
const themeService = require('./theme');

// 保存微信底层原生 API 备份（用于极端无上下文情况下的安全降级）
let _nativeShowModal = null;
let _nativeShowActionSheet = null;
let _proxyInstalled = false;

if (typeof wx !== 'undefined') {
  if (typeof wx.showModal === 'function' && !_nativeShowModal) {
    _nativeShowModal = wx.showModal.bind(wx);
  }
  if (typeof wx.showActionSheet === 'function' && !_nativeShowActionSheet) {
    _nativeShowActionSheet = wx.showActionSheet.bind(wx);
  }
}

/**
 * 获取当前栈顶活跃的页面实例
 */
function getActivePage() {
  if (typeof getCurrentPages !== 'function') return null;
  try {
    const pages = getCurrentPages();
    if (Array.isArray(pages) && pages.length > 0) {
      return pages[pages.length - 1];
    }
  } catch (_) {}
  return null;
}

/**
 * 获取当前页面上的统一自定义弹窗组件实例
 */
function getCustomModalComponent(page) {
  const p = page || getActivePage();
  if (!p || typeof p.selectComponent !== 'function') return null;
  try {
    return p.selectComponent('#custom-modal') || p.selectComponent('.custom-modal');
  } catch (_) {}
  return null;
}

/**
 * 统一居中对话框 (showModal)
 * 支持 callback (success/fail/complete) 与 Promise 双模式
 */
function showModal(options = {}) {
  const opts = Object.assign({}, options);
  const isDark = Boolean(themeService && typeof themeService.isDarkMode === 'function' && themeService.isDarkMode());
  const modalComp = getCustomModalComponent();

  // 1. 如果当前活跃页面已挂载自定义统一弹窗组件，优先使用自定义弹窗（100% 变黑）
  if (modalComp && typeof modalComp.openModal === 'function') {
    return modalComp.openModal(opts).then(res => {
      if (typeof opts.success === 'function') {
        opts.success(res);
      }
      if (typeof opts.complete === 'function') {
        opts.complete(res);
      }
      return res;
    }).catch(err => {
      if (typeof opts.fail === 'function') {
        opts.fail(err);
      }
      if (typeof opts.complete === 'function') {
        opts.complete(err);
      }
      throw err;
    });
  }

  // 2. 安全降级回退：使用原生 API，并针对深浅色做自适应优化
  if (_nativeShowModal) {
    const nativeOpts = Object.assign({}, opts);
    if (isDark && !nativeOpts.confirmColor) {
      nativeOpts.confirmColor = '#60a5fa';
    }
    return new Promise((resolve, reject) => {
      nativeOpts.success = (res) => {
        if (typeof opts.success === 'function') opts.success(res);
        if (typeof opts.complete === 'function') opts.complete(res);
        resolve(res);
      };
      nativeOpts.fail = (err) => {
        if (typeof opts.fail === 'function') opts.fail(err);
        if (typeof opts.complete === 'function') opts.complete(err);
        reject(err);
      };
      _nativeShowModal(nativeOpts);
    });
  }

  return Promise.resolve({ confirm: false, cancel: true });
}

/**
 * 统一底部操作菜单 (showActionSheet)
 * 支持 callback 与 Promise
 */
function showActionSheet(options = {}) {
  const opts = Object.assign({}, options);
  const isDark = Boolean(themeService && typeof themeService.isDarkMode === 'function' && themeService.isDarkMode());
  const modalComp = getCustomModalComponent();

  // 1. 如果当前活跃页面已挂载自定义统一弹窗组件，优先使用自定义底部操作菜单（100% 变黑）
  if (modalComp && typeof modalComp.openActionSheet === 'function') {
    return modalComp.openActionSheet(opts).then(res => {
      if (typeof opts.success === 'function') {
        opts.success(res);
      }
      if (typeof opts.complete === 'function') {
        opts.complete(res);
      }
      return res;
    }).catch(err => {
      if (typeof opts.fail === 'function') {
        opts.fail(err);
      }
      if (typeof opts.complete === 'function') {
        opts.complete(err);
      }
      throw err;
    });
  }

  // 2. 安全降级回退
  if (_nativeShowActionSheet) {
    const nativeOpts = Object.assign({}, opts);
    if (isDark && !nativeOpts.itemColor) {
      nativeOpts.itemColor = '#f3f4f6';
    }
    return new Promise((resolve, reject) => {
      nativeOpts.success = (res) => {
        if (typeof opts.success === 'function') opts.success(res);
        if (typeof opts.complete === 'function') opts.complete(res);
        resolve(res);
      };
      nativeOpts.fail = (err) => {
        if (typeof opts.fail === 'function') opts.fail(err);
        if (typeof opts.complete === 'function') opts.complete(err);
        reject(err);
      };
      _nativeShowActionSheet(nativeOpts);
    });
  }

  return Promise.resolve({ tapIndex: -1 });
}

/**
 * 统一半屏抽屉 (showDrawer)
 */
function showDrawer(options = {}) {
  const opts = Object.assign({}, options);
  const modalComp = getCustomModalComponent();

  if (modalComp && typeof modalComp.openDrawer === 'function') {
    return modalComp.openDrawer(opts).then(res => {
      if (typeof opts.success === 'function') opts.success(res);
      if (typeof opts.complete === 'function') opts.complete(res);
      return res;
    }).catch(err => {
      if (typeof opts.fail === 'function') opts.fail(err);
      if (typeof opts.complete === 'function') opts.complete(err);
      throw err;
    });
  }

  return Promise.resolve({ confirm: false, cancel: true });
}

/**
 * 全局统一拦截代理挂载器 (一处挂载，全网生效)
 * 将全局 wx.showModal 和 wx.showActionSheet 接入统一管理系统
 */
function installGlobalModalProxy() {
  const globalObj = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : null));
  if (!globalObj) return;
  if (!globalObj.wx) {
    globalObj.wx = {};
  }
  const targetWx = globalObj.wx;

  if (typeof targetWx.showModal === 'function' && !_nativeShowModal) {
    _nativeShowModal = targetWx.showModal.bind(targetWx);
  }
  targetWx._nativeShowModal = _nativeShowModal;
  targetWx.showModal = function (options) {
    return showModal(options);
  };

  if (typeof targetWx.showActionSheet === 'function' && !_nativeShowActionSheet) {
    _nativeShowActionSheet = targetWx.showActionSheet.bind(targetWx);
  }
  targetWx._nativeShowActionSheet = _nativeShowActionSheet;
  targetWx.showActionSheet = function (options) {
    return showActionSheet(options);
  };

  _proxyInstalled = true;
}

module.exports = {
  showModal,
  showActionSheet,
  showDrawer,
  installGlobalModalProxy,
  getActivePage,
  getCustomModalComponent
};
