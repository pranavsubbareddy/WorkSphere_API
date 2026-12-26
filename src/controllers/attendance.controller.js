const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const attendanceService = require('../services/attendance.service');

const today = asyncHandler(async (req, res) => {
  const result = await attendanceService.getToday(buildContext(req));
  return ApiResponse.ok(res, result, 'Today attendance fetched successfully');
});

const checkIn = asyncHandler(async (req, res) => {
  const record = await attendanceService.checkIn(buildContext(req), req.body);
  return ApiResponse.created(res, record, 'Checked in successfully');
});

const checkOut = asyncHandler(async (req, res) => {
  const record = await attendanceService.checkOut(buildContext(req), req.body);
  return ApiResponse.ok(res, record, 'Checked out successfully');
});

const listAttendance = asyncHandler(async (req, res) => {
  const result = await attendanceService.listAttendance(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Attendance records fetched successfully', result.meta);
});

const getMyAttendance = asyncHandler(async (req, res) => {
  const result = await attendanceService.getMyAttendance(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Your attendance records fetched successfully', result.meta);
});

const getAttendance = asyncHandler(async (req, res) => {
  const record = await attendanceService.getAttendance(buildContext(req), req.params.id);
  return ApiResponse.ok(res, record, 'Attendance record fetched successfully');
});

const updateAttendance = asyncHandler(async (req, res) => {
  const record = await attendanceService.updateAttendance(buildContext(req), req.params.id, req.body);
  return ApiResponse.ok(res, record, 'Attendance record updated successfully');
});

const dailyReport = asyncHandler(async (req, res) => {
  const result = await attendanceService.dailyReport(buildContext(req), req.query);
  return ApiResponse.ok(res, result, 'Daily attendance report generated successfully');
});

const monthlyReport = asyncHandler(async (req, res) => {
  const result = await attendanceService.monthlyReport(buildContext(req), req.query);
  return ApiResponse.ok(res, result, 'Monthly attendance report generated successfully');
});

const employeeAttendance = asyncHandler(async (req, res) => {
  const result = await attendanceService.employeeAttendanceReport(buildContext(req), req.params.userId, req.query);
  return ApiResponse.ok(res, result.items, 'Employee attendance fetched successfully', {
    ...result.meta,
    employee: result.employee,
    summary: result.summary,
  });
});

module.exports = {
  today,
  checkIn,
  checkOut,
  listAttendance,
  getMyAttendance,
  getAttendance,
  updateAttendance,
  dailyReport,
  monthlyReport,
  employeeAttendance,
};
