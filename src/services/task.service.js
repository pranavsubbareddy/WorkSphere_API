const Task = require('../models/Task');
const Project = require('../models/Project');
const Comment = require('../models/Comment');
const User = require('../models/User');
const Department = require('../models/Department');
const ActivityLog = require('../models/ActivityLog');
const ApiError = require('../utils/ApiError');
const { parsePagination, paginationMeta, escapeRegex, normalizeSort } = require('../utils/pagination');
const {
  SORTABLE_FIELDS,
  ROLES,
  TASK_STATUS,
  TASK_STATUS_VALUES,
  PRIORITY_VALUES,
  ENTITY_TYPES,
  USER_STATUS,
} = require('../config/constants');
const {
  isAdmin,
  canManageProject,
  canAccessTask,
  canManageTask,
  taskVisibilityFilter,
  isProjectManagerOf,
  isProjectMemberOf,
  idOf,
} = require('../utils/accessControl');
const { logAudit, logActivity } = require('./auditLog.service');
const { notifyUsers } = require('./notification.service');
const { emitWorkflowEvent } = require('./workflow.service');
const { recalculateProjectProgress } = require('./project.service');

async function findTaskInOrg(ctx, id, populate = true) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  const query = Task.findOne({ _id: id, organization: ctx.organizationId, isDeleted: false });
  if (populate) {
    query
      .populate('assignee', 'firstName lastName email designation')
      .populate('reporter', 'firstName lastName email designation')
      .populate('project', 'name code status manager department')
      .populate('department', 'name code');
  }
  const task = await query;
  if (!task) throw ApiError.notFound('Task not found');
  return task;
}

async function loadProjectForTask(ctx, task) {
  const project = await Project.findOne({ _id: task.project, isDeleted: false });
  if (!project) throw ApiError.notFound('Project not found');
  if (ctx.organizationId && String(project.organization) !== ctx.organizationId) {
    throw ApiError.notFound('Project not found');
  }
  return project;
}

async function validateAssignee(ctx, assigneeId) {
  if (!assigneeId) return null;
  const user = await User.findOne({
    _id: assigneeId,
    organization: ctx.organizationId,
    isDeleted: false,
    status: USER_STATUS.ACTIVE,
  }).select('_id');
  if (!user) throw ApiError.badRequest('Assignee not found or not active in this organization');
  return user._id;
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

async function validateParentTask(ctx, parentTaskId, projectId) {
  if (!parentTaskId) return null;
  const parent = await Task.findOne({
    _id: parentTaskId,
    organization: ctx.organizationId,
    project: projectId,
    isDeleted: false,
  }).select('_id');
  if (!parent) throw ApiError.badRequest('Parent task not found in this project');
  return parent._id;
}

function validateTaskDates(startDate, dueDate) {
  if (startDate && dueDate) {
    const start = new Date(startDate);
    const due = new Date(dueDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(due.getTime())) {
      throw ApiError.badRequest('Invalid start or due date', [{ field: 'dueDate', message: 'Invalid start or due date' }]);
    }
    if (due < start) throw ApiError.badRequest('dueDate must be after or equal to startDate', [{ field: 'dueDate', message: 'dueDate must be after or equal to startDate' }]);
  }
}

function taskDataForWorkflow(task) {
  const object = task.toObject ? task.toObject() : { ...task };
  delete object.id;
  return object;
}

async function createTask(ctx, payload = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');

  const project = await Project.findOne({
    _id: payload.project,
    organization: ctx.organizationId,
    isDeleted: false,
  }).populate('manager', 'firstName lastName email');
  if (!project) throw ApiError.notFound('Project not found');

  const canCreate =
    canManageProject(ctx.user, project) ||
    (ctx.user.role === ROLES.TEAM_LEADER && (isProjectManagerOf(ctx.user, project) || isProjectMemberOf(ctx.user, project)));
  if (!canCreate) throw ApiError.forbidden('You do not have permission to create tasks in this project');

  const assignee = await validateAssignee(ctx, payload.assignee);
  const department = (await validateDepartmentInOrg(ctx, payload.department)) || project.department || null;
  const parentTask = await validateParentTask(ctx, payload.parentTask, project._id);
  validateTaskDates(payload.startDate, payload.dueDate);

  const status = payload.status || TASK_STATUS.TODO;
  const task = await Task.create({
    organization: ctx.organizationId,
    project: project._id,
    title: payload.title,
    description: payload.description || '',
    assignee,
    reporter: ctx.user._id,
    createdBy: ctx.user._id,
    department,
    status,
    priority: payload.priority || 'medium',
    startDate: payload.startDate || null,
    dueDate: payload.dueDate || null,
    completedAt: status === TASK_STATUS.DONE ? new Date() : null,
    estimatedHours: payload.estimatedHours || 0,
    loggedHours: payload.loggedHours || 0,
    tags: payload.tags || [],
    parentTask,
    position: payload.position || 0,
  });

  if (assignee) {
    await Project.updateOne({ _id: project._id }, { $addToSet: { members: assignee } });
  }

  await recalculateProjectProgress(project._id);

  const populated = await Task.findById(task._id)
    .populate('assignee', 'firstName lastName email designation')
    .populate('reporter', 'firstName lastName email designation')
    .populate('project', 'name code status manager department')
    .populate('department', 'name code');

  await logAudit(ctx, {
    action: 'task.create',
    resource: ENTITY_TYPES.TASK,
    resourceId: task._id,
    statusCode: 201,
    message: `Task "${task.title}" created`,
  });
  await logActivity(ctx, {
    action: 'created',
    entityType: ENTITY_TYPES.TASK,
    entityId: task._id,
    description: `Task "${task.title}" created in project ${project.name}`,
    metadata: { projectId: String(project._id) },
  });

  if (assignee && String(assignee) !== String(ctx.user._id)) {
    await notifyUsers(
      ctx.organizationId,
      [assignee],
      {
        title: 'New task assigned',
        message: `You were assigned task "${task.title}" in project "${project.name}".`,
        type: 'task',
        relatedModel: 'Task',
        relatedId: task._id,
      },
      ctx.user._id
    );
  }

  const workflowData = {
    task: taskDataForWorkflow(populated),
    project: project.toObject(),
    actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user,
  };
  emitWorkflowEvent({
    organizationId: ctx.organizationId,
    triggerType: 'task.created',
    entityType: 'Task',
    entityId: task._id,
    data: workflowData,
    triggeredBy: ctx.user._id,
  }).catch(() => {});
  if (assignee) {
    emitWorkflowEvent({
      organizationId: ctx.organizationId,
      triggerType: 'task.assigned',
      entityType: 'Task',
      entityId: task._id,
      data: workflowData,
      triggeredBy: ctx.user._id,
    }).catch(() => {});
  }

  return populated;
}

async function listTasks(ctx, query = {}) {
  const baseFilter = { isDeleted: false };
  if (ctx.organizationId) baseFilter.organization = ctx.organizationId;

  const visibility = await taskVisibilityFilter(ctx.user, Project);
  const visibilityClause = visibility.$or ? { $or: visibility.$or } : null;
  if (visibilityClause) baseFilter.$or = visibility.$or;

  if (query.status) baseFilter.status = query.status;
  if (query.priority) baseFilter.priority = query.priority;
  if (query.project) baseFilter.project = query.project;
  if (query.assignee) baseFilter.assignee = query.assignee;
  if (query.department) baseFilter.department = query.department;
  if (query.startDate || query.endDate) {
    baseFilter.dueDate = {};
    if (query.startDate) baseFilter.dueDate.$gte = new Date(query.startDate);
    if (query.endDate) baseFilter.dueDate.$lte = new Date(query.endDate);
  }
  if (query.overdue === 'true') {
    baseFilter.dueDate = { ...(baseFilter.dueDate || {}), $lt: new Date() };
    baseFilter.status = { $ne: TASK_STATUS.DONE };
  }

  const andClauses = [];
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    andClauses.push({ $or: [{ title: regex }, { description: regex }, { tags: regex }] });
  }
  if (andClauses.length) {
    if (baseFilter.$or) {
      baseFilter.$and = [{ $or: baseFilter.$or }, ...andClauses];
      delete baseFilter.$or;
    } else {
      baseFilter.$and = andClauses;
    }
  }

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const sort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.tasks, { createdAt: -1 });

  const [items, total, overdueCount] = await Promise.all([
    Task.find(baseFilter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('assignee', 'firstName lastName email designation')
      .populate('reporter', 'firstName lastName email designation')
      .populate('project', 'name code status')
      .lean({ virtuals: true }),
    Task.countDocuments(baseFilter),
    Task.countDocuments({
      ...(ctx.organizationId ? { organization: ctx.organizationId } : {}),
      isDeleted: false,
      status: { $ne: TASK_STATUS.DONE },
      dueDate: { $lt: new Date(), $ne: null },
      ...(visibilityClause ? { $and: [visibilityClause] } : {}),
    }),
  ]);

  return { items, meta: { ...paginationMeta(total, page, limit), overdueCount } };
}

async function getTask(ctx, id) {
  const task = await findTaskInOrg(ctx, id);
  const project = await loadProjectForTask(ctx, task);
  if (!canAccessTask(ctx.user, task, project)) {
    throw ApiError.forbidden('You do not have access to this task');
  }
  return task;
}

async function updateTaskInternal(ctx, task, project, payload, options = {}) {
  const canManage = canManageTask(ctx.user, task, project);
  const isAssignee = idOf(task.assignee) === String(ctx.user._id);

  if (!canManage && !isAssignee) {
    throw ApiError.forbidden('You do not have permission to update this task');
  }

  const allowedForAssignee = ['status', 'loggedHours', 'description'];
  if (!canManage) {
    for (const key of Object.keys(payload)) {
      const value = payload[key];
      if (value !== undefined && !allowedForAssignee.includes(key)) {
        throw ApiError.forbidden(`You do not have permission to update "${key}" on this task`);
      }
    }
  }

  const before = task.toObject();
  const previousAssignee = idOf(task.assignee);
  const previousStatus = task.status;
  let assigneeChanged = false;

  if (payload.assignee !== undefined && String(payload.assignee || '') !== String(previousAssignee || '')) {
    if (!canManage) throw ApiError.forbidden('You do not have permission to reassign this task');
    const assignee = await validateAssignee(ctx, payload.assignee);
    task.assignee = assignee;
    assigneeChanged = true;
    if (assignee) await Project.updateOne({ _id: project._id }, { $addToSet: { members: assignee } });
  }

  validateTaskDates(
    payload.startDate !== undefined ? payload.startDate : task.startDate,
    payload.dueDate !== undefined ? payload.dueDate : task.dueDate
  );

  const fields = ['title', 'description', 'status', 'priority', 'startDate', 'dueDate', 'estimatedHours', 'loggedHours', 'tags', 'position'];
  for (const field of fields) {
    if (payload[field] !== undefined) task[field] = payload[field];
  }

  if (task.status === TASK_STATUS.DONE && previousStatus !== TASK_STATUS.DONE) {
    task.completedAt = new Date();
  } else if (task.status !== TASK_STATUS.DONE) {
    task.completedAt = null;
  }

  await task.save();

  const statusChanged = previousStatus !== task.status;
  const progressChanged = statusChanged || assigneeChanged;

  if (progressChanged) {
    await recalculateProjectProgress(project._id);
  }

  const populated = await Task.findById(task._id)
    .populate('assignee', 'firstName lastName email designation')
    .populate('reporter', 'firstName lastName email designation')
    .populate('project', 'name code status manager department')
    .populate('department', 'name code');

  await logAudit(ctx, {
    action: options.auditAction || 'task.update',
    resource: ENTITY_TYPES.TASK,
    resourceId: task._id,
    changes: { before, after: task.toObject() },
    message: options.auditMessage || `Task "${task.title}" updated`,
  });
  await logActivity(ctx, {
    action: statusChanged ? 'status_changed' : assigneeChanged ? 'assigned' : 'updated',
    entityType: ENTITY_TYPES.TASK,
    entityId: task._id,
    description: statusChanged
      ? `Status changed from ${previousStatus} to ${task.status}`
      : assigneeChanged
        ? 'Task assignee changed'
        : `Task "${task.title}" updated`,
    metadata: { projectId: String(project._id) },
  });

  if (assigneeChanged && task.assignee && String(task.assignee) !== String(ctx.user._id)) {
    notifyUsers(
      ctx.organizationId,
      [task.assignee],
      {
        title: 'Task assigned',
        message: `You were assigned task "${task.title}".`,
        type: 'task',
        relatedModel: 'Task',
        relatedId: task._id,
      },
      ctx.user._id
    ).catch(() => {});
  }

  const workflowData = {
    task: taskDataForWorkflow(populated),
    project: project.toObject(),
    previousStatus,
    actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user,
  };
  if (statusChanged) {
    emitWorkflowEvent({
      organizationId: ctx.organizationId,
      triggerType: 'task.status_changed',
      entityType: 'Task',
      entityId: task._id,
      data: workflowData,
      triggeredBy: ctx.user._id,
    }).catch(() => {});
    if (task.status === TASK_STATUS.DONE) {
      emitWorkflowEvent({
        organizationId: ctx.organizationId,
        triggerType: 'task.completed',
        entityType: 'Task',
        entityId: task._id,
        data: workflowData,
        triggeredBy: ctx.user._id,
      }).catch(() => {});
    }
  }
  if (assigneeChanged && task.assignee) {
    emitWorkflowEvent({
      organizationId: ctx.organizationId,
      triggerType: 'task.assigned',
      entityType: 'Task',
      entityId: task._id,
      data: workflowData,
      triggeredBy: ctx.user._id,
    }).catch(() => {});
  }

  return populated;
}

async function updateTask(ctx, id, payload = {}) {
  const task = await findTaskInOrg(ctx, id, false);
  const project = await loadProjectForTask(ctx, task);
  return updateTaskInternal(ctx, task, project, payload, { auditAction: 'task.update' });
}

async function updateStatus(ctx, id, status) {
  if (!TASK_STATUS_VALUES.includes(status)) throw ApiError.badRequest('Invalid task status');
  const task = await findTaskInOrg(ctx, id, false);
  const project = await loadProjectForTask(ctx, task);
  return updateTaskInternal(ctx, task, project, { status }, {
    auditAction: 'task.status.update',
    auditMessage: `Task status changed to ${status}`,
  });
}

async function assignTask(ctx, id, assigneeId) {
  const task = await findTaskInOrg(ctx, id, false);
  const project = await loadProjectForTask(ctx, task);
  if (!canManageTask(ctx.user, task, project)) {
    throw ApiError.forbidden('You do not have permission to assign this task');
  }
  const assignee = await validateAssignee(ctx, assigneeId);
  const before = task.assignee ? String(task.assignee) : null;
  task.assignee = assignee;
  if (task.status === TASK_STATUS.TODO && assignee) {
    // Keep current status; assignment does not change workflow state automatically.
  }
  await task.save();

  if (assignee) await Project.updateOne({ _id: project._id }, { $addToSet: { members: assignee } });

  const populated = await Task.findById(task._id)
    .populate('assignee', 'firstName lastName email designation')
    .populate('reporter', 'firstName lastName email designation')
    .populate('project', 'name code status manager department')
    .populate('department', 'name code');

  await logAudit(ctx, {
    action: 'task.assign',
    resource: ENTITY_TYPES.TASK,
    resourceId: task._id,
    changes: { before: { assignee: before }, after: { assignee: assignee ? String(assignee) : null } },
    message: assignee ? `Task "${task.title}" assigned` : `Task "${task.title}" unassigned`,
  });
  await logActivity(ctx, {
    action: 'assigned',
    entityType: ENTITY_TYPES.TASK,
    entityId: task._id,
    description: assignee ? 'Task assigned to a user' : 'Task unassigned',
    metadata: { projectId: String(project._id) },
  });

  if (assignee && String(assignee) !== String(ctx.user._id)) {
    await notifyUsers(
      ctx.organizationId,
      [assignee],
      {
        title: 'Task assigned',
        message: `You were assigned task "${task.title}".`,
        type: 'task',
        relatedModel: 'Task',
        relatedId: task._id,
      },
      ctx.user._id
    );
  }

  if (assignee && String(assignee) !== String(before || '')) {
    emitWorkflowEvent({
      organizationId: ctx.organizationId,
      triggerType: 'task.assigned',
      entityType: 'Task',
      entityId: task._id,
      data: {
        task: taskDataForWorkflow(populated),
        project: project.toObject(),
        actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user,
      },
      triggeredBy: ctx.user._id,
    }).catch(() => {});
  }

  return populated;
}

async function updatePriority(ctx, id, priority) {
  if (!PRIORITY_VALUES.includes(priority)) throw ApiError.badRequest('Invalid priority');
  const task = await findTaskInOrg(ctx, id, false);
  const project = await loadProjectForTask(ctx, task);
  if (!canManageTask(ctx.user, task, project)) {
    throw ApiError.forbidden('You do not have permission to update this task priority');
  }
  const before = task.priority;
  task.priority = priority;
  await task.save();

  await logAudit(ctx, {
    action: 'task.priority.update',
    resource: ENTITY_TYPES.TASK,
    resourceId: task._id,
    changes: { before: { priority: before }, after: { priority } },
    message: `Task "${task.title}" priority changed to ${priority}`,
  });
  await logActivity(ctx, {
    action: 'priority_changed',
    entityType: ENTITY_TYPES.TASK,
    entityId: task._id,
    description: `Priority changed from ${before} to ${priority}`,
    metadata: { projectId: String(project._id) },
  });

  return Task.findById(task._id)
    .populate('assignee', 'firstName lastName email designation')
    .populate('project', 'name code status');
}

async function deleteTask(ctx, id) {
  const task = await findTaskInOrg(ctx, id, false);
  const project = await loadProjectForTask(ctx, task);
  if (!canManageTask(ctx.user, task, project)) {
    throw ApiError.forbidden('You do not have permission to delete this task');
  }

  task.isDeleted = true;
  task.deletedAt = new Date();
  await task.save();
  await Comment.updateMany({ task: task._id, isDeleted: false }, { $set: { isDeleted: true, deletedAt: new Date() } });
  await recalculateProjectProgress(project._id);

  await logAudit(ctx, {
    action: 'task.delete',
    resource: ENTITY_TYPES.TASK,
    resourceId: task._id,
    message: `Task "${task.title}" deleted`,
  });
  await logActivity(ctx, {
    action: 'deleted',
    entityType: ENTITY_TYPES.TASK,
    entityId: task._id,
    description: `Task "${task.title}" deleted`,
    metadata: { projectId: String(project._id) },
  });

  return { id: String(task._id), deleted: true };
}

async function getTaskAndProjectForComment(ctx, taskId) {
  const task = await findTaskInOrg(ctx, taskId, false);
  const project = await loadProjectForTask(ctx, task);
  if (!canAccessTask(ctx.user, task, project)) {
    throw ApiError.forbidden('You do not have access to this task');
  }
  return { task, project };
}

async function createComment(ctx, taskId, payload = {}) {
  const { task, project } = await getTaskAndProjectForComment(ctx, taskId);

  let mentions = [];
  if (Array.isArray(payload.mentions) && payload.mentions.length) {
    const users = await User.find({
      _id: { $in: payload.mentions },
      organization: ctx.organizationId,
      isDeleted: false,
    }).select('_id').lean();
    mentions = users.map((user) => user._id);
  }

  let parentComment = null;
  if (payload.parentComment) {
    const parent = await Comment.findOne({
      _id: payload.parentComment,
      task: task._id,
      organization: ctx.organizationId,
      isDeleted: false,
    }).select('_id');
    if (!parent) throw ApiError.badRequest('Parent comment not found on this task');
    parentComment = parent._id;
  }

  const comment = await Comment.create({
    organization: ctx.organizationId,
    task: task._id,
    author: ctx.user._id,
    content: payload.content,
    mentions,
    parentComment,
  });

  await Task.updateOne({ _id: task._id }, { $inc: { commentCount: 1 } });

  const populated = await Comment.findById(comment._id).populate('author', 'firstName lastName email role');

  await logActivity(ctx, {
    action: 'commented',
    entityType: ENTITY_TYPES.TASK,
    entityId: task._id,
    description: `Comment added to task "${task.title}"`,
    metadata: { commentId: String(comment._id), projectId: String(project._id) },
  });

  const recipients = new Set();
  if (task.assignee) recipients.add(String(task.assignee));
  if (task.reporter) recipients.add(String(task.reporter));
  mentions.forEach((mention) => recipients.add(String(mention)));
  recipients.delete(String(ctx.user._id));

  if (recipients.size) {
    await notifyUsers(
      ctx.organizationId,
      [...recipients],
      {
        title: 'New task comment',
        message: `${ctx.user.firstName} ${ctx.user.lastName} commented on "${task.title}".`,
        type: 'task',
        relatedModel: 'Task',
        relatedId: task._id,
      },
      ctx.user._id
    );
  }

  return populated;
}

async function listComments(ctx, taskId, query = {}) {
  const { task } = await getTaskAndProjectForComment(ctx, taskId);
  const filter = { task: task._id, organization: ctx.organizationId, isDeleted: false };
  if (query.parentComment) filter.parentComment = query.parentComment;

  const { page, limit, skip } = parsePagination(query, { defaultSortBy: 'createdAt', defaultSortOrder: 'asc' });

  const [items, total] = await Promise.all([
    Comment.find(filter)
      .sort({ createdAt: 1 })
      .skip(skip)
      .limit(limit)
      .populate('author', 'firstName lastName email role avatarUrl')
      .populate('mentions', 'firstName lastName email')
      .lean(),
    Comment.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function updateComment(ctx, taskId, commentId, payload = {}) {
  const { task } = await getTaskAndProjectForComment(ctx, taskId);
  const comment = await Comment.findOne({
    _id: commentId,
    task: task._id,
    organization: ctx.organizationId,
    isDeleted: false,
  });
  if (!comment) throw ApiError.notFound('Comment not found');

  if (String(comment.author) !== String(ctx.user._id) && !isAdmin(ctx.user)) {
    throw ApiError.forbidden('You can only edit your own comments');
  }

  comment.content = payload.content;
  comment.isEdited = true;
  comment.editedAt = new Date();
  await comment.save();

  await logActivity(ctx, {
    action: 'comment_updated',
    entityType: ENTITY_TYPES.TASK,
    entityId: task._id,
    description: 'Comment updated',
    metadata: { commentId: String(comment._id) },
  });

  return Comment.findById(comment._id).populate('author', 'firstName lastName email role');
}

async function deleteComment(ctx, taskId, commentId) {
  const task = await findTaskInOrg(ctx, taskId, false);
  const project = await loadProjectForTask(ctx, task);
  if (!canAccessTask(ctx.user, task, project)) {
    throw ApiError.forbidden('You do not have access to this task');
  }

  const comment = await Comment.findOne({
    _id: commentId,
    task: task._id,
    organization: ctx.organizationId,
    isDeleted: false,
  });
  if (!comment) throw ApiError.notFound('Comment not found');

  const isAuthor = String(comment.author) === String(ctx.user._id);
  if (!isAuthor && !canManageTask(ctx.user, task, project) && !isAdmin(ctx.user)) {
    throw ApiError.forbidden('You do not have permission to delete this comment');
  }

  comment.isDeleted = true;
  comment.deletedAt = new Date();
  await comment.save();
  await Task.updateOne({ _id: task._id, commentCount: { $gt: 0 } }, { $inc: { commentCount: -1 } });

  await logActivity(ctx, {
    action: 'comment_deleted',
    entityType: ENTITY_TYPES.TASK,
    entityId: task._id,
    description: 'Comment deleted',
    metadata: { commentId: String(comment._id) },
  });

  return { id: String(comment._id), deleted: true };
}

async function getTaskActivity(ctx, id, query = {}) {
  const task = await findTaskInOrg(ctx, id, false);
  const project = await loadProjectForTask(ctx, task);
  if (!canAccessTask(ctx.user, task, project)) {
    throw ApiError.forbidden('You do not have access to this task');
  }

  const filter = { organization: ctx.organizationId, entityType: ENTITY_TYPES.TASK, entityId: task._id };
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
  createTask,
  listTasks,
  getTask,
  updateTask,
  updateStatus,
  assignTask,
  updatePriority,
  deleteTask,
  createComment,
  listComments,
  updateComment,
  deleteComment,
  getTaskActivity,
};
