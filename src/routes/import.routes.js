const express = require('express');
const controller = require('../controllers/import.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization, requireOrganization } = require('../middleware/organization.middleware');
const { uploadCsvFile } = require('../middleware/upload.middleware');

const router = express.Router();

router.use(authenticate, resolveOrganization, requireOrganization, requirePermission('import:data'));

router.post('/employees', uploadCsvFile, controller.importEmployees);
router.post('/departments', uploadCsvFile, controller.importDepartments);
router.post('/projects', uploadCsvFile, controller.importProjects);
router.post('/tasks', uploadCsvFile, controller.importTasks);

module.exports = router;
