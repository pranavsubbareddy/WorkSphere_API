const express = require('express');
const { query } = require('express-validator');
const controller = require('../controllers/export.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization, requireOrganization } = require('../middleware/organization.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  ROLE_VALUES,
  USER_STATUS_VALUES,
  PROJECT_STATUS_VALUES,
  TASK_STATUS_VALUES,
  PRIORITY_VALUES,
  ATTENDANCE_STATUS_VALUES,
} = require('../config/constants');

const router = express.Router();

const commonQuery = [
  query('startDate').optional({ values: 'falsy' }).isISO8601(),
  query('endDate').optional({ values: 'falsy' }).isISO8601(),
  query('department').optional({ values: 'falsy' }).isMongoId(),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const exportQueries = {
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
  ],
  attendance: [
    ...commonQuery,
    query('status').optional({ values: 'falsy' }).isIn(ATTENDANCE_STATUS_VALUES),
    query('user').optional({ values: 'falsy' }).isMongoId(),
  ],
};

router.use(authenticate, resolveOrganization, requireOrganization, requirePermission('export:data'));

router.get('/employees', validate(exportQueries.employees), controller.exportEmployees);
router.get('/departments', validate(exportQueries.departments), controller.exportDepartments);
router.get('/projects', validate(exportQueries.projects), controller.exportProjects);
router.get('/tasks', validate(exportQueries.tasks), controller.exportTasks);
router.get('/attendance', validate(exportQueries.attendance), controller.exportAttendance);

module.exports = router;
