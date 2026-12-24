const express = require('express');
const { query } = require('express-validator');
const controller = require('../controllers/system.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { validate } = require('../middleware/validate.middleware');

const router = express.Router();

router.get('/health', controller.health);

router.get('/status', authenticate, requirePermission('system:read'), controller.status);
router.get('/database-status', authenticate, requirePermission('system:read'), controller.databaseStatus);
router.get(
  '/logs',
  authenticate,
  requirePermission('system:read'),
  validate([
    query('level').optional({ values: 'falsy' }).isIn(['app', 'error', 'emails']),
    query('lines').optional({ values: 'falsy' }).isInt({ min: 1, max: 1000 }).toInt(),
  ]),
  controller.logs
);

module.exports = router;
