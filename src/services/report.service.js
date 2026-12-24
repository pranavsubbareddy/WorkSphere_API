const { Readable } = require('stream');
const mongoose = require('mongoose');
const User = require('../models/User');
const Department = require('../models/Department');
const Project = require('../models/Project');
const Task = require('../models/Task');
const Attendance = require('../models/Attendance');
const Workflow = require('../models/Workflow');
const WorkflowExecution = require('../models/WorkflowExecution');
const Organization = require('../models/Organization');
const { parsePagination, paginationMeta, escapeRegex } = require('../utils/pagination');
const {
  ROLES,
  TASK_STATUS,
  ATTENDANCE_STATUS,
  PROJECT_STATUS_VALUES_FINAL,
  ENTITY_TYPES,
} = require('../config/constants');
const { minutesToHours, formatDateKey, getDatePartsInTimeZone } = require('../utils/dateUtils');
const { pipelinePromise } = require('../streams/streamUtils');
const { createCsvTransform } = require('../streams/csvWrite.stream');
const { logAudit } = require('./auditLog.service');

const REPORT_FIELDS = Object.freeze({
  employees: [
    'employeeId', 'firstName', 'lastName', 'email', 'role', 'status', 'department',
    'designation', 'phone', 'dateOfJoining', 'createdAt',
  ],
  departments: ['code', 'name', 'description', 'manager', 'status', 'location', 'budget', 'employeeCount', 'projectCount', 'createdAt'],
  projects: ['code', 'name', 'manager', 'department', 'status', 'priority', 'startDate', 'endDate', 'progress', 'budget', 'createdAt'],
  tasks: ['title', 'project', 'assignee', 'status', 'priority', 'startDate', 'dueDate', 'estimatedHours', 'loggedHours', 'completedAt', 'createdAt'],
  attendance: ['employeeId', 'firstName', 'lastName', 'email', 'dateKey', 'checkIn', 'checkOut', 'status', 'workedMinutes', 'overtimeMinutes', 'lateMinutes'],
  workflows: ['name', 'triggerType', 'status', 'executionCount', 'successCount', 'failureCount', 'lastExecutedAt', 'lastExecutionStatus', 'createdAt'],
});

function oid(value) {
  return new mongoose.Types.ObjectId(String(value));
}

function orgFilter(ctx, extra = {}) {
  const filter = { ...extra };
  if (ctx.organizationId) filter.organization = oid(ctx.organizationId);
  return filter;
}

function applyDateRange(filter, field, query) {
  if (query.startDate || query.endDate) {
    filter[field] = {};
    if (query.startDate) filter[field].$gte = new Date(query.startDate);
    if (query.endDate) filter[field].$lte = new Date(query.endDate);
  }
}

function paginateRecords(records, query) {
  const { page, limit } = parsePagination(query, { defaultLimit: 50, defaultSortBy: 'createdAt', defaultSortOrder: 'desc' });
  const start = (page - 1) * limit;
  return { records: records.slice(start, start + limit), meta: paginationMeta(records.length, page, limit) };
}

async function employeesReport(ctx, query = {}) {
  const filter = orgFilter(ctx, { isDeleted: false });
  if (query.department) filter.department = oid(query.department);
  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ firstName: regex }, { lastName: regex }, { email: regex }, { employeeId: regex }];
  }
  applyDateRange(filter, 'dateOfJoining', query);

  const users = await User.find(filter).sort({ createdAt: -1 }).populate('department', 'name code').lean();
  const records = users.map((user) => ({
    id: String(user._id),
    employeeId: user.employeeId || '',
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    role: user.role,
    status: user.status,
    department: user.department ? user.department.name : '',
    designation: user.designation || '',
    phone: user.phone || '',
    dateOfJoining: user.dateOfJoining,
    createdAt: user.createdAt,
  }));

  const summary = {
    total: records.length,
    byRole: {},
    byStatus: {},
    byDepartment: {},
  };
  for (const record of records) {
    summary.byRole[record.role] = (summary.byRole[record.role] || 0) + 1;
    summary.byStatus[record.status] = (summary.byStatus[record.status] || 0) + 1;
    const dept = record.department || 'Unassigned';
    summary.byDepartment[dept] = (summary.byDepartment[dept] || 0) + 1;
  }

  const paged = paginateRecords(records, query);
  return {
    title: 'Employee Report',
    generatedAt: new Date().toISOString(),
    filters: query,
    summary,
    records: paged.records,
    allRecords: records,
    meta: paged.meta,
  };
}

async function departmentsReport(ctx, query = {}) {
  const filter = orgFilter(ctx, { isDeleted: false });
  if (query.status) filter.status = query.status;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { code: regex }];
  }

  const departments = await Department.find(filter).sort({ name: 1 }).populate('manager', 'firstName lastName email').lean();
  const ids = departments.map((department) => department._id);
  const [employeeCounts, projectCounts] = await Promise.all([
    User.aggregate([
      { $match: { department: { $in: ids }, isDeleted: false } },
      { $group: { _id: '$department', count: { $sum: 1 } } },
    ]),
    Project.aggregate([
      { $match: { department: { $in: ids }, isDeleted: false } },
      { $group: { _id: '$department', count: { $sum: 1 } } },
    ]),
  ]);
  const empMap = Object.fromEntries(employeeCounts.map((row) => [String(row._id), row.count]));
  const projMap = Object.fromEntries(projectCounts.map((row) => [String(row._id), row.count]));

  const records = departments.map((department) => ({
    id: String(department._id),
    code: department.code,
    name: department.name,
    description: department.description || '',
    manager: department.manager ? `${department.manager.firstName} ${department.manager.lastName}` : '',
    status: department.status,
    location: department.location || '',
    budget: department.budget || 0,
    employeeCount: empMap[String(department._id)] || 0,
    projectCount: projMap[String(department._id)] || 0,
    createdAt: department.createdAt,
  }));

  const summary = {
    total: records.length,
    active: records.filter((record) => record.status === 'active').length,
    totalEmployees: records.reduce((sum, record) => sum + record.employeeCount, 0),
    totalProjects: records.reduce((sum, record) => sum + record.projectCount, 0),
    totalBudget: records.reduce((sum, record) => sum + record.budget, 0),
  };

  const paged = paginateRecords(records, query);
  return {
    title: 'Department Report',
    generatedAt: new Date().toISOString(),
    filters: query,
    summary,
    records: paged.records,
    allRecords: records,
    meta: paged.meta,
  };
}

async function projectsReport(ctx, query = {}) {
  const filter = orgFilter(ctx, { isDeleted: false });
  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;
  if (query.department) filter.department = oid(query.department);
  if (query.manager) filter.manager = oid(query.manager);
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { code: regex }];
  }
  applyDateRange(filter, 'createdAt', query);

  const projects = await Project.find(filter)
    .sort({ createdAt: -1 })
    .populate('manager', 'firstName lastName email')
    .populate('department', 'name code')
    .lean();

  const records = projects.map((project) => ({
    id: String(project._id),
    code: project.code,
    name: project.name,
    manager: project.manager ? `${project.manager.firstName} ${project.manager.lastName}` : '',
    department: project.department ? project.department.name : '',
    status: project.status,
    priority: project.priority,
    startDate: project.startDate,
    endDate: project.endDate,
    progress: project.progress || 0,
    budget: project.budget || 0,
    createdAt: project.createdAt,
  }));

  const byStatus = {};
  let progressSum = 0;
  let budgetSum = 0;
  for (const record of records) {
    byStatus[record.status] = (byStatus[record.status] || 0) + 1;
    progressSum += record.progress;
    budgetSum += record.budget;
  }

  const summary = {
    total: records.length,
    byStatus,
    averageProgress: records.length ? Math.round((progressSum / records.length) * 100) / 100 : 0,
    totalBudget: budgetSum,
    completed: records.filter((record) => record.status === 'completed').length,
  };

  const paged = paginateRecords(records, query);
  return {
    title: 'Project Report',
    generatedAt: new Date().toISOString(),
    filters: query,
    summary,
    records: paged.records,
    allRecords: records,
    meta: paged.meta,
  };
}

async function tasksReport(ctx, query = {}) {
  const filter = orgFilter(ctx, { isDeleted: false });
  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;
  if (query.project) filter.project = oid(query.project);
  if (query.assignee) filter.assignee = oid(query.assignee);
  if (query.department) filter.department = oid(query.department);
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ title: regex }, { description: regex }];
  }
  applyDateRange(filter, 'createdAt', query);
  if (query.dueFrom || query.dueTo) {
    filter.dueDate = {};
    if (query.dueFrom) filter.dueDate.$gte = new Date(query.dueFrom);
    if (query.dueTo) filter.dueDate.$lte = new Date(query.dueTo);
  }

  const tasks = await Task.find(filter)
    .sort({ createdAt: -1 })
    .populate('project', 'name code')
    .populate('assignee', 'firstName lastName email')
    .lean();

  const now = new Date();
  const records = tasks.map((task) => ({
    id: String(task._id),
    title: task.title,
    project: task.project ? task.project.name : '',
    assignee: task.assignee ? `${task.assignee.firstName} ${task.assignee.lastName}` : '',
    status: task.status,
    priority: task.priority,
    startDate: task.startDate,
    dueDate: task.dueDate,
    estimatedHours: task.estimatedHours || 0,
    loggedHours: task.loggedHours || 0,
    completedAt: task.completedAt,
    createdAt: task.createdAt,
    isOverdue: Boolean(task.dueDate && task.status !== TASK_STATUS.DONE && new Date(task.dueDate) < now),
  }));

  const byStatus = {};
  const byPriority = {};
  let overdue = 0;
  let completed = 0;
  let logged = 0;
  let estimated = 0;
  for (const record of records) {
    byStatus[record.status] = (byStatus[record.status] || 0) + 1;
    byPriority[record.priority] = (byPriority[record.priority] || 0) + 1;
    if (record.isOverdue) overdue += 1;
    if (record.status === TASK_STATUS.DONE) completed += 1;
    logged += record.loggedHours;
    estimated += record.estimatedHours;
  }

  const summary = {
    total: records.length,
    completed,
    overdue,
    completionRate: records.length ? Math.round((completed / records.length) * 10000) / 100 : 0,
    byStatus,
    byPriority,
    totalEstimatedHours: estimated,
    totalLoggedHours: logged,
  };

  const paged = paginateRecords(records, query);
  return {
    title: 'Task Report',
    generatedAt: new Date().toISOString(),
    filters: query,
    summary,
    records: paged.records,
    allRecords: records,
    meta: paged.meta,
  };
}

async function attendanceReport(ctx, query = {}) {
  const organization = ctx.organizationId
    ? await Organization.findById(ctx.organizationId).select('settings.timezone').lean()
    : null;
  const timezone = (organization && organization.settings && organization.settings.timezone) || 'UTC';
  let end;
  if (query.endDate) {
    end = new Date(query.endDate);
  } else {
    const parts = getDatePartsInTimeZone(new Date(), timezone);
    end = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  }
  const start = query.startDate ? new Date(query.startDate) : new Date(end.getTime() - 29 * 24 * 60 * 60 * 1000);

  const filter = orgFilter(ctx, {
    date: { $gte: start, $lte: new Date(end.getTime() + 24 * 60 * 60 * 1000 - 1) },
  });
  if (query.status) filter.status = query.status;
  if (query.user) filter.user = oid(query.user);
  if (query.department) {
    const ids = await User.find({ organization: ctx.organizationId, department: query.department, isDeleted: false }).distinct('_id');
    filter.user = filter.user ? ids.find((id) => String(id) === String(filter.user)) || { $in: [] } : { $in: ids };
  }

  const admins = [ROLES.SUPER_ADMIN, ROLES.ORG_ADMIN, ROLES.HR_MANAGER];
  let allowedUserIds = null;
  if (ctx.user.role === ROLES.DEPARTMENT_MANAGER && ctx.user.department) {
    allowedUserIds = await User.find({
      organization: ctx.organizationId,
      department: ctx.user.department,
      isDeleted: false,
    }).distinct('_id');
    allowedUserIds.push(ctx.user._id);
  } else if (!admins.includes(ctx.user.role)) {
    allowedUserIds = [ctx.user._id];
  }
  if (allowedUserIds) {
    const allowed = allowedUserIds.map(String);
    if (filter.user && filter.user.$in) {
      filter.user = { $in: filter.user.$in.filter((id) => allowed.includes(String(id))) };
    } else if (filter.user) {
      filter.user = allowed.includes(String(filter.user)) ? filter.user : { $in: [] };
    } else {
      filter.user = { $in: allowedUserIds };
    }
  }

  const recordsRaw = await Attendance.find(filter).sort({ date: -1 }).populate('user', 'firstName lastName email employeeId').lean();
  const records = recordsRaw.map((record) => ({
    id: String(record._id),
    employeeId: record.user ? record.user.employeeId || '' : '',
    firstName: record.user ? record.user.firstName : '',
    lastName: record.user ? record.user.lastName : '',
    email: record.user ? record.user.email : '',
    dateKey: record.dateKey || formatDateKey(record.date),
    checkIn: record.checkIn,
    checkOut: record.checkOut,
    status: record.status,
    workedMinutes: record.workedMinutes || 0,
    overtimeMinutes: record.overtimeMinutes || 0,
    lateMinutes: record.lateMinutes || 0,
  }));

  const byStatus = {};
  let totalWorkedMinutes = 0;
  let totalOvertimeMinutes = 0;
  for (const record of records) {
    byStatus[record.status] = (byStatus[record.status] || 0) + 1;
    totalWorkedMinutes += record.workedMinutes;
    totalOvertimeMinutes += record.overtimeMinutes;
  }

  const summary = {
    totalRecords: records.length,
    byStatus,
    totalWorkedHours: minutesToHours(totalWorkedMinutes),
    totalOvertimeHours: minutesToHours(totalOvertimeMinutes),
    averageWorkedMinutes: records.length ? Math.round(totalWorkedMinutes / records.length) : 0,
    lateRecords: byStatus[ATTENDANCE_STATUS.LATE] || 0,
  };

  const paged = paginateRecords(records, query);
  return {
    title: 'Attendance Report',
    generatedAt: new Date().toISOString(),
    period: { startDate: start.toISOString(), endDate: end.toISOString() },
    filters: query,
    summary,
    records: paged.records,
    allRecords: records,
    meta: paged.meta,
  };
}

async function workflowsReport(ctx, query = {}) {
  const filter = orgFilter(ctx, { isDeleted: false });
  if (query.status) filter.status = query.status;
  if (query.triggerType) filter['trigger.type'] = query.triggerType;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { description: regex }];
  }
  applyDateRange(filter, 'createdAt', query);

  const workflows = await Workflow.find(filter).sort({ createdAt: -1 }).lean();
  const workflowIds = workflows.map((workflow) => workflow._id);
  const executionCounts = await WorkflowExecution.aggregate([
    { $match: { workflow: { $in: workflowIds } } },
    { $group: { _id: { workflow: '$workflow', status: '$status' }, count: { $sum: 1 } } },
  ]);
  const executionMap = {};
  for (const row of executionCounts) {
    const key = String(row._id.workflow);
    executionMap[key] = executionMap[key] || {};
    executionMap[key][row._id.status] = row.count;
  }

  const records = workflows.map((workflow) => {
    const executions = executionMap[String(workflow._id)] || {};
    const totalExecutions = Object.values(executions).reduce((sum, count) => sum + count, 0);
    return {
      id: String(workflow._id),
      name: workflow.name,
      triggerType: workflow.trigger ? workflow.trigger.type : '',
      status: workflow.status,
      executionCount: totalExecutions || workflow.executionCount || 0,
      successCount: executions.success || workflow.successCount || 0,
      failureCount: executions.failed || workflow.failureCount || 0,
      partialCount: executions.partial || 0,
      lastExecutedAt: workflow.lastExecutedAt,
      lastExecutionStatus: workflow.lastExecutionStatus || '',
      createdAt: workflow.createdAt,
    };
  });

  const byStatus = {};
  let executions = 0;
  let successes = 0;
  let failures = 0;
  for (const record of records) {
    byStatus[record.status] = (byStatus[record.status] || 0) + 1;
    executions += record.executionCount;
    successes += record.successCount;
    failures += record.failureCount;
  }

  const summary = {
    total: records.length,
    byStatus,
    totalExecutions: executions,
    successfulExecutions: successes,
    failedExecutions: failures,
    successRate: executions ? Math.round((successes / executions) * 10000) / 100 : 0,
  };

  const paged = paginateRecords(records, query);
  return {
    title: 'Workflow Report',
    generatedAt: new Date().toISOString(),
    filters: query,
    summary,
    records: paged.records,
    allRecords: records,
    meta: paged.meta,
  };
}

/**
 * Sends a report either as JSON or as a CSV stream.
 */
async function sendReport(ctx, res, report, type, format = 'json') {
  await logAudit(ctx, {
    action: 'report.generate',
    resource: 'Report',
    message: `${report.title} generated (${format})`,
  });

  if (String(format).toLowerCase() === 'csv') {
    const fields = REPORT_FIELDS[type];
    const fileName = `${type}-report-${Date.now()}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const rows = report.allRecords || report.records;
    await pipelinePromise(Readable.from(rows), createCsvTransform(fields), res);
    return null;
  }

  const { allRecords, ...payload } = report;
  return payload;
}

module.exports = {
  employeesReport,
  departmentsReport,
  projectsReport,
  tasksReport,
  attendanceReport,
  workflowsReport,
  sendReport,
  REPORT_FIELDS,
};
