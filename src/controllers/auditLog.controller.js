const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const auditLogService = require('../services/auditLog.service');

const listAuditLogs = asyncHandler(async (req, res) => {
  const result = await auditLogService.listAuditLogs(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Audit logs fetched successfully', result.meta);
});

const getAuditLog = asyncHandler(async (req, res) => {
  const log = await auditLogService.getAuditLog(buildContext(req), req.params.id);
  return ApiResponse.ok(res, log, 'Audit log fetched successfully');
});

const listActivityLogs = asyncHandler(async (req, res) => {
  const result = await auditLogService.listActivityLogs(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Activity logs fetched successfully', result.meta);
});

const getUserAuditLogs = asyncHandler(async (req, res) => {
  const result = await auditLogService.listUserAuditLogs(buildContext(req), req.params.id, req.query);
  return ApiResponse.ok(res, result.items, 'User audit logs fetched successfully', result.meta);
});

module.exports = { listAuditLogs, getAuditLog, listActivityLogs, getUserAuditLogs };
