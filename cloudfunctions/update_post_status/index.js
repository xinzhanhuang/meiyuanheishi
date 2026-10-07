const cloud = require('wx-server-sdk')
const { bumpForDocumentId } = require('./notification-signal')

cloud.init({
    env: cloud.DYNAMIC_CURRENT_ENV
})
const db = cloud.database()
const DEFAULT_SCHOOL_ID = 'tjarts'

function getPostSchoolId(post) {
    const topLevel = post && typeof post.schoolId === 'string' ? post.schoolId.trim() : ''
    const nested = post && post.ss_xx && typeof post.ss_xx.schoolId === 'string' ? post.ss_xx.schoolId.trim() : ''
    return (topLevel || nested).slice(0, 64)
}

function matchesSchoolContext(event, schoolId) {
    const requested = typeof event.schoolId === 'string' ? event.schoolId.trim() : ''
    return !!schoolId && (!requested || requested === schoolId)
}

function schoolWhere(schoolId, where) {
    const ownSchool = { schoolId };
    const schoolFilter = ownSchool;
    return db.command.and([where || {}, schoolFilter]);
}

async function isAdmin(openid) {
    const userResult = await db.collection('users').where({ _openid: openid }).limit(1).get()
    const user = userResult.data[0]
    if (!user) return false
    const systemResult = await db.collection('system').doc('system01').get()
    const ids = systemResult.data && systemResult.data.system && systemResult.data.system.glids
    return Array.isArray(ids) && ids.includes(user._id)
}

exports.main = async (event = {}, context) => {
    const { id, status, reason, action } = event

    if (!await isAdmin(cloud.getWXContext().OPENID)) {
        return { errCode: -3, errMsg: 'Permission denied' };
    }

    if (action === 'listPending') {
        const schoolId = typeof event.schoolId === 'string' && event.schoolId.trim()
            ? event.schoolId.trim().slice(0, 64) : '';
        if (!schoolId) return { errCode: -5, code: 'SCHOOL_MISSING' };
        const result = await db.collection('tianmeizhoubian')
            .where(schoolWhere(schoolId, { 'ss_xx.checked': db.command.in([false, 2]) }))
            .orderBy('time', 'desc').limit(100).get();
        return { success: true, list: result.data || [] };
    }

    if (!id || (action !== 'delete' && ![1, 2].includes(status))) {
        return { errCode: -1, errMsg: 'Invalid id or status' };
    }

    try {
        // 1. Get the post to find the author
        const postRes = await db.collection('tianmeizhoubian').doc(id).get();
        const post = postRes.data;
        if (!post || !post.ss_xx) return { errCode: -4, code: 'POST_NOT_FOUND', errMsg: 'Post not found' };
        const authorId = post.ss_xx.lzid;
        const schoolId = getPostSchoolId(post);
        if (!matchesSchoolContext(event, schoolId)) return { errCode: -5, code: 'SCHOOL_MISMATCH', errMsg: 'School mismatch' };

        if (action === 'delete') {
            await db.collection('tianmeizhoubian').doc(id).remove();
            return { success: true, deleted: id };
        }

        // 2. Update Post Status
        const updateRes = await db.collection('tianmeizhoubian').doc(id).update({
            data: {
                'ss_xx.checked': status
            }
        });

        // 3. If Rejected (status === 2), send notification
        if (status === 2 && authorId) {
            const notification = {
                id: Date.now().toString(), // Unique ID for message
                ssid: id, // Related Post ID
                postId: id,
                postType: 'zhoubian',
                source: 'message',
                schoolId: schoolId,
                type: 'reject', // Message Type
                name: '系统通知', // Sender Name
                photo: '/images/icon/system_notice.png', // System Icon (Fallback or specific)
                time: new Date().getTime(),
                plnr: reason || '无理由', // Reason as content
                ywnr: post.ss_xx.nr || '您的发布', // Snippet of original post
                isorder: false
            };

            await db.collection("users").doc(authorId).update({
                data: {
                    message: db.command.push(notification)
                }
            });
            await bumpForDocumentId(db, authorId);
        }

        return { stats: updateRes.stats, notificationSent: status === 2 };
    } catch (e) {
        console.error(e)
        return { errCode: -2, errMsg: e.errMsg };
    }
}
