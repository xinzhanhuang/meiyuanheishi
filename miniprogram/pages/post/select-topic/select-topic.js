const sectionService = require('../../../services/section-service')
const app = getApp()

Page({
  data: {
    topicGroupList: [],
    activeTopicName: ''
  },

  onLoad(options) {
    const schoolId = (app.currentSchool && (app.currentSchool.schoolId || app.currentSchool.name)) ||
      (typeof app.getCurrentSchoolId === 'function' ? app.getCurrentSchoolId() : '')
    const custom = Array.isArray(app.choosetitle1) ? app.choosetitle1 : []
    const topicGroupList = sectionService.getGroupedSections(schoolId, custom)

    this.setData({
      topicGroupList,
      activeTopicName: options.currentTopic || ''
    })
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
      desc: topic.desc || '',
      groupId: group.id,
      groupName: groupName,
      groupColor: group.color || '#3A62D7',
      subList: subList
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
