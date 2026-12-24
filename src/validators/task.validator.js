const { body, query, param } = require('express-validator');
const { TASK_STATUS_VALUES, PRIORITY_VALUES } = require('../config/constants');

const idParam = param('id').isMongoId().withMessage('Invalid task id');
const commentIdParam = param('commentId').isMongoId().withMessage('Invalid comment id');

const listTasksValidator = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional({ values: 'falsy' }).isIn(TASK_STATUS_VALUES),
  query('priority').optional({ values: 'falsy' }).isIn(PRIORITY_VALUES),
  query('project').optional({ values: 'falsy' }).isMongoId(),
  query('assignee').optional({ values: 'falsy' }).isMongoId(),
  query('department').optional({ values: 'falsy' }).isMongoId(),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('overdue').optional({ values: 'falsy' }).isIn(['true', 'false']),
  query('startDate').optional({ values: 'falsy' }).isISO8601(),
  query('endDate').optional({ values: 'falsy' }).isISO8601(),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const createTaskValidator = [
  body('project').isMongoId().withMessage('Valid project id is required'),
  body('title').isString().trim().isLength({ min: 1, max: 200 }).withMessage('Task title is required'),
  body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 5000 }),
  body('assignee').optional({ nullable: true, values: 'falsy' }).isMongoId().withMessage('Invalid assignee id'),
  body('department').optional({ nullable: true, values: 'falsy' }).isMongoId().withMessage('Invalid department id'),
  body('status').optional().isIn(TASK_STATUS_VALUES),
  body('priority').optional().isIn(PRIORITY_VALUES),
  body('startDate').optional({ nullable: true, values: 'falsy' }).isISO8601(),
  body('dueDate').optional({ nullable: true, values: 'falsy' }).isISO8601().withMessage('Invalid due date'),
  body('estimatedHours').optional().isFloat({ min: 0 }).toFloat(),
  body('loggedHours').optional().isFloat({ min: 0 }).toFloat(),
  body('tags').optional().isArray(),
  body('tags.*').optional().isString().trim().isLength({ max: 40 }),
  body('parentTask').optional({ nullable: true, values: 'falsy' }).isMongoId(),
  body('position').optional().isInt({ min: 0 }).toInt(),
];

const updateTaskValidator = [
  idParam,
  body('title').optional().isString().trim().isLength({ min: 1, max: 200 }),
  body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 5000 }),
  body('assignee').optional({ nullable: true, values: 'falsy' }).isMongoId(),
  body('status').optional().isIn(TASK_STATUS_VALUES),
  body('priority').optional().isIn(PRIORITY_VALUES),
  body('startDate').optional({ nullable: true, values: 'falsy' }).isISO8601(),
  body('dueDate').optional({ nullable: true, values: 'falsy' }).isISO8601(),
  body('estimatedHours').optional().isFloat({ min: 0 }).toFloat(),
  body('loggedHours').optional().isFloat({ min: 0 }).toFloat(),
  body('tags').optional().isArray(),
  body('tags.*').optional().isString().trim().isLength({ max: 40 }),
  body('position').optional().isInt({ min: 0 }).toInt(),
];

const statusValidator = [idParam, body('status').isIn(TASK_STATUS_VALUES).withMessage('Invalid task status')];

const assignValidator = [
  idParam,
  body('assignee').optional({ nullable: true }).custom((value) => value === null || /^[a-f\d]{24}$/i.test(String(value))).withMessage('assignee must be a valid user id or null'),
];

const priorityValidator = [idParam, body('priority').isIn(PRIORITY_VALUES).withMessage('Invalid priority')];

const createCommentValidator = [
  idParam,
  body('content').isString().trim().isLength({ min: 1, max: 5000 }).withMessage('Comment content is required'),
  body('parentComment').optional({ nullable: true, values: 'falsy' }).isMongoId(),
  body('mentions').optional().isArray(),
  body('mentions.*').optional().isMongoId(),
];

const updateCommentValidator = [
  idParam,
  commentIdParam,
  body('content').isString().trim().isLength({ min: 1, max: 5000 }).withMessage('Comment content is required'),
];

const deleteCommentValidator = [idParam, commentIdParam];

const listCommentsValidator = [
  idParam,
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('parentComment').optional({ values: 'falsy' }).isMongoId(),
];

const taskActivityQueryValidator = [
  idParam,
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
];

module.exports = {
  idParam,
  commentIdParam,
  listTasksValidator,
  createTaskValidator,
  updateTaskValidator,
  statusValidator,
  assignValidator,
  priorityValidator,
  createCommentValidator,
  updateCommentValidator,
  deleteCommentValidator,
  listCommentsValidator,
  taskActivityQueryValidator,
};
