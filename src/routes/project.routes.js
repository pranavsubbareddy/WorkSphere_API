const express = require('express');
const controller = require('../controllers/project.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization, requireOrganization } = require('../middleware/organization.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  idParam,
  listProjectsValidator,
  createProjectValidator,
  updateProjectValidator,
  statusValidator,
  addMemberValidator,
  removeMemberValidator,
  listProjectTasksValidator,
  projectActivityQueryValidator,
} = require('../validators/project.validator');

const router = express.Router();

router.use(authenticate, resolveOrganization, requireOrganization);

router.post('/', requirePermission('project:create'), validate(createProjectValidator), controller.createProject);
router.get('/', requirePermission('project:read'), validate(listProjectsValidator), controller.listProjects);
router.get('/:id', requirePermission('project:read'), validate([idParam]), controller.getProject);
router.patch('/:id', requirePermission('project:update'), validate(updateProjectValidator), controller.updateProject);
router.delete('/:id', requirePermission('project:delete'), validate([idParam]), controller.deleteProject);
router.patch('/:id/status', requirePermission('project:update'), validate(statusValidator), controller.updateProjectStatus);

router.post('/:id/members', requirePermission('project:manage_members'), validate(addMemberValidator), controller.addMembers);
router.delete('/:id/members/:userId', requirePermission('project:manage_members'), validate(removeMemberValidator), controller.removeMember);
router.get('/:id/members', requirePermission('project:read'), validate([idParam]), controller.getMembers);
router.get('/:id/tasks', requirePermission('project:read'), validate(listProjectTasksValidator), controller.getProjectTasks);
router.get('/:id/activity', requirePermission('project:read'), validate(projectActivityQueryValidator), controller.getProjectActivity);

module.exports = router;
