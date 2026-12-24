const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const analyticsService = require('../services/analytics.service');

const dashboardAnalytics = asyncHandler(async (req, res) => {
  const result = await analyticsService.dashboard(buildContext(req));
  return ApiResponse.ok(res, result, 'Dashboard analytics fetched successfully');
});

const employeeAnalytics = asyncHandler(async (req, res) => {
  const result = await analyticsService.employeesAnalytics(buildContext(req), req.query);
  return ApiResponse.ok(res, result, 'Employee analytics fetched successfully');
});

const departmentAnalytics = asyncHandler(async (req, res) => {
  const result = await analyticsService.departmentsAnalytics(buildContext(req), req.query);
  return ApiResponse.ok(res, result, 'Department analytics fetched successfully');
});

const projectAnalytics = asyncHandler(async (req, res) => {
  const result = await analyticsService.projectsAnalytics(buildContext(req), req.query);
  return ApiResponse.ok(res, result, 'Project analytics fetched successfully');
});

const taskAnalytics = asyncHandler(async (req, res) => {
  const result = await analyticsService.tasksAnalytics(buildContext(req), req.query);
  return ApiResponse.ok(res, result, 'Task analytics fetched successfully');
});

const attendanceAnalytics = asyncHandler(async (req, res) => {
  const result = await analyticsService.attendanceAnalytics(buildContext(req), req.query);
  return ApiResponse.ok(res, result, 'Attendance analytics fetched successfully');
});

const workflowAnalytics = asyncHandler(async (req, res) => {
  const result = await analyticsService.workflowsAnalytics(buildContext(req), req.query);
  return ApiResponse.ok(res, result, 'Workflow analytics fetched successfully');
});

module.exports = {
  dashboardAnalytics,
  employeeAnalytics,
  departmentAnalytics,
  projectAnalytics,
  taskAnalytics,
  attendanceAnalytics,
  workflowAnalytics,
};
