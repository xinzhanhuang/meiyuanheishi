/**
 * 统一头像与轻量动图选择上传工具 (Avatar & GIF Uploader)
 *
 * 核心特性：
 * 1. 选图使用单选项 original（相册不展示“原图”勾选框，且避免微信把 GIF 转成静图），静图再经 wx.compressImage 压至 240px 宽、55 质量（约 10~35KB）；
 * 2. GIF 动图保留帧序列与 .gif 扩展名，但严格限制 <= 512KB，避免大 GIF 耗电与微信体验评分告警；
 * 3. 动态提取真实文件扩展名，确保云端 CDN 正确识别 MIME 类型。
 */

const DEFAULT_MAX_SIZE = 2 * 1024 * 1024; // 静态图最大 2MB
const DEFAULT_MAX_GIF_SIZE = 512 * 1024;  // GIF 动图最大 512KB

function extractExt(filePath) {
  let ext = 'png';
  const cleanPath = String(filePath || '').split('?')[0];
  const dotIdx = cleanPath.lastIndexOf('.');
  if (dotIdx !== -1) {
    const candidate = cleanPath.slice(dotIdx + 1).toLowerCase();
    if (/^[a-z0-9]{2,5}$/.test(candidate)) {
      ext = candidate;
    }
  }
  return ext;
}

function compressStaticAvatar(tempFilePath) {
  if (typeof wx === 'undefined' || typeof wx.compressImage !== 'function') {
    return Promise.resolve(tempFilePath);
  }
  return new Promise(resolve => {
    try {
      wx.compressImage({
        src: tempFilePath,
        quality: 55,
        compressedWidth: 240,
        success: res => resolve((res && res.tempFilePath) || tempFilePath),
        fail: () => resolve(tempFilePath)
      });
    } catch (_) {
      resolve(tempFilePath);
    }
  });
}

function uploadAvatarFile(tempFilePath, options = {}) {
  const {
    prefix = 'avatar_',
    folder = 'userphoto',
    maxSize = DEFAULT_MAX_SIZE,
    maxGifSize = DEFAULT_MAX_GIF_SIZE,
    loadingTitle = '上传头像中...',
    fileSize = 0
  } = options;

  return new Promise(async (resolve, reject) => {
    if (!tempFilePath) {
      return reject(new Error('未选择有效图片'));
    }

    const rawExt = extractExt(tempFilePath);
    const isGif = rawExt === 'gif';
    const limit = isGif ? maxGifSize : maxSize;

    if (fileSize > limit) {
      if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({
          title: isGif ? '动图头像不能超过512KB' : '头像图片大小不能超过2MB',
          icon: 'none'
        });
      }
      return reject(new Error('FILE_TOO_LARGE'));
    }

    if (typeof wx !== 'undefined' && typeof wx.showLoading === 'function') {
      wx.showLoading({ title: loadingTitle, mask: true });
    }

    // 静态头像压缩至 240px 宽轻量图；GIF 跳过二次压缩保留动画
    const finalFilePath = isGif ? tempFilePath : await compressStaticAvatar(tempFilePath);
    const ext = isGif ? 'gif' : extractExt(finalFilePath);
    const cloudPath = `${folder}/${prefix}${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;

    if (typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud.uploadFile !== 'function') {
      if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') {
        wx.hideLoading();
      }
      return reject(new Error('wx.cloud.uploadFile 不可用'));
    }

    wx.cloud.uploadFile({
      cloudPath,
      filePath: finalFilePath,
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
        sizeType: ['original'],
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
