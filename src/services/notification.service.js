const Notification = require('../models/Notification');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const logger = require('../config/logger');
const { parsePagination, paginationMeta, escapeRegex, normalizeSort } = require('../utils/pagination');
const {
  SORTABLE_FIELDS,
  NOTIFICATION_TYPE_VALUES,
  NOTIFICATION_PRIORITY_VALUES,
  NOTIFICATION_RELATED_MODELS,
} = require('../config/constants');

async function createNotification(ctx, payload = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  const recipient = await User.findOne({
    _id: payload.recipient,
    organization: ctx.organizationId,
    isDeleted: false,
  }).select('_id');
  if (!recipient) throw ApiError.badRequest('Recipient not found in this organization', [{ field: 'recipient', message: 'Recipient not found in this organization' }]);

  const notification = await Notification.create({
    organization: ctx.organizationId,
    recipient: payload.recipient,
    sender: ctx.user ? ctx.user._id : null,
    title: payload.title,
    message: payload.message,
    type: NOTIFICATION_TYPE_VALUES.includes(payload.type) ? payload.type : 'info',
    priority: NOTIFICATION_PRIORITY_VALUES.includes(payload.priority) ? payload.priority : 'normal',
    relatedModel: NOTIFICATION_RELATED_MODELS.includes(payload.relatedModel) ? payload.relatedModel : null,
    relatedId: payload.relatedId || null,
    actionUrl: payload.actionUrl || '',
  });
  return notification.populate('recipient', 'firstName lastName email');
}

/**
 * Internal helper used by other services to fan out notifications.
 * Ignores missing/invalid recipients and never throws.
 */
async function notifyUsers(organizationId, recipients, payload = {}, senderId = null) {
  try {
    if (!organizationId) return 0;
    const uniqueIds = [...new Set((recipients || []).filter(Boolean).map((id) => String(id)))];
    if (!uniqueIds.length) return 0;

    const validUsers = await User.find({
      _id: { $in: uniqueIds },
      organization: organizationId,
      isDeleted: false,
    }).select('_id').lean();
    if (!validUsers.length) return 0;

    const docs = validUsers.map((user) => ({
      organization: organizationId,
      recipient: user._id,
      sender: senderId || null,
      title: payload.title || 'Notification',
      message: payload.message || '',
      type: NOTIFICATION_TYPE_VALUES.includes(payload.type) ? payload.type : 'info',
      priority: NOTIFICATION_PRIORITY_VALUES.includes(payload.priority) ? payload.priority : 'normal',
      relatedModel: NOTIFICATION_RELATED_MODELS.includes(payload.relatedModel) ? payload.relatedModel : null,
      relatedId: payload.relatedId || null,
      actionUrl: payload.actionUrl || '',
    }));

    await Notification.insertMany(docs, { ordered: false });
    return docs.length;
  } catch (error) {
    logger.error('Notification fan-out failed', { error: error.message });
    return 0;
  }
}

async function listNotifications(ctx, query = {}) {
  const match = { recipient: ctx.user._id, isDeleted: false };
  if (ctx.organizationId) match.organization = ctx.organizationId;
  if (query.isRead !== undefined && query.isRead !== '') match.isRead = String(query.isRead) === 'true';
  if (query.type) match.type = query.type;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    match.$or = [{ title: regex }, { message: regex }];
  }

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const safeSort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.notifications, { createdAt: -1 });

  const unreadMatch = { recipient: ctx.user._id, isDeleted: false, isRead: false };
  if (ctx.organizationId) unreadMatch.organization = ctx.organizationId;
  if (query.type) unreadMatch.type = query.type;

  const [items, total, unreadCount] = await Promise.all([
    Notification.find(match).sort(safeSort).skip(skip).limit(limit).populate('sender', 'firstName lastName email').lean(),
    Notification.countDocuments(match),
    Notification.countDocuments(unreadMatch),
  ]);

  return { items, meta: { ...paginationMeta(total, page, limit), unreadCount } };
}

async function listUnread(ctx, query = {}) {
  const result = await listNotifications(ctx, { ...query, isRead: 'false' });
  return result;
}

async function getNotification(ctx, id) {
  const filter = { _id: id, recipient: ctx.user._id, isDeleted: false };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  const notification = await Notification.findOne(filter).populate('sender', 'firstName lastName email');
  if (!notification) throw ApiError.notFound('Notification not found');
  return notification;
}

async function markAsRead(ctx, id) {
  const filter = { _id: id, recipient: ctx.user._id, isDeleted: false };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  const notification = await Notification.findOneAndUpdate(
    filter,
    { $set: { isRead: true, readAt: new Date() } },
    { returnDocument: 'after' }
  ).populate('sender', 'firstName lastName email');
  if (!notification) throw ApiError.notFound('Notification not found');
  return notification;
}

async function markAllAsRead(ctx) {
  const filter = { recipient: ctx.user._id, isDeleted: false, isRead: false };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  const result = await Notification.updateMany(filter, { $set: { isRead: true, readAt: new Date() } });
  return { modifiedCount: result.modifiedCount };
}

async function deleteNotification(ctx, id) {
  const filter = { _id: id, recipient: ctx.user._id, isDeleted: false };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  const notification = await Notification.findOneAndUpdate(
    filter,
    { $set: { isDeleted: true, deletedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!notification) throw ApiError.notFound('Notification not found');
  return { id: String(notification._id) };
}

module.exports = {
  createNotification,
  notifyUsers,
  listNotifications,
  listUnread,
  getNotification,
  markAsRead,
  markAllAsRead,
  deleteNotification,
};
