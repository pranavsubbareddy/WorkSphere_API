const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const projectService = require('../services/project.service');

const createProject = asyncHandler(async (req, res) => {
  const project = await projectService.createProject(buildContext(req), req.body);
  return ApiResponse.created(res, project, 'Project created successfully');
});

const listProjects = asyncHandler(async (req, res) => {
  const result = await projectService.listProjects(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Projects fetched successfully', result.meta);
});

const getProject = asyncHandler(async (req, res) => {
  const project = await projectService.getProject(buildContext(req), req.params.id);
  return ApiResponse.ok(res, project, 'Project fetched successfully');
});

const updateProject = asyncHandler(async (req, res) => {
  const project = await projectService.updateProject(buildContext(req), req.params.id, req.body);
  return ApiResponse.ok(res, project, 'Project updated successfully');
});

const deleteProject = asyncHandler(async (req, res) => {
  const result = await projectService.deleteProject(buildContext(req), req.params.id);
  return ApiResponse.ok(res, result, 'Project deleted successfully');
});

const updateProjectStatus = asyncHandler(async (req, res) => {
  const project = await projectService.updateStatus(buildContext(req), req.params.id, req.body.status);
  return ApiResponse.ok(res, project, 'Project status updated successfully');
});

const addMembers = asyncHandler(async (req, res) => {
  const project = await projectService.addMembers(buildContext(req), req.params.id, req.body);
  return ApiResponse.ok(res, project, 'Project members added successfully');
});

const removeMember = asyncHandler(async (req, res) => {
  const project = await projectService.removeMember(buildContext(req), req.params.id, req.params.userId);
  return ApiResponse.ok(res, project, 'Project member removed successfully');
});

const getMembers = asyncHandler(async (req, res) => {
  const result = await projectService.getMembers(buildContext(req), req.params.id);
  return ApiResponse.ok(res, result, 'Project members fetched successfully');
});

const getProjectTasks = asyncHandler(async (req, res) => {
  const result = await projectService.getProjectTasks(buildContext(req), req.params.id, req.query);
  return ApiResponse.ok(res, result.items, 'Project tasks fetched successfully', result.meta);
});

const getProjectActivity = asyncHandler(async (req, res) => {
  const result = await projectService.getProjectActivity(buildContext(req), req.params.id, req.query);
  return ApiResponse.ok(res, result.items, 'Project activity fetched successfully', result.meta);
});

module.exports = {
  createProject,
  listProjects,
  getProject,
  updateProject,
  deleteProject,
  updateProjectStatus,
  addMembers,
  removeMember,
  getMembers,
  getProjectTasks,
  getProjectActivity,
};
