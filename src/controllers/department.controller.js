const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const departmentService = require('../services/department.service');

const createDepartment = asyncHandler(async (req, res) => {
  const department = await departmentService.createDepartment(buildContext(req), req.body);
  return ApiResponse.created(res, department, 'Department created successfully');
});

const listDepartments = asyncHandler(async (req, res) => {
  const result = await departmentService.listDepartments(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Departments fetched successfully', result.meta);
});

const getDepartment = asyncHandler(async (req, res) => {
  const department = await departmentService.getDepartment(buildContext(req), req.params.id);
  return ApiResponse.ok(res, department, 'Department fetched successfully');
});

const updateDepartment = asyncHandler(async (req, res) => {
  const department = await departmentService.updateDepartment(buildContext(req), req.params.id, req.body);
  return ApiResponse.ok(res, department, 'Department updated successfully');
});

const deleteDepartment = asyncHandler(async (req, res) => {
  const result = await departmentService.deleteDepartment(buildContext(req), req.params.id);
  return ApiResponse.ok(res, result, 'Department deleted successfully');
});

const assignManager = asyncHandler(async (req, res) => {
  const department = await departmentService.assignManager(buildContext(req), req.params.id, req.body.manager);
  return ApiResponse.ok(res, department, 'Department manager updated successfully');
});

const getDepartmentEmployees = asyncHandler(async (req, res) => {
  const result = await departmentService.getDepartmentEmployees(buildContext(req), req.params.id, req.query);
  return ApiResponse.ok(res, result.items, 'Department employees fetched successfully', result.meta);
});

const getDepartmentProjects = asyncHandler(async (req, res) => {
  const result = await departmentService.getDepartmentProjects(buildContext(req), req.params.id, req.query);
  return ApiResponse.ok(res, result.items, 'Department projects fetched successfully', result.meta);
});

const getDepartmentStatistics = asyncHandler(async (req, res) => {
  const result = await departmentService.getDepartmentStatistics(buildContext(req), req.params.id);
  return ApiResponse.ok(res, result, 'Department statistics fetched successfully');
});

module.exports = {
  createDepartment,
  listDepartments,
  getDepartment,
  updateDepartment,
  deleteDepartment,
  assignManager,
  getDepartmentEmployees,
  getDepartmentProjects,
  getDepartmentStatistics,
};
