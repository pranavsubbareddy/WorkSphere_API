const fs = require('fs');
const mongoose = require('mongoose');
const User = require('../models/User');
const Department = require('../models/Department');
const Project = require('../models/Project');
const Task = require('../models/Task');
const { processCsvStream } = require('../streams/csvRead.stream');
const { generateSecureToken } = require('../utils/passwordUtils');
const { logAudit, logActivity } = require('./auditLog.service');
const { notifyUsers } = require('./notification.service');
const { emitWorkflowEvent } = require('./workflow.service');
const { recalculateProjectProgress } = require('./project.service');
const {
  ROLES,
  ROLE_VALUES,
  USER_STATUS_VALUES,
  PROJECT_STATUS_VALUES,
  PRIORITY_VALUES,
  TASK_STATUS_VALUES,
  ENTITY_TYPES,
} = require('../config/constants');

const MAX_ERRORS = 100;

function pick(row, ...keys) {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
      return String(row[key]).trim();
    }
  }
  return undefined;
}

function splitList(value) {
  if (!value) return [];
  return String(value)
    .split(/[;,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseDateValue(value, field) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid ${field}: ${value}`);
  return date;
}

function parseNumberValue(value, field) {
  if (value === undefined || value === '') return 0;
  const number = Number(value);
  if (Number.isNaN(number) || number < 0) throw new Error(`Invalid ${field}: ${value}`);
  return number;
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ''));
}

function isObjectId(value) {
  return mongoose.Types.ObjectId.isValid(value);
}

async function runImportFile(filePath, onRow) {
  const summary = { totalRows: 0, created: 0, skipped: 0, failed: 0, errors: [] };
  const readable = fs.createReadStream(filePath);

  await processCsvStream(readable, async (row, index) => {
    const rowNumber = index + 1;
    summary.totalRows += 1;
    try {
      const outcome = await onRow(row, rowNumber);
      if (outcome === 'skipped') summary.skipped += 1;
      else summary.created += 1;
    } catch (error) {
      summary.failed += 1;
      if (summary.errors.length < MAX_ERRORS) {
        summary.errors.push({ row: rowNumber, message: error.message });
      }
    }
  });

  return summary;
}

async function findDepartmentByValue(organizationId, value) {
  if (!value) return null;
  const or = [{ name: value }, { code: String(value).toUpperCase() }];
  if (isObjectId(value)) or.push({ _id: value });
  const department = await Department.findOne({ organization: organizationId, isDeleted: false, $or: or }).select('_id').lean();
  return department;
}

async function findUserByEmail(organizationId, email) {
  if (!email) return null;
  return User.findOne({
    organization: organizationId,
    email: String(email).toLowerCase(),
    isDeleted: false,
  }).select('_id email firstName lastName').lean();
}

async function finishImport(ctx, entityLabel, summary) {
  await logAudit(ctx, {
    action: `import.${entityLabel}`,
    resource: 'Import',
    message: `Imported ${summary.created} ${entityLabel} (skipped ${summary.skipped}, failed ${summary.failed})`,
    changes: { summary },
  });
  await logActivity(ctx, {
    action: 'imported',
    entityType: ENTITY_TYPES.ORGANIZATION,
    entityId: ctx.organizationId,
    description: `CSV import of ${entityLabel}: ${summary.created} created, ${summary.skipped} skipped, ${summary.failed} failed`,
    metadata: { entity: entityLabel, created: summary.created, skipped: summary.skipped, failed: summary.failed },
  });
  return { entity: entityLabel, ...summary };
}

async function importEmployees(ctx, filePath) {
  if (!ctx.organizationId) throw new Error('organizationId is required');

  const summary = await runImportFile(filePath, async (row) => {
    const firstName = pick(row, 'first_name', 'firstname');
    const lastName = pick(row, 'last_name', 'lastname');
    const email = pick(row, 'email', 'email_address');
    if (!firstName || !lastName) throw new Error('firstName and lastName are required');
    if (!isValidEmail(email)) throw new Error('A valid email is required');

    const existing = await User.findOne({ organization: ctx.organizationId, email: email.toLowerCase() });
    if (existing) return 'skipped';

    const role = (pick(row, 'role') || ROLES.EMPLOYEE).toLowerCase();
    if (!ROLE_VALUES.includes(role)) throw new Error(`Invalid role: ${role}`);
    if (role === ROLES.SUPER_ADMIN) throw new Error('super_admin role cannot be imported');
    if (role !== ROLES.EMPLOYEE && ![ROLES.SUPER_ADMIN, ROLES.ORG_ADMIN].includes(ctx.user.role)) {
      throw new Error('You do not have permission to import this role');
    }
    if (role === ROLES.ORG_ADMIN && ctx.user.role !== ROLES.SUPER_ADMIN && ctx.user.role !== ROLES.ORG_ADMIN) {
      throw new Error('You do not have permission to import this role');
    }

    const status = (pick(row, 'status') || 'active').toLowerCase();
    if (!USER_STATUS_VALUES.includes(status)) throw new Error(`Invalid status: ${status}`);

    const departmentValue = pick(row, 'department', 'department_code', 'department_name');
    let department = null;
    if (departmentValue) {
      const found = await findDepartmentByValue(ctx.organizationId, departmentValue);
      if (!found) throw new Error(`Department not found: ${departmentValue}`);
      department = found._id;
    }

    const employeeId = pick(row, 'employee_id', 'employeeid') || '';
    if (employeeId) {
      const duplicateId = await User.findOne({ organization: ctx.organizationId, employeeId });
      if (duplicateId) return 'skipped';
    }

    const password = pick(row, 'password') || `${generateSecureToken(5)}Aa1`;
    if (password.length < 8) throw new Error('Password must be at least 8 characters');

    const user = await User.create({
      organization: ctx.organizationId,
      firstName,
      lastName,
      email: email.toLowerCase(),
      password,
      role,
      department,
      employeeId,
      designation: pick(row, 'designation', 'job_title') || '',
      phone: pick(row, 'phone', 'phone_number') || '',
      status,
      dateOfJoining: parseDateValue(pick(row, 'date_of_joining', 'dateofjoining', 'joining_date'), 'date_of_joining'),
      gender: ['male', 'female', 'other'].includes((pick(row, 'gender') || '').toLowerCase())
        ? pick(row, 'gender').toLowerCase()
        : '',
      isEmailVerified: false,
    });
    emitWorkflowEvent({
      organizationId: ctx.organizationId,
      triggerType: 'user.created',
      entityType: 'User',
      entityId: user._id,
      data: { user: user.toObject(), actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user },
      triggeredBy: ctx.user._id,
    }).catch(() => {});
    return 'created';
  });

  return finishImport(ctx, 'employees', summary);
}

async function importDepartments(ctx, filePath) {
  if (!ctx.organizationId) throw new Error('organizationId is required');

  const summary = await runImportFile(filePath, async (row) => {
    const name = pick(row, 'name', 'department_name');
    const code = pick(row, 'code', 'department_code');
    if (!name || !code) throw new Error('name and code are required');
    const normalizedCode = code.toUpperCase();

    const existing = await Department.findOne({
      organization: ctx.organizationId,
      $or: [{ name }, { code: normalizedCode }],
    });
    if (existing) return 'skipped';

    const status = (pick(row, 'status') || 'active').toLowerCase();
    if (!['active', 'inactive'].includes(status)) throw new Error(`Invalid status: ${status}`);

    let manager = null;
    const managerEmail = pick(row, 'manager_email', 'manageremail');
    if (managerEmail) {
      const managerUser = await findUserByEmail(ctx.organizationId, managerEmail);
      if (!managerUser) throw new Error(`Manager not found: ${managerEmail}`);
      manager = managerUser._id;
    }

    let parentDepartment = null;
    const parentValue = pick(row, 'parent_department', 'parent_department_code');
    if (parentValue) {
      const parent = await findDepartmentByValue(ctx.organizationId, parentValue);
      if (!parent) throw new Error(`Parent department not found: ${parentValue}`);
      parentDepartment = parent._id;
    }

    const department = await Department.create({
      organization: ctx.organizationId,
      name,
      code: normalizedCode,
      description: pick(row, 'description') || '',
      manager,
      parentDepartment,
      status,
      location: pick(row, 'location') || '',
      budget: parseNumberValue(pick(row, 'budget'), 'budget'),
      createdBy: ctx.user._id,
    });

    if (manager) {
      await User.updateOne({ _id: manager }, { $set: { department: department._id } });
    }
    return 'created';
  });

  return finishImport(ctx, 'departments', summary);
}

async function importProjects(ctx, filePath) {
  if (!ctx.organizationId) throw new Error('organizationId is required');

  const summary = await runImportFile(filePath, async (row) => {
    const name = pick(row, 'name', 'project_name');
    const code = pick(row, 'code', 'project_code');
    if (!name || !code) throw new Error('name and code are required');
    const normalizedCode = code.toUpperCase();

    const existing = await Project.findOne({ organization: ctx.organizationId, code: normalizedCode });
    if (existing) return 'skipped';

    const managerEmail = pick(row, 'manager_email', 'manageremail');
    let manager = ctx.user._id;
    if (managerEmail) {
      const managerUser = await findUserByEmail(ctx.organizationId, managerEmail);
      if (!managerUser) throw new Error(`Manager not found: ${managerEmail}`);
      manager = managerUser._id;
    }

    const departmentValue = pick(row, 'department', 'department_code', 'department_name');
    let department = null;
    if (departmentValue) {
      const found = await findDepartmentByValue(ctx.organizationId, departmentValue);
      if (!found) throw new Error(`Department not found: ${departmentValue}`);
      department = found._id;
    }

    const status = (pick(row, 'status') || 'planning').toLowerCase();
    if (!PROJECT_STATUS_VALUES.includes(status)) throw new Error(`Invalid status: ${status}`);
    const priority = (pick(row, 'priority') || 'medium').toLowerCase();
    if (!PRIORITY_VALUES.includes(priority)) throw new Error(`Invalid priority: ${priority}`);

    const startDate = parseDateValue(pick(row, 'start_date', 'startdate'), 'start_date');
    const endDate = parseDateValue(pick(row, 'end_date', 'enddate'), 'end_date');
    if (startDate && endDate && endDate < startDate) throw new Error('end_date must be after start_date');

    const memberEmails = splitList(pick(row, 'member_emails', 'members'));
    const memberIds = [];
    for (const memberEmail of memberEmails) {
      // eslint-disable-next-line no-await-in-loop
      const member = await findUserByEmail(ctx.organizationId, memberEmail);
      if (!member) throw new Error(`Member not found: ${memberEmail}`);
      if (!memberIds.some((id) => String(id) === String(member._id))) memberIds.push(member._id);
    }
    if (!memberIds.some((id) => String(id) === String(manager))) memberIds.push(manager);

    const project = await Project.create({
      organization: ctx.organizationId,
      name,
      code: normalizedCode,
      description: pick(row, 'description') || '',
      manager,
      department,
      members: memberIds,
      status,
      priority,
      startDate,
      endDate,
      budget: parseNumberValue(pick(row, 'budget'), 'budget'),
      tags: splitList(pick(row, 'tags')),
      progress: status === 'completed' ? 100 : 0,
      completedAt: status === 'completed' ? new Date() : null,
      createdBy: ctx.user._id,
    });

    await notifyUsers(
      ctx.organizationId,
      memberIds.filter((memberId) => String(memberId) !== String(ctx.user._id)),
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
      data: { project: project.toObject(), actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user },
      triggeredBy: ctx.user._id,
    }).catch(() => {});
    return 'created';
  });

  return finishImport(ctx, 'projects', summary);
}

async function importTasks(ctx, filePath) {
  if (!ctx.organizationId) throw new Error('organizationId is required');

  const summary = await runImportFile(filePath, async (row) => {
    const projectCode = pick(row, 'project_code', 'projectcode', 'project');
    const title = pick(row, 'title', 'task_title');
    if (!projectCode) throw new Error('project_code is required');
    if (!title) throw new Error('title is required');

    const normalizedCode = projectCode.toUpperCase();
    const project = await Project.findOne({
      organization: ctx.organizationId,
      isDeleted: false,
      $or: [{ code: normalizedCode }, { name: projectCode }],
    });
    if (!project) throw new Error(`Project not found: ${projectCode}`);

    const existing = await Task.findOne({ organization: ctx.organizationId, project: project._id, title, isDeleted: false });
    if (existing) return 'skipped';

    let assignee = null;
    const assigneeEmail = pick(row, 'assignee_email', 'assigneeemail', 'assignee');
    if (assigneeEmail) {
      const assigneeUser = await findUserByEmail(ctx.organizationId, assigneeEmail);
      if (!assigneeUser) throw new Error(`Assignee not found: ${assigneeEmail}`);
      assignee = assigneeUser._id;
    }

    const status = (pick(row, 'status') || 'todo').toLowerCase();
    if (!TASK_STATUS_VALUES.includes(status)) throw new Error(`Invalid status: ${status}`);
    const priority = (pick(row, 'priority') || 'medium').toLowerCase();
    if (!PRIORITY_VALUES.includes(priority)) throw new Error(`Invalid priority: ${priority}`);

    const startDate = parseDateValue(pick(row, 'start_date', 'startdate'), 'start_date');
    const dueDate = parseDateValue(pick(row, 'due_date', 'duedate'), 'due_date');
    if (startDate && dueDate && dueDate < startDate) throw new Error('due_date must be after start_date');

    const task = await Task.create({
      organization: ctx.organizationId,
      project: project._id,
      title,
      description: pick(row, 'description') || '',
      assignee,
      reporter: ctx.user._id,
      createdBy: ctx.user._id,
      department: project.department || null,
      status,
      priority,
      startDate,
      dueDate,
      completedAt: status === 'done' ? new Date() : null,
      estimatedHours: parseNumberValue(pick(row, 'estimated_hours', 'estimatedhours'), 'estimated_hours'),
      loggedHours: parseNumberValue(pick(row, 'logged_hours', 'loggedhours'), 'logged_hours'),
      tags: splitList(pick(row, 'tags')),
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
    const workflowData = {
      task: populated.toObject(),
      project: project.toObject(),
      actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user,
    };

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

    return 'created';
  });

  return finishImport(ctx, 'tasks', summary);
}

module.exports = { importEmployees, importDepartments, importProjects, importTasks };
