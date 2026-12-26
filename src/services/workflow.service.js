const cron = require('node-cron');
const Workflow = require('../models/Workflow');
const WorkflowExecution = require('../models/WorkflowExecution');
const Task = require('../models/Task');
const Project = require('../models/Project');
const User = require('../models/User');
const Document = require('../models/Document');
const Attendance = require('../models/Attendance');
const ActivityLog = require('../models/ActivityLog');
const ApiError = require('../utils/ApiError');
const logger = require('../config/logger');
const { parsePagination, paginationMeta, escapeRegex, normalizeSort } = require('../utils/pagination');
const {
  SORTABLE_FIELDS,
  WORKFLOW_STATUS,
  WORKFLOW_TRIGGER_TYPES,
  WORKFLOW_ACTION_TYPES,
  TASK_STATUS_VALUES,
  PRIORITY_VALUES,
  PROJECT_STATUS,
  PROJECT_STATUS_VALUES,
  ENTITY_TYPES,
  USER_STATUS,
  ROLES,
} = require('../config/constants');
const { sendEmail } = require('../utils/emailUtils');
const { logAudit, logActivity } = require('./auditLog.service');
const { notifyUsers } = require('./notification.service');

// ---------------------------------------------------------------------------
// Safe evaluation helpers (no eval / Function constructor is ever used)
// ---------------------------------------------------------------------------

function getByPath(source, path) {
  if (!source || !path) return undefined;
  return String(path)
    .split('.')
    .reduce((current, key) => (current === null || current === undefined ? undefined : current[key]), source);
}

function toComparable(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value && typeof value === 'object' && value._id) return String(value._id);
  return value;
}

function toNumericComparable(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed !== '' && !Number.isNaN(Number(trimmed))) return Number(trimmed);
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return NaN;
}

function evaluateCondition(condition, data) {
  const actual = getByPath(data, condition.field);
  const expected = condition.value;
  const operator = condition.operator || 'eq';

  switch (operator) {
    case 'eq':
      return String(toComparable(actual)) === String(toComparable(expected));
    case 'ne':
      return String(toComparable(actual)) !== String(toComparable(expected));
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const leftNumber = toNumericComparable(actual);
      const rightNumber = toNumericComparable(expected);
      if (Number.isNaN(leftNumber) || Number.isNaN(rightNumber)) return false;
      if (operator === 'gt') return leftNumber > rightNumber;
      if (operator === 'gte') return leftNumber >= rightNumber;
      if (operator === 'lt') return leftNumber < rightNumber;
      return leftNumber <= rightNumber;
    }
    case 'in':
      return Array.isArray(expected) ? expected.map((item) => String(item)).includes(String(toComparable(actual))) : false;
    case 'contains':
      return String(actual === undefined || actual === null ? '' : actual)
        .toLowerCase()
        .includes(String(expected === undefined || expected === null ? '' : expected).toLowerCase());
    case 'exists':
      return expected === false ? actual === undefined || actual === null : actual !== undefined && actual !== null;
    default:
      return false;
  }
}

function evaluateConditions(conditions = [], data = {}) {
  if (!Array.isArray(conditions) || conditions.length === 0) return true;
  return conditions.every((condition) => evaluateCondition(condition, data));
}

function renderTemplate(template, data = {}) {
  if (template === undefined || template === null) return '';
  return String(template).replace(/\{\{\s*([\w.[\]]+)\s*\}\}/g, (match, path) => {
    const value = getByPath(data, path);
    if (value === undefined || value === null) return '';
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'object') return value._id ? String(value._id) : JSON.stringify(value);
    return String(value);
  });
}

function normalizeList(value) {
  if (value === undefined || value === null || value === '') return [];
  return Array.isArray(value) ? value : [value];
}

// ---------------------------------------------------------------------------
// Action execution
// ---------------------------------------------------------------------------

function resolveTaskId(context) {
  if (context.data && context.data.task) {
    const task = context.data.task;
    return task._id || task.id || null;
  }
  if (context.entityType === 'Task' && context.entityId) return context.entityId;
  return null;
}

function resolveProjectId(context) {
  if (context.data && context.data.project) {
    const project = context.data.project;
    return project._id || project.id || null;
  }
  if (context.entityType === 'Project' && context.entityId) return context.entityId;
  const taskId = resolveTaskId(context);
  if (taskId && context.data && context.data.task) {
    const project = context.data.task.project;
    if (project && typeof project === 'object') return project._id || project.id || null;
    return project || null;
  }
  return null;
}

async function resolveUsersByRoles(organizationId, roles = []) {
  const roleList = normalizeList(roles);
  if (!roleList.length) return [];
  const users = await User.find({
    organization: organizationId,
    role: { $in: roleList },
    status: USER_STATUS.ACTIVE,
    isDeleted: false,
  }).select('_id email').lean();
  return users;
}

async function resolveRecipientUserIds(organizationId, config, data) {
  const ids = new Set();
  normalizeList(config.recipientIds).forEach((id) => {
    if (id && /^[a-f\d]{24}$/i.test(String(id))) ids.add(String(id));
  });

  normalizeList(config.recipientField).forEach((field) => {
    const value = getByPath(data, field);
    for (const candidate of normalizeList(value)) {
      if (candidate && /^[a-f\d]{24}$/i.test(String(candidate))) ids.add(String(candidate));
      else if (candidate && candidate._id) ids.add(String(candidate._id));
    }
  });

  const roleUsers = await resolveUsersByRoles(organizationId, config.recipientRoles);
  roleUsers.forEach((user) => ids.add(String(user._id)));

  return [...ids];
}

function resolveRelatedId(config, data, context) {
  if (config.relatedIdField) {
    const value = getByPath(data, config.relatedIdField);
    if (value && /^[a-f\d]{24}$/i.test(String(value))) return value;
  }
  if (context.entityId && /^[a-f\d]{24}$/i.test(String(context.entityId))) return context.entityId;
  return null;
}

async function executeAction(action, context) {
  const { organizationId, data } = context;
  const cfg = action.config || {};

  switch (action.type) {
    case 'send_notification': {
      const recipients = await resolveRecipientUserIds(organizationId, cfg, data);
      if (!recipients.length) return { status: 'skipped', message: 'No recipients resolved' };
      const title = renderTemplate(cfg.title || 'Workflow notification', data);
      const message = renderTemplate(cfg.message || '', data);
      const count = await notifyUsers(
        organizationId,
        recipients,
        {
          title,
          message: message || title,
          type: cfg.type || 'workflow',
          priority: cfg.priority || 'normal',
          relatedModel: cfg.relatedModel || context.entityType || null,
          relatedId: resolveRelatedId(cfg, data, context),
        },
        context.actorId
      );
      return {
        status: count ? 'success' : 'skipped',
        message: `Notification sent to ${count} recipient(s)`,
        result: { recipients, count },
      };
    }

    case 'send_email': {
      const recipients = [];
      const toList = normalizeList(cfg.to)
        .flatMap((item) => String(renderTemplate(item, data)).split(/[;,]/))
        .map((item) => item.trim())
        .filter((item) => item && item.includes('@'));
      recipients.push(...toList);

      for (const field of normalizeList(cfg.recipientField)) {
        for (const value of normalizeList(getByPath(data, field))) {
          if (typeof value === 'string' && value.includes('@')) recipients.push(value);
          const userId = value && value._id ? value._id : value;
          if (userId && /^[a-f\d]{24}$/i.test(String(userId))) {
            // eslint-disable-next-line no-await-in-loop
            const user = await User.findOne({ _id: userId, organization: organizationId, isDeleted: false }).select('email').lean();
            if (user && user.email) recipients.push(user.email);
          }
        }
      }

      const recipientIds = await resolveRecipientUserIds(
        organizationId,
        { recipientIds: cfg.recipientIds, recipientRoles: cfg.recipientRoles },
        data
      );
      if (recipientIds.length) {
        const users = await User.find({
          _id: { $in: recipientIds },
          organization: organizationId,
          isDeleted: false,
        }).select('email').lean();
        users.forEach((user) => {
          if (user.email) recipients.push(user.email);
        });
      }

      const uniqueRecipients = [...new Set(recipients.filter(Boolean))];
      if (!uniqueRecipients.length) return { status: 'skipped', message: 'No email recipients resolved' };

      const subject = renderTemplate(cfg.subject || 'WorkSphere notification', data);
      const text = renderTemplate(cfg.text || '', data);
      const html = cfg.html ? renderTemplate(cfg.html, data) : undefined;
      let sent = 0;
      for (const to of uniqueRecipients) {
        try {
          // eslint-disable-next-line no-await-in-loop
          await sendEmail({ to, subject, text, html });
          sent += 1;
        } catch (error) {
          logger.error('Workflow email failed', { error: error.message, to });
        }
      }
      return {
        status: sent ? 'success' : 'failed',
        message: `Email processed for ${sent} recipient(s)`,
        result: { recipients: uniqueRecipients, sent },
      };
    }

    case 'assign_task': {
      const taskId = resolveTaskId(context);
      if (!taskId) return { status: 'skipped', message: 'No task available in workflow context' };

      let assignee = null;
      if (cfg.assigneeField) {
        const value = getByPath(data, cfg.assigneeField);
        assignee = value && value._id ? value._id : value;
      } else if (cfg.assigneeId) {
        assignee = cfg.assigneeId;
      } else if (cfg.assigneeRole) {
        const [candidate] = await resolveUsersByRoles(organizationId, [cfg.assigneeRole]);
        assignee = candidate ? candidate._id : null;
      }
      if (!assignee || !/^[a-f\d]{24}$/i.test(String(assignee))) {
        return { status: 'failed', message: 'Could not resolve a valid assignee' };
      }

      const user = await User.findOne({ _id: assignee, organization: organizationId, isDeleted: false }).select('_id').lean();
      if (!user) return { status: 'failed', message: 'Assignee not found in this organization' };

      const task = await Task.findOneAndUpdate(
        { _id: taskId, organization: organizationId, isDeleted: false },
        { $set: { assignee: user._id } },
        { returnDocument: 'after' }
      );
      if (!task) return { status: 'failed', message: 'Task not found' };
      await Project.updateOne({ _id: task.project }, { $addToSet: { members: user._id } });

      return { status: 'success', message: 'Task assigned', result: { taskId: String(task._id), assignee: String(user._id) } };
    }

    case 'update_task_status': {
      const taskId = resolveTaskId(context);
      if (!taskId) return { status: 'skipped', message: 'No task available in workflow context' };
      const status = cfg.status;
      if (!TASK_STATUS_VALUES.includes(status)) return { status: 'failed', message: 'Invalid target task status' };

      const update = { status };
      if (status === 'done') update.completedAt = new Date();
      else update.completedAt = null;

      const task = await Task.findOneAndUpdate(
        { _id: taskId, organization: organizationId, isDeleted: false },
        { $set: update },
        { returnDocument: 'after' }
      );
      if (!task) return { status: 'failed', message: 'Task not found' };

      const stats = await Task.aggregate([
        { $match: { project: task.project, isDeleted: false } },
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
      await Project.updateOne(
        { _id: task.project },
        { $set: { progress: total ? Math.round((done / total) * 100) : 0 } }
      );

      return { status: 'success', message: `Task status updated to ${status}`, result: { taskId: String(task._id), status } };
    }

    case 'update_task_priority': {
      const taskId = resolveTaskId(context);
      if (!taskId) return { status: 'skipped', message: 'No task available in workflow context' };
      const priority = cfg.priority;
      if (!PRIORITY_VALUES.includes(priority)) return { status: 'failed', message: 'Invalid target task priority' };
      const task = await Task.findOneAndUpdate(
        { _id: taskId, organization: organizationId, isDeleted: false },
        { $set: { priority } },
        { returnDocument: 'after' }
      );
      if (!task) return { status: 'failed', message: 'Task not found' };
      return { status: 'success', message: `Task priority updated to ${priority}`, result: { taskId: String(task._id), priority } };
    }

    case 'update_project_status': {
      const projectId = resolveProjectId(context);
      if (!projectId) return { status: 'skipped', message: 'No project available in workflow context' };
      const status = cfg.status;
      if (!PROJECT_STATUS_VALUES.includes(status)) return { status: 'failed', message: 'Invalid target project status' };
      const update = { status };
      if (status === PROJECT_STATUS.COMPLETED) {
        update.completedAt = new Date();
        update.progress = 100;
      } else if (status === PROJECT_STATUS.CANCELLED) {
        update.completedAt = null;
      }
      const project = await Project.findOneAndUpdate(
        { _id: projectId, organization: organizationId, isDeleted: false },
        { $set: update },
        { returnDocument: 'after' }
      );
      if (!project) return { status: 'failed', message: 'Project not found' };
      return { status: 'success', message: `Project status updated to ${status}`, result: { projectId: String(project._id), status } };
    }

    case 'log_activity': {
      const description = renderTemplate(cfg.description || 'Workflow activity', data);
      await ActivityLog.create({
        organization: organizationId,
        user: context.actorId || null,
        action: cfg.action || 'workflow_action',
        entityType: cfg.entityType || context.entityType || ENTITY_TYPES.WORKFLOW,
        entityId: context.entityId && /^[a-f\d]{24}$/i.test(String(context.entityId)) ? context.entityId : context.workflow._id,
        description,
        metadata: { workflowId: String(context.workflow._id) },
      });
      return { status: 'success', message: 'Activity logged', result: { description } };
    }

    default:
      return { status: 'failed', message: `Unsupported action type: ${action.type}` };
  }
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

async function executeWorkflow({ organizationId, workflow, triggerType, triggeredBy, entityType, entityId, data = {}, input = {} }) {
  const startedAt = new Date();
  const actions = [...(workflow.actions || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
  const context = {
    organizationId,
    workflow,
    triggerType,
    actorId: triggeredBy || null,
    entityType: entityType || null,
    entityId: entityId || null,
    data,
  };

  const steps = [];
  let failed = 0;
  let succeeded = 0;
  let skipped = 0;
  let stopRequested = false;

  for (const action of actions) {
    if (stopRequested) {
      steps.push({
        actionType: action.type,
        order: action.order || 0,
        status: 'skipped',
        message: 'Skipped because a previous action failed',
        startedAt: null,
        completedAt: null,
      });
      skipped += 1;
      continue;
    }

    const stepStartedAt = new Date();
    let outcome;
    try {
      // eslint-disable-next-line no-await-in-loop
      outcome = await executeAction(action, context);
    } catch (error) {
      logger.error('Workflow action failed', { workflowId: String(workflow._id), action: action.type, error: error.message });
      outcome = { status: 'failed', message: error.message };
    }
    const stepCompletedAt = new Date();

    if (outcome.status === 'success') succeeded += 1;
    else if (outcome.status === 'skipped') skipped += 1;
    else {
      failed += 1;
      if (action.stopOnError) stopRequested = true;
    }

    steps.push({
      actionType: action.type,
      order: action.order || 0,
      status: outcome.status,
      message: outcome.message || '',
      result: outcome.result || null,
      startedAt: stepStartedAt,
      completedAt: stepCompletedAt,
    });
  }

  let status = 'success';
  if (failed > 0 && succeeded === 0) status = 'failed';
  else if (failed > 0) status = 'partial';

  const completedAt = new Date();
  const execution = await WorkflowExecution.create({
    organization: organizationId,
    workflow: workflow._id,
    triggerType,
    triggeredBy: triggeredBy || null,
    entityType: entityType || null,
    entityId: entityId || null,
    status,
    input: input || {},
    steps,
    error: failed > 0 ? steps.filter((step) => step.status === 'failed').map((step) => step.message).join('; ') : '',
    startedAt,
    completedAt,
    durationMs: completedAt.getTime() - startedAt.getTime(),
  });

  await Workflow.updateOne(
    { _id: workflow._id },
    {
      $inc: { executionCount: 1, successCount: status === 'success' ? 1 : 0, failureCount: status === 'failed' ? 1 : 0 },
      $set: { lastExecutedAt: completedAt, lastExecutionStatus: status },
    }
  );

  return WorkflowExecution.findById(execution._id)
    .populate('workflow', 'name trigger status')
    .populate('triggeredBy', 'firstName lastName email');
}

async function emitWorkflowEvent({ organizationId, triggerType, entityType, entityId, data = {}, triggeredBy = null }) {
  if (!organizationId || !triggerType) return [];
  try {
    const workflows = await Workflow.find({
      organization: organizationId,
      status: WORKFLOW_STATUS.ACTIVE,
      isDeleted: false,
      'trigger.type': triggerType,
    });

    const executions = [];
    for (const workflow of workflows) {
      if (!evaluateConditions(workflow.trigger.conditions, data)) continue;
      try {
        // eslint-disable-next-line no-await-in-loop
        const execution = await executeWorkflow({
          organizationId,
          workflow,
          triggerType,
          triggeredBy,
          entityType,
          entityId,
          data,
          input: { triggerType },
        });
        executions.push(execution);
      } catch (error) {
        logger.error('Workflow execution failed', { workflowId: String(workflow._id), error: error.message });
      }
    }
    return executions;
  } catch (error) {
    logger.error('emitWorkflowEvent failed', { error: error.message, triggerType });
    return [];
  }
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function validateActionConfigs(actions = []) {
  if (!Array.isArray(actions)) throw ApiError.badRequest('actions must be an array');
  actions.forEach((action, index) => {
    if (!WORKFLOW_ACTION_TYPES.includes(action.type)) {
      throw ApiError.badRequest(`actions[${index}].type is invalid`);
    }
    const cfg = action.config || {};
    const hasRecipient =
      normalizeList(cfg.recipientIds).length > 0 ||
      normalizeList(cfg.recipientRoles).length > 0 ||
      normalizeList(cfg.recipientField).length > 0;

    if (action.type === 'send_notification') {
      if (!hasRecipient) throw ApiError.badRequest(`actions[${index}] requires recipientIds, recipientRoles or recipientField`);
      if (!cfg.title && !cfg.message) throw ApiError.badRequest(`actions[${index}] requires a title or message`);
    }
    if (action.type === 'send_email') {
      const hasEmailRecipient = hasRecipient || normalizeList(cfg.to).length > 0;
      if (!hasEmailRecipient) throw ApiError.badRequest(`actions[${index}] requires to, recipientField or recipientRoles`);
      if (!cfg.subject) throw ApiError.badRequest(`actions[${index}] requires a subject`);
      if (!cfg.text && !cfg.html) throw ApiError.badRequest(`actions[${index}] requires text or html`);
    }
    if (action.type === 'assign_task') {
      if (!cfg.assigneeId && !cfg.assigneeField && !cfg.assigneeRole) {
        throw ApiError.badRequest(`actions[${index}] requires assigneeId, assigneeField or assigneeRole`);
      }
    }
    if (action.type === 'update_task_status' && !TASK_STATUS_VALUES.includes(cfg.status)) {
      throw ApiError.badRequest(`actions[${index}].config.status is invalid`);
    }
    if (action.type === 'update_task_priority' && !PRIORITY_VALUES.includes(cfg.priority)) {
      throw ApiError.badRequest(`actions[${index}].config.priority is invalid`);
    }
    if (action.type === 'update_project_status' && !PROJECT_STATUS_VALUES.includes(cfg.status)) {
      throw ApiError.badRequest(`actions[${index}].config.status is invalid`);
    }
    if (action.type === 'log_activity' && !cfg.description) {
      throw ApiError.badRequest(`actions[${index}] requires config.description`);
    }
  });
}

function validateTriggerConfig(trigger = {}) {
  if (!WORKFLOW_TRIGGER_TYPES.includes(trigger.type)) throw ApiError.badRequest('Invalid workflow trigger type');
  if (trigger.type === 'scheduled') {
    const expression = trigger.config && trigger.config.cron;
    if (!expression || !cron.validate(expression)) {
      throw ApiError.badRequest('Scheduled workflows require a valid cron expression in trigger.config.cron');
    }
  }
  if (trigger.conditions && !Array.isArray(trigger.conditions)) {
    throw ApiError.badRequest('trigger.conditions must be an array');
  }
}

function buildTrigger(trigger = {}) {
  return {
    type: trigger.type,
    conditions: (trigger.conditions || []).map((condition) => ({
      field: condition.field,
      operator: condition.operator || 'eq',
      value: condition.value === undefined ? null : condition.value,
    })),
    config: trigger.config || {},
  };
}

function buildActions(actions = []) {
  return actions.map((action, index) => ({
    type: action.type,
    order: action.order !== undefined ? action.order : index,
    config: action.config || {},
    stopOnError: Boolean(action.stopOnError),
  }));
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

async function findWorkflowInOrg(ctx, id, populate = true) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  const query = Workflow.findOne({ _id: id, organization: ctx.organizationId, isDeleted: false });
  if (populate) {
    query.populate('createdBy', 'firstName lastName email').populate('updatedBy', 'firstName lastName email');
  }
  const workflow = await query;
  if (!workflow) throw ApiError.notFound('Workflow not found');
  return workflow;
}

async function createWorkflow(ctx, payload = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  validateTriggerConfig(payload.trigger);
  const actions = payload.actions || [];
  validateActionConfigs(actions);

  const duplicate = await Workflow.findOne({ organization: ctx.organizationId, name: payload.name });
  if (duplicate) throw ApiError.conflict('A workflow with this name already exists', [{ field: 'name', message: 'A workflow with this name already exists' }]);

  const workflow = await Workflow.create({
    organization: ctx.organizationId,
    name: payload.name,
    description: payload.description || '',
    trigger: buildTrigger(payload.trigger),
    actions: buildActions(actions),
    status: WORKFLOW_STATUS.DRAFT,
    createdBy: ctx.user._id,
    updatedBy: ctx.user._id,
  });

  const populated = await Workflow.findById(workflow._id)
    .populate('createdBy', 'firstName lastName email')
    .populate('updatedBy', 'firstName lastName email');

  await logAudit(ctx, {
    action: 'workflow.create',
    resource: ENTITY_TYPES.WORKFLOW,
    resourceId: workflow._id,
    statusCode: 201,
    message: `Workflow ${workflow.name} created`,
  });

  return populated;
}

async function listWorkflows(ctx, query = {}) {
  const filter = { isDeleted: false };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  if (query.status) filter.status = query.status;
  if (query.triggerType) filter['trigger.type'] = query.triggerType;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { description: regex }];
  }

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const sort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.workflows, { createdAt: -1 });

  const [items, total] = await Promise.all([
    Workflow.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('createdBy', 'firstName lastName email')
      .populate('updatedBy', 'firstName lastName email')
      .lean(),
    Workflow.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getWorkflow(ctx, id) {
  return findWorkflowInOrg(ctx, id);
}

async function updateWorkflow(ctx, id, payload = {}) {
  const workflow = await findWorkflowInOrg(ctx, id, false);
  if (workflow.status === WORKFLOW_STATUS.ACTIVE) {
    throw ApiError.badRequest('Deactivate the workflow before editing it');
  }

  if (payload.name !== undefined && payload.name !== workflow.name) {
    const duplicate = await Workflow.findOne({ organization: workflow.organization, name: payload.name, _id: { $ne: workflow._id } });
    if (duplicate) throw ApiError.conflict('A workflow with this name already exists', [{ field: 'name', message: 'A workflow with this name already exists' }]);
    workflow.name = payload.name;
  }
  if (payload.description !== undefined) workflow.description = payload.description;

  if (payload.trigger !== undefined) {
    const mergedTrigger = {
      type: payload.trigger.type || workflow.trigger.type,
      conditions: payload.trigger.conditions !== undefined ? payload.trigger.conditions : workflow.trigger.conditions,
      config: payload.trigger.config !== undefined ? payload.trigger.config : workflow.trigger.config,
    };
    validateTriggerConfig(mergedTrigger);
    workflow.trigger = buildTrigger(mergedTrigger);
  }

  if (payload.actions !== undefined) {
    validateActionConfigs(payload.actions);
    workflow.actions = buildActions(payload.actions);
  }

  workflow.updatedBy = ctx.user._id;
  await workflow.save();

  const populated = await Workflow.findById(workflow._id)
    .populate('createdBy', 'firstName lastName email')
    .populate('updatedBy', 'firstName lastName email');

  await logAudit(ctx, {
    action: 'workflow.update',
    resource: ENTITY_TYPES.WORKFLOW,
    resourceId: workflow._id,
    message: `Workflow ${workflow.name} updated`,
  });

  return populated;
}

async function deleteWorkflow(ctx, id) {
  const workflow = await findWorkflowInOrg(ctx, id, false);
  workflow.isDeleted = true;
  workflow.deletedAt = new Date();
  workflow.status = WORKFLOW_STATUS.INACTIVE;
  // Free the unique name so a new workflow can reuse it.
  workflow.name = `${workflow.name} (deleted ${Date.now()})`.slice(0, 180);
  await workflow.save();

  await logAudit(ctx, {
    action: 'workflow.delete',
    resource: ENTITY_TYPES.WORKFLOW,
    resourceId: workflow._id,
    message: 'Workflow deleted',
  });

  return { id: String(workflow._id), deleted: true };
}

async function activateWorkflow(ctx, id) {
  const workflow = await findWorkflowInOrg(ctx, id, false);
  if (!workflow.actions || workflow.actions.length === 0) {
    throw ApiError.badRequest('Add at least one action before activating the workflow');
  }
  validateTriggerConfig(workflow.trigger);
  validateActionConfigs(workflow.actions);

  workflow.status = WORKFLOW_STATUS.ACTIVE;
  workflow.updatedBy = ctx.user._id;
  await workflow.save();

  await logAudit(ctx, {
    action: 'workflow.activate',
    resource: ENTITY_TYPES.WORKFLOW,
    resourceId: workflow._id,
    message: `Workflow ${workflow.name} activated`,
  });

  return Workflow.findById(workflow._id)
    .populate('createdBy', 'firstName lastName email')
    .populate('updatedBy', 'firstName lastName email');
}

async function deactivateWorkflow(ctx, id) {
  const workflow = await findWorkflowInOrg(ctx, id, false);
  workflow.status = WORKFLOW_STATUS.INACTIVE;
  workflow.updatedBy = ctx.user._id;
  await workflow.save();

  await logAudit(ctx, {
    action: 'workflow.deactivate',
    resource: ENTITY_TYPES.WORKFLOW,
    resourceId: workflow._id,
    message: `Workflow ${workflow.name} deactivated`,
  });

  return Workflow.findById(workflow._id)
    .populate('createdBy', 'firstName lastName email')
    .populate('updatedBy', 'firstName lastName email');
}

const ENTITY_MODEL_MAP = {
  Task,
  Project,
  User,
  Document,
  Attendance,
};

async function executeManualWorkflow(ctx, id, payload = {}) {
  const workflow = await findWorkflowInOrg(ctx, id, false);
  if (workflow.status !== WORKFLOW_STATUS.ACTIVE) {
    throw ApiError.badRequest('Only active workflows can be executed');
  }

  const data = { input: payload.input || {}, actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user };
  let entityType = payload.entityType || null;
  let entityId = payload.entityId || null;

  if (Boolean(entityType) !== Boolean(entityId)) {
    throw ApiError.badRequest('entityType and entityId must be provided together');
  }

  if (entityType && entityId) {
    const Model = ENTITY_MODEL_MAP[entityType];
    if (!Model) throw ApiError.badRequest('Unsupported entity type');
    const entity = await Model.findOne({ _id: entityId, organization: ctx.organizationId, isDeleted: false }).lean();
    if (!entity) throw ApiError.notFound(`${entityType} not found`);
    if (entityType === 'User') delete entity.password;
    data[entityType.toLowerCase()] = entity;
    if (entityType === 'Task') {
      const project = await Project.findOne({ _id: entity.project, organization: ctx.organizationId, isDeleted: false }).lean();
      if (project) data.project = project;
    }
    if (entityType === 'Document' && entity.project) {
      const project = await Project.findOne({ _id: entity.project, organization: ctx.organizationId, isDeleted: false }).lean();
      if (project) data.project = project;
    }
  } else {
    entityType = null;
    entityId = null;
  }

  const execution = await executeWorkflow({
    organizationId: String(workflow.organization),
    workflow,
    triggerType: 'manual',
    triggeredBy: ctx.user._id,
    entityType,
    entityId,
    data,
    input: payload.input || {},
  });

  await logAudit(ctx, {
    action: 'workflow.execute',
    resource: ENTITY_TYPES.WORKFLOW,
    resourceId: workflow._id,
    message: `Workflow ${workflow.name} executed manually (${execution.status})`,
  });
  await logActivity(ctx, {
    action: 'executed',
    entityType: ENTITY_TYPES.WORKFLOW,
    entityId: workflow._id,
    description: `Workflow ${workflow.name} executed with status ${execution.status}`,
    metadata: { executionId: String(execution._id) },
  });

  return execution;
}

async function listExecutions(ctx, id, query = {}) {
  const workflow = await findWorkflowInOrg(ctx, id, false);
  const filter = { workflow: workflow._id, organization: ctx.organizationId };
  if (query.status) filter.status = query.status;

  const { page, limit, skip } = parsePagination(query, { defaultSortBy: 'createdAt', defaultSortOrder: 'desc' });
  const [items, total] = await Promise.all([
    WorkflowExecution.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('triggeredBy', 'firstName lastName email')
      .lean(),
    WorkflowExecution.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getExecution(ctx, id, executionId) {
  const workflow = await findWorkflowInOrg(ctx, id, false);
  const execution = await WorkflowExecution.findOne({
    _id: executionId,
    workflow: workflow._id,
    organization: ctx.organizationId,
  })
    .populate('workflow', 'name trigger status')
    .populate('triggeredBy', 'firstName lastName email');
  if (!execution) throw ApiError.notFound('Workflow execution not found');
  return execution;
}

/**
 * Used by the workflow job: executes all active scheduled workflows whose cron
 * expression matches the current minute.
 */
async function runScheduledWorkflows(date = new Date()) {
  const workflows = await Workflow.find({
    status: WORKFLOW_STATUS.ACTIVE,
    isDeleted: false,
    'trigger.type': 'scheduled',
  });

  const results = [];
  for (const workflow of workflows) {
    const expression = workflow.trigger.config && workflow.trigger.config.cron;
    if (!expression || !cron.validate(expression)) continue;
    if (!cronMatchesNow(expression, date)) continue;
    try {
      // eslint-disable-next-line no-await-in-loop
      const execution = await executeWorkflow({
        organizationId: String(workflow.organization),
        workflow,
        triggerType: 'scheduled',
        triggeredBy: workflow.createdBy || null,
        entityType: null,
        entityId: null,
        data: { scheduledAt: date.toISOString(), workflow: { name: workflow.name } },
        input: { scheduledAt: date.toISOString() },
      });
      results.push(execution);
    } catch (error) {
      logger.error('Scheduled workflow execution failed', { workflowId: String(workflow._id), error: error.message });
    }
  }
  return results;
}

/**
 * Lightweight cron matcher supporting standard 5-field expressions
 * (minute hour day-of-month month day-of-week) with * and lists.
 */
const CRON_FIELD_RANGES = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

function matchCronField(field, value, rangeIndex) {
  const [min, max] = CRON_FIELD_RANGES[rangeIndex];
  const normalizedValue = rangeIndex === 4 && value === 7 ? 0 : value;
  return String(field)
    .split(',')
    .some((segment) => {
      const [base, stepPart] = segment.split('/');
      const step = stepPart === undefined ? 1 : Number(stepPart);
      if (!Number.isInteger(step) || step < 1) return false;

      let start;
      let end;
      if (base === '*') {
        start = min;
        end = max;
      } else if (base.includes('-')) {
        const [from, to] = base.split('-').map(Number);
        if (!Number.isInteger(from) || !Number.isInteger(to)) return false;
        start = from;
        end = to;
      } else {
        let exact = Number(base);
        if (!Number.isInteger(exact)) return false;
        if (rangeIndex === 4 && exact === 7) exact = 0;
        start = exact;
        end = stepPart === undefined ? exact : max;
      }
      if (start < min || end > max || start > end) return false;
      if (normalizedValue < start || normalizedValue > end) return false;
      return (normalizedValue - start) % step === 0;
    });
}

/**
 * Lightweight cron matcher supporting standard 5-field expressions
 * (minute hour day-of-month month day-of-week) with *, lists, ranges and steps.
 */
function cronMatchesNow(expression, date = new Date()) {
  const fields = String(expression).trim().split(/\s+/);
  if (fields.length !== 5) return false;
  const values = [date.getMinutes(), date.getHours(), date.getDate(), date.getMonth() + 1, date.getDay()];
  const dayOfMonthRestricted = fields[2] !== '*';
  const dayOfWeekRestricted = fields[4] !== '*';
  const matchesMinute = matchCronField(fields[0], values[0], 0);
  const matchesHour = matchCronField(fields[1], values[1], 1);
  const matchesMonth = matchCronField(fields[3], values[3], 3);
  if (!matchesMinute || !matchesHour || !matchesMonth) return false;

  const matchesDayOfMonth = matchCronField(fields[2], values[2], 2);
  const matchesDayOfWeek = matchCronField(fields[4], values[4], 4);
  if (dayOfMonthRestricted && dayOfWeekRestricted) return matchesDayOfMonth || matchesDayOfWeek;
  return matchesDayOfMonth && matchesDayOfWeek;
}

module.exports = {
  createWorkflow,
  listWorkflows,
  getWorkflow,
  updateWorkflow,
  deleteWorkflow,
  activateWorkflow,
  deactivateWorkflow,
  executeManualWorkflow,
  listExecutions,
  getExecution,
  emitWorkflowEvent,
  executeWorkflow,
  evaluateConditions,
  evaluateCondition,
  renderTemplate,
  runScheduledWorkflows,
  cronMatchesNow,
};
