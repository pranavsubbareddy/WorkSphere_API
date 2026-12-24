const express = require('express');
const controller = require('../controllers/workflow.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization, requireOrganization } = require('../middleware/organization.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  idParam,
  executionIdParam,
  listWorkflowsValidator,
  createWorkflowValidator,
  updateWorkflowValidator,
  executeWorkflowValidator,
  executionsListValidator,
} = require('../validators/workflow.validator');

const router = express.Router();

router.use(authenticate, resolveOrganization, requireOrganization);

router.post('/', requirePermission('workflow:create'), validate(createWorkflowValidator), controller.createWorkflow);
router.get('/', requirePermission('workflow:read'), validate(listWorkflowsValidator), controller.listWorkflows);
router.get('/:id', requirePermission('workflow:read'), validate([idParam]), controller.getWorkflow);
router.patch('/:id', requirePermission('workflow:update'), validate(updateWorkflowValidator), controller.updateWorkflow);
router.delete('/:id', requirePermission('workflow:delete'), validate([idParam]), controller.deleteWorkflow);

router.post('/:id/activate', requirePermission('workflow:update'), validate([idParam]), controller.activateWorkflow);
router.post('/:id/deactivate', requirePermission('workflow:update'), validate([idParam]), controller.deactivateWorkflow);
router.post('/:id/execute', requirePermission('workflow:execute'), validate(executeWorkflowValidator), controller.executeWorkflow);

router.get('/:id/executions', requirePermission('workflow:read'), validate(executionsListValidator), controller.listExecutions);
router.get('/:id/executions/:executionId', requirePermission('workflow:read'), validate([idParam, executionIdParam]), controller.getExecution);

module.exports = router;
