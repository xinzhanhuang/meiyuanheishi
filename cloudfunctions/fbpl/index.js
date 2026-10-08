const cloud = require('wx-server-sdk')
const { bumpForDocumentId } = require('./notification-signal')

// 初始化 cloud
cloud.init({
  // API 调用都保持和云函数当前所在环境一致
  env: cloud.DYNAMIC_CURRENT_ENV
})

/*
消息类型：
1.pinglun
2.huifu
*/
async function activeRestriction(db, userId, schoolId, type) {
  let result
  try {
    result = await db.collection('user_restrictions').where({ userId, active: true }).limit(100).get()
  } catch (error) {
    // 首次部署前集合可能尚不存在；不影响原有评论链路。
    return null
  }
  const now = Date.now()
  return (result.data || []).find(item => {
    const expiresAt = Number(item.expiresAt)
    if (expiresAt && expiresAt <= now) return false
    const inSchool = item.scopeSchoolId === '*' || !item.scopeSchoolId || item.scopeSchoolId === schoolId
    const inType = item.type === type || item.type === 'both' || item.type === 'global_ban' || item.type === 'emergency_freeze'
    return inSchool && inType
  }) || null
}

function mazhuRecipients(detail, actorId, ownerId) {
  const saved = detail && Array.isArray(detail.Mazhu) ? detail.Mazhu : []
  return [...new Set(saved.filter(recipientId =>
    typeof recipientId === 'string' && recipientId && recipientId !== actorId && recipientId !== ownerId))]
}

exports.main = async (event = {}, context) => {
  const wxContext = cloud.getWXContext()
  if (!wxContext.OPENID) return { success: false, errCode: 'UNAUTHENTICATED' }
  if (!event.pinglunnr || !Array.isArray(event.pd)) {
    return { success: false, errCode: 'INVALID_ARGUMENT' }
  }
  const actorResult = await cloud.database().collection('users').where({
    _openid: wxContext.OPENID
  }).limit(1).get()
  const actor = actorResult.data[0]
  if (!actor) return { success: false, errCode: 'USER_NOT_FOUND' }
  if (actor.ban === true) return { success: false, code: 'ACCOUNT_BANNED', errCode: 'ACCOUNT_BANNED', message: '当前账号已被封禁' }

  const commentTime = Date.now()
  event.pinglunnr.plrid = actor._id
  event.pinglunnr.time = commentTime
  event.pinglunnr.pinglunID = `${event.pinglunnr.ssid}${commentTime}`
  event.pinglunnr.name = event.pinglunnr.name || '校园用户'
  event.pinglunnr.photo = event.pinglunnr.photo || '/images/message/touxiang1.png'
  console.log(event.pinglunnr)
  var pinglunnr = event.pinglunnr
  var pd = event.pd
  var Mazhu = []
  var liuyan = pinglunnr.liuyan
  var ku = 'ss'
  var id = event.pinglunnr.ssid
  var lzid = event.pinglunnr.lzid
  var plrid = event.pinglunnr.plrid
  var schoolId = ''

  if (typeof id !== 'string' || !id || typeof event.pinglunnr.wbnr !== 'string') {
    return { success: false, errCode: 'INVALID_COMMENT' }
  }

  const _ = cloud.database().command

  if (liuyan == true) {
    ku = 'tj',
      event.pinglunnr.ywnr = event.pinglunnr.title
  }
  // 学校归属以云端帖子为准，缺字段的测试内容不可归属到任何学校。
  try {
    const postResult = await cloud.database().collection(ku).doc(id).get()
    if (!postResult.data) return { success: false, errCode: 'POST_NOT_FOUND' }
    const post = postResult.data || {}
    const detail = post.ss_xx || {}
    Mazhu = Array.isArray(detail.Mazhu) ? detail.Mazhu : []
    schoolId = (typeof post.schoolId === 'string' && post.schoolId.trim())
      || (typeof detail.schoolId === 'string' && detail.schoolId.trim())
      || ''
    if (!schoolId) return { success: false, errCode: 'SCHOOL_MISSING' }
    const requestedSchoolId = typeof event.schoolId === 'string'
      ? event.schoolId.trim()
      : (event.pinglunnr && typeof event.pinglunnr.schoolId === 'string' ? event.pinglunnr.schoolId.trim() : '')
    if (requestedSchoolId && requestedSchoolId !== schoolId) return { success: false, errCode: 'SCHOOL_MISMATCH' }
    if (detail.lzid) lzid = detail.lzid
    if (pd[1] !== '' && Array.isArray(detail.huifunr)) {
      const parent = detail.huifunr.find(comment => String(comment.plrid) === String(pd[1]) && String(comment.time) === String(pd[2]))
      if (parent && parent.plrid) {
        const requestedTarget = event.pinglunnr.bhfid
        const replyAuthors = Array.isArray(parent.huifu) ? parent.huifu.map(reply => String(reply.plrid)) : []
        const targetAllowed = String(requestedTarget) === String(parent.plrid) || replyAuthors.includes(String(requestedTarget))
        event.pinglunnr.bhfid = targetAllowed ? requestedTarget : parent.plrid
      }
    }
  } catch (error) {
    return { success: false, errCode: 'POST_NOT_FOUND' }
  }
  event.pinglunnr.schoolId = schoolId
  var path = "pages/plate2/plate2?id=" + id + "&fenxiang=true&liuyan=" + liuyan + "&schoolId=" + encodeURIComponent(schoolId)
  const restricted = await activeRestriction(cloud.database(), actor._id, schoolId, 'comment')
  if (restricted) return { success: false, code: 'ACCOUNT_RESTRICTED', errCode: 'ACCOUNT_RESTRICTED', message: '当前账号暂时禁止评论' }
  if (pd[1] != "") {
    //这说明是回复评论
    console.log("回复评论：", id, pd)

    return await cloud.database().collection(ku).where({
      "_id": id,
      "ss_xx.huifunr.plrid": pd[1],
      "ss_xx.huifunr.time": pd[2]
    }).update({
      data: {
        // 添加记录
        'ss_xx.huifunr.$.huifunb': _.inc(1),
        'ss_xx.huifunr.$.huifu': _.push(event.pinglunnr),
        'ss_xx.huifunb': _.inc(1),
      }
    }).then(async (res) => {
      ////给自己加评论过记录
      var pinglunguode = {
        id: event.pinglunnr.ssid,
        time: event.pinglunnr.time,
        nr: event.pinglunnr.ywnr,
        plnr: event.pinglunnr.wbnr,
      }
      ////给别人发送消息(被回复者)
      //额外加个判断是否是留言
      var newmessage = {
        id: event.pinglunnr.ssid + event.pinglunnr.time,
        ssid: event.pinglunnr.ssid,
        postId: event.pinglunnr.ssid,
        postType: 'ss',
        commentId: event.pinglunnr.ssid + event.pinglunnr.time,
        replyId: event.pinglunnr.pinglunID,
        source: 'message',
        schoolId: schoolId,
        type: "huifu",
        time: event.pinglunnr.time,
        bhfpl: event.pinglunnr.bhfpl,
        plnr: event.pinglunnr.wbnr,
        name: event.pinglunnr.name,
        photo: event.pinglunnr.photo,
        isorder: event.pinglunnr.isorder
      }
      if (liuyan == true) {
        newmessage.liuyan = true
      } else {
        newmessage.liuyan = false
      }
      //判断是否回复的自己
      if (event.pinglunnr.bhfid != plrid) {
        //不是回复的自己
        await cloud.database().collection('users').doc(event.pinglunnr.bhfid).update({
          data: {
            message: _.push(newmessage)
          }
        }).then(async (res) => {
          await bumpForDocumentId(cloud.database(), event.pinglunnr.bhfid)
          //console.log("!!!!",res)
          if (pd[0] != true && liuyan == false) {
            //首次评论加记录（最多保留 10 条）
            cloud.database().collection('users').doc(plrid).update({
              data: {
                pinglunguode: _.push({ each: [pinglunguode], slice: -10 })
              }
            }).then((res) => {
              console.log("成功")
            })
          }
          console.log("开始检测进行回复")
          /////////////////////////////////////////////////////////////
          //1.获取待操作用户的信息
          cloud.database().collection('users').doc(event.pinglunnr.bhfid).get().then((res) => {
            //2.取到用户数据进行判断在线状态
            console.log("取到用户数据进行判断在线状态:", res.data.online)
            console.log("取到用户数据进行判断授权状态:", res.data.allow)
            console.log("取到用户数据进行判断次数剩余状态:", res.data.msgnb)
            var online = res.data.online
            var msgnb = res.data.msgnb
            var openid = res.data._openid
            if (!online) {

              if (msgnb[1] > 0) {


                //消息数据格式化
                //name 10
                //thing 20
                var name = event.pinglunnr.name
                var bhfpl = event.pinglunnr.bhfpl
                var wbnr = event.pinglunnr.wbnr

                if (name.length > 20) {
                  name = name.substr(0, 10) + "..."
                }
                if (wbnr.length > 20) {
                  wbnr = wbnr.substr(0, 17) + "..."
                }
                if (bhfpl.length > 20) {
                  bhfpl = bhfpl.substr(0, 17) + "..."
                }

                cloud.openapi.subscribeMessage.send({
                  touser: openid,
                  page: path,
                  lang: 'zh_CN',
                  data: {
                    thing17: {
                      //被回复评论
                      value: bhfpl
                    },
                    thing3: {
                      //评论人
                      value: name
                    },
                    thing8: {
                      //评论内容
                      value: wbnr
                    }
                  },
                  templateId: 'hs60e8rl8z2e_dMIRqBgT5izdt7qw_e9O3Y8xWFh9pY',

                  miniprogramState: 'formal', //正式版
                }).then((res) => {
                  console.log("发送被回复订阅：", res)
                  //还没加结果判断处理
                  //1.扣除剩余次数
                  cloud.database().collection('users').doc(event.pinglunnr.bhfid).update({
                    data: {

                      'msgnb.1': cloud.database().command.inc(-1)
                      //减去一次
                    }
                  })
                }).catch((res) => {
                  console.log("打印错误信息：", res)
                  var first = JSON.stringify(res).includes()
                  if (first) {
                    //1.剩余次数直接清零
                    cloud.database().collection('users').doc(event.pinglunnr.bhfid).update({
                      data: {

                        'msgnb.1': 0
                        //直接清零
                      }
                    })
                  }
                })


              }
            }
          })
          /////////////////////////////////////////////////////////////
          return result
        }).catch((res) => {
          return false
        })
      }
    })

  } else {


    //这是正常评论说说
    console.log("这是评论说说：", id)
    return await cloud.database().collection(ku).doc(id).update({
      data: {
        // 表示将 done 字段置为 true
        ss_xx: {
          "huifunr": _.push(event.pinglunnr),
          "huifunb": _.inc(1)
        }
      }
    }).then(async (res) => {
      ////给自己加评论过记录
      var pinglunguode = {
        id: event.pinglunnr.ssid,
        time: event.pinglunnr.time,
        nr: event.pinglunnr.ywnr,
        plnr: event.pinglunnr.wbnr,
      }
      ////给别人发送消息(帖子主)
      var newmessage = {
        id: event.pinglunnr.ssid + event.pinglunnr.time,
        ssid: event.pinglunnr.ssid,
        postId: event.pinglunnr.ssid,
        postType: 'ss',
        commentId: event.pinglunnr.ssid + event.pinglunnr.time,
        source: 'message',
        schoolId: schoolId,
        type: "pinglun",
        time: event.pinglunnr.time,
        ywnr: event.pinglunnr.ywnr,
        plnr: event.pinglunnr.wbnr,
        name: event.pinglunnr.name,
        photo: event.pinglunnr.photo,
        isorder: event.pinglunnr.isorder
      }
      if (liuyan == true) {
        newmessage.liuyan = true
      } else {
        newmessage.liuyan = false
      }

      const recipients = mazhuRecipients({ Mazhu }, plrid, lzid)
      if (recipients.length > 0) {
        newmessage.type = "Mazhupinglun"
        await Promise.all(recipients.map(async recipientId => {
          try {
            await cloud.database().collection('users').doc(recipientId).update({
              data: { message: _.push(newmessage) }
            })
            await bumpForDocumentId(cloud.database(), recipientId)
          } catch (error) {
            console.error('马住通知写入失败', recipientId, error)
          }
        }))
      }



      //给帖子主发消息(自己不是帖子主)
      if (lzid != plrid) {
        console.log("这是给楼主发消息：", lzid)
        await cloud.database().collection('users').doc(lzid).update({
          data: {
            message: _.push(newmessage)
          }
        }).then(async (res) => {
          await bumpForDocumentId(cloud.database(), lzid)
          //console.log("!!!!",res)
          if (pd[0] != true && liuyan == false) {
            cloud.database().collection('users').doc(plrid).update({
              data: {
                pinglunguode: _.push({ each: [pinglunguode], slice: -10 })
              }
            }).then((res) => {
              console.log("成功")
            })
          }
          console.log("开始检测进行评论")
          /////////////////////////////////////////////////////////////
          //1.获取待操作用户的信息
          cloud.database().collection('users').doc(lzid).get().then((res) => {
            //2.取到用户数据进行判断在线状态
            console.log("取到用户数据进行判断在线状态:", res.data.online)
            console.log("取到用户数据进行判断授权状态:", res.data.allow)
            console.log("取到用户数据进行判断次数剩余状态:", res.data.msgnb)
            var online = res.data.online
            var msgnb = res.data.msgnb
            var openid = res.data._openid


            if (!online) {
              console.log("不在线才可")
              if (msgnb[1] > 0) {
                //可推送回复消息
                ///////////时间
                //消息数据格式化
                //name 10
                //thing 20
                var name = event.pinglunnr.name
                var ywnr = event.pinglunnr.ywnr
                var wbnr = event.pinglunnr.wbnr

                if (name.length > 20) {
                  name = name.substr(0, 10) + "..."
                }
                if (ywnr.length > 20) {
                  ywnr = ywnr.substr(0, 17) + "..."
                }
                if (wbnr.length > 20) {
                  wbnr = wbnr.substr(0, 17) + "..."
                }


                console.log("推送评论消息")


                cloud.openapi.subscribeMessage.send({
                  touser: openid,
                  page: path,
                  lang: 'zh_CN',
                  data: {
                    thing17: {
                      //评论人
                      value: ywnr
                    },
                    thing3: {
                      //评论内容
                      value: name
                    },
                    thing8: {
                      //评论内容
                      value: wbnr
                    }
                  },
                  templateId: 'hs60e8rl8z2e_dMIRqBgT5izdt7qw_e9O3Y8xWFh9pY',

                  miniprogramState: 'formal', //正式版
                }).then((res) => {
                  console.log("发送被回复订阅：", res)
                  //还没加结果判断处理
                  //1.扣除剩余次数
                  cloud.database().collection('users').doc(lzid).update({
                    data: {

                      'msgnb.1': cloud.database().command.inc(-1)
                      //减去一次
                    }
                  })
                }).catch((res) => {
                  console.log("打印错误信息：", res)
                  var first = JSON.stringify(res).includes()
                  if (first) {
                    //1.剩余次数直接清零
                    cloud.database().collection('users').doc(lzid).update({
                      data: {

                        'msgnb.1': 0
                        //直接清零
                      }
                    })
                  }
                })

              }


            }


          })
          /////////////////////////////////////////////////////////////
          return true
        }).catch((res) => {
          return false
        })
      }
    })
  }



}

exports._private = { mazhuRecipients }
