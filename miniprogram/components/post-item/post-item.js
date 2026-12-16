var utils = require('../../utils/util')
var consciousnessCodeService = require('../../services/consciousness-code-service')

Component({
    options: {
        styleIsolation: 'apply-shared'
    },
    properties: {
        item: {
            type: Object,
            value: { ss_xx: { tp: [], tp2: [], huifunr: [] } },
            observer(newVal) {
                if (newVal && newVal.ss_xx && Array.isArray(newVal.ss_xx.tp) && !Array.isArray(newVal.ss_xx.tp2)) {
                    newVal.ss_xx.tp2 = newVal.ss_xx.tp.map(() => ({ loaded: false }))
                }
            }
        },
        index: {
            type: Number,
            value: 0
        },
        // Used for logic that depends on global data or specific page context if needed
        openid: {
            type: String,
            value: ''
        },
        hideComments: {
            type: Boolean,
            value: false
        },
        leftAction: {
            type: String,
            value: 'favorite'
        },
        highlightKeyword: {
            type: String,
            value: ''
        },
        schoolTagMode: {
            type: String,
            value: 'author'
        }
    },

    data: {
        authorSchoolVisible: false,
        authorSchoolLabel: '',
        postSchoolLabel: '',
        commentSchools: [],
        likeAnim: false,
        isExpanded: false,
        isLongText: false,
        contentSegments: [],
        authorCcWatermarks: []
    },

    observers: {
        item: function (item) {
            this.updateAuthorSchool(item)
            this.updateAuthorCcWatermark(item)
            this.checkLongText(item)
            var nr = (item && item.ss_xx && item.ss_xx.nr) || (item && item.content) || ''
            this.updateContentSegments(nr, this.data.highlightKeyword)
        },
        highlightKeyword: function (kw) {
            var item = this.data.item
            var nr = (item && item.ss_xx && item.ss_xx.nr) || (item && item.content) || ''
            this.updateContentSegments(nr, kw)
        },
        schoolTagMode: function () {
            this.updateAuthorSchool(this.data.item)
        }
    },

    methods: {
        updateContentSegments: function (content, rawKw) {
            var text = (typeof content === 'string') ? content : ''
            var kw = (typeof rawKw === 'string') ? rawKw.trim() : ''
            if (!text || !kw) {
                this.setData({ contentSegments: [] })
                return
            }
            var tokens = kw.split(/\s+/).filter(Boolean).map(function (t) {
                return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            })
            if (!tokens.length) {
                this.setData({ contentSegments: [] })
                return
            }
            try {
                var regex = new RegExp('(' + tokens.join('|') + ')', 'gi')
                var parts = text.split(regex)
                var segments = parts.filter(Boolean).map(function (part) {
                    var isHit = tokens.some(function (t) {
                        return part.toLowerCase() === t.toLowerCase()
                    })
                    return { text: part, highlight: isHit }
                })
                this.setData({ contentSegments: segments })
            } catch (_) {
                this.setData({ contentSegments: [] })
            }
        },
        checkLongText: function (item) {
            var nr = (item && item.ss_xx && item.ss_xx.nr) || ''
            var isLong = nr.length > 180 || (nr.split('\n').length > 6)
            this.setData({
                isLongText: isLong
            })
        },
        toggleExpand: function () {
            this.setData({
                isExpanded: !this.data.isExpanded
            })
        },
        updateAuthorCcWatermark: function (item) {
            var self = this
            var currentKey = (this.data.authorCcWatermarks || []).join('|')
            var res = consciousnessCodeService.resolvePostWatermarkLabels(item, {
                maxCount: 2,
                onAsync: function (labels, postId) {
                    if (!self.data.item || String(self.data.item._id || '') !== postId) return
                    var liveKey = (self.data.authorCcWatermarks || []).join('|')
                    if (labels.join('|') !== liveKey) {
                        self.setData({ authorCcWatermarks: labels })
                    }
                }
            })
            if (!res.pending && Array.isArray(res.syncLabels) && res.syncLabels.join('|') !== currentKey) {
                this.setData({ authorCcWatermarks: res.syncLabels })
            }
        },
        updateAuthorSchool: function (item) {
            var app = typeof getApp === 'function' ? getApp() : null
            var currentBrowsingSchoolId = (app && typeof app.getCurrentSchoolId === 'function' && app.getCurrentSchoolId()) || ''
            var postSchoolId = String((item && (item.schoolId || (item.ss_xx && item.ss_xx.schoolId))) || '').trim()
            var visible = false
            var label = ''
            var postSchoolLabel = ''

            if (this.data.schoolTagMode === 'postSchool') {
                // 个人主页等混合多校场景：昵称旁不再重复贴作者学校，改为在时间行展示每条帖子发布的目标学校
                if (postSchoolId) {
                    var schools = (app && typeof app.getSchools === 'function' && app.getSchools()) || null
                    var schoolObj = schools && schools[postSchoolId]
                    postSchoolLabel = (schoolObj && (schoolObj.name || schoolObj.shortName))
                        || (item && (item.schoolName || (item.ss_xx && item.ss_xx.schoolName)))
                        || utils.getSchoolLabel(postSchoolId)
                }
            } else {
                var authorSchoolId = utils.getAuthorSchoolId(item)
                if (authorSchoolId) {
                    var isSameSchool = Boolean(currentBrowsingSchoolId && authorSchoolId === currentBrowsingSchoolId)
                    visible = !isSameSchool
                    label = visible ? utils.getSchoolLabel(authorSchoolId) : ''
                }
            }

            // 同步计算首页预览评论（最多 3 条）的外校来源标签，与帖子详情页保持一致
            var effectivePostSchoolId = postSchoolId || currentBrowsingSchoolId
            var rawComments = (item && item.ss_xx && Array.isArray(item.ss_xx.huifunr)) ? item.ss_xx.huifunr.slice(0, 3) : []
            var commentSchools = rawComments.map(function (c) {
                var isDeleted = Boolean(c && (c.isPlaceholder || c.status === 'deleted_by_user'))
                var cSchoolId = String((c && c.authorSchoolId) || '').trim()
                var cVisible = !isDeleted && Boolean(cSchoolId && effectivePostSchoolId && cSchoolId !== effectivePostSchoolId)
                return {
                    visible: cVisible,
                    label: cVisible ? ((c && c.authorSchoolLabel) || utils.getSchoolLabel(cSchoolId)) : ''
                }
            })

            this.setData({
                authorSchoolVisible: visible,
                authorSchoolLabel: label,
                postSchoolLabel: postSchoolLabel,
                commentSchools: commentSchools
            })
        },
        // Handle tap on the whole item
        onItemTap: function (e) {
            this.triggerEvent('itemtap', {
                item: this.data.item,
                index: this.data.index
            });
        },

        // Handle click on avatar -> navigate to user public profile
        onAvatarTap: function (e) {
            var item = this.data.item;
            if (!item) return;
            var detail = item.ss_xx || {};
            var niming = detail.niming1 === true || detail.niming1 === 'true' || detail.niming1 === 1;
            if (niming) {
                wx.showToast({ title: '匿名同学未公开主页', icon: 'none' });
                return;
            }

            if (item.isMask || item.maskId || detail.isMask) {
                var maskId = item.maskId || detail.maskId || item.identityId || detail.identityId || 'mask';
                wx.navigateTo({
                    url: '/pages/user-home/user-home?maskId=' + encodeURIComponent(maskId) +
                         '&maskName=' + encodeURIComponent(detail.username || '神秘同学') +
                         '&maskAvatar=' + encodeURIComponent(detail.userphoto || '') +
                         '&schoolId=' + encodeURIComponent(item.schoolId || '')
                });
                return;
            }

            var userId = item.userId || item.authorId || detail.lzid || item._openid;
            if (userId) {
                wx.navigateTo({
                    url: '/pages/user-home/user-home?userId=' + encodeURIComponent(userId)
                });
            } else {
                console.warn('发帖人信息缺失:', item);
                wx.showToast({ title: '未找到发帖人主页', icon: 'none' });
            }
        },

        // Handle click on comment avatar -> navigate to commenter public profile
        onCommentAvatarTap: function (e) {
            var comment = (e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.comment) || {};
            if (comment.isMask || comment.identityId === 'mask') {
                var maskId = comment.identityId || comment.maskId || 'mask';
                wx.navigateTo({
                    url: '/pages/user-home/user-home?maskId=' + encodeURIComponent(maskId) +
                         '&maskName=' + encodeURIComponent(comment.name || '匿名学友') +
                         '&maskAvatar=' + encodeURIComponent(comment.photo || '') +
                         '&schoolId=' + encodeURIComponent(comment.authorSchoolId || '')
                });
                return;
            }

            var userId = comment.plrid || comment.userId || comment.authorUserId || comment.openid || comment._openid;
            if (userId) {
                wx.navigateTo({
                    url: '/pages/user-home/user-home?userId=' + encodeURIComponent(userId)
                });
            } else {
                this.onItemTap(e);
            }
        },

        // Handle long press on avatar
        onAvatarLongPress: function (e) {
            this.triggerEvent('avatarlongpress', {
                item: this.data.item,
                index: this.data.index
            });
        },

        // Handle topic click
        onTopicTap: function (e) {
            var choosetitle = e.currentTarget.dataset.choosetitle;
            this.triggerEvent('topictap', {
                choosetitle: choosetitle
            });
        },

        // Handle image preview
        previewImg: function (e) {
            var dataset = e.currentTarget.dataset;
            var tp = dataset.tp; // 兼容旧 [index, all_images]
            var index = Array.isArray(tp) ? tp[0] : (Number(dataset.tpIndex) || 0);
            var images = Array.isArray(tp) ? tp[1] : (dataset.tpImages || []);

            wx.previewImage({
                current: images[index],
                urls: images
            });
        },

        // Handle image load success
        imageOnLoad2: function (e) {
            // This might need to update the item data to hide loading spinner
            // Since properties are one-way by default, we might need to handle this carefully
            // or just rely on the parent updating the data.
            // However, for a component, we can maintain local state for loading status if we want.
            // But the original code modifies `item0.ss_xx.tp2[0].loaded`.
            // Let's emit an event for now.
            var index0 = e.currentTarget.dataset.index0;
            var index1 = e.currentTarget.dataset.index1;
            this.triggerEvent('imageload', {
                index0: index0,
                index1: index1
            });
        },

        // Handle image load error
        imageOnLoadError: function (e) {
            var index0 = e.currentTarget.dataset.index0;
            var index1 = e.currentTarget.dataset.index1;
            this.triggerEvent('imageerror', {
                index0: index0,
                index1: index1
            });
        },

        // Handle like tap
        onLikeTap: function (e) {
            const currentLove = this.data.item && this.data.item.love;
            if (!currentLove) {
                this.setData({ likeAnim: true });
                clearTimeout(this._likeAnimTimer);
                this._likeAnimTimer = setTimeout(() => {
                    this.setData({ likeAnim: false });
                }, 500);
            }
            this.triggerEvent('like', {
                item: this.data.item,
                index: this.data.index
            });
        },

        // Handle favorite tap
        onFavoriteTap: function (e) {
            this.triggerEvent('favorite', {
                item: this.data.item,
                index: this.data.index
            });
        },

        // Handle share tap
        onShareTap: function (e) {
            this.triggerEvent('share', {
                item: this.data.item,
                id: this.data.item ? this.data.item._id : '',
                index: this.data.index
            });
        },

        // Handle mazhu tap
        onMazhuTap: function (e) {
            this.triggerEvent('mazhu', {
                item: this.data.item,
                index: this.data.index
            });
        },

        // Handle more options tap
        onMoreTap: function (e) {
            this.triggerEvent('more', {
                item: this.data.item,
                index: this.data.index
            });
        },

        onVoteToDetail: function (e) {
            this.onItemTap(e);
        },

        onVoteSuccess: function (e) {
            var detail = (e && e.detail) || {};
            if (detail.voteDetail) {
                this.setData({
                    'item.vote': detail.voteDetail,
                    'item.voteResult': detail.voteResult || []
                });
            }
        },

        // 朵朵 1:1 点击发帖定位胶囊，唤起微信内置地图导航
        onLocationTap: function (e) {
            var item = this.data.item || {};
            var loc = (item.ss_xx && item.ss_xx.location) || item.location || {};
            var lat = Number(loc.latitude) || 0;
            var lng = Number(loc.longitude) || 0;
            var name = loc.name || (item.ss_xx && item.ss_xx.locationName) || '标记位置';
            var address = loc.address || name;

            if (lat && lng && typeof wx.openLocation === 'function') {
                wx.openLocation({
                    latitude: lat,
                    longitude: lng,
                    name: name,
                    address: address,
                    scale: 18
                });
            } else {
                wx.showToast({
                    title: name,
                    icon: 'none'
                });
            }
        }
    }
})
