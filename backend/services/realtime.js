let io;
const Notification = require('../models/Notification');
const { pushSafely } = require('./push');

function configureRealtime(socketServer) {
  io = socketServer;
  return io;
}

function emitToUser(userId, event, payload) {
  if (!io || !userId) return;
  io.to(`user:${String(userId)}`).emit(event, payload);
}

function emitToUsers(userIds, event, payload) {
  [...new Set(userIds.filter(Boolean).map(String))].forEach((userId) => {
    emitToUser(userId, event, payload);
  });
}

async function createNotification(recipient, values) {
  const notification = await Notification.create({ recipient, ...values });
  emitToUser(recipient, 'notification:created', notification.toObject());
  pushSafely([recipient], {
    title: notification.title,
    body: notification.message,
    data: {
      type: notification.type,
      recipientId: String(recipient),
      href: notification.href,
      notificationId: String(notification._id),
    },
  });
  return notification;
}

async function notifySafely(recipient, values) {
  if (!recipient) return null;
  try {
    return await createNotification(recipient, values);
  } catch (error) {
    console.error('Unable to create notification:', error.message);
    return null;
  }
}

// In-app notification for a chat message. One unread entry per conversation
// is kept up to date instead of one per message, so a busy chat does not
// flood the bell. The mobile push for the message is sent by the caller.
async function notifyNewMessage(recipient, { senderName, preview, conversationId, role }) {
  if (!recipient) return null;
  try {
    const base = role === 'worker' ? '/worker/messages' : '/customer/messages';
    const href = `${base}?conversation=${conversationId}`;
    const notification = await Notification.findOneAndUpdate(
      { recipient, type: 'new_message', href, read: false },
      {
        $set: {
          title: `New message from ${senderName || 'Serviqo user'}`,
          message: String(preview || 'New message').slice(0, 140),
        },
        $setOnInsert: { recipient, type: 'new_message', href, read: false },
      },
      { upsert: true, new: true },
    );
    emitToUser(recipient, 'notification:created', notification.toObject());
    return notification;
  } catch (error) {
    console.error('Unable to create message notification:', error.message);
    return null;
  }
}

// Marks a conversation's "new message" notifications read once the user has
// seen the chat, and tells their open tabs to refresh the bell.
async function clearMessageNotifications(userId, conversationId) {
  try {
    const result = await Notification.updateMany(
      { recipient: userId, type: 'new_message', href: { $regex: `conversation=${conversationId}$` }, read: false },
      { $set: { read: true } },
    );
    if (result.modifiedCount) emitToUser(userId, 'notifications:changed', {});
  } catch (error) {
    console.error('Unable to clear message notifications:', error.message);
  }
}

// Fan a notification out to every administrator. Used for platform events an
// admin must act on (worker verification submissions, new disputes). Required
// lazily to avoid a require cycle between the User model and this service.
async function notifyAdmins(values) {
  try {
    const User = require('../models/User');
    const admins = await User.find({ role: 'admin' }).select('_id').lean();
    return await Promise.all(admins.map((admin) => notifySafely(admin._id, values)));
  } catch (error) {
    console.error('Unable to notify administrators:', error.message);
    return [];
  }
}

module.exports = {
  configureRealtime,
  emitToUser,
  emitToUsers,
  createNotification,
  notifySafely,
  notifyAdmins,
  notifyNewMessage,
  clearMessageNotifications,
};
