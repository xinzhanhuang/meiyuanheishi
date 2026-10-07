const admin = require('../../services/admin-service')
Page({
  data: { tab: 0, roles: [], requests: [], appeals: [], logs: [], userId: '', schoolIds: '', role: 'school_moderator' },
  onLoad() { admin.getAdminContext().then(ctx => { if (ctx.role !== 'super_admin') throw new Error('仅超级管理员可访问'); this.setData({ ready: true }); this.load() }).catch(e => { wx.showToast({ title: e.message || '无权限', icon: 'none' }); setTimeout(() => wx.navigateBack({ delta: 1 }), 500) }) },
  switchTab(e) { this.setData({ tab: Number(e.currentTarget.dataset.tab) }); this.load() },
  load() { const tasks = [() => admin.listAdminRoles(), () => admin.listGlobalBanRequests(), () => admin.listAppeals(), () => admin.listLogs()]; tasks[this.data.tab]().then(list => this.setData({ [['roles', 'requests', 'appeals', 'logs'][this.data.tab]]: list })).catch(() => wx.showToast({ title: '加载失败', icon: 'none' })) },
  input(e) { const key = e.currentTarget.dataset.key; this.setData({ [key]: key === 'role' ? ['school_admin', 'school_moderator'][Number(e.detail.value)] : e.detail.value }) },
  createRole() { const d = this.data; if (!d.userId || !d.schoolIds) return wx.showToast({ title: '请填写用户 ID 和学校', icon: 'none' }); wx.showModal({ title: '确认授权', content: `${d.userId} · ${d.role}`, success: r => { if (r.confirm) admin.createAdminRole(d.userId.trim(), d.role, d.schoolIds.split(',').map(s => s.trim()).filter(Boolean)).then(() => this.load()).catch(() => wx.showToast({ title: '授权失败', icon: 'none' })) } }) },
  deactivate(e) { this.reason('确认停用管理员', reason => admin.deactivateAdminRole(e.currentTarget.dataset.id, reason)) },
  decideBan(e) { this.reason('处理封禁申请', reason => admin[e.currentTarget.dataset.decision](e.currentTarget.dataset.id, reason)) },
  decideAppeal(e) { this.reason('处理申诉', reason => admin.processAppeal(e.currentTarget.dataset.id, e.currentTarget.dataset.decision, reason)) },
  reason(title, done) { wx.showModal({ title, editable: true, placeholderText: '请输入理由（必填）', success: r => { const reason = String(r.content || '').trim(); if (!r.confirm) return; if (!reason) return wx.showToast({ title: '理由必填', icon: 'none' }); done(reason).then(() => { wx.showToast({ title: '已处理' }); this.load() }).catch(() => wx.showToast({ title: '处理失败', icon: 'none' })) } }) }
})
