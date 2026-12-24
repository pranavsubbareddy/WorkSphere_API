const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const importService = require('../services/import.service');
const { safeUnlink } = require('../utils/fileUtils');
const ApiError = require('../utils/ApiError');

function importHandler(importer, entity) {
  return asyncHandler(async (req, res) => {
    if (!req.file) throw ApiError.badRequest('CSV file is required');
    try {
      const summary = await importer(buildContext(req), req.file.path);
      return ApiResponse.ok(res, summary, `${entity} import completed`);
    } finally {
      await safeUnlink(req.file.path).catch(() => {});
    }
  });
}

const importEmployees = importHandler(importService.importEmployees, 'Employee');
const importDepartments = importHandler(importService.importDepartments, 'Department');
const importProjects = importHandler(importService.importProjects, 'Project');
const importTasks = importHandler(importService.importTasks, 'Task');

module.exports = { importEmployees, importDepartments, importProjects, importTasks };
