const { body, query, param } = require('express-validator');
const {
  WORKFLOW_TRIGGER_TYPES,
  WORKFLOW_ACTION_TYPES,
  WORKFLOW_CONDITION_OPERATORS,
  WORKFLOW_STATUS_VALUES,
} = require('../config/constants');

const idParam = param('id').isMongoId().withMessage('Invalid workflow id');
const executionIdParam = param('executionId').isMongoId().withMessage('Invalid execution id');

const listWorkflowsValidator = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional({ values: 'falsy' }).isIn(WORKFLOW_STATUS_VALUES),
  query('triggerType').optional({ values: 'falsy' }).isIn(WORKFLOW_TRIGGER_TYPES),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const conditionRules = [
  body('trigger.conditions').optional().isArray(),
  body('trigger.conditions.*.field').isString().trim().isLength({ min: 1, max: 100 }),
  body('trigger.conditions.*.operator').isIn(WORKFLOW_CONDITION_OPERATORS),
  body('trigger.conditions.*.value').optional(),
];

const actionRules = [
  body('actions').optional().isArray(),
  body('actions.*.type').isIn(WORKFLOW_ACTION_TYPES).withMessage('Invalid workflow action type'),
  body('actions.*.order').optional().isInt({ min: 0 }).toInt(),
  body('actions.*.config').optional().isObject().withMessage('Action config must be an object'),
  body('actions.*.stopOnError').optional().isBoolean().toBoolean(),
];

const createWorkflowValidator = [
  body('name').isString().trim().isLength({ min: 2, max: 150 }).withMessage('Workflow name is required'),
  body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 2000 }),
  body('trigger').isObject().withMessage('Trigger configuration is required'),
  body('trigger.type').isIn(WORKFLOW_TRIGGER_TYPES).withMessage('Invalid workflow trigger type'),
  ...conditionRules,
  ...actionRules,
];

const updateWorkflowValidator = [
  idParam,
  body('name').optional().isString().trim().isLength({ min: 2, max: 150 }),
  body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 2000 }),
  body('trigger').optional().isObject(),
  body('trigger.type').optional().isIn(WORKFLOW_TRIGGER_TYPES),
  ...conditionRules,
  ...actionRules,
];

const executeWorkflowValidator = [
  idParam,
  body('entityType').optional({ values: 'falsy' }).isIn(['Task', 'Project', 'User', 'Document', 'Attendance']),
  body('entityId').optional({ values: 'falsy' }).isMongoId(),
  body('input').optional().isObject(),
];

const executionsListValidator = [
  idParam,
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional({ values: 'falsy' }).isIn(['pending', 'running', 'success', 'failed', 'partial']),
];

module.exports = {
  idParam,
  executionIdParam,
  listWorkflowsValidator,
  createWorkflowValidator,
  updateWorkflowValidator,
  executeWorkflowValidator,
  executionsListValidator,
};
