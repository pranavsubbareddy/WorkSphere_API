const { body, query, param } = require('express-validator');
const { PROJECT_STATUS_VALUES, PRIORITY_VALUES, TASK_STATUS_VALUES } = require('../config/constants');

const idParam = param('id').isMongoId().withMessage('Invalid project id');

const listProjectsValidator = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional({ values: 'falsy' }).isIn(PROJECT_STATUS_VALUES),
  query('priority').optional({ values: 'falsy' }).isIn(PRIORITY_VALUES),
  query('department').optional({ values: 'falsy' }).isMongoId(),
  query('manager').optional({ values: 'falsy' }).isMongoId(),
  query('isArchived').optional({ values: 'falsy' }).isIn(['true', 'false']),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const createProjectValidator = [
  body('name').isString().trim().isLength({ min: 2, max: 150 }).withMessage('Project name is required'),
  body('code').isString().trim().isLength({ min: 2, max: 30 }).withMessage('Project code is required'),
  body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 3000 }),
  body('manager').optional({ values: 'falsy' }).isMongoId().withMessage('Invalid manager id'),
  body('department').optional({ nullable: true, values: 'falsy' }).isMongoId(),
  body('members').optional().isArray(),
  body('members.*').optional().isMongoId(),
  body('status').optional().isIn(PROJECT_STATUS_VALUES),
  body('priority').optional().isIn(PRIORITY_VALUES),
  body('startDate').optional({ nullable: true, values: 'falsy' }).isISO8601().withMessage('Invalid start date'),
  body('endDate').optional({ nullable: true, values: 'falsy' }).isISO8601().withMessage('Invalid end date'),
  body('budget').optional().isFloat({ min: 0 }).toFloat(),
  body('tags').optional().isArray(),
  body('tags.*').optional().isString().trim().isLength({ max: 40 }),
  body('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const updateProjectValidator = [
  idParam,
  body('name').optional().isString().trim().isLength({ min: 2, max: 150 }),
  body('code').optional().isString().trim().isLength({ min: 2, max: 30 }),
  body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 3000 }),
  body('manager').optional({ values: 'falsy' }).isMongoId(),
  body('department').optional({ nullable: true, values: 'falsy' }).isMongoId(),
  body('status').optional().isIn(PROJECT_STATUS_VALUES),
  body('priority').optional().isIn(PRIORITY_VALUES),
  body('startDate').optional({ nullable: true, values: 'falsy' }).isISO8601(),
  body('endDate').optional({ nullable: true, values: 'falsy' }).isISO8601(),
  body('budget').optional().isFloat({ min: 0 }).toFloat(),
  body('progress').optional().isFloat({ min: 0, max: 100 }).toFloat(),
  body('tags').optional().isArray(),
  body('tags.*').optional().isString().trim().isLength({ max: 40 }),
  body('isArchived').optional().isBoolean().toBoolean(),
];

const statusValidator = [idParam, body('status').isIn(PROJECT_STATUS_VALUES).withMessage('Invalid project status')];

const addMemberValidator = [
  idParam,
  body('userId').optional({ values: 'falsy' }).isMongoId().withMessage('Invalid user id'),
  body('userIds').optional().isArray(),
  body('userIds.*').isMongoId().withMessage('Invalid user id in userIds'),
  body().custom((value) => {
    if (!value.userId && (!Array.isArray(value.userIds) || value.userIds.length === 0)) {
      throw new Error('userId or userIds is required');
    }
    return true;
  }),
];

const removeMemberValidator = [idParam, param('userId').isMongoId().withMessage('Invalid user id')];

const listProjectTasksValidator = [
  idParam,
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional({ values: 'falsy' }).isIn(TASK_STATUS_VALUES),
  query('priority').optional({ values: 'falsy' }).isIn(PRIORITY_VALUES),
  query('assignee').optional({ values: 'falsy' }).isMongoId(),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
];

const projectActivityQueryValidator = [
  idParam,
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
];

module.exports = {
  idParam,
  listProjectsValidator,
  createProjectValidator,
  updateProjectValidator,
  statusValidator,
  addMemberValidator,
  removeMemberValidator,
  listProjectTasksValidator,
  projectActivityQueryValidator,
};
