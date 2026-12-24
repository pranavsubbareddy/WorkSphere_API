const express = require('express');
const controller = require('../controllers/user.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization } = require('../middleware/organization.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  idParam,
  listUsersValidator,
  createUserValidator,
  updateUserValidator,
  roleValidator,
  statusValidator,
  departmentValidator,
  activityQueryValidator,
} = require('../validators/user.validator');

const router = express.Router();

router.use(authenticate, resolveOrganization);

router.post('/', requirePermission('user:create'), validate(createUserValidator), controller.createUser);
router.get('/', requirePermission('user:read'), validate(listUsersValidator), controller.listUsers);

router.get('/:id', validate([idParam]), controller.getUser);
router.patch('/:id', validate(updateUserValidator), controller.updateUser);
router.delete('/:id', requirePermission('user:delete'), validate([idParam]), controller.deleteUser);

router.patch('/:id/role', requirePermission('user:assign_role'), validate(roleValidator), controller.assignRole);
router.patch('/:id/status', requirePermission('user:update'), validate(statusValidator), controller.updateStatus);
router.patch('/:id/department', requirePermission('user:assign_department'), validate(departmentValidator), controller.assignDepartment);

router.get('/:id/projects', validate(activityQueryValidator), controller.getUserProjects);
router.get('/:id/tasks', validate(activityQueryValidator), controller.getUserTasks);
router.get('/:id/activity', validate(activityQueryValidator), controller.getUserActivity);

module.exports = router;
