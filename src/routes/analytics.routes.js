const express = require('express');
const { query } = require('express-validator');
const controller = require('../controllers/analytics.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization } = require('../middleware/organization.middleware');
const { validate } = require('../middleware/validate.middleware');

const router = express.Router();

const commonQuery = [
  query('startDate').optional({ values: 'falsy' }).isISO8601(),
  query('endDate').optional({ values: 'falsy' }).isISO8601(),
  query('department').optional({ values: 'falsy' }).isMongoId(),
  query('user').optional({ values: 'falsy' }).isMongoId(),
  query('project').optional({ values: 'falsy' }).isMongoId(),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

router.use(authenticate, resolveOrganization, requirePermission('analytics:read'));

router.get('/dashboard', controller.dashboardAnalytics);
router.get('/employees', validate(commonQuery), controller.employeeAnalytics);
router.get('/departments', validate(commonQuery), controller.departmentAnalytics);
router.get('/projects', validate(commonQuery), controller.projectAnalytics);
router.get('/tasks', validate(commonQuery), controller.taskAnalytics);
router.get('/attendance', validate(commonQuery), controller.attendanceAnalytics);
router.get('/workflows', validate(commonQuery), controller.workflowAnalytics);

module.exports = router;
