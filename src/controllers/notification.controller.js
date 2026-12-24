const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const notificationService = require('../services/notification.service');

const createNotification = asyncHandler(async (req, res) => {
  const notification = await notificationService.createNotification(buildContext(req), req.body);
  return ApiResponse.created(res, notification, 'Notification created successfully');
});

const listNotifications = asyncHandler(async (req, res) => {
  const result = await notificationService.listNotifications(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Notifications fetched successfully', result.meta);
});

const listUnread = asyncHandler(async (req, res) => {
  const result = await notificationService.listUnread(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Unread notifications fetched successfully', result.meta);
});

const getNotification = asyncHandler(async (req, res) => {
  const notification = await notificationService.getNotification(buildContext(req), req.params.id);
  return ApiResponse.ok(res, notification, 'Notification fetched successfully');
});

const markAsRead = asyncHandler(async (req, res) => {
  const notification = await notificationService.markAsRead(buildContext(req), req.params.id);
  return ApiResponse.ok(res, notification, 'Notification marked as read');
});

const markAllAsRead = asyncHandler(async (req, res) => {
  const result = await notificationService.markAllAsRead(buildContext(req));
  return ApiResponse.ok(res, result, 'All notifications marked as read');
});

const deleteNotification = asyncHandler(async (req, res) => {
  const result = await notificationService.deleteNotification(buildContext(req), req.params.id);
  return ApiResponse.ok(res, result, 'Notification deleted successfully');
});

module.exports = {
  createNotification,
  listNotifications,
  listUnread,
  getNotification,
  markAsRead,
  markAllAsRead,
  deleteNotification,
};
