const express = require('express');
const { body, param, query } = require('express-validator');
const controller = require('../controllers/notification.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization } = require('../middleware/organization.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  NOTIFICATION_TYPE_VALUES,
  NOTIFICATION_PRIORITY_VALUES,
  NOTIFICATION_RELATED_MODELS,
} = require('../config/constants');

const router = express.Router();

const idParam = param('id').isMongoId().withMessage('Invalid notification id');

const createValidator = [
  body('recipient').isMongoId().withMessage('Valid recipient id is required'),
  body('title').isString().trim().isLength({ min: 1, max: 200 }).withMessage('Title is required'),
  body('message').isString().trim().isLength({ min: 1, max: 2000 }).withMessage('Message is required'),
  body('type').optional().isIn(NOTIFICATION_TYPE_VALUES),
  body('priority').optional().isIn(NOTIFICATION_PRIORITY_VALUES),
  body('relatedModel').optional({ values: 'falsy' }).isIn(NOTIFICATION_RELATED_MODELS),
  body('relatedId').optional({ values: 'falsy' }).isMongoId(),
  body('actionUrl').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
];

const listValidator = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('isRead').optional({ values: 'falsy' }).isIn(['true', 'false']),
  query('type').optional({ values: 'falsy' }).isIn(NOTIFICATION_TYPE_VALUES),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
];

router.use(authenticate, resolveOrganization);

router.post('/', requirePermission('notification:create'), validate(createValidator), controller.createNotification);
router.get('/', requirePermission('notification:read'), validate(listValidator), controller.listNotifications);
router.get('/unread', requirePermission('notification:read'), validate(listValidator), controller.listUnread);
router.patch('/read-all', requirePermission('notification:read'), controller.markAllAsRead);
router.get('/:id', requirePermission('notification:read'), validate([idParam]), controller.getNotification);
router.patch('/:id/read', requirePermission('notification:read'), validate([idParam]), controller.markAsRead);
router.delete('/:id', validate([idParam]), controller.deleteNotification);

module.exports = router;
