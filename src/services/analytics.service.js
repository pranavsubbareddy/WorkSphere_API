const mongoose = require('mongoose');
const User = require('../models/User');
const Department = require('../models/Department');
const Project = require('../models/Project');
const Task = require('../models/Task');
const Attendance = require('../models/Attendance');
const Workflow = require('../models/Workflow');
const WorkflowExecution = require('../models/WorkflowExecution');
const ActivityLog = require('../models/ActivityLog');
const Organization = require('../models/Organization');
const {
  ROLES,
  PROJECT_STATUS_VALUES_FINAL,
  TASK_STATUS,
  WORKFLOW_STATUS,
} = require('../config/constants');
const { formatDateKeyInTimeZone, getDatePartsInTimeZone, startOfDay, minutesToHours } = require('../utils/dateUtils');
const { projectVisibilityFilter, taskVisibilityFilter } = require('../utils/accessControl');

const ADMIN_ANALYTICS_ROLES = [ROLES.SUPER_ADMIN, ROLES.ORG_ADMIN, ROLES.HR_MANAGER];

function oid(value) {
  if (!value) return null;
  return value instanceof mongoose.Types.ObjectId ? value : new mongoose.Types.ObjectId(String(value));
}

function orgMatch(ctx, extra = {}) {
  const match = { ...extra };
  if (ctx.organizationId) match.organization = oid(ctx.organizationId);
  return match;
}

function isOrgWide(user) {
  return ADMIN_ANALYTICS_ROLES.includes(user.role);
}

function scopedUserMatch(ctx, extra = {}) {
  const match = orgMatch(ctx, { isDeleted: false, ...extra });
  if (!isOrgWide(ctx.user)) {
    if (ctx.user.department) match.department = oid(ctx.user.department);
    else match._id = oid(ctx.user._id);
  }
  return match;
}

function scopedProjectMatch(ctx, extra = {}) {
  const match = orgMatch(ctx, { isDeleted: false, ...extra });
  if (!isOrgWide(ctx.user)) {
    const visibility = projectVisibilityFilter(ctx.user);
    if (visibility.$or) match.$and = [...(match.$and || []), { $or: visibility.$or }];
  }
  return match;
}

async function scopedTaskMatch(ctx, extra = {}) {
  const match = orgMatch(ctx, { isDeleted: false, ...extra });
  if (!isOrgWide(ctx.user)) {
    const visibility = await taskVisibilityFilter(ctx.user, Project);
    if (visibility.$or) match.$and = [...(match.$and || []), { $or: visibility.$or }];
  }
  return match;
}

function scopedWorkflowMatch(ctx, extra = {}) {
  const match = orgMatch(ctx, { isDeleted: false, ...extra });
  if (!isOrgWide(ctx.user)) match.createdBy = oid(ctx.user._id);
  return match;
}

async function attendanceUserClause(ctx) {
  if (isOrgWide(ctx.user)) return null;
  if (ctx.user.role === ROLES.DEPARTMENT_MANAGER && ctx.user.department) {
    const ids = await User.find({
      organization: ctx.organizationId,
      department: ctx.user.department,
      isDeleted: false,
    }).distinct('_id');
    return { $in: [...ids, ctx.user._id].map((id) => oid(id)) };
  }
  return oid(ctx.user._id);
}

function finalProjectStatuses() {
  return PROJECT_STATUS_VALUES_FINAL;
}

function statusMap(rows) {
  return rows.reduce((acc, row) => ({ ...acc, [row._id || 'unknown']: row.count }), {});
}

async function dashboard(ctx) {
  const orgId = ctx.organizationId;
  const organization = orgId ? await Organization.findById(orgId).select('settings.timezone').lean() : null;
  const timezone = (organization && organization.settings && organization.settings.timezone) || 'UTC';
  const todayKey = formatDateKeyInTimeZone(new Date(), timezone);
  const now = new Date();
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const userFilter = scopedUserMatch(ctx);
  const projectFilter = scopedProjectMatch(ctx);
  const taskFilter = await scopedTaskMatch(ctx);
  const attendanceFilter = orgMatch(ctx, { dateKey: todayKey });
  const attendanceUsers = await attendanceUserClause(ctx);
  if (attendanceUsers) attendanceFilter.user = attendanceUsers;
  const activityFilter = orgMatch(ctx);
  if (!isOrgWide(ctx.user)) activityFilter.user = oid(ctx.user._id);

  const [
    employeesByStatus,
    employeesByRole,
    departmentCount,
    projectsByStatus,
    projectProgress,
    tasksByStatus,
    overdueTasks,
    upcomingDeadlines,
    attendanceToday,
    workflowsByStatus,
    recentActivity,
  ] = await Promise.all([
    User.aggregate([{ $match: userFilter }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    User.aggregate([{ $match: userFilter }, { $group: { _id: '$role', count: { $sum: 1 } } }]),
    Department.countDocuments(orgMatch(ctx, { isDeleted: false })),
    Project.aggregate([{ $match: projectFilter }, { $group: { _id: '$status', count: { $sum: 1 }, avgProgress: { $avg: '$progress' } } }]),
    Project.aggregate([{ $match: projectFilter }, { $group: { _id: null, avgProgress: { $avg: '$progress' }, totalBudget: { $sum: '$budget' } } }]),
    Task.aggregate([{ $match: taskFilter }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Task.countDocuments({ ...taskFilter, status: { $ne: TASK_STATUS.DONE }, dueDate: { $lt: now, $ne: null } }),
    Task.countDocuments({ ...taskFilter, status: { $ne: TASK_STATUS.DONE }, dueDate: { $gte: now, $lte: nextWeek } }),
    Attendance.aggregate([
      { $match: attendanceFilter },
      { $group: { _id: '$status', count: { $sum: 1 }, totalWorkedMinutes: { $sum: '$workedMinutes' } } },
    ]),
    Workflow.aggregate([{ $match: scopedWorkflowMatch(ctx) }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    ActivityLog.find(activityFilter).sort({ createdAt: -1 }).limit(10).populate('user', 'firstName lastName email role').lean(),
  ]);

  const userStatus = statusMap(employeesByStatus);
  const totalEmployees = Object.values(userStatus).reduce((sum, count) => sum + count, 0);
  const taskStatus = statusMap(tasksByStatus);
  const totalTasks = Object.values(taskStatus).reduce((sum, count) => sum + count, 0);
  const completedTasks = taskStatus[TASK_STATUS.DONE] || 0;
  const attendanceStatus = statusMap(attendanceToday);
  const workflowStatus = statusMap(workflowsByStatus);

  return {
    organizationId: orgId || null,
    generatedAt: new Date().toISOString(),
    employees: {
      total: totalEmployees,
      active: userStatus.active || 0,
      inactive: userStatus.inactive || 0,
      suspended: userStatus.suspended || 0,
      byStatus: userStatus,
      byRole: statusMap(employeesByRole),
    },
    departments: { total: departmentCount },
    projects: {
      total: projectsByStatus.reduce((sum, row) => sum + row.count, 0),
      byStatus: statusMap(projectsByStatus),
      averageProgress: projectProgress[0] ? Math.round((projectProgress[0].avgProgress || 0) * 100) / 100 : 0,
      totalBudget: projectProgress[0] ? projectProgress[0].totalBudget || 0 : 0,
    },
    tasks: {
      total: totalTasks,
      byStatus: taskStatus,
      completed: completedTasks,
      overdue: overdueTasks,
      upcomingDeadlines,
      completionRate: totalTasks ? Math.round((completedTasks / totalTasks) * 10000) / 100 : 0,
    },
    attendanceToday: {
      date: todayKey,
      byStatus: attendanceStatus,
      totalRecords: attendanceToday.reduce((sum, row) => sum + row.count, 0),
      totalWorkedHours: minutesToHours(attendanceToday.reduce((sum, row) => sum + (row.totalWorkedMinutes || 0), 0)),
    },
    workflows: {
      total: Object.values(workflowStatus).reduce((sum, count) => sum + count, 0),
      active: workflowStatus[WORKFLOW_STATUS.ACTIVE] || 0,
      byStatus: workflowStatus,
    },
    recentActivity,
  };
}

async function employeesAnalytics(ctx, query = {}) {
  const baseMatch = scopedUserMatch(ctx);
  if (query.department) {
    if (!isOrgWide(ctx.user) && ctx.user.department && String(ctx.user.department) !== String(query.department)) {
      baseMatch.department = { $in: [] };
    } else {
      baseMatch.department = oid(query.department);
    }
  }
  if (query.startDate || query.endDate) {
    baseMatch.createdAt = {};
    if (query.startDate) baseMatch.createdAt.$gte = new Date(query.startDate);
    if (query.endDate) baseMatch.createdAt.$lte = new Date(query.endDate);
  }

  const twelveMonthsAgo = new Date();
  twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 11);
  twelveMonthsAgo.setDate(1);
  twelveMonthsAgo.setHours(0, 0, 0, 0);

  const [result] = await User.aggregate([
    { $match: baseMatch },
    {
      $facet: {
        byRole: [{ $group: { _id: '$role', count: { $sum: 1 } } }, { $sort: { count: -1 } }],
        byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        byDepartment: [
          { $group: { _id: '$department', count: { $sum: 1 } } },
          { $lookup: { from: 'departments', localField: '_id', foreignField: '_id', as: 'department' } },
          { $unwind: { path: '$department', preserveNullAndEmptyArrays: true } },
          {
            $project: {
              _id: 0,
              departmentId: '$_id',
              departmentName: { $ifNull: ['$department.name', 'Unassigned'] },
              count: 1,
            },
          },
          { $sort: { count: -1 } },
        ],
        joiningsByMonth: [
          { $match: { dateOfJoining: { $gte: twelveMonthsAgo, $ne: null } } },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m', date: '$dateOfJoining' } },
              count: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ],
        totals: [{ $count: 'total' }],
      },
    },
  ]);

  const total = result.totals[0]?.total || 0;
  return {
    generatedAt: new Date().toISOString(),
    summary: {
      total,
      byRole: statusMap(result.byRole),
      byStatus: statusMap(result.byStatus),
      departments: result.byDepartment.length,
    },
    byRole: result.byRole,
    byStatus: result.byStatus,
    byDepartment: result.byDepartment,
    joiningsByMonth: result.joiningsByMonth,
  };
}

async function departmentsAnalytics(ctx) {
  const match = orgMatch(ctx, { isDeleted: false });
  if (!isOrgWide(ctx.user)) {
    match._id = ctx.user.department ? oid(ctx.user.department) : { $in: [] };
  }
  const orgId = ctx.organizationId ? oid(ctx.organizationId) : null;
  const rows = await Department.aggregate([
    { $match: match },
    {
      $lookup: {
        from: 'users',
        let: { deptId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$department', '$$deptId'] },
                  { $eq: ['$isDeleted', false] },
                  ...(ctx.organizationId ? [{ $eq: ['$organization', oid(ctx.organizationId)] }] : []),
                ],
              },
            },
          },
          { $count: 'count' },
        ],
        as: 'employees',
      },
    },
    {
      $lookup: {
        from: 'projects',
        let: { deptId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$department', '$$deptId'] },
                  { $eq: ['$isDeleted', false] },
                  { $ne: ['$status', 'cancelled'] },
                  ...(orgId ? [{ $eq: ['$organization', orgId] }] : []),
                ],
              },
            },
          },
          {
            $group: {
              _id: null,
              count: { $sum: 1 },
              avgProgress: { $avg: '$progress' },
              totalBudget: { $sum: '$budget' },
            },
          },
        ],
        as: 'projects',
      },
    },
    {
      $lookup: {
        from: 'tasks',
        let: { deptId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$department', '$$deptId'] },
                  { $eq: ['$isDeleted', false] },
                  ...(orgId ? [{ $eq: ['$organization', orgId] }] : []),
                ],
              },
            },
          },
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } },
            },
          },
        ],
        as: 'tasks',
      },
    },
    {
      $addFields: {
        employeeCount: { $ifNull: [{ $arrayElemAt: ['$employees.count', 0] }, 0] },
        projectCount: { $ifNull: [{ $arrayElemAt: ['$projects.count', 0] }, 0] },
        averageProjectProgress: { $round: [{ $ifNull: [{ $arrayElemAt: ['$projects.avgProgress', 0] }, 0] }, 2] },
        totalProjectBudget: { $ifNull: [{ $arrayElemAt: ['$projects.totalBudget', 0] }, 0] },
        totalTasks: { $ifNull: [{ $arrayElemAt: ['$tasks.total', 0] }, 0] },
        completedTasks: { $ifNull: [{ $arrayElemAt: ['$tasks.done', 0] }, 0] },
      },
    },
    {
      $project: {
        employees: 0,
        projects: 0,
        tasks: 0,
        createdBy: 0,
        __v: 0,
      },
    },
    { $sort: { employeeCount: -1, name: 1 } },
  ]);

  const summary = rows.reduce(
    (acc, row) => ({
      departments: acc.departments + 1,
      employees: acc.employees + row.employeeCount,
      projects: acc.projects + row.projectCount,
      tasks: acc.tasks + row.totalTasks,
      completedTasks: acc.completedTasks + row.completedTasks,
    }),
    { departments: 0, employees: 0, projects: 0, tasks: 0, completedTasks: 0 }
  );

  return {
    generatedAt: new Date().toISOString(),
    summary: {
      ...summary,
      taskCompletionRate: summary.tasks ? Math.round((summary.completedTasks / summary.tasks) * 10000) / 100 : 0,
    },
    departments: rows,
  };
}

async function projectsAnalytics(ctx, query = {}) {
  const now = new Date();
  const match = scopedProjectMatch(ctx);
  if (query.department) match.department = oid(query.department);
  if (query.startDate || query.endDate) {
    match.createdAt = {};
    if (query.startDate) match.createdAt.$gte = new Date(query.startDate);
    if (query.endDate) match.createdAt.$lte = new Date(query.endDate);
  }

  const [result] = await Project.aggregate([
    { $match: match },
    {
      $facet: {
        byStatus: [{ $group: { _id: '$status', count: { $sum: 1 }, avgProgress: { $avg: '$progress' } } }],
        byPriority: [{ $group: { _id: '$priority', count: { $sum: 1 } } }],
        summary: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              averageProgress: { $avg: '$progress' },
              totalBudget: { $sum: '$budget' },
              delayed: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $ne: ['$endDate', null] },
                        { $lt: ['$endDate', now] },
                        { $not: [{ $in: ['$status', finalProjectStatuses()] }] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ],
        topProjects: [
          { $sort: { progress: -1, createdAt: -1 } },
          { $limit: 5 },
          { $project: { name: 1, code: 1, status: 1, progress: 1, priority: 1, endDate: 1, manager: 1 } },
        ],
        overdueProjects: [
          {
            $match: {
              endDate: { $ne: null, $lt: now },
              status: { $nin: finalProjectStatuses() },
            },
          },
          { $project: { name: 1, code: 1, status: 1, progress: 1, endDate: 1 } },
          { $sort: { endDate: 1 } },
          { $limit: 10 },
        ],
      },
    },
  ]);

  const summary = result.summary[0] || { total: 0, averageProgress: 0, totalBudget: 0, delayed: 0 };
  return {
    generatedAt: new Date().toISOString(),
    summary: {
      total: summary.total,
      averageProgress: Math.round((summary.averageProgress || 0) * 100) / 100,
      totalBudget: summary.totalBudget || 0,
      delayed: summary.delayed || 0,
      byStatus: statusMap(result.byStatus),
      byPriority: statusMap(result.byPriority),
    },
    byStatus: result.byStatus,
    byPriority: result.byPriority,
    topProjects: result.topProjects,
    overdueProjects: result.overdueProjects,
  };
}

async function tasksAnalytics(ctx, query = {}) {
  const now = new Date();
  const match = await scopedTaskMatch(ctx);
  if (query.project) match.project = oid(query.project);
  if (query.department) match.department = oid(query.department);
  if (query.startDate || query.endDate) {
    match.createdAt = {};
    if (query.startDate) match.createdAt.$gte = new Date(query.startDate);
    if (query.endDate) match.createdAt.$lte = new Date(query.endDate);
  }

  const trendStart = new Date(now.getTime() - 13 * 24 * 60 * 60 * 1000);
  trendStart.setHours(0, 0, 0, 0);

  const [result] = await Task.aggregate([
    { $match: match },
    {
      $facet: {
        byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        byPriority: [{ $group: { _id: '$priority', count: { $sum: 1 } } }],
        summary: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              completed: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } },
              overdue: {
                $sum: {
                  $cond: [
                    { $and: [{ $ne: ['$dueDate', null] }, { $lt: ['$dueDate', now] }, { $ne: ['$status', 'done'] }] },
                    1,
                    0,
                  ],
                },
              },
              totalEstimatedHours: { $sum: '$estimatedHours' },
              totalLoggedHours: { $sum: '$loggedHours' },
            },
          },
        ],
        byProject: [
          { $group: { _id: '$project', total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } } } },
          { $lookup: { from: 'projects', localField: '_id', foreignField: '_id', as: 'project' } },
          { $unwind: { path: '$project', preserveNullAndEmptyArrays: true } },
          {
            $project: {
              _id: 0,
              projectId: '$_id',
              projectName: { $ifNull: ['$project.name', 'Unknown'] },
              projectCode: '$project.code',
              total: 1,
              done: 1,
            },
          },
          { $sort: { total: -1 } },
          { $limit: 5 },
        ],
        trend: [
          {
            $match: {
              $or: [{ createdAt: { $gte: trendStart } }, { completedAt: { $gte: trendStart } }],
            },
          },
          {
            $project: {
              createdDay: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
              completedDay: { $cond: [{ $eq: ['$status', 'done'] }, { $dateToString: { format: '%Y-%m-%d', date: '$completedAt' } }, null] },
            },
          },
          {
            $project: {
              days: {
                $concatArrays: [
                  ['$createdDay'],
                  { $cond: [{ $eq: ['$completedDay', null] }, [], ['$completedDay']] },
                ],
              },
            },
          },
          { $unwind: '$days' },
          { $group: { _id: '$days', events: { $sum: 1 } } },
          { $sort: { _id: 1 } },
        ],
        avgCompletion: [
          { $match: { status: 'done', completedAt: { $ne: null } } },
          {
            $project: {
              hours: { $divide: [{ $subtract: ['$completedAt', '$createdAt'] }, 3600000] },
            },
          },
          { $group: { _id: null, avgCompletionHours: { $avg: '$hours' } } },
        ],
      },
    },
  ]);

  const summary = result.summary[0] || {
    total: 0,
    completed: 0,
    overdue: 0,
    totalEstimatedHours: 0,
    totalLoggedHours: 0,
  };
  const taskStatus = statusMap(result.byStatus);

  return {
    generatedAt: new Date().toISOString(),
    summary: {
      total: summary.total,
      completed: summary.completed,
      overdue: summary.overdue,
      completionRate: summary.total ? Math.round((summary.completed / summary.total) * 10000) / 100 : 0,
      totalEstimatedHours: summary.totalEstimatedHours,
      totalLoggedHours: summary.totalLoggedHours,
      averageCompletionHours: result.avgCompletion[0]
        ? Math.round(result.avgCompletion[0].avgCompletionHours * 100) / 100
        : 0,
      byStatus: taskStatus,
      byPriority: statusMap(result.byPriority),
    },
    byStatus: result.byStatus,
    byPriority: result.byPriority,
    byProject: result.byProject,
    trend: result.trend,
  };
}

function resolveAttendanceRange(query = {}, timeZone = 'UTC') {
  let end;
  if (query.endDate) {
    end = new Date(query.endDate);
  } else {
    const parts = getDatePartsInTimeZone(new Date(), timeZone);
    end = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  }
  const start = query.startDate
    ? new Date(query.startDate)
    : new Date(startOfDay(end).getTime() - 29 * 24 * 60 * 60 * 1000);
  return { start: startOfDay(start), end: new Date(startOfDay(end).getTime() + 24 * 60 * 60 * 1000 - 1) };
}

async function attendanceAnalytics(ctx, query = {}) {
  const organization = ctx.organizationId
    ? await Organization.findById(ctx.organizationId).select('settings.timezone').lean()
    : null;
  const timezone = (organization && organization.settings && organization.settings.timezone) || 'UTC';
  const { start, end } = resolveAttendanceRange(query, timezone);
  const match = orgMatch(ctx, { date: { $gte: start, $lte: end } });

  let allowedUserIds = null;
  if (ctx.user.role === ROLES.DEPARTMENT_MANAGER && ctx.user.department) {
    allowedUserIds = await User.find({
      organization: ctx.organizationId,
      department: ctx.user.department,
      isDeleted: false,
    }).distinct('_id');
    allowedUserIds.push(ctx.user._id);
  } else if (!ADMIN_ANALYTICS_ROLES.includes(ctx.user.role)) {
    allowedUserIds = [ctx.user._id];
  }
  if (allowedUserIds) {
    if (query.user && !allowedUserIds.some((id) => String(id) === String(query.user))) {
      allowedUserIds = [];
    } else if (query.user) {
      allowedUserIds = [oid(query.user)];
    }
    match.user = { $in: allowedUserIds.map((id) => oid(id)) };
  } else if (query.user) {
    match.user = oid(query.user);
  }
  if (query.department) {
    const deptUserIds = await User.find({
      organization: ctx.organizationId,
      department: query.department,
      isDeleted: false,
    }).distinct('_id');
    if (match.user && match.user.$in) {
      const allowed = new Set(match.user.$in.map(String));
      match.user = { $in: deptUserIds.filter((id) => allowed.has(String(id))) };
    } else if (!match.user) {
      match.user = { $in: deptUserIds };
    } else {
      match.user = deptUserIds.some((id) => String(id) === String(match.user)) ? match.user : { $in: [] };
    }
  }

  const [result] = await Attendance.aggregate([
    { $match: match },
    {
      $facet: {
        byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        summary: [
          {
            $group: {
              _id: null,
              totalRecords: { $sum: 1 },
              totalWorkedMinutes: { $sum: '$workedMinutes' },
              totalOvertimeMinutes: { $sum: '$overtimeMinutes' },
              totalLateMinutes: { $sum: '$lateMinutes' },
              lateRecords: { $sum: { $cond: [{ $eq: ['$status', 'late'] }, 1, 0] } },
            },
          },
        ],
        dailyTrend: [
          {
            $group: {
              _id: '$dateKey',
              total: { $sum: 1 },
              present: { $sum: { $cond: [{ $eq: ['$status', 'present'] }, 1, 0] } },
              late: { $sum: { $cond: [{ $eq: ['$status', 'late'] }, 1, 0] } },
              absent: { $sum: { $cond: [{ $eq: ['$status', 'absent'] }, 1, 0] } },
              totalWorkedMinutes: { $sum: '$workedMinutes' },
            },
          },
          { $sort: { _id: 1 } },
        ],
        topLateEmployees: [
          { $group: { _id: '$user', lateCount: { $sum: { $cond: [{ $eq: ['$status', 'late'] }, 1, 0] } }, lateMinutes: { $sum: '$lateMinutes' } } },
          { $match: { lateCount: { $gt: 0 } } },
          { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
          { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
          {
            $project: {
              _id: 0,
              userId: '$_id',
              firstName: '$user.firstName',
              lastName: '$user.lastName',
              email: '$user.email',
              lateCount: 1,
              lateMinutes: 1,
            },
          },
          { $sort: { lateCount: -1 } },
          { $limit: 5 },
        ],
      },
    },
  ]);

  const summary = result.summary[0] || {
    totalRecords: 0,
    totalWorkedMinutes: 0,
    totalOvertimeMinutes: 0,
    totalLateMinutes: 0,
    lateRecords: 0,
  };

  return {
    generatedAt: new Date().toISOString(),
    period: { startDate: start.toISOString(), endDate: end.toISOString() },
    summary: {
      totalRecords: summary.totalRecords,
      averageWorkedMinutes: summary.totalRecords ? Math.round(summary.totalWorkedMinutes / summary.totalRecords) : 0,
      averageWorkedHours: minutesToHours(
        summary.totalRecords ? Math.round(summary.totalWorkedMinutes / summary.totalRecords) : 0
      ),
      totalWorkedHours: minutesToHours(summary.totalWorkedMinutes),
      totalOvertimeHours: minutesToHours(summary.totalOvertimeMinutes),
      lateRecords: summary.lateRecords,
      totalLateMinutes: summary.totalLateMinutes,
      byStatus: statusMap(result.byStatus),
    },
    byStatus: result.byStatus,
    dailyTrend: result.dailyTrend,
    topLateEmployees: result.topLateEmployees,
  };
}

async function workflowsAnalytics(ctx, query = {}) {
  const match = scopedWorkflowMatch(ctx);
  const executionMatch = orgMatch(ctx);
  if (!isOrgWide(ctx.user)) executionMatch.triggeredBy = oid(ctx.user._id);
  if (query.startDate || query.endDate) {
    executionMatch.createdAt = {};
    if (query.startDate) executionMatch.createdAt.$gte = new Date(query.startDate);
    if (query.endDate) executionMatch.createdAt.$lte = new Date(query.endDate);
  }

  const [result] = await Workflow.aggregate([
    { $match: match },
    {
      $facet: {
        byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        summary: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              totalExecutions: { $sum: '$executionCount' },
              totalSuccess: { $sum: '$successCount' },
              totalFailures: { $sum: '$failureCount' },
            },
          },
        ],
        topWorkflows: [
          { $sort: { executionCount: -1 } },
          { $limit: 5 },
          { $project: { name: 1, status: 1, executionCount: 1, successCount: 1, failureCount: 1, lastExecutedAt: 1 } },
        ],
      },
    },
  ]);

  const recentExecutions = await WorkflowExecution.find(executionMatch)
    .sort({ createdAt: -1 })
    .limit(10)
    .populate('workflow', 'name trigger status')
    .populate('triggeredBy', 'firstName lastName email')
    .lean();

  const executionsByStatus = await WorkflowExecution.aggregate([
    { $match: executionMatch },
    { $group: { _id: '$status', count: { $sum: 1 }, avgDurationMs: { $avg: '$durationMs' } } },
  ]);

  const summary = result.summary[0] || { total: 0, totalExecutions: 0, totalSuccess: 0, totalFailures: 0 };
  const statusCounts = statusMap(executionsByStatus);
  const totalExecutions = executionsByStatus.reduce((sum, row) => sum + row.count, 0);

  return {
    generatedAt: new Date().toISOString(),
    summary: {
      totalWorkflows: summary.total,
      byStatus: statusMap(result.byStatus),
      totalExecutions,
      executionsByStatus: statusCounts,
      successRate: totalExecutions ? Math.round(((statusCounts.success || 0) / totalExecutions) * 10000) / 100 : 0,
      averageDurationMs: totalExecutions
        ? Math.round(
            executionsByStatus.reduce((sum, row) => sum + (row.avgDurationMs || 0) * row.count, 0) / totalExecutions
          )
        : 0,
    },
    byStatus: result.byStatus,
    executionsByStatus,
    topWorkflows: result.topWorkflows,
    recentExecutions,
  };
}

module.exports = {
  dashboard,
  employeesAnalytics,
  departmentsAnalytics,
  projectsAnalytics,
  tasksAnalytics,
  attendanceAnalytics,
  workflowsAnalytics,
};
