const User = require('../models/User');
const Department = require('../models/Department');
const Project = require('../models/Project');
const Task = require('../models/Task');
const ActivityLog = require('../models/ActivityLog');
const RefreshToken = require('../models/RefreshToken');
const ApiError = require('../utils/ApiError');
const { parsePagination, paginationMeta, escapeRegex, normalizeSort } = require('../utils/pagination');
const { SORTABLE_FIELDS, ROLES, USER_STATUS, ENTITY_TYPES } = require('../config/constants');
const { getPermissionsForRole, userHasPermission } = require('../middleware/permission.middleware');
const { logAudit, logActivity } = require('./auditLog.service');
const { projectVisibilityFilter } = require('../utils/accessControl');
const { emitWorkflowEvent } = require('./workflow.service');

const ROLE_RANK = {
  [ROLES.SUPER_ADMIN]: 7,
  [ROLES.ORG_ADMIN]: 6,
  [ROLES.HR_MANAGER]: 5,
  [ROLES.PROJECT_MANAGER]: 4,
  [ROLES.DEPARTMENT_MANAGER]: 3,
  [ROLES.TEAM_LEADER]: 2,
  [ROLES.EMPLOYEE]: 1,
};

async function actorHasPermission(ctx, permissionKey) {
  if (ctx.user.role === ROLES.SUPER_ADMIN) return true;
  const permissions = await getPermissionsForRole(ctx.user.role);
  return userHasPermission(permissions, permissionKey);
}

function assertCanAssignRole(actor, targetRole) {
  if (actor.role === ROLES.SUPER_ADMIN) return;
  const actorRank = ROLE_RANK[actor.role] || 0;
  const targetRank = ROLE_RANK[targetRole] || 0;
  if (targetRank >= actorRank) {
    throw ApiError.forbidden('You cannot assign a role with equal or higher privileges');
  }
}

function assertCanManageTarget(actor, target) {
  if (String(actor._id) === String(target._id)) return;
  if (actor.role === ROLES.SUPER_ADMIN) return;
  if (target.role === ROLES.SUPER_ADMIN) throw ApiError.forbidden('Only a super admin can modify a super admin');
  if (target.role === ROLES.ORG_ADMIN && actor.role !== ROLES.ORG_ADMIN) {
    throw ApiError.forbidden('You cannot modify an organization admin');
  }
  const actorRank = ROLE_RANK[actor.role] || 0;
  const targetRank = ROLE_RANK[target.role] || 0;
  if (targetRank > actorRank) throw ApiError.forbidden('You cannot modify a user with higher privileges');
}

async function findUserInOrg(ctx, id, options = {}) {
  const filter = { _id: id, isDeleted: false };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  const query = User.findOne(filter);
  if (options.withPassword) query.select('+password');
  if (options.populate !== false) {
    query.populate('department', 'name code').populate('manager', 'firstName lastName email designation');
  }
  const user = await query;
  if (!user) throw ApiError.notFound('User not found');
  return user;
}

async function validateDepartmentInOrg(ctx, departmentId) {
  if (!departmentId) return null;
  const department = await Department.findOne({
    _id: departmentId,
    organization: ctx.organizationId,
    isDeleted: false,
  }).select('_id');
  if (!department) throw ApiError.badRequest('Department not found in this organization');
  return department._id;
}

async function validateManagerInOrg(ctx, managerId, selfId) {
  if (!managerId) return null;
  if (selfId && String(managerId) === String(selfId)) {
    throw ApiError.badRequest('A user cannot be their own manager');
  }
  const manager = await User.findOne({
    _id: managerId,
    organization: ctx.organizationId,
    isDeleted: false,
  }).select('_id');
  if (!manager) throw ApiError.badRequest('Manager not found in this organization');
  return manager._id;
}

async function createUser(ctx, payload = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');

  const role = payload.role || ROLES.EMPLOYEE;
  if (role === ROLES.SUPER_ADMIN && ctx.user.role !== ROLES.SUPER_ADMIN) {
    throw ApiError.forbidden('Only a super admin can create a super admin');
  }
  if (!(await actorHasPermission(ctx, 'user:assign_role')) && role !== ROLES.EMPLOYEE) {
    throw ApiError.forbidden('You do not have permission to assign roles');
  }
  if (role !== ROLES.EMPLOYEE) assertCanAssignRole(ctx.user, role);

  const organization = await require('../models/Organization').findById(ctx.organizationId).select('settings');
  if (organization && organization.settings && organization.settings.maxUsers > 0) {
    const count = await User.countDocuments({ organization: ctx.organizationId, isDeleted: false });
    if (count >= organization.settings.maxUsers) throw ApiError.forbidden('Organization user limit reached');
  }

  const existing = await User.findOne({ organization: ctx.organizationId, email: String(payload.email).toLowerCase() });
  if (existing && !existing.isDeleted) throw ApiError.conflict('Email is already registered in this organization', [{ field: 'email', message: 'Email is already registered in this organization' }]);
  if (existing && existing.isDeleted) {
    existing.isDeleted = true;
    throw ApiError.conflict('Email belongs to a deleted user in this organization');
  }

  const department = await validateDepartmentInOrg(ctx, payload.department);
  const manager = await validateManagerInOrg(ctx, payload.manager);

  const user = await User.create({
    organization: ctx.organizationId,
    firstName: payload.firstName,
    lastName: payload.lastName,
    email: payload.email,
    password: payload.password,
    role,
    department,
    manager,
    status: payload.status || USER_STATUS.ACTIVE,
    employeeId: payload.employeeId || '',
    designation: payload.designation || '',
    phone: payload.phone || '',
    dateOfJoining: payload.dateOfJoining || new Date(),
    dateOfBirth: payload.dateOfBirth || null,
    gender: payload.gender || '',
    address: payload.address || '',
  });

  const populated = await User.findById(user._id).populate('department', 'name code').populate('manager', 'firstName lastName email');

  await logAudit(ctx, {
    action: 'user.create',
    resource: ENTITY_TYPES.USER,
    resourceId: user._id,
    statusCode: 201,
    message: `User ${user.email} created with role ${role}`,
  });
  await logActivity(ctx, {
    action: 'created',
    entityType: ENTITY_TYPES.USER,
    entityId: user._id,
    description: `User ${user.firstName} ${user.lastName} created`,
  });
  emitWorkflowEvent({
    organizationId: ctx.organizationId,
    triggerType: 'user.created',
    entityType: 'User',
    entityId: user._id,
    data: { user: populated.toObject(), actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user },
    triggeredBy: ctx.user._id,
  }).catch(() => {});

  return populated;
}

async function listUsers(ctx, query = {}) {
  const filter = { isDeleted: false };
  if (ctx.organizationId) filter.organization = ctx.organizationId;

  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;
  if (query.department) filter.department = query.department;
  if (query.manager) filter.manager = query.manager;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [
      { firstName: regex },
      { lastName: regex },
      { email: regex },
      { employeeId: regex },
      { designation: regex },
      { phone: regex },
    ];
  }

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const sort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.users, { createdAt: -1 });

  const [items, total] = await Promise.all([
    User.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('department', 'name code')
      .populate('manager', 'firstName lastName email')
      .lean(),
    User.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getUser(ctx, id) {
  const user = await findUserInOrg(ctx, id);
  const isSelf = String(ctx.user._id) === String(id);
  if (!isSelf && !(await actorHasPermission(ctx, 'user:read'))) {
    throw ApiError.forbidden('You do not have permission to view this user');
  }
  return user;
}

async function updateUser(ctx, id, payload = {}) {
  const user = await findUserInOrg(ctx, id);
  const isSelf = String(ctx.user._id) === String(id);
  const canUpdateAny = await actorHasPermission(ctx, 'user:update');

  if (!isSelf && !canUpdateAny) throw ApiError.forbidden('You do not have permission to update this user');

  if (isSelf) {
    const forbiddenSelfFields = ['role', 'status', 'department', 'manager', 'employeeId', 'dateOfJoining', 'password'];
    for (const field of forbiddenSelfFields) {
      if (payload[field] !== undefined) {
        throw ApiError.forbidden(`You cannot update your own ${field}`);
      }
    }
  } else {
    assertCanManageTarget(ctx.user, user);
  }

  const before = user.toObject();
  const selfFields = ['firstName', 'lastName', 'phone', 'dateOfBirth', 'gender', 'address', 'avatarUrl', 'preferences', 'designation'];
  const adminFields = ['email', 'status', 'employeeId', 'dateOfJoining', 'department', 'manager', 'role', 'password'];

  for (const field of selfFields) {
    if (payload[field] !== undefined) user[field] = payload[field];
  }

  for (const field of adminFields) {
    if (payload[field] === undefined) continue;
    if (!canUpdateAny) throw ApiError.forbidden(`You do not have permission to update ${field}`);

    if (field === 'role') {
      if (!(await actorHasPermission(ctx, 'user:assign_role'))) throw ApiError.forbidden('You do not have permission to assign roles');
      assertCanAssignRole(ctx.user, payload.role);
      user.role = payload.role;
    } else if (field === 'status') {
      if (payload.status !== USER_STATUS.ACTIVE && isSelf) throw ApiError.badRequest('You cannot deactivate your own account');
      if (user.role === ROLES.SUPER_ADMIN && ctx.user.role !== ROLES.SUPER_ADMIN) {
        throw ApiError.forbidden('Only a super admin can change a super admin status');
      }
      user.status = payload.status;
    } else if (field === 'department') {
      user.department = await validateDepartmentInOrg(ctx, payload.department);
    } else if (field === 'manager') {
      user.manager = await validateManagerInOrg(ctx, payload.manager, user._id);
    } else if (field === 'email') {
      const email = String(payload.email).toLowerCase();
      if (email !== user.email) {
        const duplicate = await User.findOne({ organization: user.organization, email, _id: { $ne: user._id }, isDeleted: false });
        if (duplicate) throw ApiError.conflict('Email is already registered in this organization', [{ field: 'email', message: 'Email is already registered in this organization' }]);
        user.email = email;
        user.isEmailVerified = false;
      }
    } else if (field === 'password') {
      user.password = payload.password;
    } else {
      user[field] = payload[field];
    }
  }

  await user.save();

  if (user.status !== USER_STATUS.ACTIVE) {
    await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  }

  await logAudit(ctx, {
    action: 'user.update',
    resource: ENTITY_TYPES.USER,
    resourceId: user._id,
    changes: { before, after: user.toObject() },
    message: `User ${user.email} updated`,
  });
  await logActivity(ctx, {
    action: 'updated',
    entityType: ENTITY_TYPES.USER,
    entityId: user._id,
    description: `User ${user.firstName} ${user.lastName} updated`,
  });

  return User.findById(user._id).populate('department', 'name code').populate('manager', 'firstName lastName email');
}

async function deleteUser(ctx, id) {
  const user = await findUserInOrg(ctx, id);
  if (String(ctx.user._id) === String(id)) throw ApiError.badRequest('You cannot delete your own account');
  assertCanManageTarget(ctx.user, user);

  user.isDeleted = true;
  user.deletedAt = new Date();
  user.status = USER_STATUS.INACTIVE;
  await user.save({ validateBeforeSave: false });

  await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await Project.updateMany({ members: user._id }, { $pull: { members: user._id } });

  await logAudit(ctx, {
    action: 'user.delete',
    resource: ENTITY_TYPES.USER,
    resourceId: user._id,
    message: `User ${user.email} deleted`,
  });
  await logActivity(ctx, {
    action: 'deleted',
    entityType: ENTITY_TYPES.USER,
    entityId: user._id,
    description: `User ${user.firstName} ${user.lastName} deleted`,
  });

  return { id: String(user._id), deleted: true };
}

async function assignRole(ctx, id, role) {
  if (!(await actorHasPermission(ctx, 'user:assign_role'))) {
    throw ApiError.forbidden('You do not have permission to assign roles');
  }
  const user = await findUserInOrg(ctx, id);
  if (String(ctx.user._id) === String(id)) throw ApiError.badRequest('You cannot change your own role');
  assertCanManageTarget(ctx.user, user);
  assertCanAssignRole(ctx.user, role);

  const before = user.role;
  user.role = role;
  await user.save({ validateBeforeSave: false });

  await logAudit(ctx, {
    action: 'user.role.assign',
    resource: ENTITY_TYPES.USER,
    resourceId: user._id,
    changes: { before: { role: before }, after: { role } },
    message: `Role of ${user.email} changed from ${before} to ${role}`,
  });
  await logActivity(ctx, {
    action: 'role_assigned',
    entityType: ENTITY_TYPES.USER,
    entityId: user._id,
    description: `Role changed from ${before} to ${role}`,
    metadata: { from: before, to: role },
  });

  return User.findById(user._id).populate('department', 'name code');
}

async function updateStatus(ctx, id, status) {
  const user = await findUserInOrg(ctx, id);
  if (String(ctx.user._id) === String(id) && status !== USER_STATUS.ACTIVE) {
    throw ApiError.badRequest('You cannot deactivate your own account');
  }
  assertCanManageTarget(ctx.user, user);

  const before = user.status;
  user.status = status;
  await user.save({ validateBeforeSave: false });

  if (status !== USER_STATUS.ACTIVE) {
    await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  }

  await logAudit(ctx, {
    action: 'user.status.update',
    resource: ENTITY_TYPES.USER,
    resourceId: user._id,
    changes: { before: { status: before }, after: { status } },
    message: `Status of ${user.email} changed from ${before} to ${status}`,
  });
  await logActivity(ctx, {
    action: 'status_changed',
    entityType: ENTITY_TYPES.USER,
    entityId: user._id,
    description: `Status changed from ${before} to ${status}`,
  });

  return user;
}

async function assignDepartment(ctx, id, departmentId) {
  if (!(await actorHasPermission(ctx, 'user:assign_department'))) {
    throw ApiError.forbidden('You do not have permission to assign departments');
  }
  const user = await findUserInOrg(ctx, id);
  assertCanManageTarget(ctx.user, user);
  const department = await validateDepartmentInOrg(ctx, departmentId);

  const before = user.department ? String(user.department) : null;
  user.department = department;
  await user.save({ validateBeforeSave: false });

  await logAudit(ctx, {
    action: 'user.department.assign',
    resource: ENTITY_TYPES.USER,
    resourceId: user._id,
    changes: { before: { department: before }, after: { department: department ? String(department) : null } },
    message: `Department updated for ${user.email}`,
  });
  await logActivity(ctx, {
    action: 'department_assigned',
    entityType: ENTITY_TYPES.USER,
    entityId: user._id,
    description: department ? `Assigned to department ${department}` : 'Removed from department',
  });

  return User.findById(user._id).populate('department', 'name code');
}

async function getUserProjects(ctx, id, query = {}) {
  const user = await findUserInOrg(ctx, id, { populate: false });
  const isSelf = String(ctx.user._id) === String(id);
  if (!isSelf && !(await actorHasPermission(ctx, 'user:read'))) {
    throw ApiError.forbidden('You do not have permission to view this user');
  }

  const visibility = projectVisibilityFilter(ctx.user);
  const targetClause = { $or: [{ manager: user._id }, { members: user._id }] };
  const projectFilter = {
    isDeleted: false,
    $and: [targetClause],
  };
  if (visibility.$or) projectFilter.$and.push({ $or: visibility.$or });
  if (ctx.organizationId) projectFilter.organization = ctx.organizationId;
  if (isSelf && !(await actorHasPermission(ctx, 'project:read'))) {
    throw ApiError.forbidden('You do not have permission to view projects');
  }

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const sort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.projects, { createdAt: -1 });

  const [items, total] = await Promise.all([
    Project.find(projectFilter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('department', 'name code')
      .populate('manager', 'firstName lastName email')
      .lean(),
    Project.countDocuments(projectFilter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getUserTasks(ctx, id, query = {}) {
  const user = await findUserInOrg(ctx, id, { populate: false });
  const isSelf = String(ctx.user._id) === String(id);
  if (!isSelf && !(await actorHasPermission(ctx, 'user:read'))) {
    throw ApiError.forbidden('You do not have permission to view this user');
  }

  const filter = { isDeleted: false, $or: [{ assignee: user._id }, { reporter: user._id }] };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;
  if (query.project) filter.project = query.project;

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const sort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.tasks, { createdAt: -1 });

  const [items, total] = await Promise.all([
    Task.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('project', 'name code status')
      .populate('assignee', 'firstName lastName email')
      .lean(),
    Task.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getUserActivity(ctx, id, query = {}) {
  const user = await findUserInOrg(ctx, id, { populate: false });
  const isSelf = String(ctx.user._id) === String(id);
  if (!isSelf) {
    const canRead = (await actorHasPermission(ctx, 'user:read')) || (await actorHasPermission(ctx, 'audit:read'));
    if (!canRead) throw ApiError.forbidden('You do not have permission to view this activity');
  }

  const filter = { $or: [{ user: user._id }, { entityType: ENTITY_TYPES.USER, entityId: user._id }] };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  if (query.entityType) filter.entityType = query.entityType;
  if (query.action) filter.action = query.action;

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const sort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.activityLogs, { createdAt: -1 });

  const [items, total] = await Promise.all([
    ActivityLog.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    ActivityLog.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

module.exports = {
  createUser,
  listUsers,
  getUser,
  updateUser,
  deleteUser,
  assignRole,
  updateStatus,
  assignDepartment,
  getUserProjects,
  getUserTasks,
  getUserActivity,
};
