const { DEFAULT_SCHOOL_ID } = require('../config/schools')

function getActiveSchoolId() {
  try {
    const app = typeof getApp === 'function' ? getApp() : null
    return app && typeof app.getCurrentSchoolId === 'function'
      ? app.getCurrentSchoolId()
      : ''
  } catch (error) {
    return ''
  }
}

const util = {
  API: 'http://localhost:3336/api/', 
  webSrc: 'http://localhost:8080/dist/#/dayin_wx',

  /**
   * 获取窗口大小
   */
  getWindowSize(that) {
    let pages = getCurrentPages(); // 当前页面
    // let beforePage = pages[pages.length - 2]; 
    wx.getSystemInfo({
      success: function (res) {
        that.setData({
          model: res.model,
          width: res.windowWidth,
          height: res.windowHeight,
          topHeight: res.statusBarHeight + 46,
          pageLength: pages.length
        })
      },
    })
  },
  login(cb){
    var that = this;
    wx.login({
      success(res) {
        that.post('wx/user/login', { js_code: res.code }, function (res) {
          if (res.code == 1) {
            wx.setStorageSync("user", res.data)
            wx.setStorageSync("token", res.token)
            cb(res)
          }
        })
      }
    })
  },
  //post请求
  post(url, data, success, fail) {
    this.http('POST', url, data, success, fail)
  },
  get(url, data, success, fail) {
    this.http('GET', url, data, success, fail)
  },

  http(method, url, data, success, fail) {
    //通用post接口实现方法
    var that = this;
    let _data = data || {};
    let _success = success || function (e) {
      console.log(e)
    };
    let _fail = fail || function (e) {
      console.log(e)
    };
    let _method = method || 'POST';
    let _header = {
      'content-type': 'application/x-www-form-urlencoded'
    };

    if (_method.toUpperCase() == 'GET') {
      _header = {
        'content-type': 'application/json'
      };
    }
    if (wx.getStorageSync("token")) {
      _header.token = wx.getStorageSync("token")
    }
    if (arguments.length == 2 && typeof _data == 'function') {
      _success = _data
    }
    wx.request({
      url: this.API + url,
      method: _method,
      header: _header,
      data: _data,
      success: function (res) {
        if (typeof _success == 'function' && res.statusCode != 404 && res.statusCode != 500 && res.statusCode != 400) {

         
          if (res.data.code != 101 && res.data.code != -1){
            if (res.data.code != 1) {
              wx.showToast({
                title: res.data.msg + '',
                icon: 'none'
              })
            }
            _success(res.data);
          }else{
            
            that.login(function(res){
              that.http(method, url, data, success, fail)
            })
          }
          
        } else {
          if (typeof _success != 'function') {}
          wx.showToast({
            title: '接口  错误 ' + res.statusCode,
            icon: 'none'
          })
        }
      },
      fail: function (res) {
        console.log(`======== 接口  请求失败 ========`);
        if (typeof _fail == 'function') {
          _fail(res);
        }
      }
    });
  },
  dateFormat(time, fmt) { //author: meizz 
    //console.log(time)
    let date = new Date(parseInt(time))
    //console.log(date)
    var o = {
      "M+": date.getMonth() + 1, //月份 
      "d+": date.getDate(), //日 
      "h+": date.getHours(), //小时 
      "m+": date.getMinutes(), //分 
      "s+": date.getSeconds(), //秒 
      "q+": Math.floor((date.getMonth() + 3) / 3), //季度 
      "S": date.getMilliseconds() //毫秒 
    };
    //console.log(o)
    if (/(y+)/.test(fmt)) fmt = fmt.replace(RegExp.$1, (date.getFullYear() + "").substr(4 - RegExp.$1.length));
    for (var k in o)
      if (new RegExp("(" + k + ")").test(fmt)) fmt = fmt.replace(RegExp.$1, (RegExp.$1.length == 1) ? (o[k]) : (("00" + o[k]).substr(("" + o[k]).length)));
    return fmt;
  },

  navTo(e) {
    let type = e.currentTarget.dataset.type
    let names = e.currentTarget.dataset.names
    let path = e.currentTarget.dataset.path
    let nav = 'navigateTo'
    if (type == 1) {
      nav = 'navigateTo'
    } else if (type == 2) {
      nav = 'redirectTo'
    } else if (type == 3) {
      nav = 'switchTab'
    }
    let url = path
    let _names = []
    if (names) {
      _names = names.split(',')
    }
    if (_names.length > 0) {
      url += '?'
      for (let i in _names) {
        if (i == 0) {
          url += _names[i] + '=' + e.currentTarget.dataset[_names[i]]
        } else {
          url += '&' + _names[i] + '=' + e.currentTarget.dataset[_names[i]]
        }
      }
    }
    wx[nav]({
      url: url,
    })
  },
  wxpay(msg, cb) {
    wx.requestPayment({
      timeStamp: msg.timestamp,
      nonceStr: msg.nonceStr,
      package: msg.package,
      signType: 'MD5',
      paySign: msg.paySign,
      success(res) {
        wx.showToast({
          title: '发布成功',
        })
        util.post('help/update/state', {
          state: 1,
          is_pay: 1,
          id: msg.oid
        }, function (res) {
          if (res.code == 1) {
            if (cb) {
              cb(true)
            } else {
              wx.redirectTo({
                url: '/pages/order/detail/detail?id=' + msg.oid,
              })
            }

          } else {
            if (cb) {
              cb(false)
            } else {
              wx.redirectTo({
                url: '/pages/order/detail/detail?id=' + msg.oid,
              })
            }
          }
        })
      },
      fail(res) {
        wx.showToast({
          title: '支付失败',
          icon: 'none'
        })
        if (cb) {
          cb(false)
        } else {
          wx.redirectTo({
            url: '/pages/order/detail/detail?id=' + msg.oid,
          })
        }
      }
    })
  },
  formatMsgTime(timespan) {
    var dateTime = new Date(timespan);
    var year = dateTime.getFullYear();
    var month = dateTime.getMonth() + 1;
    var day = dateTime.getDate();
    var hour = dateTime.getHours();
    var minute = dateTime.getMinutes();
    var second = dateTime.getSeconds();
    var now = new Date();
    var now_new = now.getTime(); //typescript转换写法

    var milliseconds = 0;
    var timeSpanStr;

    milliseconds = now_new - dateTime.getTime();

    if (milliseconds <= 1000 * 60 * 1) {
      timeSpanStr = '刚刚';
    } else if (1000 * 60 * 1 < milliseconds && milliseconds <= 1000 * 60 * 60) {
      timeSpanStr = Math.round((milliseconds / (1000 * 60))) + '分钟前';
    } else if (1000 * 60 * 60 * 1 < milliseconds && milliseconds <= 1000 * 60 * 60 * 24) {
      timeSpanStr = Math.round(milliseconds / (1000 * 60 * 60)) + '小时前';
    } else if (1000 * 60 * 60 * 24 < milliseconds && milliseconds <= 1000 * 60 * 60 * 24 * 15) {
      timeSpanStr = Math.round(milliseconds / (1000 * 60 * 60 * 24)) + '天前';
    } else if (milliseconds > 1000 * 60 * 60 * 24 * 15 && year == now.getFullYear()) {
      timeSpanStr = month + '-' + day + ' ' + hour + ':' + minute;
    } else {
      timeSpanStr = timespan;
    }
    return timeSpanStr;
  },
  jumpToComment(page, commentId, options = {}) {
    if (!page || !commentId) return Promise.resolve(false);
    if (page._isPageUnloaded) return Promise.resolve(false);
    if (page.hasJumpedToComment && !options.force) return Promise.resolve(false);

    const matchId = String(commentId).trim();
    if (!matchId) return Promise.resolve(false);

    const matchesComment = (c) => {
      if (!c) return false;
      if (c.commentId && String(c.commentId) === matchId) return true;
      if (c._id && String(c._id) === matchId) return true;
      if (c.pinglunID && String(c.pinglunID) === matchId) return true;
      if (c.time && (matchId === `${c.ssid || ''}${c.time}` || String(c.time) === matchId)) return true;
      return false;
    };

    page._locateToken = (page._locateToken || 0) + 1;
    const currentToken = page._locateToken;

    // 执行高亮与滚动的内部辅助函数
    const performScrollAndHighlight = (targetSelectorId, highlightId) => {
      if (page._isPageUnloaded || currentToken !== page._locateToken) return;
      page.hasJumpedToComment = true;
      page.setData({ activeReplyId: highlightId });

      if (page._highlightTimer) {
        clearTimeout(page._highlightTimer);
        page._highlightTimer = null;
      }

      // 约 2.5 秒淡蓝高亮后清除
      page._highlightTimer = setTimeout(() => {
        if (page._isPageUnloaded || currentToken !== page._locateToken) return;
        if (page.data && page.data.activeReplyId === highlightId) {
          page.setData({ activeReplyId: '' });
        }
      }, 2500);

      // SelectorQuery 滚动计算，留白 80px，支持最多 2 次重试
      let retries = 0;
      const doScroll = () => {
        if (page._isPageUnloaded || currentToken !== page._locateToken) return;
        if (typeof wx === 'undefined') return;

        try {
          if (wx.createSelectorQuery) {
            const query = typeof page.createSelectorQuery === 'function' ? page.createSelectorQuery() : wx.createSelectorQuery();
            query.select(`#${targetSelectorId}`).boundingClientRect();
            query.selectViewport().scrollOffset();
            query.exec((rects) => {
              if (page._isPageUnloaded || currentToken !== page._locateToken) return;
              const rect = rects && rects[0];
              const viewport = rects && rects[1];
              if (rect && typeof rect.top === 'number') {
                const currentScrollTop = (viewport && viewport.scrollTop) || 0;
                const targetScrollTop = Math.max(0, currentScrollTop + rect.top - 80);
                if (wx.pageScrollTo) {
                  wx.pageScrollTo({ scrollTop: targetScrollTop, duration: 350 });
                }
              } else if (retries < 2) {
                retries++;
                setTimeout(doScroll, 100);
              } else if (wx.pageScrollTo) {
                wx.pageScrollTo({ selector: `#${targetSelectorId}`, offsetTop: -80, duration: 350 });
              }
            });
          } else if (wx.pageScrollTo) {
            wx.pageScrollTo({ selector: `#${targetSelectorId}`, offsetTop: -80, duration: 350 });
          }
        } catch (e) {}
      };

      if (typeof wx !== 'undefined' && wx.nextTick) {
        wx.nextTick(doScroll);
      } else {
        setTimeout(doScroll, 50);
      }
    };

    // 1. 首屏检索：置顶评论
    const pinned = page.data && page.data.pinnedComment;
    if (pinned) {
      if (matchesComment(pinned)) {
        const targetSelectorId = pinned.commentId ? `c_${pinned.commentId}` : 'comment-pinned';
        const highlightId = pinned.commentId ? `c_${pinned.commentId}` : 'comment-pinned';
        performScrollAndHighlight(targetSelectorId, highlightId);
        return Promise.resolve(true);
      }
      const pIdx = (pinned.huifu || []).findIndex(r => matchesComment(r));
      if (pIdx >= 0) {
        const reply = pinned.huifu[pIdx];
        const targetSelectorId = reply.commentId ? `r_${reply.commentId}` : `sub-comment-pinned-${pIdx}`;
        const highlightId = reply.commentId ? `r_${reply.commentId}` : `sub-comment-pinned-${pIdx}`;
        const updates = {};
        if (pIdx > 2 && !pinned.zhankai) updates['pinnedComment.zhankai'] = true;
        if (Object.keys(updates).length > 0) {
          return new Promise(resolve => {
            page.setData(updates, () => {
              performScrollAndHighlight(targetSelectorId, highlightId);
              resolve(true);
            });
          });
        }
        performScrollAndHighlight(targetSelectorId, highlightId);
        return Promise.resolve(true);
      }
    }

    // 2. 首屏检索：普通评论列表
    const comments = page.data && page.data.ss_xx && page.data.ss_xx.ss_xx && page.data.ss_xx.ss_xx.huifunr;
    if (Array.isArray(comments) && comments.length > 0) {
      let targetSelectorId = '';
      let highlightId = '';
      let expandKey = '';

      const found = comments.some((comment, index0) => {
        if (matchesComment(comment)) {
          targetSelectorId = comment.commentId ? `c_${comment.commentId}` : `comment-content-${index0}`;
          highlightId = comment.commentId ? `c_${comment.commentId}` : `comment-content-${index0}`;
          return true;
        }
        const index1 = (comment.huifu || []).findIndex(reply => matchesComment(reply));
        if (index1 >= 0) {
          const reply = comment.huifu[index1];
          targetSelectorId = reply.commentId ? `r_${reply.commentId}` : `sub-comment-${index0}-${index1}`;
          highlightId = reply.commentId ? `r_${reply.commentId}` : `sub-comment-${index0}-${index1}`;
          if (index1 > 2 && !comment.zhankai) {
            expandKey = `ss_xx.ss_xx.huifunr[${index0}].zhankai`;
          }
          return true;
        }
        return false;
      });

      if (found) {
        if (expandKey) {
          return new Promise(resolve => {
            page.setData({ [expandKey]: true }, () => {
              performScrollAndHighlight(targetSelectorId, highlightId);
              resolve(true);
            });
          });
        }
        performScrollAndHighlight(targetSelectorId, highlightId);
        return Promise.resolve(true);
      }
    }

    // 3. 首屏检索：已存在的跨页定位卡片 locatedComment
    const located = page.data && page.data.locatedComment;
    if (located) {
      if (matchesComment(located)) {
        const targetSelectorId = located.commentId ? `c_${located.commentId}` : 'comment-located';
        const highlightId = located.commentId ? `c_${located.commentId}` : 'comment-located';
        performScrollAndHighlight(targetSelectorId, highlightId);
        return Promise.resolve(true);
      }
      const lIdx = (located.huifu || []).findIndex(r => matchesComment(r));
      if (lIdx >= 0) {
        const reply = located.huifu[lIdx];
        const targetSelectorId = reply.commentId ? `r_${reply.commentId}` : `sub-comment-located-${lIdx}`;
        const highlightId = reply.commentId ? `r_${reply.commentId}` : `sub-comment-located-${lIdx}`;
        performScrollAndHighlight(targetSelectorId, highlightId);
        return Promise.resolve(true);
      }
    }

    // 4. 首屏未命中 -> 评论 V2 跨页服务端精准定位 locateComment
    if (!page.data || page.data.commentStorageVersion !== 2) {
      if (typeof wx !== 'undefined' && wx.showToast) {
        wx.showToast({ title: '评论未找到或已被删除', icon: 'none' });
      }
      return Promise.resolve(false);
    }

    let commentService = null;
    try {
      commentService = require('../services/comment-service');
    } catch (e) {}

    if (!commentService || typeof commentService.locateComment !== 'function') {
      return Promise.resolve(false);
    }

    const locateTarget = page._locateTarget || {};
    const postId = locateTarget.postId || page.data.id || (page.data.ss_xx && page.data.ss_xx._id);
    const schoolId = locateTarget.schoolId || page.data.schoolId || (page.data.ss_xx && page.data.ss_xx.schoolId);
    const commentIdParam = locateTarget.commentId || matchId;
    const replyIdParam = locateTarget.replyId || (locateTarget.commentId && locateTarget.commentId !== matchId ? matchId : '');

    return commentService.locateComment({
      postId,
      commentId: commentIdParam,
      replyId: replyIdParam,
      schoolId
    }).then(res => {
      if (page._isPageUnloaded || currentToken !== page._locateToken) return false;

      if (!res || !res.success || !res.comment) {
        const errorMsg = res && (res.errMsg || res.message);
        const friendlyMsg = (res && res.errCode === 'FORBIDDEN_SCHOOL')
          ? '非当前校区无权查看'
          : (errorMsg || '评论已被删除或无法查看');
        if (typeof wx !== 'undefined' && wx.showToast) {
          wx.showToast({ title: friendlyMsg, icon: 'none' });
        }
        return false;
      }

      const postContext = { schoolId };
      const adapted = commentService.adaptCommentToViewModel(res.comment, postContext);
      if (!adapted) return false;

      // 维护已见 ID 集合，防止后续翻页追加时重复渲染
      if (!page._seenCommentIds) page._seenCommentIds = new Set();
      page._seenCommentIds.add(adapted.commentId);
      (adapted.huifu || []).forEach(r => {
        if (r && r.commentId) page._seenCommentIds.add(r.commentId);
      });

      const updates = {};
      let targetSelectorId = '';
      let highlightId = '';

      if (res.isPinned) {
        adapted.isPinned = true;
        if (res.targetType === 'reply') {
          adapted.zhankai = true;
          const targetReplyId = res.targetId;
          targetSelectorId = `r_${targetReplyId}`;
          highlightId = `r_${targetReplyId}`;
        } else {
          targetSelectorId = `c_${adapted.commentId}`;
          highlightId = `c_${adapted.commentId}`;
        }
        updates['pinnedComment'] = adapted;
      } else {
        if (res.targetType === 'reply') {
          adapted.zhankai = true;
          const targetReplyId = res.targetId;
          targetSelectorId = `r_${targetReplyId}`;
          highlightId = `r_${targetReplyId}`;
        } else {
          targetSelectorId = `c_${adapted.commentId}`;
          highlightId = `c_${adapted.commentId}`;
        }
        updates['locatedComment'] = adapted;
      }

      return new Promise(resolve => {
        page.setData(updates, () => {
          performScrollAndHighlight(targetSelectorId, highlightId);
          resolve(true);
        });
      });
    }).catch(err => {
      if (page._isPageUnloaded || currentToken !== page._locateToken) return false;
      const errorMsg = (err && (err.message || err.errMsg)) || '评论定位失败';
      const friendlyMsg = (err && err.code === 'FORBIDDEN_SCHOOL')
        ? '非当前校区无权查看'
        : (errorMsg || '评论已被删除或无法查看');
      if (typeof wx !== 'undefined' && wx.showToast) {
        wx.showToast({ title: friendlyMsg, icon: 'none' });
      }
      return false;
    });
  },
  getPostTarget(options, defaultPostType) {
    const source = options || {};
    const isMessage = source.liuyan === true || source.liuyan === 'true';
    const rawType = source.postType || defaultPostType || 'ss';
    const postType = ['zhoubian', 'tianmeizhoubian', 'zhoubiantype'].includes(rawType)
      ? 'zhoubian'
      : (rawType === 'tj' ? (defaultPostType || 'ss') : 'ss');
    let sourceFrom = String(source.source || '').trim();
    if (sourceFrom === 'index') sourceFrom = 'home';
    if (!sourceFrom && (source.fenxiang === 'true' || source.fenxiang === 'ture')) {
      sourceFrom = 'share';
    }
    return {
      postId: source.postId || source.id || '',
      postType,
      commentId: source.commentId || '',
      replyId: source.replyId || '',
      source: sourceFrom || 'home',
      schoolId: source.schoolId || '',
      liuyan: isMessage || rawType === 'tj'
    };
  },
  getPostTargetUrl(target) {
    const rawType = target.postType || 'ss';
    const isAround = ['zhoubian', 'tianmeizhoubian', 'zhoubiantype'].includes(rawType);
    const type = isAround ? 'zhoubian' : 'ss';
    const page = '/pages/plate2/plate2';
    const sourceParam = target.source === 'index' ? 'home' : (target.source || 'home');
    const params = [
      `id=${encodeURIComponent(target.postId)}`,
      `postId=${encodeURIComponent(target.postId)}`,
      `postType=${encodeURIComponent(type)}`,
      `source=${encodeURIComponent(sourceParam)}`
    ];
    if (target.commentId) params.push(`commentId=${encodeURIComponent(target.commentId)}`);
    if (target.replyId) params.push(`replyId=${encodeURIComponent(target.replyId)}`);
    // Ordinary content links must carry the content's own school. Nearby stays on its legacy route.
    const schoolId = target.schoolId || (isAround ? getActiveSchoolId() : '');
    if (schoolId) params.push(`schoolId=${encodeURIComponent(schoolId)}`);
    if (target.restoreSchoolId) params.push(`restoreSchoolId=${encodeURIComponent(target.restoreSchoolId)}`);
    if (target.liuyan || rawType === 'tj') params.push('liuyan=true');
    return `${page}?${params.join('&')}`;
  },
  getPostSchoolId(post) {
    const detail = post && post.ss_xx && typeof post.ss_xx === 'object' ? post.ss_xx : {};
    return String(post && (post.schoolId || detail.schoolId) || '').trim();
  },
  getAuthorSchoolId(post) {
    const detail = post && post.ss_xx && typeof post.ss_xx === 'object' ? post.ss_xx : {};
    return String(post && (post.authorSchoolId || detail.authorSchoolId) || '').trim();
  },
  getSchoolLabel(schoolId) {
    const id = String(schoolId || '').trim();
    if (!id) return '学校未确定';
    let schools = null;
    try {
      const app = typeof getApp === 'function' ? getApp() : null;
      schools = app && typeof app.getSchools === 'function' ? app.getSchools() : null;
    } catch (error) {}
    const school = schools && schools[id];
    return (school && (school.shortName || school.name)) || (id === DEFAULT_SCHOOL_ID ? '天美' : id);
  },
  normalizePost(post) {
    if (!post || typeof post !== 'object') return post;
    const detail = post.ss_xx && typeof post.ss_xx === 'object' ? post.ss_xx : (post.ss_xx = {});
    ['tp', 'huifunr', 'dianzanid', 'Mazhu', 'fujian'].forEach(key => {
      if (!Array.isArray(detail[key])) detail[key] = [];
    });
    if (!Array.isArray(detail.jubao)) detail.jubao = [[], 0];
    if (!Array.isArray(detail.jubao[0])) detail.jubao[0] = [];
    if (typeof detail.jubao[1] !== 'number') detail.jubao[1] = 0;
    if (!detail.orderdetail || typeof detail.orderdetail !== 'object') detail.orderdetail = {};
    detail.isover = detail.isover === true;
    detail.orderdetail.takeorder = detail.orderdetail.takeorder === true;
    post.postType = post.postType || (detail.orderdetail.openlocationtitle ? 'order' : 'post');
    post.schoolId = post.schoolId || detail.schoolId || '';
    post.authorSchoolId = post.authorSchoolId || detail.authorSchoolId || '';
    post.authorId = post.authorId || detail.lzid || '';
    post.status = post.status || (detail.isover || detail.orderdetail.takeorder ? 'closed' : 'active');
    post.createdAt = post.createdAt || post.time || detail.firsttime || 0;
    post.updatedAt = post.updatedAt || post.createdAt;
    const commentStorageVersion = typeof post.commentStorageVersion === 'number'
      ? post.commentStorageVersion
      : (typeof detail.commentStorageVersion === 'number' ? detail.commentStorageVersion : undefined);
    if (commentStorageVersion !== undefined) {
      post.commentStorageVersion = commentStorageVersion;
      detail.commentStorageVersion = commentStorageVersion;
    }
    ['dianzannb', 'huifunb', 'look', 'downloads', 'remark_num'].forEach(key => {
      if (typeof detail[key] !== 'number') detail[key] = 0;
    });
    detail.huifunr.forEach(comment => {
      if (!comment || typeof comment !== 'object') return;
      if (typeof comment.name !== 'string') comment.name = '';
      if (!comment.photo || typeof comment.photo !== 'string') comment.photo = '/images/message/touxiang1.png';
      if (!Array.isArray(comment.tp)) comment.tp = [];
      if (!Array.isArray(comment.huifu)) comment.huifu = [];
      if (!Array.isArray(comment.dianzhanID)) comment.dianzhanID = [];
      if (typeof comment.pldianzannb !== 'number') comment.pldianzannb = 0;
      comment.huifu.forEach(reply => {
        if (!reply || typeof reply !== 'object') return;
        if (typeof reply.name !== 'string') reply.name = '';
        if (typeof reply.yuanname !== 'string') reply.yuanname = '';
        if (!reply.photo || typeof reply.photo !== 'string') reply.photo = '/images/message/touxiang1.png';
        if (!Array.isArray(reply.tp)) reply.tp = [];
      });
    });
    return post;
  },
  createImageLoadStates(urls, previous, matchUrl = true) {
    return (Array.isArray(urls) ? urls : []).map((url, index) => ({
      loaded: Boolean(
        previous && previous.tp2 && previous.tp2[index] && previous.tp2[index].loaded &&
        (!matchUrl || (previous.tp && previous.tp[index] === url))
      )
    }));
  },
  toQueryString(obj) {
    if (!obj || typeof obj !== 'object') return '';
    return Object.keys(obj)
      .filter(k => obj[k] !== undefined && obj[k] !== null && obj[k] !== '')
      .map(k => `${encodeURIComponent(k)}=${encodeURIComponent(obj[k])}`)
      .join('&');
  },
  cancel(oid, name, cb) {
    this.post('help/update/state', {
      state: 4,
      id: oid
    }, function (res) {

      if (res.code == 1) {
        wx.showToast({
          title: '取消成功',
        })
        cb(true)
      } else {
        cb(false)
        wx.showToast({
          title: '取消失败',
          icon: 'none'
        })
      }
    })
  },
  getMbtiBadgeStyle(mbti) {
    const code = String(mbti || '').trim().toUpperCase()
    if (['INTJ', 'INTP', 'ENTJ', 'ENTP'].includes(code)) {
      return 'color: #88619a; background-color: rgba(136, 97, 154, 0.16);'
    }
    if (['INFJ', 'INFP', 'ENFJ', 'ENFP'].includes(code)) {
      return 'color: #33a474; background-color: rgba(51, 164, 116, 0.16);'
    }
    if (['ISTJ', 'ISFJ', 'ESTJ', 'ESFJ'].includes(code)) {
      return 'color: #4298b4; background-color: rgba(66, 152, 180, 0.16);'
    }
    if (['ISTP', 'ISFP', 'ESTP', 'ESFP'].includes(code)) {
      return 'color: #e4ae3a; background-color: rgba(228, 174, 58, 0.16);'
    }
    return ''
  }
}
module.exports = util
