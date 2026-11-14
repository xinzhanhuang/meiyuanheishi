Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    progress: { type: Object, value: null },
    title: { type: String, value: '我的大主持考核' },
    tip: { type: String, value: '自然月内发满5篇校园贴+5条评论即达标；当月任命免考；连续2个月未达标进入开放挑战。' },
    kind: { type: String, value: 'big' }
  },
  methods: {
    openRules() { this.triggerEvent('rules') }
  }
})
