const express = require('express');
const { query } = require('express-validator');
const controller = require('../controllers/report.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization } = require('../middleware/organization.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  ROLE_VALUES,
  USER_STATUS_VALUES,
  PROJECT_STATUS_VALUES,
  TASK_STATUS_VALUES,
  PRIORITY_VALUES,
  ATTENDANCE_STATUS_VALUES,
  WORKFLOW_STATUS_VALUES,
  WORKFLOW_TRIGGER_TYPES,
} = require('../config/constants');

const router = express.Router();

const commonQuery = [
  query('format').optional({ values: 'falsy' }).isIn(['json', 'csv']).withMessage('format must be json or csv'),
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 500 }).toInt(),
  query('startDate').optional({ values: 'falsy' }).isISO8601(),
  query('endDate').optional({ values: 'falsy' }).isISO8601(),
  query('department').optional({ values: 'falsy' }).isMongoId(),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const reportQueries = {
  employees: [
    ...commonQuery,
    query('role').optional({ values: 'falsy' }).isIn(ROLE_VALUES),
    query('status').optional({ values: 'falsy' }).isIn(USER_STATUS_VALUES),
  ],
  departments: [
    ...commonQuery,
    query('status').optional({ values: 'falsy' }).isIn(['active', 'inactive']),
  ],
  projects: [
    ...commonQuery,
    query('status').optional({ values: 'falsy' }).isIn(PROJECT_STATUS_VALUES),
    query('priority').optional({ values: 'falsy' }).isIn(PRIORITY_VALUES),
    query('manager').optional({ values: 'falsy' }).isMongoId(),
  ],
  tasks: [
    ...commonQuery,
    query('status').optional({ values: 'falsy' }).isIn(TASK_STATUS_VALUES),
    query('priority').optional({ values: 'falsy' }).isIn(PRIORITY_VALUES),
    query('project').optional({ values: 'falsy' }).isMongoId(),
    query('assignee').optional({ values: 'falsy' }).isMongoId(),
    query('dueFrom').optional({ values: 'falsy' }).isISO8601(),
    query('dueTo').optional({ values: 'falsy' }).isISO8601(),
  ],
  attendance: [
    ...commonQuery,
    query('status').optional({ values: 'falsy' }).isIn(ATTENDANCE_STATUS_VALUES),
    query('user').optional({ values: 'falsy' }).isMongoId(),
  ],
  workflows: [
    ...commonQuery,
    query('status').optional({ values: 'falsy' }).isIn(WORKFLOW_STATUS_VALUES),
    query('triggerType').optional({ values: 'falsy' }).isIn(WORKFLOW_TRIGGER_TYPES),
  ],
};

router.use(authenticate, resolveOrganization, requirePermission('report:read'));

router.get('/employees', validate(reportQueries.employees), controller.employeesReport);
router.get('/departments', validate(reportQueries.departments), controller.departmentsReport);
router.get('/projects', validate(reportQueries.projects), controller.projectsReport);
router.get('/tasks', validate(reportQueries.tasks), controller.tasksReport);
router.get('/attendance', validate(reportQueries.attendance), controller.attendanceReport);
router.get('/workflows', validate(reportQueries.workflows), controller.workflowsReport);

module.exports = router;
