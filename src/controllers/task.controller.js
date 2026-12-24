const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const taskService = require('../services/task.service');

const createTask = asyncHandler(async (req, res) => {
  const task = await taskService.createTask(buildContext(req), req.body);
  return ApiResponse.created(res, task, 'Task created successfully');
});

const listTasks = asyncHandler(async (req, res) => {
  const result = await taskService.listTasks(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Tasks fetched successfully', result.meta);
});

const getTask = asyncHandler(async (req, res) => {
  const task = await taskService.getTask(buildContext(req), req.params.id);
  return ApiResponse.ok(res, task, 'Task fetched successfully');
});

const updateTask = asyncHandler(async (req, res) => {
  const task = await taskService.updateTask(buildContext(req), req.params.id, req.body);
  return ApiResponse.ok(res, task, 'Task updated successfully');
});

const deleteTask = asyncHandler(async (req, res) => {
  const result = await taskService.deleteTask(buildContext(req), req.params.id);
  return ApiResponse.ok(res, result, 'Task deleted successfully');
});

const updateTaskStatus = asyncHandler(async (req, res) => {
  const task = await taskService.updateStatus(buildContext(req), req.params.id, req.body.status);
  return ApiResponse.ok(res, task, 'Task status updated successfully');
});

const assignTask = asyncHandler(async (req, res) => {
  const task = await taskService.assignTask(buildContext(req), req.params.id, req.body.assignee);
  return ApiResponse.ok(res, task, 'Task assignment updated successfully');
});

const updateTaskPriority = asyncHandler(async (req, res) => {
  const task = await taskService.updatePriority(buildContext(req), req.params.id, req.body.priority);
  return ApiResponse.ok(res, task, 'Task priority updated successfully');
});

const createComment = asyncHandler(async (req, res) => {
  const comment = await taskService.createComment(buildContext(req), req.params.id, req.body);
  return ApiResponse.created(res, comment, 'Comment added successfully');
});

const listComments = asyncHandler(async (req, res) => {
  const result = await taskService.listComments(buildContext(req), req.params.id, req.query);
  return ApiResponse.ok(res, result.items, 'Comments fetched successfully', result.meta);
});

const updateComment = asyncHandler(async (req, res) => {
  const comment = await taskService.updateComment(buildContext(req), req.params.id, req.params.commentId, req.body);
  return ApiResponse.ok(res, comment, 'Comment updated successfully');
});

const deleteComment = asyncHandler(async (req, res) => {
  const result = await taskService.deleteComment(buildContext(req), req.params.id, req.params.commentId);
  return ApiResponse.ok(res, result, 'Comment deleted successfully');
});

const getTaskActivity = asyncHandler(async (req, res) => {
  const result = await taskService.getTaskActivity(buildContext(req), req.params.id, req.query);
  return ApiResponse.ok(res, result.items, 'Task activity fetched successfully', result.meta);
});

module.exports = {
  createTask,
  listTasks,
  getTask,
  updateTask,
  deleteTask,
  updateTaskStatus,
  assignTask,
  updateTaskPriority,
  createComment,
  listComments,
  updateComment,
  deleteComment,
  getTaskActivity,
};
