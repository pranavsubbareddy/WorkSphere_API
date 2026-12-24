const { body, query, param } = require('express-validator');
const { ORGANIZATION_STATUS_VALUES } = require('../config/constants');

const idParam = param('id').isMongoId().withMessage('Invalid organization id');

const organizationFields = [
  body('name').optional().isString().trim().isLength({ min: 2, max: 150 }),
  body('email').optional({ values: 'falsy' }).isEmail().withMessage('Invalid email').normalizeEmail(),
  body('phone').optional({ values: 'falsy' }).isString().trim().isLength({ max: 30 }),
  body('address').optional({ values: 'falsy' }).isString().trim().isLength({ max: 300 }),
  body('city').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  body('state').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  body('country').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  body('postalCode').optional({ values: 'falsy' }).isString().trim().isLength({ max: 20 }),
  body('website').optional({ values: 'falsy' }).isString().trim().isLength({ max: 200 }),
  body('logoUrl').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
  body('industry').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  body('status').optional().isIn(ORGANIZATION_STATUS_VALUES),
];

const createOrganizationValidator = [
  body('name').isString().trim().isLength({ min: 2, max: 150 }).withMessage('Organization name is required'),
  body('slug').optional({ values: 'falsy' }).isString().trim().matches(/^[a-z0-9-]+$/).withMessage('Slug can contain lowercase letters, numbers and hyphens').isLength({ min: 2, max: 100 }),
  ...organizationFields,
  body('settings').optional().isObject(),
];

const updateOrganizationValidator = [
  idParam,
  ...organizationFields,
  body('slug').optional({ values: 'falsy' }).isString().trim().matches(/^[a-z0-9-]+$/).withMessage('Slug can contain lowercase letters, numbers and hyphens').isLength({ min: 2, max: 100 }),
  body('settings').optional().isObject(),
];

const listOrganizationsValidator = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional({ values: 'falsy' }).isIn(ORGANIZATION_STATUS_VALUES),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
];

const settingsValidator = [
  idParam,
  body('timezone').optional({ values: 'falsy' }).isString().trim().isLength({ max: 60 }),
  body('workingHours').optional().isObject(),
  body('workingHours.start').optional().matches(/^([01]\d|2[0-3]):([0-5]\d)$/).withMessage('Start time must be HH:MM'),
  body('workingHours.end').optional().matches(/^([01]\d|2[0-3]):([0-5]\d)$/).withMessage('End time must be HH:MM'),
  body('workingDays').optional().isArray(),
  body('workingDays.*').optional().isInt({ min: 0, max: 6 }),
  body('lateGraceMinutes').optional().isInt({ min: 0, max: 180 }).toInt(),
  body('halfDayMinutes').optional().isInt({ min: 0, max: 720 }).toInt(),
  body('currency').optional({ values: 'falsy' }).isString().isLength({ min: 3, max: 3 }),
  body('dateFormat').optional({ values: 'falsy' }).isString().isLength({ max: 30 }),
  body('allowSelfRegistration').optional().isBoolean().toBoolean(),
  body('notifications').optional().isObject(),
  body('notifications.email').optional().isBoolean().toBoolean(),
  body('notifications.inApp').optional().isBoolean().toBoolean(),
  body('features').optional().isObject(),
  body('features.attendance').optional().isBoolean().toBoolean(),
  body('features.workflows').optional().isBoolean().toBoolean(),
  body('features.documents').optional().isBoolean().toBoolean(),
  body('maxUsers').optional().isInt({ min: 0 }).toInt(),
];

module.exports = {
  createOrganizationValidator,
  updateOrganizationValidator,
  listOrganizationsValidator,
  settingsValidator,
  idParam,
};
