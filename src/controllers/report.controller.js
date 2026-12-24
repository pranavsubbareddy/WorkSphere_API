const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const reportService = require('../services/report.service');

function reportHandler(type, generator) {
  return asyncHandler(async (req, res) => {
    const ctx = buildContext(req);
    const report = await generator(ctx, req.query);
    const format = String(req.query.format || 'json').toLowerCase();
    const payload = await reportService.sendReport(ctx, res, report, type, format);
    if (payload === null) return undefined;
    return ApiResponse.ok(res, payload, `${report.title} generated successfully`);
  });
}

const employeesReport = reportHandler('employees', reportService.employeesReport);
const departmentsReport = reportHandler('departments', reportService.departmentsReport);
const projectsReport = reportHandler('projects', reportService.projectsReport);
const tasksReport = reportHandler('tasks', reportService.tasksReport);
const attendanceReport = reportHandler('attendance', reportService.attendanceReport);
const workflowsReport = reportHandler('workflows', reportService.workflowsReport);

module.exports = {
  employeesReport,
  departmentsReport,
  projectsReport,
  tasksReport,
  attendanceReport,
  workflowsReport,
};
