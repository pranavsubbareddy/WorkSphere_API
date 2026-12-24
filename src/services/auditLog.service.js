const AuditLog = require('../models/AuditLog');
const ActivityLog = require('../models/ActivityLog');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const logger = require('../config/logger');
const { parsePagination, paginationMeta, escapeRegex } = require('../utils/pagination');
const { SORTABLE_FIELDS } = require('../config/constants');
const { getPermissionsForRole, userHasPermission } = require('../middleware/permission.middleware');
const { normalizeSort } = require('../utils/pagination');

function normalizeContext(ctx = {}) {
  const user = ctx.user || {};
  return {
    user,
    userId: user._id || null,
    userEmail: user.email || '',
    userRole: user.role || '',
    organizationId: ctx.organizationId || (user.organization ? String(user.organization) : null),
    ip: ctx.ip || '',
    userAgent: ctx.userAgent || '',
  };
}

/**
 * Writes an audit log entry. Logging failures never break the main operation.
 */
async function logAudit(ctx, entry = {}) {
  try {
    const context = normalizeContext(ctx);
    await AuditLog.create({
      organization: entry.organizationId !== undefined ? entry.organizationId : context.organizationId,
      user: entry.userId !== undefined ? entry.userId : context.userId,
      userEmail: entry.userEmail !== undefined ? entry.userEmail : context.userEmail,
      userRole: entry.userRole !== undefined ? entry.userRole : context.userRole,
      action: entry.action || 'unknown',
      resource: entry.resource || '',
      resourceId: entry.resourceId || null,
      method: entry.method || '',
      path: entry.path || '',
      statusCode: entry.statusCode || 200,
      success: entry.success !== undefined ? entry.success : true,
      changes: entry.changes || null,
      message: entry.message || '',
      ipAddress: context.ip,
      userAgent: context.userAgent,
    });
  } catch (error) {
    logger.error('Failed to write audit log', { error: error.message, action: entry.action });
  }
}

/**
 * Writes an entity activity log entry. Failures never break the main operation.
 */
async function logActivity(ctx, entry = {}) {
  try {
    const organizationId = entry.organizationId || ctx.organizationId;
    if (!organizationId || !entry.entityType || !entry.entityId) return;
    await ActivityLog.create({
      organization: organizationId,
      user: ctx.user ? ctx.user._id : entry.userId || null,
      action: entry.action || 'update',
      entityType: entry.entityType,
      entityId: entry.entityId,
      description: entry.description || '',
      metadata: entry.metadata || {},
      ipAddress: ctx.ip || '',
    });
  } catch (error) {
    logger.error('Failed to write activity log', { error: error.message, entityType: entry.entityType });
  }
}

async function listAuditLogs(ctx, query = {}) {
  const match = {};
  if (ctx.organizationId) match.organization = ctx.organizationId;

  if (query.user) match.user = query.user;
  if (query.action) match.action = query.action;
  if (query.resource) match.resource = query.resource;
  if (query.resourceId) match.resourceId = query.resourceId;
  if (query.success !== undefined && query.success !== '') match.success = String(query.success) === 'true';
  if (query.startDate || query.endDate) {
    match.createdAt = {};
    if (query.startDate) match.createdAt.$gte = new Date(query.startDate);
    if (query.endDate) match.createdAt.$lte = new Date(query.endDate);
  }
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    match.$or = [{ action: regex }, { userEmail: regex }, { path: regex }, { message: regex }];
  }

  const { page, limit, skip, sort, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const safeSort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.auditLogs, { createdAt: -1 });

  const [items, total] = await Promise.all([
    AuditLog.find(match).sort(safeSort).skip(skip).limit(limit).populate('user', 'firstName lastName email role').lean(),
    AuditLog.countDocuments(match),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getAuditLog(ctx, id) {
  const filter = { _id: id };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  const log = await AuditLog.findOne(filter).populate('user', 'firstName lastName email role');
  if (!log) throw ApiError.notFound('Audit log not found');
  return log;
}

async function listActivityLogs(ctx, query = {}) {
  const match = {};
  if (ctx.organizationId) match.organization = ctx.organizationId;

  if (query.user) match.user = query.user;
  if (query.action) match.action = query.action;
  if (query.entityType) match.entityType = query.entityType;
  if (query.entityId) match.entityId = query.entityId;
  if (query.startDate || query.endDate) {
    match.createdAt = {};
    if (query.startDate) match.createdAt.$gte = new Date(query.startDate);
    if (query.endDate) match.createdAt.$lte = new Date(query.endDate);
  }
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    match.$or = [{ description: regex }, { action: regex }];
  }

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const safeSort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.activityLogs, { createdAt: -1 });

  const [items, total] = await Promise.all([
    ActivityLog.find(match).sort(safeSort).skip(skip).limit(limit).populate('user', 'firstName lastName email role').lean(),
    ActivityLog.countDocuments(match),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function listUserAuditLogs(ctx, userId, query = {}) {
  const target = await User.findOne({ _id: userId, isDeleted: false }).select('_id organization');
  if (!target) throw ApiError.notFound('User not found');
  if (ctx.organizationId && String(target.organization) !== ctx.organizationId) {
    throw ApiError.notFound('User not found');
  }

  const isSelf = String(ctx.user._id) === String(userId);
  if (!isSelf) {
    const permissions = await getPermissionsForRole(ctx.user.role);
    if (!userHasPermission(permissions, 'audit:read')) {
      throw ApiError.forbidden('You do not have permission to view audit logs');
    }
  }

  const match = { user: target._id };
  if (ctx.organizationId) match.organization = ctx.organizationId;
  if (query.action) match.action = query.action;
  if (query.startDate || query.endDate) {
    match.createdAt = {};
    if (query.startDate) match.createdAt.$gte = new Date(query.startDate);
    if (query.endDate) match.createdAt.$lte = new Date(query.endDate);
  }

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const safeSort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.auditLogs, { createdAt: -1 });

  const [items, total] = await Promise.all([
    AuditLog.find(match).sort(safeSort).skip(skip).limit(limit).lean(),
    AuditLog.countDocuments(match),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

module.exports = { logAudit, logActivity, listAuditLogs, getAuditLog, listActivityLogs, listUserAuditLogs };
