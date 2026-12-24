const { body, query, param } = require('express-validator');
const {
  ROLE_VALUES,
  USER_STATUS_VALUES,
  TASK_STATUS_VALUES,
  PRIORITY_VALUES,
} = require('../config/constants');
const { passwordRule } = require('./auth.validator');

const idParam = param('id').isMongoId().withMessage('Invalid user id');

const listUsersValidator = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('role').optional({ values: 'falsy' }).isIn(ROLE_VALUES),
  query('status').optional({ values: 'falsy' }).isIn(USER_STATUS_VALUES),
  query('department').optional({ values: 'falsy' }).isMongoId().withMessage('Invalid department id'),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const createUserValidator = [
  body('firstName').isString().trim().isLength({ min: 1, max: 80 }).withMessage('First name is required'),
  body('lastName').isString().trim().isLength({ min: 1, max: 80 }).withMessage('Last name is required'),
  body('email').isEmail().withMessage('Valid email is required').normalizeEmail(),
  passwordRule('password'),
  body('role').optional({ values: 'falsy' }).isIn(ROLE_VALUES).withMessage('Invalid role'),
  body('department').optional({ nullable: true, values: 'falsy' }).isMongoId().withMessage('Invalid department id'),
  body('manager').optional({ nullable: true, values: 'falsy' }).isMongoId(),
  body('status').optional().isIn(USER_STATUS_VALUES),
  body('employeeId').optional({ values: 'falsy' }).isString().trim().isLength({ max: 40 }),
  body('designation').optional({ values: 'falsy' }).isString().trim().isLength({ max: 120 }),
  body('phone').optional({ values: 'falsy' }).isString().trim().isLength({ max: 30 }),
  body('dateOfJoining').optional({ nullable: true, values: 'falsy' }).isISO8601().withMessage('Invalid date of joining'),
  body('dateOfBirth').optional({ nullable: true, values: 'falsy' }).isISO8601(),
  body('gender').optional({ values: 'falsy' }).isIn(['male', 'female', 'other']),
  body('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const updateUserValidator = [
  idParam,
  body('firstName').optional().isString().trim().isLength({ min: 1, max: 80 }),
  body('lastName').optional().isString().trim().isLength({ min: 1, max: 80 }),
  body('email').optional().isEmail().normalizeEmail(),
  body('password').optional({ values: 'falsy' }).isString().isLength({ min: 8, max: 128 }).matches(/[A-Za-z]/).matches(/[0-9]/),
  body('role').optional({ values: 'falsy' }).isIn(ROLE_VALUES),
  body('department').optional({ nullable: true, values: 'falsy' }).isMongoId(),
  body('manager').optional({ nullable: true, values: 'falsy' }).isMongoId(),
  body('status').optional().isIn(USER_STATUS_VALUES),
  body('employeeId').optional({ values: 'falsy' }).isString().trim().isLength({ max: 40 }),
  body('designation').optional({ values: 'falsy' }).isString().trim().isLength({ max: 120 }),
  body('phone').optional({ values: 'falsy' }).isString().trim().isLength({ max: 30 }),
  body('dateOfJoining').optional({ nullable: true, values: 'falsy' }).isISO8601(),
  body('dateOfBirth').optional({ nullable: true, values: 'falsy' }).isISO8601(),
  body('gender').optional({ values: 'falsy' }).isIn(['male', 'female', 'other']),
  body('address').optional({ values: 'falsy' }).isString().trim().isLength({ max: 300 }),
  body('preferences').optional().isObject(),
];

const roleValidator = [idParam, body('role').isIn(ROLE_VALUES).withMessage('Invalid role')];
const statusValidator = [idParam, body('status').isIn(USER_STATUS_VALUES).withMessage('Invalid status')];
const departmentValidator = [
  idParam,
  body('department').optional({ nullable: true }).custom((value) => value === null || /^[a-f\d]{24}$/i.test(String(value))).withMessage('Invalid department id'),
];
const activityQueryValidator = [
  idParam,
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional({ values: 'falsy' }).isIn(TASK_STATUS_VALUES),
  query('priority').optional({ values: 'falsy' }).isIn(PRIORITY_VALUES),
  query('project').optional({ values: 'falsy' }).isMongoId(),
  query('entityType').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('action').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
];

module.exports = {
  idParam,
  listUsersValidator,
  createUserValidator,
  updateUserValidator,
  roleValidator,
  statusValidator,
  departmentValidator,
  activityQueryValidator,
};
