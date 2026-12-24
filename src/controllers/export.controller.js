const asyncHandler = require('../utils/asyncHandler');
const { buildContext } = require('../utils/requestContext');
const exportService = require('../services/export.service');

const exportEmployees = asyncHandler(async (req, res) => {
  await exportService.exportEmployees(buildContext(req), req.query, res);
});

const exportDepartments = asyncHandler(async (req, res) => {
  await exportService.exportDepartments(buildContext(req), req.query, res);
});

const exportProjects = asyncHandler(async (req, res) => {
  await exportService.exportProjects(buildContext(req), req.query, res);
});

const exportTasks = asyncHandler(async (req, res) => {
  await exportService.exportTasks(buildContext(req), req.query, res);
});

const exportAttendance = asyncHandler(async (req, res) => {
  await exportService.exportAttendance(buildContext(req), req.query, res);
});

module.exports = { exportEmployees, exportDepartments, exportProjects, exportTasks, exportAttendance };
