const express = require('express');
const controller = require('../controllers/department.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization, requireOrganization } = require('../middleware/organization.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  idParam,
  listDepartmentsValidator,
  createDepartmentValidator,
  updateDepartmentValidator,
  managerValidator,
  listDepartmentEmployeesValidator,
  listDepartmentProjectsValidator,
} = require('../validators/department.validator');

const router = express.Router();

router.use(authenticate, resolveOrganization, requireOrganization);

router.post('/', requirePermission('department:create'), validate(createDepartmentValidator), controller.createDepartment);
router.get('/', requirePermission('department:read'), validate(listDepartmentsValidator), controller.listDepartments);
router.get('/:id', requirePermission('department:read'), validate([idParam]), controller.getDepartment);
router.patch('/:id', requirePermission('department:update'), validate(updateDepartmentValidator), controller.updateDepartment);
router.delete('/:id', requirePermission('department:delete'), validate([idParam]), controller.deleteDepartment);
router.patch('/:id/manager', requirePermission('department:assign_manager'), validate(managerValidator), controller.assignManager);
router.get('/:id/employees', requirePermission('department:read'), validate(listDepartmentEmployeesValidator), controller.getDepartmentEmployees);
router.get('/:id/projects', requirePermission('department:read'), validate(listDepartmentProjectsValidator), controller.getDepartmentProjects);
router.get('/:id/statistics', requirePermission('department:read'), validate([idParam]), controller.getDepartmentStatistics);

module.exports = router;
