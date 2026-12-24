const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const userService = require('../services/user.service');

const createUser = asyncHandler(async (req, res) => {
  const user = await userService.createUser(buildContext(req), req.body);
  return ApiResponse.created(res, user, 'User created successfully');
});

const listUsers = asyncHandler(async (req, res) => {
  const result = await userService.listUsers(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Users fetched successfully', result.meta);
});

const getUser = asyncHandler(async (req, res) => {
  const user = await userService.getUser(buildContext(req), req.params.id);
  return ApiResponse.ok(res, user, 'User fetched successfully');
});

const updateUser = asyncHandler(async (req, res) => {
  const user = await userService.updateUser(buildContext(req), req.params.id, req.body);
  return ApiResponse.ok(res, user, 'User updated successfully');
});

const deleteUser = asyncHandler(async (req, res) => {
  const result = await userService.deleteUser(buildContext(req), req.params.id);
  return ApiResponse.ok(res, result, 'User deleted successfully');
});

const assignRole = asyncHandler(async (req, res) => {
  const user = await userService.assignRole(buildContext(req), req.params.id, req.body.role);
  return ApiResponse.ok(res, user, 'User role updated successfully');
});

const updateStatus = asyncHandler(async (req, res) => {
  const user = await userService.updateStatus(buildContext(req), req.params.id, req.body.status);
  return ApiResponse.ok(res, user, 'User status updated successfully');
});

const assignDepartment = asyncHandler(async (req, res) => {
  const user = await userService.assignDepartment(buildContext(req), req.params.id, req.body.department);
  return ApiResponse.ok(res, user, 'User department updated successfully');
});

const getUserProjects = asyncHandler(async (req, res) => {
  const result = await userService.getUserProjects(buildContext(req), req.params.id, req.query);
  return ApiResponse.ok(res, result.items, 'User projects fetched successfully', result.meta);
});

const getUserTasks = asyncHandler(async (req, res) => {
  const result = await userService.getUserTasks(buildContext(req), req.params.id, req.query);
  return ApiResponse.ok(res, result.items, 'User tasks fetched successfully', result.meta);
});

const getUserActivity = asyncHandler(async (req, res) => {
  const result = await userService.getUserActivity(buildContext(req), req.params.id, req.query);
  return ApiResponse.ok(res, result.items, 'User activity fetched successfully', result.meta);
});

module.exports = {
  createUser,
  listUsers,
  getUser,
  updateUser,
  deleteUser,
  assignRole,
  updateStatus,
  assignDepartment,
  getUserProjects,
  getUserTasks,
  getUserActivity,
};
