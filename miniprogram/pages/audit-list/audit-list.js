const app = getApp();
const utils = require('../../utils/util');
const adminService = require('../../services/admin-service');

function can(permissions, name) {
    return permissions === '*' || (Array.isArray(permissions) && permissions.indexOf(name) !== -1) || permissions && permissions[name] === true;
}

Page({
    data: {
        list: [], contextReady: false, permissions: [], currentSchoolId: '', role: '', canReview: false, canDelete: false
    },

    onLoad: function (options) {
        this._skipNextShow = true;
        adminService.getContext().then(ctx => {
            const ids = Array.isArray(ctx.schoolIds) ? ctx.schoolIds : [];
            const app = getApp();
            const requested = app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '';
            const schoolId = ctx.role === 'super_admin' ? (requested || 'tjarts') : (ids.indexOf(requested) !== -1 ? requested : ids[0]);
            const permissions = ctx.permissions || [];
            if (!schoolId || (ctx.role !== 'super_admin' && ids.indexOf(schoolId) === -1) || !can(permissions, 'listPendingPosts')) throw new Error('无审核权限');
            this.setData({ contextReady: true, permissions, role: ctx.role || '', currentSchoolId: schoolId, canReview: can(permissions, 'reviewPost'), canDelete: can(permissions, 'softDeletePost') || can(permissions, 'hidePost') });
            this.getList();
        }).catch(err => { wx.showToast({ title: err.message || '无权限访问', icon: 'none' }); setTimeout(() => wx.navigateBack({ delta: 1 }), 500); });
    },

    onShow: function () {
        if (this._skipNextShow) {
            this._skipNextShow = false;
            return;
        }
        this.getList();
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
        // 进入详情页
        wx.navigateTo({
            url: utils.getPostTargetUrl({ postId: id, postType: e.currentTarget.dataset.type || (e.currentTarget.dataset.collection === 'tianmeizhoubian' ? 'zhoubian' : 'ss'), source: 'admin' })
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
