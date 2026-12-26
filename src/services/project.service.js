const Project = require('../models/Project');
const Task = require('../models/Task');
const User = require('../models/User');
const Department = require('../models/Department');
const ActivityLog = require('../models/ActivityLog');
const ApiError = require('../utils/ApiError');
const { parsePagination, paginationMeta, escapeRegex, normalizeSort } = require('../utils/pagination');
const {
  SORTABLE_FIELDS,
  ROLES,
  PROJECT_STATUS,
  PROJECT_STATUS_VALUES_FINAL,
  ENTITY_TYPES,
} = require('../config/constants');
const {
  isAdmin,
  canAccessProject,
  canManageProject,
  projectVisibilityFilter,
  idOf,
} = require('../utils/accessControl');
const { getPermissionsForRole, userHasPermission } = require('../middleware/permission.middleware');
const { logAudit, logActivity } = require('./auditLog.service');
const { notifyUsers } = require('./notification.service');
const { emitWorkflowEvent } = require('./workflow.service');

async function actorHasPermission(ctx, permissionKey) {
  if (ctx.user.role === ROLES.SUPER_ADMIN) return true;
  const permissions = await getPermissionsForRole(ctx.user.role);
  return userHasPermission(permissions, permissionKey);
}

async function findProjectInOrg(ctx, id, options = {}) {
  const filter = { _id: id, isDeleted: false };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  let query = Project.findOne(filter);
  if (options.populate !== false) {
    query = query
      .populate('manager', 'firstName lastName email designation')
      .populate('department', 'name code')
      .populate('members', 'firstName lastName email designation role');
  }
  const project = await query;
  if (!project) throw ApiError.notFound('Project not found');
  return project;
}

async function validateUserIdsInOrg(ctx, userIds = []) {
  const ids = [...new Set(userIds.filter(Boolean).map((id) => String(id)))];
  if (!ids.length) return [];
  const users = await User.find({
    _id: { $in: ids },
    organization: ctx.organizationId,
    isDeleted: false,
  }).select('_id').lean();
  if (users.length !== ids.length) {
    throw ApiError.badRequest('One or more users were not found in this organization');
  }
  return users.map((user) => user._id);
}

async function validateDepartment(ctx, departmentId) {
  if (!departmentId) return null;
  const department = await Department.findOne({
    _id: departmentId,
    organization: ctx.organizationId,
    isDeleted: false,
  }).select('_id');
  if (!department) throw ApiError.badRequest('Department not found in this organization');
  return department._id;
}

function validateDates(startDate, endDate) {
  if (startDate && endDate) {
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw ApiError.badRequest('Invalid start or end date');
    }
    if (end < start) throw ApiError.badRequest('endDate must be after or equal to startDate', [{ field: 'endDate', message: 'endDate must be after or equal to startDate' }]);
  }
}

async function recalculateProjectProgress(projectId) {
  const stats = await Task.aggregate([
    { $match: { project: projectId, isDeleted: false } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } },
      },
    },
  ]);
  const total = stats[0]?.total || 0;
  const done = stats[0]?.done || 0;
  const progress = total ? Math.round((done / total) * 100) : 0;
  await Project.updateOne({ _id: projectId }, { $set: { progress } });
  return progress;
}

async function createProject(ctx, payload = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');

  const code = String(payload.code).trim().toUpperCase();
  const duplicate = await Project.findOne({ organization: ctx.organizationId, code, isDeleted: false });
  if (duplicate) throw ApiError.conflict('Project code already exists in this organization', [{ field: 'code', message: 'Project code already exists in this organization' }]);

  let managerId = payload.manager ? String(payload.manager) : String(ctx.user._id);
  if (
    [ROLES.PROJECT_MANAGER, ROLES.DEPARTMENT_MANAGER, ROLES.TEAM_LEADER].includes(ctx.user.role) &&
    managerId !== String(ctx.user._id)
  ) {
    throw ApiError.forbidden('You can only assign yourself as the project manager');
  }
  const [manager] = await validateUserIdsInOrg(ctx, [managerId]);
  if (!manager) throw ApiError.badRequest('Project manager not found in this organization');

  const department = await validateDepartment(ctx, payload.department || ctx.user.department);
  validateDates(payload.startDate, payload.endDate);

  const memberIds = await validateUserIdsInOrg(ctx, payload.members || []);
  if (!memberIds.some((id) => String(id) === String(manager))) memberIds.push(manager);

  const status = payload.status || PROJECT_STATUS.PLANNING;
  const project = await Project.create({
    organization: ctx.organizationId,
    name: payload.name,
    code,
    description: payload.description || '',
    manager: managerId,
    department,
    members: memberIds,
    status,
    priority: payload.priority || 'medium',
    startDate: payload.startDate || null,
    endDate: payload.endDate || null,
    budget: payload.budget || 0,
    tags: payload.tags || [],
    progress: status === PROJECT_STATUS.COMPLETED ? 100 : 0,
    completedAt: status === PROJECT_STATUS.COMPLETED ? new Date() : null,
    createdBy: ctx.user._id,
  });

  const populated = await Project.findById(project._id)
    .populate('manager', 'firstName lastName email designation')
    .populate('department', 'name code')
    .populate('members', 'firstName lastName email designation role');

  await logAudit(ctx, {
    action: 'project.create',
    resource: ENTITY_TYPES.PROJECT,
    resourceId: project._id,
    statusCode: 201,
    message: `Project ${project.name} created`,
  });
  await logActivity(ctx, {
    action: 'created',
    entityType: ENTITY_TYPES.PROJECT,
    entityId: project._id,
    description: `Project ${project.name} created`,
  });

  await notifyUsers(
    ctx.organizationId,
    memberIds.filter((id) => String(id) !== String(ctx.user._id)),
    {
      title: 'Added to project',
      message: `You were added to project "${project.name}".`,
      type: 'project',
      relatedModel: 'Project',
      relatedId: project._id,
    },
    ctx.user._id
  );

  emitWorkflowEvent({
    organizationId: ctx.organizationId,
    triggerType: 'project.created',
    entityType: 'Project',
    entityId: project._id,
    data: { project: populated.toObject(), actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user },
    triggeredBy: ctx.user._id,
  }).catch(() => {});

  return populated;
}

async function listProjects(ctx, query = {}) {
  const filter = { isDeleted: false };
  if (ctx.organizationId) filter.organization = ctx.organizationId;

  const visibility = projectVisibilityFilter(ctx.user);
  if (visibility.$or) filter.$and = [{ $or: visibility.$or }];

  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;
  if (query.department) filter.department = query.department;
  if (query.manager) filter.manager = query.manager;
  if (query.isArchived !== undefined && query.isArchived !== '') filter.isArchived = String(query.isArchived) === 'true';
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    const searchClause = { $or: [{ name: regex }, { code: regex }, { description: regex }] };
    filter.$and = [...(filter.$and || []), searchClause];
  }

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
      .populate('manager', 'firstName lastName email designation')
      .populate('department', 'name code')
      .lean(),
    Project.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getProject(ctx, id) {
  const project = await findProjectInOrg(ctx, id);
  if (!canAccessProject(ctx.user, project)) {
    throw ApiError.forbidden('You do not have access to this project');
  }
  return project;
}

async function updateProject(ctx, id, payload = {}) {
  const project = await findProjectInOrg(ctx, id, { populate: false });
  if (!canManageProject(ctx.user, project)) {
    throw ApiError.forbidden('You do not have permission to update this project');
  }
  const before = project.toObject();

  if (payload.code !== undefined) {
    const code = String(payload.code).trim().toUpperCase();
    if (code !== project.code) {
      const duplicate = await Project.findOne({
        organization: project.organization,
        code,
        _id: { $ne: project._id },
        isDeleted: false,
      });
      if (duplicate) throw ApiError.conflict('Project code already exists in this organization', [{ field: 'code', message: 'Project code already exists in this organization' }]);
      project.code = code;
    }
  }

  if (payload.manager !== undefined && String(payload.manager) !== String(project.manager)) {
    if (![ROLES.SUPER_ADMIN, ROLES.ORG_ADMIN, ROLES.DEPARTMENT_MANAGER].includes(ctx.user.role)) {
      throw ApiError.forbidden('Only admins or department managers can transfer project ownership');
    }
    const [manager] = await validateUserIdsInOrg(ctx, [payload.manager]);
    project.manager = manager;
    await Project.updateOne({ _id: project._id }, { $addToSet: { members: manager } });
  }

  if (payload.department !== undefined) {
    project.department = await validateDepartment(ctx, payload.department);
  }

  const startDate = payload.startDate !== undefined ? payload.startDate : project.startDate;
  const endDate = payload.endDate !== undefined ? payload.endDate : project.endDate;
  validateDates(startDate, endDate);

  for (const field of ['name', 'description', 'priority', 'startDate', 'endDate', 'budget', 'tags', 'isArchived', 'progress']) {
    if (payload[field] !== undefined) project[field] = payload[field];
  }

  let statusChanged = false;
  if (payload.status !== undefined && payload.status !== project.status) {
    project.status = payload.status;
    statusChanged = true;
  }

  if (project.status === PROJECT_STATUS.COMPLETED) {
    project.completedAt = project.completedAt || new Date();
    if (payload.progress === undefined) project.progress = 100;
  } else if (statusChanged) {
    project.completedAt = null;
  }

  await project.save();

  const populated = await Project.findById(project._id)
    .populate('manager', 'firstName lastName email designation')
    .populate('department', 'name code')
    .populate('members', 'firstName lastName email designation role');

  await logAudit(ctx, {
    action: 'project.update',
    resource: ENTITY_TYPES.PROJECT,
    resourceId: project._id,
    changes: { before, after: project.toObject() },
    message: `Project ${project.name} updated`,
  });
  await logActivity(ctx, {
    action: 'updated',
    entityType: ENTITY_TYPES.PROJECT,
    entityId: project._id,
    description: `Project ${project.name} updated`,
  });

  if (statusChanged) {
    emitWorkflowEvent({
      organizationId: String(project.organization),
      triggerType: 'project.status_changed',
      entityType: 'Project',
      entityId: project._id,
      data: { project: populated.toObject(), previousStatus: before.status, actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user },
      triggeredBy: ctx.user._id,
    }).catch(() => {});
    if (project.status === PROJECT_STATUS.COMPLETED) {
      emitWorkflowEvent({
        organizationId: String(project.organization),
        triggerType: 'project.completed',
        entityType: 'Project',
        entityId: project._id,
        data: { project: populated.toObject(), actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user },
        triggeredBy: ctx.user._id,
      }).catch(() => {});
    }
  }

  return populated;
}

async function deleteProject(ctx, id) {
  const project = await findProjectInOrg(ctx, id, { populate: false });
  if (!canManageProject(ctx.user, project)) {
    throw ApiError.forbidden('You do not have permission to delete this project');
  }

  project.isDeleted = true;
  project.deletedAt = new Date();
  await project.save();

  await Task.updateMany({ project: project._id, isDeleted: false }, { $set: { isDeleted: true, deletedAt: new Date() } });

  await logAudit(ctx, {
    action: 'project.delete',
    resource: ENTITY_TYPES.PROJECT,
    resourceId: project._id,
    message: `Project ${project.name} deleted`,
  });
  await logActivity(ctx, {
    action: 'deleted',
    entityType: ENTITY_TYPES.PROJECT,
    entityId: project._id,
    description: `Project ${project.name} deleted`,
  });

  return { id: String(project._id), deleted: true };
}

async function updateStatus(ctx, id, status) {
  const project = await findProjectInOrg(ctx, id, { populate: false });
  if (!canManageProject(ctx.user, project)) {
    throw ApiError.forbidden('You do not have permission to update this project status');
  }
  const before = project.status;
  project.status = status;
  if (status === PROJECT_STATUS.COMPLETED) {
    project.completedAt = new Date();
    project.progress = 100;
  } else if (status === PROJECT_STATUS.CANCELLED) {
    project.completedAt = null;
  } else if (PROJECT_STATUS_VALUES_FINAL.includes(before)) {
    project.completedAt = null;
  }
  await project.save();

  await logAudit(ctx, {
    action: 'project.status.update',
    resource: ENTITY_TYPES.PROJECT,
    resourceId: project._id,
    changes: { before: { status: before }, after: { status } },
    message: `Project ${project.name} status changed to ${status}`,
  });
  await logActivity(ctx, {
    action: 'status_changed',
    entityType: ENTITY_TYPES.PROJECT,
    entityId: project._id,
    description: `Status changed from ${before} to ${status}`,
  });

  const populated = await Project.findById(project._id)
    .populate('manager', 'firstName lastName email designation')
    .populate('department', 'name code')
    .populate('members', 'firstName lastName email designation role');

  notifyUsers(
    project.organization,
    [idOf(project.manager), ...(project.members || [])].filter((memberId) => String(memberId) !== String(ctx.user._id)),
    {
      title: 'Project status updated',
      message: `Project "${project.name}" status changed to ${status}.`,
      type: 'project',
      relatedModel: 'Project',
      relatedId: project._id,
    },
    ctx.user._id
  ).catch(() => {});

  emitWorkflowEvent({
    organizationId: String(project.organization),
    triggerType: 'project.status_changed',
    entityType: 'Project',
    entityId: project._id,
    data: { project: populated.toObject(), previousStatus: before, actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user },
    triggeredBy: ctx.user._id,
  }).catch(() => {});
  if (status === PROJECT_STATUS.COMPLETED) {
    emitWorkflowEvent({
      organizationId: String(project.organization),
      triggerType: 'project.completed',
      entityType: 'Project',
      entityId: project._id,
      data: { project: populated.toObject(), actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user },
      triggeredBy: ctx.user._id,
    }).catch(() => {});
  }

  return populated;
}

async function addMembers(ctx, id, payload = {}) {
  const project = await findProjectInOrg(ctx, id, { populate: false });
  if (!canManageProject(ctx.user, project)) {
    throw ApiError.forbidden('You do not have permission to manage project members');
  }
  const requested = payload.userIds && payload.userIds.length ? payload.userIds : [payload.userId];
  const userIds = await validateUserIdsInOrg(ctx, requested);
  if (!userIds.length) throw ApiError.badRequest('No valid users provided');

  const existing = new Set((project.members || []).map((member) => String(member)));
  const newMemberIds = userIds.filter((userId) => !existing.has(String(userId)));

  if (newMemberIds.length) {
    project.members = [...(project.members || []), ...newMemberIds];
    await project.save();
  }

  const populated = await Project.findById(project._id)
    .populate('manager', 'firstName lastName email designation')
    .populate('department', 'name code')
    .populate('members', 'firstName lastName email designation role');

  await logAudit(ctx, {
    action: 'project.members.add',
    resource: ENTITY_TYPES.PROJECT,
    resourceId: project._id,
    changes: { before: { members: [...existing] }, after: { added: newMemberIds.map(String) } },
    message: `Members added to project ${project.name}`,
  });
  await logActivity(ctx, {
    action: 'members_added',
    entityType: ENTITY_TYPES.PROJECT,
    entityId: project._id,
    description: `${newMemberIds.length} member(s) added to project ${project.name}`,
    metadata: { userIds: newMemberIds.map(String) },
  });

  if (newMemberIds.length) {
    await notifyUsers(
      project.organization,
      newMemberIds.filter((memberId) => String(memberId) !== String(ctx.user._id)),
      {
        title: 'Added to project',
        message: `You were added to project "${project.name}".`,
        type: 'project',
        relatedModel: 'Project',
        relatedId: project._id,
      },
      ctx.user._id
    );

    emitWorkflowEvent({
      organizationId: String(project.organization),
      triggerType: 'project.member_added',
      entityType: 'Project',
      entityId: project._id,
      data: {
        project: populated.toObject(),
        addedMembers: newMemberIds.map(String),
        actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user,
      },
      triggeredBy: ctx.user._id,
    }).catch(() => {});
  }

  return populated;
}

async function removeMember(ctx, id, userId) {
  const project = await findProjectInOrg(ctx, id, { populate: false });
  if (!canManageProject(ctx.user, project)) {
    throw ApiError.forbidden('You do not have permission to manage project members');
  }
  if (String(project.manager) === String(userId)) {
    throw ApiError.badRequest('Cannot remove the project manager. Transfer ownership first.');
  }
  const isMember = (project.members || []).some((member) => String(member) === String(userId));
  if (!isMember) throw ApiError.notFound('User is not a member of this project');

  project.members = project.members.filter((member) => String(member) !== String(userId));
  await project.save();

  await logAudit(ctx, {
    action: 'project.members.remove',
    resource: ENTITY_TYPES.PROJECT,
    resourceId: project._id,
    changes: { before: { removed: String(userId) }, after: { members: project.members.map(String) } },
    message: `Member removed from project ${project.name}`,
  });
  await logActivity(ctx, {
    action: 'member_removed',
    entityType: ENTITY_TYPES.PROJECT,
    entityId: project._id,
    description: `A member was removed from project ${project.name}`,
    metadata: { userId: String(userId) },
  });

  return Project.findById(project._id)
    .populate('manager', 'firstName lastName email designation')
    .populate('department', 'name code')
    .populate('members', 'firstName lastName email designation role');
}

async function getMembers(ctx, id) {
  const project = await findProjectInOrg(ctx, id, { populate: false });
  if (!canAccessProject(ctx.user, project)) {
    throw ApiError.forbidden('You do not have access to this project');
  }
  const populated = await Project.findById(project._id).populate(
    'members',
    'firstName lastName email designation role department status'
  );
  return { projectId: String(project._id), members: populated.members };
}

async function getProjectTasks(ctx, id, query = {}) {
  const project = await findProjectInOrg(ctx, id, { populate: false });
  if (!canAccessProject(ctx.user, project)) {
    throw ApiError.forbidden('You do not have access to this project');
  }

  const filter = { project: project._id, isDeleted: false };
  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;
  if (query.assignee) filter.assignee = query.assignee;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ title: regex }, { description: regex }];
  }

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
      .populate('assignee', 'firstName lastName email designation')
      .populate('reporter', 'firstName lastName email')
      .lean(),
    Task.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getProjectActivity(ctx, id, query = {}) {
  const project = await findProjectInOrg(ctx, id, { populate: false });
  if (!canAccessProject(ctx.user, project)) {
    throw ApiError.forbidden('You do not have access to this project');
  }

  const taskIds = await Task.find({ project: project._id }).distinct('_id');
  const filter = {
    organization: project.organization,
    $or: [
      { entityType: ENTITY_TYPES.PROJECT, entityId: project._id },
      { entityType: ENTITY_TYPES.TASK, entityId: { $in: taskIds } },
    ],
  };

  const { page, limit, skip } = parsePagination(query, { defaultSortBy: 'createdAt', defaultSortOrder: 'desc' });
  const [items, total] = await Promise.all([
    ActivityLog.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('user', 'firstName lastName email role')
      .lean(),
    ActivityLog.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

module.exports = {
  createProject,
  listProjects,
  getProject,
  updateProject,
  deleteProject,
  updateStatus,
  addMembers,
  removeMember,
  getMembers,
  getProjectTasks,
  getProjectActivity,
  recalculateProjectProgress,
  findProjectInOrg,
  validateUserIdsInOrg,
};
