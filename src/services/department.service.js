const mongoose = require('mongoose');
const Department = require('../models/Department');
const User = require('../models/User');
const Project = require('../models/Project');
const Task = require('../models/Task');
const Attendance = require('../models/Attendance');
const ApiError = require('../utils/ApiError');
const { parsePagination, paginationMeta, escapeRegex, normalizeSort } = require('../utils/pagination');
const { SORTABLE_FIELDS, ROLES, ENTITY_TYPES, ATTENDANCE_STATUS } = require('../config/constants');
const { getPermissionsForRole, userHasPermission } = require('../middleware/permission.middleware');
const { isAdmin, isSuperAdmin, canManageProject, projectVisibilityFilter } = require('../utils/accessControl');
const { logAudit, logActivity } = require('./auditLog.service');
const { notifyUsers } = require('./notification.service');
const { formatDateKey } = require('../utils/dateUtils');

async function actorHasPermission(ctx, permissionKey) {
  if (ctx.user.role === ROLES.SUPER_ADMIN) return true;
  const permissions = await getPermissionsForRole(ctx.user.role);
  return userHasPermission(permissions, permissionKey);
}

async function findDepartmentInOrg(ctx, id) {
  const filter = { _id: id, isDeleted: false };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  const department = await Department.findOne(filter)
    .populate('manager', 'firstName lastName email designation')
    .populate('parentDepartment', 'name code');
  if (!department) throw ApiError.notFound('Department not found');
  return department;
}

function assertCanManageDepartment(ctx, department) {
  if (isAdmin(ctx.user) || isSuperAdmin(ctx.user)) return;
  if (ctx.user.role === ROLES.DEPARTMENT_MANAGER) {
    const isManager = String(department.manager?._id || department.manager) === String(ctx.user._id);
    const isOwnDepartment = ctx.user.department && String(ctx.user.department) === String(department._id);
    if (isManager || isOwnDepartment) return;
    throw ApiError.forbidden('Department managers can only manage their own department');
  }
  throw ApiError.forbidden('You do not have permission to manage this department');
}

async function validateUserInOrg(ctx, userId, labels = {}) {
  const user = await User.findOne({ _id: userId, organization: ctx.organizationId, isDeleted: false }).select('_id');
  if (!user) throw ApiError.badRequest(`${labels.label || 'User'} not found in this organization`);
  return user._id;
}

async function createDepartment(ctx, payload = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');

  const code = String(payload.code).trim().toUpperCase();
  const duplicate = await Department.findOne({
    organization: ctx.organizationId,
    isDeleted: false,
    $or: [{ name: payload.name }, { code }],
  });
  if (duplicate) throw ApiError.conflict('Department name or code already exists in this organization', [{ field: 'name', message: 'Department name or code already exists in this organization' }, { field: 'code', message: 'Department name or code already exists in this organization' }]);

  let manager = null;
  if (payload.manager) {
    manager = await validateUserInOrg(ctx, payload.manager, { label: 'Manager' });
  }

  let parentDepartment = null;
  if (payload.parentDepartment) {
    const parent = await Department.findOne({
      _id: payload.parentDepartment,
      organization: ctx.organizationId,
      isDeleted: false,
    }).select('_id');
    if (!parent) throw ApiError.badRequest('Parent department not found');
    parentDepartment = parent._id;
  }

  const department = await Department.create({
    organization: ctx.organizationId,
    name: payload.name,
    code,
    description: payload.description || '',
    manager,
    parentDepartment,
    status: payload.status || 'active',
    location: payload.location || '',
    budget: payload.budget || 0,
    createdBy: ctx.user._id,
  });

  if (manager) {
    await User.updateOne({ _id: manager }, { $set: { department: department._id } });
  }

  const populated = await Department.findById(department._id)
    .populate('manager', 'firstName lastName email designation')
    .populate('parentDepartment', 'name code');

  await logAudit(ctx, {
    action: 'department.create',
    resource: ENTITY_TYPES.DEPARTMENT,
    resourceId: department._id,
    statusCode: 201,
    message: `Department ${department.name} created`,
  });
  await logActivity(ctx, {
    action: 'created',
    entityType: ENTITY_TYPES.DEPARTMENT,
    entityId: department._id,
    description: `Department ${department.name} created`,
  });

  return populated;
}

async function listDepartments(ctx, query = {}) {
  const filter = { isDeleted: false };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  if (query.status) filter.status = query.status;
  if (query.manager) filter.manager = query.manager;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { code: regex }, { description: regex }, { location: regex }];
  }

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const sort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.departments, { createdAt: -1 });

  const [departments, total] = await Promise.all([
    Department.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('manager', 'firstName lastName email designation')
      .populate('parentDepartment', 'name code')
      .lean(),
    Department.countDocuments(filter),
  ]);

  const departmentIds = departments.map((department) => department._id);
  let employeeCounts = [];
  let projectCounts = [];
  if (departmentIds.length) {
    [employeeCounts, projectCounts] = await Promise.all([
      User.aggregate([
        {
          $match: {
            department: { $in: departmentIds },
            isDeleted: false,
            ...(ctx.organizationId ? { organization: new mongoose.Types.ObjectId(String(ctx.organizationId)) } : {}),
          },
        },
        { $group: { _id: '$department', count: { $sum: 1 } } },
      ]),
      Project.aggregate([
        {
          $match: {
            department: { $in: departmentIds },
            isDeleted: false,
            ...(ctx.organizationId ? { organization: new mongoose.Types.ObjectId(String(ctx.organizationId)) } : {}),
          },
        },
        { $group: { _id: '$department', count: { $sum: 1 } } },
      ]),
    ]);
  }

  const employeeMap = Object.fromEntries(employeeCounts.map((row) => [String(row._id), row.count]));
  const projectMap = Object.fromEntries(projectCounts.map((row) => [String(row._id), row.count]));

  const items = departments.map((department) => ({
    ...department,
    employeeCount: employeeMap[String(department._id)] || 0,
    projectCount: projectMap[String(department._id)] || 0,
  }));

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getDepartment(ctx, id) {
  const department = await findDepartmentInOrg(ctx, id);
  const [employeeCount, projectCount, taskCount] = await Promise.all([
    User.countDocuments({ department: department._id, organization: department.organization, isDeleted: false }),
    Project.countDocuments({ department: department._id, organization: department.organization, isDeleted: false }),
    Task.countDocuments({ department: department._id, organization: department.organization, isDeleted: false }),
  ]);
  const object = department.toObject();
  object.stats = { employees: employeeCount, projects: projectCount, tasks: taskCount };
  return object;
}

async function updateDepartment(ctx, id, payload = {}) {
  const department = await findDepartmentInOrg(ctx, id);
  assertCanManageDepartment(ctx, department);

  const before = department.toObject();

  if (payload.name !== undefined && payload.name !== department.name) {
    const duplicate = await Department.findOne({
      organization: department.organization,
      _id: { $ne: department._id },
      isDeleted: false,
      name: payload.name,
    });
    if (duplicate) throw ApiError.conflict('Department name already exists in this organization', [{ field: 'name', message: 'Department name already exists in this organization' }]);
    department.name = payload.name;
  }

  if (payload.code !== undefined) {
    const code = String(payload.code).trim().toUpperCase();
    if (code !== department.code) {
      const duplicate = await Department.findOne({
        organization: department.organization,
        _id: { $ne: department._id },
        isDeleted: false,
        code,
      });
      if (duplicate) throw ApiError.conflict('Department code already exists in this organization', [{ field: 'code', message: 'Department code already exists in this organization' }]);
      department.code = code;
    }
  }

  if (payload.parentDepartment !== undefined) {
    if (payload.parentDepartment === null) {
      department.parentDepartment = null;
    } else {
      if (String(payload.parentDepartment) === String(department._id)) {
        throw ApiError.badRequest('A department cannot be its own parent');
      }
      const parent = await Department.findOne({
        _id: payload.parentDepartment,
        organization: department.organization,
        isDeleted: false,
      }).select('_id');
      if (!parent) throw ApiError.badRequest('Parent department not found');
      department.parentDepartment = parent._id;
    }
  }

  if (payload.manager !== undefined) {
    if (payload.manager === null) department.manager = null;
    else {
      const manager = await validateUserInOrg(ctx, payload.manager, { label: 'Manager' });
      department.manager = manager;
      await User.updateOne({ _id: manager }, { $set: { department: department._id } });
    }
  }

  for (const field of ['description', 'status', 'location', 'budget']) {
    if (payload[field] !== undefined) department[field] = payload[field];
  }

  await department.save();

  await logAudit(ctx, {
    action: 'department.update',
    resource: ENTITY_TYPES.DEPARTMENT,
    resourceId: department._id,
    changes: { before, after: department.toObject() },
    message: `Department ${department.name} updated`,
  });
  await logActivity(ctx, {
    action: 'updated',
    entityType: ENTITY_TYPES.DEPARTMENT,
    entityId: department._id,
    description: `Department ${department.name} updated`,
  });

  return Department.findById(department._id)
    .populate('manager', 'firstName lastName email designation')
    .populate('parentDepartment', 'name code');
}

async function deleteDepartment(ctx, id) {
  if (!(await actorHasPermission(ctx, 'department:delete'))) {
    throw ApiError.forbidden('You do not have permission to delete departments');
  }
  const department = await findDepartmentInOrg(ctx, id);

  department.isDeleted = true;
  department.deletedAt = new Date();
  department.status = 'inactive';
  await department.save();

  await Promise.all([
    User.updateMany({ department: department._id }, { $set: { department: null } }),
    Project.updateMany({ department: department._id, isDeleted: false }, { $set: { department: null } }),
    Department.updateMany({ parentDepartment: department._id }, { $set: { parentDepartment: null } }),
  ]);

  await logAudit(ctx, {
    action: 'department.delete',
    resource: ENTITY_TYPES.DEPARTMENT,
    resourceId: department._id,
    message: `Department ${department.name} deleted`,
  });
  await logActivity(ctx, {
    action: 'deleted',
    entityType: ENTITY_TYPES.DEPARTMENT,
    entityId: department._id,
    description: `Department ${department.name} deleted`,
  });

  return { id: String(department._id), deleted: true };
}

async function assignManager(ctx, id, managerId) {
  const department = await findDepartmentInOrg(ctx, id);
  if (!isAdmin(ctx.user) && !isSuperAdmin(ctx.user)) {
    throw ApiError.forbidden('Only organization admins can assign department managers');
  }

  const previousManager = department.manager ? String(department.manager._id || department.manager) : null;

  if (managerId === null || managerId === undefined) {
    department.manager = null;
    await department.save();
  } else {
    const manager = await validateUserInOrg(ctx, managerId, { label: 'Manager' });
    department.manager = manager;
    await department.save();
    await User.updateOne({ _id: manager }, { $set: { department: department._id } });
    await notifyUsers(
      department.organization,
      [manager],
      {
        title: 'Department manager assignment',
        message: `You are now the manager of ${department.name}.`,
        type: 'info',
        relatedModel: 'User',
        relatedId: manager,
      },
      ctx.user._id
    );
  }

  await logAudit(ctx, {
    action: 'department.manager.assign',
    resource: ENTITY_TYPES.DEPARTMENT,
    resourceId: department._id,
    changes: { before: { manager: previousManager }, after: { manager: managerId ? String(managerId) : null } },
    message: `Manager of ${department.name} updated`,
  });

  return Department.findById(department._id).populate('manager', 'firstName lastName email designation');
}

async function getDepartmentEmployees(ctx, id, query = {}) {
  const department = await findDepartmentInOrg(ctx, id);
  const filter = { department: department._id, organization: department.organization, isDeleted: false };
  if (query.status) filter.status = query.status;
  if (query.role) filter.role = query.role;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ firstName: regex }, { lastName: regex }, { email: regex }, { employeeId: regex }];
  }

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const sort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.users, { createdAt: -1 });

  const [items, total] = await Promise.all([
    User.find(filter).sort(sort).skip(skip).limit(limit).populate('manager', 'firstName lastName email').lean(),
    User.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getDepartmentProjects(ctx, id, query = {}) {
  const department = await findDepartmentInOrg(ctx, id);
  const filter = { department: department._id, organization: department.organization, isDeleted: false };
  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;

  const visibility = projectVisibilityFilter(ctx.user);
  if (visibility.$or) filter.$and = [{ $or: visibility.$or }];

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const sort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.projects, { createdAt: -1 });

  const [items, total] = await Promise.all([
    Project.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('manager', 'firstName lastName email')
      .lean(),
    Project.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getDepartmentStatistics(ctx, id) {
  const department = await findDepartmentInOrg(ctx, id);
  const organizationId = department.organization;
  const todayKey = formatDateKey(new Date());
  const departmentUserIds = await User.find({
    department: department._id,
    organization: organizationId,
    isDeleted: false,
  }).distinct('_id');

  const [employeesByRole, employeesByStatus, projectStats, taskStats, attendanceToday] = await Promise.all([
    User.aggregate([
      { $match: { department: department._id, organization: organizationId, isDeleted: false } },
      { $group: { _id: '$role', count: { $sum: 1 } } },
    ]),
    User.aggregate([
      { $match: { department: department._id, organization: organizationId, isDeleted: false } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Project.aggregate([
      { $match: { department: department._id, organization: organizationId, isDeleted: false } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          avgProgress: { $avg: '$progress' },
          totalBudget: { $sum: '$budget' },
        },
      },
    ]),
    Task.aggregate([
      { $match: { department: department._id, organization: organizationId, isDeleted: false } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Attendance.aggregate([
      {
        $match: {
          organization: organizationId,
          dateKey: todayKey,
          user: { $in: departmentUserIds },
        },
      },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);

  const toMap = (rows, keyField = 'count') =>
    rows.reduce((acc, row) => ({ ...acc, [row._id || 'unknown']: row[keyField] }), {});

  const employeesByRoleMap = toMap(employeesByRole);
  const totalEmployees = Object.values(employeesByRoleMap).reduce((sum, count) => sum + count, 0);
  const totalProjects = projectStats.reduce((sum, row) => sum + row.count, 0);
  const totalTasks = taskStats.reduce((sum, row) => sum + row.count, 0);
  const completedTasks = taskStats.find((row) => row._id === 'done')?.count || 0;
  const weightedProgress = projectStats.reduce((sum, row) => sum + (row.avgProgress || 0) * row.count, 0);

  const attendanceByStatus = toMap(attendanceToday);

  return {
    departmentId: String(department._id),
    departmentName: department.name,
    employees: {
      total: totalEmployees,
      byRole: employeesByRoleMap,
      byStatus: toMap(employeesByStatus),
    },
    projects: {
      total: totalProjects,
      byStatus: Object.fromEntries(projectStats.map((row) => [row._id, row.count])),
      averageProgress: totalProjects ? Math.round((weightedProgress / totalProjects) * 100) / 100 : 0,
      totalBudget: projectStats.reduce((sum, row) => sum + (row.totalBudget || 0), 0),
    },
    tasks: {
      total: totalTasks,
      byStatus: toMap(taskStats),
      completionRate: totalTasks ? Math.round((completedTasks / totalTasks) * 10000) / 100 : 0,
    },
    attendanceToday: {
      date: todayKey,
      byStatus: attendanceByStatus,
      present:
        (attendanceByStatus[ATTENDANCE_STATUS.PRESENT] || 0) +
        (attendanceByStatus[ATTENDANCE_STATUS.LATE] || 0) +
        (attendanceByStatus[ATTENDANCE_STATUS.HALF_DAY] || 0),
    },
  };
}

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
