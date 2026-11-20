// package-post/pages/post/select-topic/select-topic.js - 话题选择页
const sectionService = require('../../../../services/section-service')
const themeService = require('../../../../utils/theme')
const app = getApp()

Page({
  data: {
    topicGroupList: [],
    activeTopicName: ''
  },

  onLoad(options) {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}

    const schoolId = (app.currentSchool && (app.currentSchool.schoolId || app.currentSchool.name)) ||
      (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
    const custom = Array.isArray(app.choosetitle1) ? app.choosetitle1 : []
    const topicGroupList = sectionService.getGroupedSections(schoolId, custom)

    let activeTopicName = (options && options.currentTopic) || ''
    try {
      if (typeof activeTopicName === 'string' && activeTopicName.includes('%')) {
        activeTopicName = decodeURIComponent(activeTopicName)
      }
    } catch (_) {}

    this.setData({
      topicGroupList,
      activeTopicName
    })

    // 静默尝试从云数据库拉取最新板块数据 (支持运营人员后台热更新)
    if (typeof sectionService.fetchCloudTopics === 'function') {
      sectionService.fetchCloudTopics().then(updatedGroups => {
        if (Array.isArray(updatedGroups) && updatedGroups.length > 0) {
          this.setData({ topicGroupList: updatedGroups })
        }
      }).catch(() => {})
    }
  },

  onShow() {
    try {
      themeService.applyThemeToPage(this)
    } catch (_) {}
  },

  onSelectTopic(e) {
    const topic = e.currentTarget.dataset.topic
    const group = e.currentTarget.dataset.group || {}
    if (!topic) return

    this.setData({ activeTopicName: topic.name })

    const groupName = group.displayName || (group.name ? group.name.replace(/\n/g, '') : '校园板块')
    const subList = Array.isArray(group.list) ? group.list.map(x => x.name) : []

    const selectedData = {
      id: topic.id,
      name: topic.name,
      emoji: topic.emoji || '📌',
      bg: topic.bg || '#F5F6F8',
      desc: topic.desc || '',
      subTitle: topic.subTitle || topic.desc || '',
      groupId: group.id,
      groupName: groupName,
      groupColor: group.color || '#3A62D7',
      subList: subList,
      warning: topic.warning || '',
      hint: topic.hint || '',
      introduction: topic.introduction || '',
      subCategories: Array.isArray(topic.subCategories) ? topic.subCategories : []
    }

    // 存入全局供发帖页 onShow 消费
    app.selectedTopicItemRelease = selectedData

    // 微信轻触反馈
    if (typeof wx.vibrateShort === 'function') {
      try {
        wx.vibrateShort({ type: 'light' })
      } catch (err) {}
    }

    setTimeout(() => {
      wx.navigateBack()
    }, 180)
  }
})
