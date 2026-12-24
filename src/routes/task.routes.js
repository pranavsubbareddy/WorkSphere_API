const express = require('express');
const controller = require('../controllers/task.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization, requireOrganization } = require('../middleware/organization.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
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
} = require('../validators/task.validator');

const router = express.Router();

router.use(authenticate, resolveOrganization, requireOrganization);

router.post('/', requirePermission('task:create'), validate(createTaskValidator), controller.createTask);
router.get('/', requirePermission('task:read'), validate(listTasksValidator), controller.listTasks);
router.get('/:id', requirePermission('task:read'), validate([idParam]), controller.getTask);
router.patch('/:id', requirePermission('task:update'), validate(updateTaskValidator), controller.updateTask);
router.delete('/:id', requirePermission('task:delete'), validate([idParam]), controller.deleteTask);
router.patch('/:id/status', requirePermission('task:update'), validate(statusValidator), controller.updateTaskStatus);
router.patch('/:id/assign', requirePermission('task:assign'), validate(assignValidator), controller.assignTask);
router.patch('/:id/priority', requirePermission('task:update'), validate(priorityValidator), controller.updateTaskPriority);

router.post('/:id/comments', requirePermission('task:comment'), validate(createCommentValidator), controller.createComment);
router.get('/:id/comments', requirePermission('task:read'), validate(listCommentsValidator), controller.listComments);
router.patch('/:id/comments/:commentId', requirePermission('task:comment'), validate(updateCommentValidator), controller.updateComment);
router.delete('/:id/comments/:commentId', requirePermission('task:comment'), validate(deleteCommentValidator), controller.deleteComment);

router.get('/:id/activity', requirePermission('task:read'), validate(taskActivityQueryValidator), controller.getTaskActivity);

module.exports = router;
