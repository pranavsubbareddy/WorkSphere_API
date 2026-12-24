const { body, query, param } = require('express-validator');
const { ATTENDANCE_STATUS_VALUES } = require('../config/constants');

const idParam = param('id').isMongoId().withMessage('Invalid attendance id');
const userIdParam = param('userId').isMongoId().withMessage('Invalid user id');

const checkInValidator = [
  body('location').optional({ values: 'falsy' }).isString().trim().isLength({ max: 150 }),
  body('notes').optional({ values: 'falsy' }).isString().trim().isLength({ max: 1000 }),
];

const checkOutValidator = [body('notes').optional({ values: 'falsy' }).isString().trim().isLength({ max: 1000 })];

const listAttendanceValidator = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('user').optional({ values: 'falsy' }).isMongoId(),
  query('status').optional({ values: 'falsy' }).isIn(ATTENDANCE_STATUS_VALUES),
  query('startDate').optional({ values: 'falsy' }).isISO8601(),
  query('endDate').optional({ values: 'falsy' }).isISO8601(),
  query('department').optional({ values: 'falsy' }).isMongoId(),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const updateAttendanceValidator = [
  idParam,
  body('checkIn').optional({ nullable: true, values: 'falsy' }).isISO8601(),
  body('checkOut').optional({ nullable: true, values: 'falsy' }).isISO8601(),
  body('status').optional().isIn(ATTENDANCE_STATUS_VALUES),
  body('notes').optional({ values: 'falsy' }).isString().trim().isLength({ max: 1000 }),
  body('location').optional({ values: 'falsy' }).isString().trim().isLength({ max: 150 }),
  body('isRegularized').optional().isBoolean().toBoolean(),
];

const dailyReportValidator = [
  query('date').optional({ values: 'falsy' }).isISO8601().withMessage('Invalid date'),
  query('department').optional({ values: 'falsy' }).isMongoId(),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const monthlyReportValidator = [
  query('month').optional({ values: 'falsy' }).matches(/^\d{4}-(0[1-9]|1[0-2])$/).withMessage('month must be YYYY-MM'),
  query('year').optional({ values: 'falsy' }).isInt({ min: 1970, max: 2200 }).toInt(),
  query('user').optional({ values: 'falsy' }).isMongoId(),
  query('department').optional({ values: 'falsy' }).isMongoId(),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const employeeAttendanceValidator = [
  userIdParam,
  query('startDate').optional({ values: 'falsy' }).isISO8601(),
  query('endDate').optional({ values: 'falsy' }).isISO8601(),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
];

module.exports = {
  idParam,
  userIdParam,
  checkInValidator,
  checkOutValidator,
  listAttendanceValidator,
  updateAttendanceValidator,
  dailyReportValidator,
  monthlyReportValidator,
  employeeAttendanceValidator,
};
