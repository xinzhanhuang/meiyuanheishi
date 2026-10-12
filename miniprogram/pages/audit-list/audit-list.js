const app = getApp();
const utils = require('../../utils/util');
const adminService = require('../../services/admin-service');

function can(permissions, name) {
    return permissions === '*' || (Array.isArray(permissions) && permissions.indexOf(name) !== -1) || permissions && permissions[name] === true;
}

Page({
    data: {
        list: [], contextReady: false, permissions: [], currentSchoolId: '', role: '', canReview: false, canDelete: false,
        hostMode: false, hostSchools: [], hostSchoolNames: [], hostCanManage: false, hostLogs: [], hostSkip: 0, hostHasMore: false, hostLoading: false,
        activeHostTab: 'hidden', suggestionsList: [], suggestionsLoading: false, suggestionsSkip: 0, suggestionsHasMore: false, suggestionStatus: 'pending'
    },

    onLoad: function (options) {
        this._skipNextShow = true;
        const requestedSchoolId = options && options.schoolId || (app.getCurrentSchoolId && app.getCurrentSchoolId());
        const initialTab = options && options.tab === 'suggestions' ? 'suggestions' : 'hidden';
        adminService.getContext(requestedSchoolId).then(ctx => {
            const v2 = ctx.v2 || {};
            if (['hq_admin', 'big_host', 'small_host'].includes(ctx.role) || options && options.host === '1') {
                const rawCatalog = app.getSchools ? app.getSchools() : {};
                const catalog = Array.isArray(rawCatalog) ? Object.fromEntries(rawCatalog.map(s => [s.id || s.schoolId || s._id, s])) : rawCatalog;
                const hq = ctx.role === 'super_admin' || v2.isHqAdmin;
                const schoolIds = hq ? Object.keys(catalog).filter(id => catalog[id] && (!catalog[id].status || ['active', 'preparing'].includes(catalog[id].status))) : (v2.schools || []).map(item => item.schoolId);
                if (!schoolIds.length) throw new Error('没有可管理的学校');
                const requestedId = requestedSchoolId;
                const schoolId = schoolIds.includes(requestedId) ? requestedId : schoolIds[0];
                const selected = (v2.schools || []).find(item => item.schoolId === schoolId);
                if (!hq && !selected) throw new Error('无该校管理权限');
                this.setData({ contextReady: true, hostMode: true, hostSchools: schoolIds,
                    hostSchoolNames: schoolIds.map(id => catalog[id] && catalog[id].name || id),
                    currentSchoolId: schoolId, hostCanManage: hq || selected && selected.role === 'big_host',
                    activeHostTab: initialTab });
                this.updateHostTitle();
                if (initialTab === 'suggestions') {
                    this.getHostSuggestions();
                } else {
                    this.getHostList();
                }
                return;
            }
            const ids = Array.isArray(ctx.schoolIds) ? ctx.schoolIds : [];
            const requested = requestedSchoolId;
            const schoolId = ctx.role === 'super_admin' ? requested : (ids.indexOf(requested) !== -1 ? requested : ids[0]);
            const permissions = ctx.permissions || [];
            if (!schoolId || (ctx.role !== 'super_admin' && ids.indexOf(schoolId) === -1) || !can(permissions, 'listPendingPosts')) throw new Error('无审核权限');
            this.setData({ contextReady: true, permissions, role: ctx.role || '', currentSchoolId: schoolId, canReview: can(permissions, 'reviewPost'), canDelete: can(permissions, 'softDeletePost') || can(permissions, 'hidePost') });
            try { wx.setNavigationBarTitle({ title: '帖子审核' }); } catch (_) {}
            this.getList();
        }).catch(err => { wx.showToast({ title: err.message || '无权限访问', icon: 'none' }); setTimeout(() => wx.navigateBack({ delta: 1 }), 500); });
    },

    updateHostTitle() {
        const title = this.data.activeHostTab === 'suggestions' ? '待办建议' : '已封禁帖子';
        try { wx.setNavigationBarTitle({ title }); } catch (_) {}
    },

    onShow: function () {
        if (this._skipNextShow) {
            this._skipNextShow = false;
            return;
        }
        if (this.data.hostMode) {
            this.updateHostTitle();
            this.refreshHostAccess();
        } else {
            try { wx.setNavigationBarTitle({ title: '帖子审核' }); } catch (_) {}
            this.getList();
        }
    },

    refreshHostAccess() {
        return adminService.getContext(this.data.currentSchoolId).then(ctx => {
            const v2 = ctx.v2 || {};
            const grant = (v2.schools || []).find(item => item.schoolId === this.data.currentSchoolId);
            const hq = ctx.role === 'super_admin' || v2.isHqAdmin;
            if (!hq && !grant) throw new Error('管理权限已失效');
            this.setData({ hostCanManage: hq || grant.role === 'big_host' });
            if (this.data.activeHostTab === 'suggestions') {
                return this.getHostSuggestions();
            } else {
                return this.getHostList();
            }
        }).catch(err => {
            this.setData({ list: [], suggestionsList: [], hostCanManage: false, contextReady: false });
            wx.showToast({ title: err.message || '管理权限已失效', icon: 'none' });
            setTimeout(() => wx.navigateBack({ delta: 1 }), 500);
        });
    },

    switchHostTab(e) {
        const tab = e.currentTarget.dataset.tab;
        if (this.data.activeHostTab === tab) return;
        this.setData({ activeHostTab: tab });
        this.updateHostTitle();
        if (tab === 'suggestions') {
            this.getHostSuggestions();
        } else {
            this.getHostList();
        }
    },

    selectHostSchool(e) {
        const schoolId = this.data.hostSchools[Number(e.detail.value)];
        if (!schoolId) return;
        adminService.getContext(schoolId).then(ctx => {
            const v2 = ctx.v2 || {};
            const grant = (v2.schools || []).find(item => item.schoolId === schoolId);
            const hq = ctx.role === 'super_admin' || v2.isHqAdmin;
            if (!hq && !grant) throw new Error('无该校管理权限');
            this.setData({ currentSchoolId: schoolId, hostCanManage: hq || grant.role === 'big_host',
                list: [], hostSkip: 0, suggestionsList: [], suggestionsSkip: 0 });
            if (this.data.activeHostTab === 'suggestions') {
                this.getHostSuggestions();
            } else {
                this.getHostList();
            }
        }).catch(err => wx.showToast({ title: err.message || '切换失败', icon: 'none' }));
    },

    getHostSuggestions(append = false) {
        const skip = append ? this.data.suggestionsSkip : 0;
        const schoolId = this.data.currentSchoolId;
        this.setData({ suggestionsLoading: true });
        const request = this.data.hostCanManage
            ? adminService.listHostSuggestions(schoolId, { status: this.data.suggestionStatus || 'pending', skip, limit: 20 })
            : adminService.listMyHostSuggestions(schoolId);
        return request.then(data => {
            if (this.data.currentSchoolId !== schoolId) return;
            const rawList = data.suggestions || [];
            const formatted = rawList.map(item => Object.assign({}, item, {
                formattedCreatedAt: this.formatTime(item.createdAt),
                formattedReviewedAt: item.reviewedAt ? this.formatTime(item.reviewedAt) : ''
            }));
            this.setData({
                suggestionsList: append ? this.data.suggestionsList.concat(formatted) : formatted,
                suggestionsSkip: data.nextSkip || 0,
                suggestionsHasMore: !!data.hasMore,
                suggestionsLoading: false
            });
        }).catch(err => {
            if (this.data.currentSchoolId !== schoolId) return;
            this.setData({ suggestionsList: [], suggestionsHasMore: false, suggestionsLoading: false });
            wx.showToast({ title: err.message || '建议加载失败', icon: 'none' });
        });
    },

    loadMoreSuggestions() {
        if (this.data.suggestionsHasMore && !this.data.suggestionsLoading) {
            this.getHostSuggestions(true);
        }
    },

    openSuggestionPost(e) {
        const postId = e.currentTarget.dataset.postId;
        const schoolId = this.data.currentSchoolId;
        if (!postId || !schoolId) return;
        wx.navigateTo({ url: utils.getPostTargetUrl({ postId, postType: 'ss', source: 'admin', schoolId }) });
    },

    adoptSuggestion(e) {
        if (!this.data.hostCanManage) return;
        const id = e.currentTarget.dataset.id;
        const suggestion = (this.data.suggestionsList || []).find(s => s._id === id);
        if (!suggestion) return;
        wx.showModal({
            title: '采纳建议并隐藏帖子',
            content: '确认采纳该建议并将帖子隐藏？',
            editable: true,
            placeholderText: suggestion.reason || '处理原因（作者可见）',
            success: modal => {
                if (!modal.confirm) return;
                const reason = String(modal.content || '').trim() || suggestion.reason;
                wx.showLoading({ title: '处理中' });
                adminService.resolveHostSuggestion(id, 'adopt', reason).then(() => {
                    wx.hideLoading();
                    wx.showToast({ title: '已采纳并隐藏', icon: 'success' });
                    this.getHostSuggestions();
                }).catch(err => {
                    wx.hideLoading();
                    wx.showToast({ title: err.message || '处理失败', icon: 'none' });
                });
            }
        });
    },

    ignoreSuggestion(e) {
        if (!this.data.hostCanManage) return;
        const id = e.currentTarget.dataset.id;
        wx.showModal({
            title: '忽略建议',
            content: '确认核实无违规并忽略该建议？帖子将保持展示。',
            success: modal => {
                if (!modal.confirm) return;
                wx.showLoading({ title: '处理中' });
                adminService.resolveHostSuggestion(id, 'ignore', '核实无需隐藏').then(() => {
                    wx.hideLoading();
                    wx.showToast({ title: '已忽略建议', icon: 'success' });
                    this.getHostSuggestions();
                }).catch(err => {
                    wx.hideLoading();
                    wx.showToast({ title: err.message || '处理失败', icon: 'none' });
                });
            }
        });
    },

    getHostList(append = false) {
        const skip = append ? this.data.hostSkip : 0;
        const schoolId = this.data.currentSchoolId;
        this.setData({ hostLoading: true });
        return adminService.adminAction('listHostPosts', { schoolId, skip, limit: 20 }).then(data => {
            if (this.data.currentSchoolId !== schoolId) return;
            const formatted = (data.posts || []).map(item => {
                return Object.assign({}, item, {
                    formattedTime: this.formatTime(item.time),
                    formattedModeratedAt: item.moderatedAt ? this.formatTime(item.moderatedAt) : ''
                });
            });
            this.setData({ list: append ? this.data.list.concat(formatted) : formatted,
                hostSkip: data.nextSkip || 0, hostHasMore: !!data.hasMore, hostLoading: false });
        }).catch(err => {
            if (this.data.currentSchoolId !== schoolId) return;
            this.setData({ list: [], hostHasMore: false, hostLoading: false });
            wx.showToast({ title: err.message || '加载失败', icon: 'none' });
        });
    },

    loadMoreHost() { if (this.data.hostHasMore && !this.data.hostLoading) this.getHostList(true); },

    openHostHiddenPost(e) {
        const postId = e.currentTarget.dataset.id;
        const schoolId = this.data.currentSchoolId;
        if (!postId || !schoolId) return;
        wx.navigateTo({ url: utils.getPostTargetUrl({ postId, postType: 'ss', source: 'admin', schoolId }) });
    },

    showHostLogs() {
        adminService.adminAction('listHostPostLogs', { schoolId: this.data.currentSchoolId })
            .then(data => this.setData({ hostLogs: data.logs || [] }))
            .catch(err => wx.showToast({ title: err.message || '记录加载失败', icon: 'none' }));
    },

    handleHostPost(e) {
        if (!this.data.hostCanManage) return;
        const action = e.currentTarget.dataset.action;
        const postId = e.currentTarget.dataset.id;
        if (!['hideHostPost', 'restoreHostPost'].includes(action)) return;
        wx.showModal({ title: action === 'hideHostPost' ? '隐藏帖子' : '恢复帖子', editable: true,
            placeholderText: '请输入处理原因', success: modal => {
                const reason = String(modal.content || '').trim();
                if (!modal.confirm) return;
                if (!reason) return wx.showToast({ title: '原因必填', icon: 'none' });
                adminService.adminAction(action, { postId, schoolId: this.data.currentSchoolId, reason })
                    .then(() => { wx.showToast({ title: action === 'hideHostPost' ? '已隐藏' : '已恢复' }); this.getHostList(); })
                    .catch(err => {
                        wx.showToast({ title: err.message || '处理失败', icon: 'none' });
                        if (err.result && ['PERMISSION_DENIED', 'SCHOOL_SCOPE_DENIED'].includes(err.result.code)) this.refreshHostAccess();
                    });
            } });
    },

    getList() {
        wx.showLoading({ title: '加载中' });
        adminService.adminAction('listPendingPosts', { schoolId: this.data.currentSchoolId })
            .then(data => {
                wx.hideLoading();
                let list = (data.posts || data.list || []).map(item => {
                    item.time = this.formatTime(item.time);
                    item.schoolName = item.schoolId || this.data.currentSchoolId;
                    item.contentType = item.ss_xx && item.ss_xx.sstype ? '派单' : '普通';
                    item.authorName = item.ss_xx && item.ss_xx.username || '匿名用户';
                    return item;
                });
                this.setData({ list });
            })
            .catch(err => {
                wx.hideLoading();
                console.error("获取列表失败", err);
                wx.showToast({ title: '加载失败', icon: 'none' });
            });
    },

    formatTime(timestamp) {
        if (!timestamp) return '';
        var date = new Date(timestamp);
        var Y = date.getFullYear() + '-';
        var M = (date.getMonth() + 1 < 10 ? '0' + (date.getMonth() + 1) : date.getMonth() + 1) + '-';
        var D = date.getDate() + ' ';
        var h = date.getHours() + ':';
        var m = date.getMinutes();
        return Y + M + D + h + (m < 10 ? '0' + m : m);
    },

    goDetail(e) {
        const id = e.currentTarget.dataset.id;
        const row = (this.data.list || this.data.posts || []).find(item => item._id === id);
        const schoolId = e.currentTarget.dataset.schoolId || utils.getPostSchoolId(row);
        if (!schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return; }
        // 进入详情页
        wx.navigateTo({
            url: utils.getPostTargetUrl({ postId: id, postType: e.currentTarget.dataset.type || (e.currentTarget.dataset.collection === 'tianmeizhoubian' ? 'zhoubian' : 'ss'), source: 'admin', schoolId })
        });
    },

    pass(e) {
        const id = e.currentTarget.dataset.id;
        const index = e.currentTarget.dataset.index;
        const that = this;

        wx.showModal({
            title: '提示',
            content: '确认发布该帖子？',
            success(res) {
                if (res.confirm) {
                    if (that.data.canReview) that.updateStatus(id, index, 'approved', '已通过');
                }
            }
        });
    },

    reject(e) {
        const id = e.currentTarget.dataset.id;
        const index = e.currentTarget.dataset.index;
        const that = this;

        wx.showModal({
            title: '拒绝理由',
            editable: true,
            placeholderText: '请输入拒绝理由',
            success(res) {
                if (res.confirm) {
                    const reason = res.content;
                    if (!reason || !reason.trim()) return wx.showToast({ title: '请填写拒绝理由', icon: 'none' });
                    if (that.data.canReview) that.updateStatus(id, index, 'rejected', '已拒绝', reason);
                }
            }
        });
    },

    deletePost(e) {
        if (!this.data.canDelete) return;
        const id = e.currentTarget.dataset.id, index = e.currentTarget.dataset.index;
        wx.showModal({ title: '删除理由', editable: true, placeholderText: '请输入删除理由', success: modal => {
            const reason = String(modal.content || '').trim();
            if (!modal.confirm) return;
            if (!reason) return wx.showToast({ title: '请填写删除理由', icon: 'none' });
            wx.showLoading({ title: '删除中' });
            adminService.adminAction('softDeletePost', { postId: id, schoolId: this.data.currentSchoolId, reason }).then(() => {
                wx.hideLoading(); wx.showToast({ title: '已删除' }); const list = this.data.list.slice(); list.splice(index, 1); this.setData({ list });
            }).catch(() => { wx.hideLoading(); wx.showToast({ title: '删除失败', icon: 'none' }); });
        } });
    },

    updateStatus(id, index, status, successMsg, reason = '') {
        const that = this;
        wx.showLoading({ title: '处理中' });

        adminService.adminAction('reviewPost', { postId: id, status, reason, schoolId: this.data.currentSchoolId }).then(() => {
                wx.hideLoading();
                wx.showToast({ title: successMsg });
                let list = that.data.list.slice();
                if (status === 'rejected' && list[index]) {
                    list[index] = Object.assign({}, list[index], {
                        ss_xx: Object.assign({}, list[index].ss_xx, { checked: 2 })
                    });
                } else {
                    list.splice(index, 1);
                }
                that.setData({ list });
            })
            .catch(err => {
                console.error("云函数调用失败", err);
                wx.hideLoading();
                wx.showToast({ title: '操作失败', icon: 'none' });
            });
    }
});
