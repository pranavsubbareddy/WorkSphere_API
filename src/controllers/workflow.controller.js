const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const workflowService = require('../services/workflow.service');

const createWorkflow = asyncHandler(async (req, res) => {
  const workflow = await workflowService.createWorkflow(buildContext(req), req.body);
  return ApiResponse.created(res, workflow, 'Workflow created successfully');
});

const listWorkflows = asyncHandler(async (req, res) => {
  const result = await workflowService.listWorkflows(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Workflows fetched successfully', result.meta);
});

const getWorkflow = asyncHandler(async (req, res) => {
  const workflow = await workflowService.getWorkflow(buildContext(req), req.params.id);
  return ApiResponse.ok(res, workflow, 'Workflow fetched successfully');
});

const updateWorkflow = asyncHandler(async (req, res) => {
  const workflow = await workflowService.updateWorkflow(buildContext(req), req.params.id, req.body);
  return ApiResponse.ok(res, workflow, 'Workflow updated successfully');
});

const deleteWorkflow = asyncHandler(async (req, res) => {
  const result = await workflowService.deleteWorkflow(buildContext(req), req.params.id);
  return ApiResponse.ok(res, result, 'Workflow deleted successfully');
});

const activateWorkflow = asyncHandler(async (req, res) => {
  const workflow = await workflowService.activateWorkflow(buildContext(req), req.params.id);
  return ApiResponse.ok(res, workflow, 'Workflow activated successfully');
});

const deactivateWorkflow = asyncHandler(async (req, res) => {
  const workflow = await workflowService.deactivateWorkflow(buildContext(req), req.params.id);
  return ApiResponse.ok(res, workflow, 'Workflow deactivated successfully');
});

const executeWorkflow = asyncHandler(async (req, res) => {
  const execution = await workflowService.executeManualWorkflow(buildContext(req), req.params.id, req.body);
  return ApiResponse.created(res, execution, 'Workflow executed successfully');
});

const listExecutions = asyncHandler(async (req, res) => {
  const result = await workflowService.listExecutions(buildContext(req), req.params.id, req.query);
  return ApiResponse.ok(res, result.items, 'Workflow executions fetched successfully', result.meta);
});

const getExecution = asyncHandler(async (req, res) => {
  const execution = await workflowService.getExecution(buildContext(req), req.params.id, req.params.executionId);
  return ApiResponse.ok(res, execution, 'Workflow execution fetched successfully');
});

module.exports = {
  createWorkflow,
  listWorkflows,
  getWorkflow,
  updateWorkflow,
  deleteWorkflow,
  activateWorkflow,
  deactivateWorkflow,
  executeWorkflow,
  listExecutions,
  getExecution,
};
