const { Readable } = require('stream');
const mongoose = require('mongoose');
const User = require('../models/User');
const Department = require('../models/Department');
const Project = require('../models/Project');
const Task = require('../models/Task');
const Attendance = require('../models/Attendance');
const { escapeRegex } = require('../utils/pagination');
const { ROLES } = require('../config/constants');
const { pipelinePromise } = require('../streams/streamUtils');
const { createCsvTransform } = require('../streams/csvWrite.stream');
const { logAudit } = require('./auditLog.service');

const BATCH_SIZE = 500;

const EMPLOYEE_FIELDS = [
  'employeeId', 'firstName', 'lastName', 'email', 'role', 'status', 'department',
  'designation', 'phone', 'dateOfJoining', 'createdAt',
];
const DEPARTMENT_FIELDS = [
  'code', 'name', 'description', 'manager', 'status', 'location', 'budget', 'employeeCount', 'projectCount', 'createdAt',
];
const PROJECT_FIELDS = [
  'code', 'name', 'description', 'manager', 'department', 'status', 'priority',
  'startDate', 'endDate', 'progress', 'budget', 'createdAt',
];
const TASK_FIELDS = [
  'title', 'project', 'assignee', 'status', 'priority', 'startDate', 'dueDate',
  'estimatedHours', 'loggedHours', 'completedAt', 'createdAt',
];
const ATTENDANCE_FIELDS = [
  'employeeId', 'firstName', 'lastName', 'email', 'dateKey', 'checkIn', 'checkOut',
  'status', 'workedMinutes', 'overtimeMinutes', 'lateMinutes',
];

function oid(value) {
  return new mongoose.Types.ObjectId(String(value));
}

function orgFilter(ctx, extra = {}) {
  const filter = { ...extra };
  if (ctx.organizationId) filter.organization = oid(ctx.organizationId);
  return filter;
}

function setCsvHeaders(res, fileName) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
}

async function streamExport(res, { fileName, fields, model, filter, sort, populate, mapRow }) {
  setCsvHeaders(res, fileName);

  async function* generateRows() {
    let skip = 0;
    for (;;) {
      const stableSort = sort && sort._id ? sort : { ...(sort || { createdAt: -1 }), _id: 1 };
      let query = model.find(filter).sort(stableSort).skip(skip).limit(BATCH_SIZE).lean();
      if (populate) query = query.populate(populate);
      // eslint-disable-next-line no-await-in-loop
      const batch = await query;
      if (!batch.length) break;
      for (const doc of batch) {
        yield mapRow ? mapRow(doc) : doc;
      }
      if (batch.length < BATCH_SIZE) break;
      skip += BATCH_SIZE;
    }
  }

  await pipelinePromise(Readable.from(generateRows()), createCsvTransform(fields), res);
}

async function exportEmployees(ctx, query, res) {
  const filter = orgFilter(ctx, { isDeleted: false });
  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;
  if (query.department) filter.department = oid(query.department);
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ firstName: regex }, { lastName: regex }, { email: regex }, { employeeId: regex }];
  }
  if (query.startDate || query.endDate) {
    filter.dateOfJoining = {};
    if (query.startDate) filter.dateOfJoining.$gte = new Date(query.startDate);
    if (query.endDate) filter.dateOfJoining.$lte = new Date(query.endDate);
  }

  const fileName = `employees-${Date.now()}.csv`;
  await streamExport(res, {
    fileName,
    fields: EMPLOYEE_FIELDS,
    model: User,
    filter,
    sort: { createdAt: -1 },
    populate: { path: 'department', select: 'name code' },
    mapRow: (user) => ({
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
    }),
  });

  await logAudit(ctx, { action: 'export.employees', resource: 'Export', message: `Exported employees to ${fileName}` });
}

async function exportDepartments(ctx, query, res) {
  const filter = orgFilter(ctx, { isDeleted: false });
  if (query.status) filter.status = query.status;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { code: regex }];
  }

  const fileName = `departments-${Date.now()}.csv`;
  setCsvHeaders(res, fileName);

  const orgId = ctx.organizationId ? oid(ctx.organizationId) : null;

  async function* generateRows() {
    let skip = 0;
    for (;;) {
      // eslint-disable-next-line no-await-in-loop
      const batch = await Department.find(filter)
        .sort({ name: 1, _id: 1 })
        .skip(skip)
        .limit(BATCH_SIZE)
        .populate('manager', 'firstName lastName')
        .lean();
      if (!batch.length) break;

      const ids = batch.map((department) => department._id);
      // eslint-disable-next-line no-await-in-loop
      const [employeeCounts, projectCounts] = await Promise.all([
        User.aggregate([
          { $match: { department: { $in: ids }, isDeleted: false, ...(orgId ? { organization: orgId } : {}) } },
          { $group: { _id: '$department', count: { $sum: 1 } } },
        ]),
        Project.aggregate([
          { $match: { department: { $in: ids }, isDeleted: false, ...(orgId ? { organization: orgId } : {}) } },
          { $group: { _id: '$department', count: { $sum: 1 } } },
        ]),
      ]);
      const empMap = Object.fromEntries(employeeCounts.map((row) => [String(row._id), row.count]));
      const projMap = Object.fromEntries(projectCounts.map((row) => [String(row._id), row.count]));

      for (const department of batch) {
        yield {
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
        };
      }
      if (batch.length < BATCH_SIZE) break;
      skip += BATCH_SIZE;
    }
  }

  await pipelinePromise(Readable.from(generateRows()), createCsvTransform(DEPARTMENT_FIELDS), res);
  await logAudit(ctx, { action: 'export.departments', resource: 'Export', message: `Exported departments to ${fileName}` });
}

async function exportProjects(ctx, query, res) {
  const filter = orgFilter(ctx, { isDeleted: false });
  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;
  if (query.department) filter.department = oid(query.department);
  if (query.manager) filter.manager = oid(query.manager);
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { code: regex }];
  }
  if (query.startDate || query.endDate) {
    filter.createdAt = {};
    if (query.startDate) filter.createdAt.$gte = new Date(query.startDate);
    if (query.endDate) filter.createdAt.$lte = new Date(query.endDate);
  }

  const fileName = `projects-${Date.now()}.csv`;
  await streamExport(res, {
    fileName,
    fields: PROJECT_FIELDS,
    model: Project,
    filter,
    sort: { createdAt: -1 },
    populate: [
      { path: 'manager', select: 'firstName lastName' },
      { path: 'department', select: 'name code' },
    ],
    mapRow: (project) => ({
      code: project.code,
      name: project.name,
      description: project.description || '',
      manager: project.manager ? `${project.manager.firstName} ${project.manager.lastName}` : '',
      department: project.department ? project.department.name : '',
      status: project.status,
      priority: project.priority,
      startDate: project.startDate,
      endDate: project.endDate,
      progress: project.progress || 0,
      budget: project.budget || 0,
      createdAt: project.createdAt,
    }),
  });

  await logAudit(ctx, { action: 'export.projects', resource: 'Export', message: `Exported projects to ${fileName}` });
}

async function exportTasks(ctx, query, res) {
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
  if (query.startDate || query.endDate) {
    filter.createdAt = {};
    if (query.startDate) filter.createdAt.$gte = new Date(query.startDate);
    if (query.endDate) filter.createdAt.$lte = new Date(query.endDate);
  }

  const fileName = `tasks-${Date.now()}.csv`;
  await streamExport(res, {
    fileName,
    fields: TASK_FIELDS,
    model: Task,
    filter,
    sort: { createdAt: -1 },
    populate: [
      { path: 'project', select: 'name code' },
      { path: 'assignee', select: 'firstName lastName' },
    ],
    mapRow: (task) => ({
      title: task.title,
      project: task.project ? `${task.project.code} - ${task.project.name}` : '',
      assignee: task.assignee ? `${task.assignee.firstName} ${task.assignee.lastName}` : '',
      status: task.status,
      priority: task.priority,
      startDate: task.startDate,
      dueDate: task.dueDate,
      estimatedHours: task.estimatedHours || 0,
      loggedHours: task.loggedHours || 0,
      completedAt: task.completedAt,
      createdAt: task.createdAt,
    }),
  });

  await logAudit(ctx, { action: 'export.tasks', resource: 'Export', message: `Exported tasks to ${fileName}` });
}

async function exportAttendance(ctx, query, res) {
  const filter = orgFilter(ctx);
  if (query.status) filter.status = query.status;
  if (query.startDate || query.endDate) {
    filter.date = {};
    if (query.startDate) filter.date.$gte = new Date(query.startDate);
    if (query.endDate) filter.date.$lte = new Date(query.endDate);
  }
  if (query.user) filter.user = oid(query.user);
  if (query.department) {
    const ids = await User.find({ organization: ctx.organizationId, department: query.department, isDeleted: false }).distinct('_id');
    filter.user = filter.user
      ? ids.find((id) => String(id) === String(filter.user)) || { $in: [] }
      : { $in: ids };
  }

  const admins = [ROLES.SUPER_ADMIN, ROLES.ORG_ADMIN, ROLES.HR_MANAGER];
  let allowed = null;
  if (ctx.user.role === ROLES.DEPARTMENT_MANAGER && ctx.user.department) {
    allowed = await User.find({
      organization: ctx.organizationId,
      department: ctx.user.department,
      isDeleted: false,
    }).distinct('_id');
    allowed.push(ctx.user._id);
  } else if (!admins.includes(ctx.user.role)) {
    allowed = [ctx.user._id];
  }
  if (allowed) {
    const allowedStrings = allowed.map(String);
    if (filter.user && filter.user.$in) {
      filter.user = { $in: filter.user.$in.filter((id) => allowedStrings.includes(String(id))) };
    } else if (filter.user) {
      filter.user = allowedStrings.includes(String(filter.user)) ? filter.user : { $in: [] };
    } else {
      filter.user = { $in: allowed };
    }
  }

  const fileName = `attendance-${Date.now()}.csv`;
  await streamExport(res, {
    fileName,
    fields: ATTENDANCE_FIELDS,
    model: Attendance,
    filter,
    sort: { date: -1 },
    populate: { path: 'user', select: 'firstName lastName email employeeId' },
    mapRow: (record) => ({
      employeeId: record.user ? record.user.employeeId || '' : '',
      firstName: record.user ? record.user.firstName : '',
      lastName: record.user ? record.user.lastName : '',
      email: record.user ? record.user.email : '',
      dateKey: record.dateKey,
      checkIn: record.checkIn,
      checkOut: record.checkOut,
      status: record.status,
      workedMinutes: record.workedMinutes || 0,
      overtimeMinutes: record.overtimeMinutes || 0,
      lateMinutes: record.lateMinutes || 0,
    }),
  });

  await logAudit(ctx, { action: 'export.attendance', resource: 'Export', message: `Exported attendance to ${fileName}` });
}

module.exports = {
  exportEmployees,
  exportDepartments,
  exportProjects,
  exportTasks,
  exportAttendance,
  EMPLOYEE_FIELDS,
  DEPARTMENT_FIELDS,
  PROJECT_FIELDS,
  TASK_FIELDS,
  ATTENDANCE_FIELDS,
};
