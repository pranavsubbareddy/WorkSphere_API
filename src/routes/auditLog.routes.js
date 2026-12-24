const express = require('express');
const { query, param } = require('express-validator');
const controller = require('../controllers/auditLog.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization } = require('../middleware/organization.middleware');
const { validate } = require('../middleware/validate.middleware');

const router = express.Router();

const idParam = param('id').isMongoId().withMessage('Invalid id');

const logQuery = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('user').optional({ values: 'falsy' }).isMongoId(),
  query('action').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('resource').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('resourceId').optional({ values: 'falsy' }).isMongoId(),
  query('entityType').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('entityId').optional({ values: 'falsy' }).isMongoId(),
  query('success').optional({ values: 'falsy' }).isIn(['true', 'false']),
  query('startDate').optional({ values: 'falsy' }).isISO8601(),
  query('endDate').optional({ values: 'falsy' }).isISO8601(),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const orgChain = [authenticate, resolveOrganization];

router.get('/audit-logs', ...orgChain, requirePermission('audit:read'), validate(logQuery), controller.listAuditLogs);
router.get('/audit-logs/:id', ...orgChain, requirePermission('audit:read'), validate([idParam]), controller.getAuditLog);
router.get('/activity-logs', ...orgChain, requirePermission('audit:read'), validate(logQuery), controller.listActivityLogs);
router.get('/users/:id/audit-logs', ...orgChain, validate([idParam, ...logQuery]), controller.getUserAuditLogs);

module.exports = router;
