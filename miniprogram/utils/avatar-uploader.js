/**
 * 统一头像与动图选择上传工具 (Avatar & GIF Uploader)
 * 
 * 核心特性：
 * 1. 强制启用 original 原图模式，避免微信底层二次压缩破坏 GIF 动图帧序列；
 * 2. 动态提取并保留原始文件扩展名 (.gif / .png / .jpg 等)，确保云端 CDN 正确识别 MIME 类型；
 * 3. 具备 8MB 体积安全防爆限制与友好的操作交互反馈。
 */

function uploadAvatarFile(tempFilePath, options = {}) {
  const {
    prefix = 'avatar_',
    folder = 'userphoto',
    maxSize = 8 * 1024 * 1024,
    loadingTitle = '上传头像中...',
    fileSize = 0
  } = options;

  return new Promise((resolve, reject) => {
    if (!tempFilePath) {
      return reject(new Error('未选择有效图片'));
    }
    if (fileSize > maxSize) {
      if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({ title: '动图或图片大小不能超过8MB', icon: 'none' });
      }
      return reject(new Error('FILE_TOO_LARGE'));
    }

    if (typeof wx !== 'undefined' && typeof wx.showLoading === 'function') {
      wx.showLoading({ title: loadingTitle, mask: true });
    }

    let ext = 'png';
    const cleanPath = String(tempFilePath).split('?')[0];
    const dotIdx = cleanPath.lastIndexOf('.');
    if (dotIdx !== -1) {
      const candidate = cleanPath.slice(dotIdx + 1).toLowerCase();
      if (/^[a-z0-9]{2,5}$/.test(candidate)) {
        ext = candidate;
      }
    }

    const cloudPath = `${folder}/${prefix}${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;

    if (typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud.uploadFile !== 'function') {
      if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') {
        wx.hideLoading();
      }
      return reject(new Error('wx.cloud.uploadFile 不可用'));
    }

    wx.cloud.uploadFile({
      cloudPath,
      filePath: tempFilePath,
      success: res => {
        if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') {
          wx.hideLoading();
        }
        resolve({ fileID: res.fileID, ext });
      },
      fail: err => {
        if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') {
          wx.hideLoading();
        }
        console.error('上传头像到云存储失败:', err);
        if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
          wx.showToast({ title: '头像上传失败，请重试', icon: 'none' });
        }
        reject(err);
      }
    });
  });
}

function chooseAndUploadAvatar(options = {}) {
  return new Promise((resolve, reject) => {
    const doUpload = (tempFilePath, fileSize = 0) => {
      uploadAvatarFile(tempFilePath, { ...options, fileSize }).then(resolve, reject);
    };

    if (typeof wx !== 'undefined' && typeof wx.chooseMedia === 'function') {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sizeType: ['original'], // 原图模式：绝不压缩，保护 GIF 动图完整性
        sourceType: ['album', 'camera'],
        success: res => {
          const file = res.tempFiles && res.tempFiles[0];
          const tempFilePath = (file && file.tempFilePath) || '';
          const size = (file && file.size) || 0;
          doUpload(tempFilePath, size);
        },
        fail: err => {
          if (err && err.errMsg && err.errMsg.includes('cancel')) {
            return resolve(null); // 用户主动取消选图，安全返回 null
          }
          reject(err);
        }
      });
    } else if (typeof wx !== 'undefined' && typeof wx.chooseImage === 'function') {
      wx.chooseImage({
        count: 1,
        sizeType: ['original'],
        sourceType: ['album', 'camera'],
        success: res => {
          const tempFilePath = (res.tempFilePaths && res.tempFilePaths[0]) || '';
          doUpload(tempFilePath);
        },
        fail: err => {
          if (err && err.errMsg && err.errMsg.includes('cancel')) {
            return resolve(null);
          }
          reject(err);
        }
      });
    } else {
      reject(new Error('当前环境不支持 chooseMedia / chooseImage'));
    }
  });
}

module.exports = {
  chooseAndUploadAvatar,
  uploadAvatarFile
};
