const { body, query, param } = require('express-validator');
const {
  USER_STATUS_VALUES,
  ROLE_VALUES,
  PROJECT_STATUS_VALUES,
  PRIORITY_VALUES,
} = require('../config/constants');

const idParam = param('id').isMongoId().withMessage('Invalid department id');

const listDepartmentsValidator = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional({ values: 'falsy' }).isIn(['active', 'inactive']),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('manager').optional({ values: 'falsy' }).isMongoId(),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const createDepartmentValidator = [
  body('name').isString().trim().isLength({ min: 2, max: 120 }).withMessage('Department name is required'),
  body('code').isString().trim().isLength({ min: 1, max: 20 }).withMessage('Department code is required'),
  body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 1000 }),
  body('manager').optional({ nullable: true, values: 'falsy' }).isMongoId().withMessage('Invalid manager id'),
  body('parentDepartment').optional({ nullable: true, values: 'falsy' }).isMongoId(),
  body('status').optional().isIn(['active', 'inactive']),
  body('location').optional({ values: 'falsy' }).isString().trim().isLength({ max: 150 }),
  body('budget').optional().isFloat({ min: 0 }).toFloat(),
  body('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const updateDepartmentValidator = [
  idParam,
  body('name').optional().isString().trim().isLength({ min: 2, max: 120 }),
  body('code').optional().isString().trim().isLength({ min: 1, max: 20 }),
  body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 1000 }),
  body('manager').optional({ nullable: true, values: 'falsy' }).isMongoId(),
  body('parentDepartment').optional({ nullable: true, values: 'falsy' }).isMongoId(),
  body('status').optional().isIn(['active', 'inactive']),
  body('location').optional({ values: 'falsy' }).isString().trim().isLength({ max: 150 }),
  body('budget').optional().isFloat({ min: 0 }).toFloat(),
];

const managerValidator = [
  idParam,
  body('manager').optional({ nullable: true }).custom((value) => value === null || /^[a-f\d]{24}$/i.test(String(value))).withMessage('manager must be a valid user id or null'),
];

const listDepartmentEmployeesValidator = [
  idParam,
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional({ values: 'falsy' }).isIn(USER_STATUS_VALUES),
  query('role').optional({ values: 'falsy' }).isIn(ROLE_VALUES),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
];

const listDepartmentProjectsValidator = [
  idParam,
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional({ values: 'falsy' }).isIn(PROJECT_STATUS_VALUES),
  query('priority').optional({ values: 'falsy' }).isIn(PRIORITY_VALUES),
];

module.exports = {
  idParam,
  listDepartmentsValidator,
  createDepartmentValidator,
  updateDepartmentValidator,
  managerValidator,
  listDepartmentEmployeesValidator,
  listDepartmentProjectsValidator,
};
