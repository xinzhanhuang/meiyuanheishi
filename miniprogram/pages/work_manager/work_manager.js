const utils = require('../../utils/util');
const userService = require('../../services/user-service');
const workService = require('../../services/work-service');
const adminService = require('../../services/admin-service');

function can(permissions, name) {
    return permissions === '*' || (Array.isArray(permissions) && permissions.indexOf(name) !== -1) || permissions && permissions[name] === true;
}

Page({
    data: {
        currentTab: 0,
        workList: [],
        pendingList: [],
        aiLoading: false,
        openid: '',
        inputUrl: ''
        , contextReady: false, permissions: [], role: '', currentSchoolId: '', canReview: false, canAiManage: false, canQueueManage: false
    },

    onUrlInput(e) {
        this.setData({ inputUrl: e.detail.value });
    },

    onAddAndGenerate() {
        if (!this.data.canAiManage) return wx.showToast({ title: '无 AI 管理权限', icon: 'none' });
        const url = this.data.inputUrl;
        if (!url || !url.startsWith('http')) {
            wx.showToast({ title: '请输入有效链接', icon: 'none' });
            return;
        }

        this.setData({ aiLoading: true });
        wx.showLoading({ title: '处理中...' });

        workService.generate({ url }).then(res => {
            wx.hideLoading();

            if (res.success) {
                this.setData({ aiLoading: false, inputUrl: '' });
                wx.showToast({ title: '生成成功' });
                this.loadPendingPosts();
                this.setData({ currentTab: 1 }); // Switch to review
            } else {
                this.setData({ aiLoading: false });
                const msg = res.msg || res.error || '未知错误';
                wx.showModal({
                    title: '执行结果',
                    content: '分析结束: ' + msg,
                    showCancel: false
                });
                // No need to refresh workList as we didn't add anything
            }
        }).catch(err => {
            wx.hideLoading();
            this.setData({ aiLoading: false });
            wx.showToast({ title: '失败: ' + err.message, icon: 'none' });
        });
    },

    onLoad() {
        adminService.getContext().then(ctx => {
            const ids = Array.isArray(ctx.schoolIds) ? ctx.schoolIds : [];
            const app = getApp();
            const requested = app && typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '';
            const schoolId = ctx.role === 'super_admin' ? requested : (ids.indexOf(requested) !== -1 ? requested : ids[0]);
            const permissions = ctx.permissions || [];
            const canAiManage = ctx.role === 'super_admin' || can(permissions, 'operation.ai_manage');
            const canReview = can(permissions, 'reviewPost');
            if (!schoolId || (ctx.role !== 'super_admin' && ids.indexOf(schoolId) === -1) || (!canAiManage && !canReview)) throw new Error('无工作管理权限');
            this.setData({ contextReady: true, permissions, role: ctx.role || '', currentSchoolId: schoolId, canReview, canAiManage, canQueueManage: canAiManage, currentTab: canAiManage ? 0 : 1 });
            this.getOpenid();
            if (canAiManage) this.loadWorkArticles();
            if (canReview) this.loadPendingPosts();
        }).catch(err => { wx.showToast({ title: err.message || '无权限访问', icon: 'none' }); setTimeout(() => wx.navigateBack({ delta: 1 }), 500); });
    },

    getOpenid() {
        userService.getOpenId().then(openid => this.setData({ openid }))
            .catch(err => console.error('获取管理员身份失败', err));
    },

    switchTab(e) {
        const index = parseInt(e.currentTarget.dataset.index);
        this.setData({ currentTab: index });
        if (index === 0) {
            if (this.data.canQueueManage) this.loadWorkArticles();
        } else {
            this.loadPendingPosts();
        }
    },

    loadWorkArticles() {
        workService.getQueue().then(workList => this.setData({ workList }))
            .catch(() => wx.showToast({ title: '加载失败', icon: 'none' }));
    },

    loadPendingPosts() {
        adminService.adminAction('listPendingPosts', { schoolId: this.data.currentSchoolId }).then(result => this.setData({ pendingList: result.posts || result.list || [] }))
            .catch(() => wx.showToast({ title: '加载失败', icon: 'none' }));
    },

    onDeleteArticle(e) {
        if (!this.data.canQueueManage) return;
        const id = e.currentTarget.dataset.id;
        wx.showModal({
            title: '确认忽略',
            content: '确定要忽略这个任务吗？',
            success: (res) => {
                if (res.confirm) {
                    workService.deleteQueue(id).then(() => {
                        wx.showToast({ title: '已忽略' });
                        this.loadWorkArticles();
                    }).catch(() => wx.showToast({ title: '忽略失败', icon: 'none' }));
                }
            }
        });
    },

    onRunAI(e) {
        if (!this.data.canAiManage) return wx.showToast({ title: '无 AI 管理权限', icon: 'none' });
        const articleId = e.currentTarget.dataset.id; // Optional ID
        this.setData({ aiLoading: true });
        wx.showLoading({ title: 'AI 分析中...', mask: true });

        workService.generate({ articleId }).then(res => {
            wx.hideLoading();
            this.setData({ aiLoading: false });

            if (res.success) {
                const stats = res.stats;
                if (stats && stats.success > 0) {
                    wx.showToast({ title: '分析成功' });
                    this.setData({ currentTab: 1 });
                } else if (stats && stats.filtered > 0) {
                    wx.showModal({ title: '提示', content: 'AI判定内容不包含招聘信息，已自动忽略。', showCancel: false });
                } else {
                    // Success=true but no success/filtered? Limit reached or empty queue?
                    wx.showToast({ title: '无新内容生成', icon: 'none' });
                }

                // Refresh lists
                this.loadWorkArticles();
                this.loadPendingPosts();
            } else {
                const msg = res.msg || '未知错误';
                wx.showModal({
                    title: '执行失败',
                    content: msg,
                    showCancel: false
                });
                this.loadWorkArticles();
            }
        }).catch(err => {
            wx.hideLoading();
            this.setData({ aiLoading: false });
            wx.showToast({ title: err.message || '调用失败', icon: 'none' });
        });
    },

    onApprovePost(e) {
        if (!this.data.canReview) return;
        const id = e.currentTarget.dataset.id;
        wx.showModal({
            title: '确认发布',
            content: '确定发布这条内容吗？',
            success: (res) => {
                if (res.confirm) {
                    wx.showLoading({ title: '发布中...' });
                    adminService.adminAction('reviewPost', { postId: id, status: 'approved', schoolId: this.data.currentSchoolId }).then(() => {
                        wx.hideLoading();
                        wx.showToast({ title: '已发布' });
                        this.loadPendingPosts();
                    }).catch(err => {
                        wx.hideLoading();
                        wx.showToast({ title: err.message || '发布失败', icon: 'none' });
                    });
                }
            }
        });
    },

    onDeletePost(e) {
        if (!this.data.canReview) return;
        const id = e.currentTarget.dataset.id;
        wx.showModal({
            title: '确认拒绝',
            editable: true,
            placeholderText: '请输入拒绝理由',
            confirmColor: '#ff4d4f',
            success: (res) => {
                if (res.confirm) {
                    if (!res.content || !res.content.trim()) return wx.showToast({ title: '请填写拒绝理由', icon: 'none' });
                    adminService.adminAction('reviewPost', { postId: id, status: 'rejected', reason: res.content, schoolId: this.data.currentSchoolId }).then(() => {
                        wx.showToast({ title: '已拒绝' });
                        this.loadPendingPosts();
                    }).catch(err => wx.showToast({ title: err.message || '删除失败', icon: 'none' }));
                }
            }
        });
    },

    copyUrl(e) {
        const url = e.currentTarget.dataset.url;
        wx.setClipboardData({
            data: url,
            success: () => {
                wx.showToast({ title: '链接已复制' });
            }
        });
    },

    onPostTap(e) {
        const item = e.detail.item || e.currentTarget.dataset.item;
        const id = item._id;
        const schoolId = utils.getPostSchoolId(item);
        if (!schoolId) { wx.showToast({ title: '内容学校无法确定', icon: 'none' }); return; }
        wx.navigateTo({ url: utils.getPostTargetUrl({ postId: id, postType: 'ss', source: 'work_manager', schoolId }) });
    },


});
