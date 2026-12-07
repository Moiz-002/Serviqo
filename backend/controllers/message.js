const mongoose = require('mongoose');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const User = require('../models/User');
const Job = require('../models/Job');
const Bid = require('../models/Bid');
const { emitToUser, emitToUsers, notifyNewMessage, clearMessageNotifications } = require('../services/realtime');
const { pushSafely } = require('../services/push');

async function getConversations(req, res) {
  const conversations = await Conversation.find({ participants: req.user._id })
    .populate('participants', 'name profilePicture role')
    .populate('job', 'title status')
    .sort({ lastMessageAt: -1 });
  const unreadCounts = conversations.length
    ? await Message.aggregate([
      {
        $match: {
          conversation: { $in: conversations.map((conversation) => conversation._id) },
          sender: { $ne: new mongoose.Types.ObjectId(String(req.user._id)) },
          isRead: { $ne: true },
        },
      },
      { $group: { _id: '$conversation', unreadCount: { $sum: 1 } } },
    ])
    : [];
  const unreadByConversation = new Map(
    unreadCounts.map(({ _id, unreadCount }) => [String(_id), unreadCount]),
  );

  return res.json({
    conversations: conversations.map((conversation) => ({
      ...conversation.toObject(),
      unreadCount: unreadByConversation.get(String(conversation._id)) || 0,
    })),
  });
}

async function getOrCreateConversation(req, res) {
  const { participantId, jobId } = req.body;
  if (!mongoose.Types.ObjectId.isValid(participantId) || String(participantId) === String(req.user._id)) {
    return res.status(400).json({ error: 'A valid other participant is required' });
  }
  if (jobId && !mongoose.Types.ObjectId.isValid(jobId)) {
    return res.status(400).json({ error: 'Invalid job ID' });
  }

  const otherParticipant = await User.findById(participantId).select('role isActive isVerified cnicVerified');
  if (!otherParticipant || !otherParticipant.isActive) {
    return res.status(404).json({ error: 'Participant not found' });
  }
  const rolesAllowed = (req.user.role === 'customer' && otherParticipant.role === 'worker')
    || (req.user.role === 'worker' && otherParticipant.role === 'customer');
  if (!rolesAllowed) return res.status(403).json({ error: 'Messaging is limited to customers and workers' });

  if (jobId) {
    const job = await Job.findById(jobId).select('customer assignedWorker status');
    if (!job) return res.status(404).json({ error: 'Job not found' });
    const isCustomerOwner = req.user.role === 'customer'
      && String(job.customer) === String(req.user._id);
    const isOwnersAssignedWorker = isCustomerOwner
      && String(job.assignedWorker) === String(participantId);
    const isAssignedWorker = req.user.role === 'worker'
      && String(job.assignedWorker) === String(req.user._id)
      && String(otherParticipant._id) === String(job.customer);
    const isEligibleRecommendedWorker = isCustomerOwner
      && job.status === 'open'
      && otherParticipant.role === 'worker'
      && otherParticipant.isVerified
      && otherParticipant.cnicVerified;
    // A customer can talk to any worker who sent a proposal for their job
    // (to ask questions or negotiate) before choosing one.
    const isBidder = isCustomerOwner
      && !isOwnersAssignedWorker
      && !isEligibleRecommendedWorker
      && otherParticipant.role === 'worker'
      && Boolean(await Bid.exists({ job: job._id, worker: otherParticipant._id, status: { $in: ['pending', 'countered', 'accepted'] } }));
    if (!isAssignedWorker && !isOwnersAssignedWorker && !isEligibleRecommendedWorker && !isBidder) {
      return res.status(403).json({ error: 'You cannot start a conversation for this job' });
    }
  }

  let conversation = await Conversation.findOne({
    participants: { $all: [req.user._id, participantId] },
    ...(jobId && { job: jobId }),
  });

  if (!conversation) {
    conversation = await Conversation.create({
      participants: [req.user._id, participantId],
      ...(jobId && { job: jobId }),
    });
  }

  await conversation.populate('participants', 'name profilePicture role');
  if (conversation.job) await conversation.populate('job', 'title status');

  return res.json({ conversation });
}

async function getMessages(req, res) {
  const conversation = await Conversation.findOne({
    _id: req.params.conversationId,
    participants: req.user._id,
  });

  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });

  const unreadMessages = await Message.find({
    conversation: req.params.conversationId,
    sender: { $ne: req.user._id },
    isRead: { $ne: true },
  }).select('_id sender');

  if (unreadMessages.length) {
    await Message.updateMany(
      { _id: { $in: unreadMessages.map((message) => message._id) } },
      { $set: { isRead: true, deliveryStatus: 'read' } },
    );
    emitToUsers(
      [...new Set(unreadMessages.map((message) => String(message.sender)))],
      'message:status',
      {
        conversationId: String(conversation._id),
        messageIds: unreadMessages.map((message) => String(message._id)),
        status: 'read',
      },
    );
  }

  // Opening the chat clears its bell entry (in the background).
  clearMessageNotifications(req.user._id, String(conversation._id));

  const messages = await Message.find({ conversation: req.params.conversationId })
    .populate('sender', 'name profilePicture')
    .sort({ createdAt: 1 });

  return res.json({ messages });
}

function parseLocation(body) {
  const lat = Number(body.lat ?? body.latitude);
  const lng = Number(body.lng ?? body.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  const label = typeof body.locationLabel === 'string' ? body.locationLabel.trim().slice(0, 200) : '';
  return { lat, lng, ...(label && { label }) };
}

async function sendMessage(req, res) {
  const rawText = typeof req.body.text === 'string' ? req.body.text : req.body.content;
  const text = typeof rawText === 'string' ? rawText.trim() : '';
  // .fields() gives req.files as { image: [file], audio: [file] }.
  const files = req.files || {};
  const imageUrl = req.file?.path || files.image?.[0]?.path;
  const audioUrl = files.audio?.[0]?.path;
  const audioDuration = Number(req.body.audioDuration) || undefined;
  const location = parseLocation(req.body || {});
  if (!text && !imageUrl && !audioUrl && !location) {
    return res.status(400).json({ error: 'A message, photo, voice note or location is required' });
  }

  const conversation = req.conversation || await Conversation.findOne({
    _id: req.params.conversationId,
    participants: req.user._id,
  });

  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });

  const message = await Message.create({
    conversation: req.params.conversationId,
    sender: req.user._id,
    text,
    ...(imageUrl && { imageUrl }),
    ...(audioUrl && { audioUrl, audioDuration }),
    ...(location && { location }),
  });

  conversation.lastMessage = text
    || (imageUrl ? '📷 Photo' : audioUrl ? '🎤 Voice message' : location ? '📍 Location' : '');
  conversation.lastMessageAt = new Date();
  await conversation.save();

  await message.populate('sender', 'name profilePicture');
  emitToUser(req.user._id, 'message:sent', {
    conversationId: String(conversation._id),
    message,
  });
  emitToUsers(
    conversation.participants.filter((participant) => String(participant) !== String(req.user._id)),
    'message:created',
    { conversationId: String(conversation._id), message },
  );
  const recipients = conversation.participants
    .filter((participant) => String(participant) !== String(req.user._id));
  for (const recipient of recipients) pushSafely([recipient], {
    title: req.user.name || 'New message',
    body: (text || conversation.lastMessage || 'New message').slice(0, 140),
    data: {
      type: 'message',
      recipientId: String(recipient),
      conversationId: String(conversation._id),
      jobId: conversation.job ? String(conversation.job) : '',
    },
  });

  // Bell notification on web, grouped per conversation. Runs in the
  // background so sending a message is never slowed down by it.
  User.find({ _id: { $in: recipients } }).select('role')
    .then((people) => Promise.all(people.map((person) => notifyNewMessage(person._id, {
      senderName: req.user.name,
      preview: text || conversation.lastMessage,
      conversationId: String(conversation._id),
      role: person.role,
    }))))
    .catch((error) => console.error('Unable to notify message recipients:', error.message));

  return res.status(201).json({ message });
}

module.exports = { getConversations, getOrCreateConversation, getMessages, sendMessage };
