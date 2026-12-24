const ROLES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  ORG_ADMIN: 'org_admin',
  HR_MANAGER: 'hr_manager',
  PROJECT_MANAGER: 'project_manager',
  DEPARTMENT_MANAGER: 'department_manager',
  TEAM_LEADER: 'team_leader',
  EMPLOYEE: 'employee',
});

const ROLE_VALUES = Object.values(ROLES);

const ROLE_LABELS = Object.freeze({
  [ROLES.SUPER_ADMIN]: 'Super Admin',
  [ROLES.ORG_ADMIN]: 'Organization Admin',
  [ROLES.HR_MANAGER]: 'HR Manager',
  [ROLES.PROJECT_MANAGER]: 'Project Manager',
  [ROLES.DEPARTMENT_MANAGER]: 'Department Manager',
  [ROLES.TEAM_LEADER]: 'Team Leader',
  [ROLES.EMPLOYEE]: 'Employee',
});

const PERMISSION_DEFINITIONS = Object.freeze([
  { key: 'organization:read', module: 'organization', description: 'View organizations' },
  { key: 'organization:create', module: 'organization', description: 'Create organizations' },
  { key: 'organization:update', module: 'organization', description: 'Update organizations' },
  { key: 'organization:delete', module: 'organization', description: 'Delete organizations' },
  { key: 'organization:settings', module: 'organization', description: 'View and update organization settings' },

  { key: 'user:create', module: 'user', description: 'Create users' },
  { key: 'user:read', module: 'user', description: 'View users' },
  { key: 'user:update', module: 'user', description: 'Update users' },
  { key: 'user:delete', module: 'user', description: 'Delete users' },
  { key: 'user:assign_role', module: 'user', description: 'Assign roles to users' },
  { key: 'user:assign_department', module: 'user', description: 'Assign departments to users' },

  { key: 'department:create', module: 'department', description: 'Create departments' },
  { key: 'department:read', module: 'department', description: 'View departments' },
  { key: 'department:update', module: 'department', description: 'Update departments' },
  { key: 'department:delete', module: 'department', description: 'Delete departments' },
  { key: 'department:assign_manager', module: 'department', description: 'Assign department managers' },

  { key: 'project:create', module: 'project', description: 'Create projects' },
  { key: 'project:read', module: 'project', description: 'View projects' },
  { key: 'project:update', module: 'project', description: 'Update projects' },
  { key: 'project:delete', module: 'project', description: 'Delete projects' },
  { key: 'project:manage_members', module: 'project', description: 'Add or remove project members' },

  { key: 'task:create', module: 'task', description: 'Create tasks' },
  { key: 'task:read', module: 'task', description: 'View tasks' },
  { key: 'task:update', module: 'task', description: 'Update tasks' },
  { key: 'task:delete', module: 'task', description: 'Delete tasks' },
  { key: 'task:assign', module: 'task', description: 'Assign tasks' },
  { key: 'task:comment', module: 'task', description: 'Create, edit and delete task comments' },

  { key: 'document:upload', module: 'document', description: 'Upload documents' },
  { key: 'document:read', module: 'document', description: 'View documents' },
  { key: 'document:download', module: 'document', description: 'Download documents' },
  { key: 'document:update', module: 'document', description: 'Update document metadata' },
  { key: 'document:delete', module: 'document', description: 'Delete documents' },

  { key: 'attendance:checkin', module: 'attendance', description: 'Check in and check out' },
  { key: 'attendance:read', module: 'attendance', description: 'View attendance records' },
  { key: 'attendance:update', module: 'attendance', description: 'Update attendance records' },
  { key: 'attendance:report', module: 'attendance', description: 'View attendance reports' },

  { key: 'notification:create', module: 'notification', description: 'Create notifications' },
  { key: 'notification:read', module: 'notification', description: 'View own notifications' },
  { key: 'notification:delete', module: 'notification', description: 'Delete notifications' },

  { key: 'workflow:create', module: 'workflow', description: 'Create workflows' },
  { key: 'workflow:read', module: 'workflow', description: 'View workflows' },
  { key: 'workflow:update', module: 'workflow', description: 'Update workflows' },
  { key: 'workflow:delete', module: 'workflow', description: 'Delete workflows' },
  { key: 'workflow:execute', module: 'workflow', description: 'Execute workflows' },

  { key: 'analytics:read', module: 'analytics', description: 'View analytics' },
  { key: 'report:read', module: 'report', description: 'View reports' },
  { key: 'import:data', module: 'import', description: 'Import CSV data' },
  { key: 'export:data', module: 'export', description: 'Export CSV data' },
  { key: 'audit:read', module: 'audit', description: 'View audit and activity logs' },
  { key: 'system:read', module: 'system', description: 'View system monitoring data' },
]);

const ALL_PERMISSION_KEYS = PERMISSION_DEFINITIONS.map((permission) => permission.key);

const ORG_ADMIN_PERMISSIONS = ALL_PERMISSION_KEYS.filter(
  (key) => !['organization:create', 'organization:delete', 'system:read'].includes(key)
);

const ROLE_PERMISSIONS = Object.freeze({
  [ROLES.SUPER_ADMIN]: ['*'],
  [ROLES.ORG_ADMIN]: ORG_ADMIN_PERMISSIONS,
  [ROLES.HR_MANAGER]: [
    'organization:read', 'user:create', 'user:read', 'user:update', 'user:assign_department',
    'department:read', 'department:update', 'project:read', 'task:read',
    'document:upload', 'document:read', 'document:download', 'document:update', 'document:delete',
    'attendance:checkin', 'attendance:read', 'attendance:update', 'attendance:report',
    'notification:create', 'notification:read', 'notification:delete',
    'workflow:read', 'analytics:read', 'report:read', 'import:data', 'export:data',
  ],
  [ROLES.PROJECT_MANAGER]: [
    'organization:read', 'user:read', 'department:read',
    'project:create', 'project:read', 'project:update', 'project:delete', 'project:manage_members',
    'task:create', 'task:read', 'task:update', 'task:delete', 'task:assign', 'task:comment',
    'document:upload', 'document:read', 'document:download', 'document:update', 'document:delete',
    'attendance:checkin', 'attendance:read', 'attendance:report',
    'notification:create', 'notification:read', 'notification:delete',
    'workflow:create', 'workflow:read', 'workflow:update', 'workflow:delete', 'workflow:execute',
    'analytics:read', 'report:read', 'export:data',
  ],
  [ROLES.DEPARTMENT_MANAGER]: [
    'organization:read', 'user:read', 'department:read', 'department:update',
    'project:create', 'project:read', 'project:update', 'project:manage_members',
    'task:create', 'task:read', 'task:update', 'task:delete', 'task:assign', 'task:comment',
    'document:upload', 'document:read', 'document:download', 'document:update',
    'attendance:checkin', 'attendance:read', 'attendance:report',
    'notification:create', 'notification:read', 'notification:delete',
    'workflow:read', 'workflow:execute', 'analytics:read', 'report:read', 'export:data',
  ],
  [ROLES.TEAM_LEADER]: [
    'organization:read', 'user:read', 'department:read', 'project:read',
    'task:create', 'task:read', 'task:update', 'task:assign', 'task:comment',
    'document:upload', 'document:read', 'document:download',
    'attendance:checkin', 'attendance:read',
    'notification:read', 'workflow:read', 'analytics:read', 'report:read',
  ],
  [ROLES.EMPLOYEE]: [
    'organization:read', 'project:read', 'task:read', 'task:update', 'task:comment',
    'document:upload', 'document:read', 'document:download',
    'attendance:checkin', 'notification:read',
  ],
});

const USER_STATUS = Object.freeze({
  ACTIVE: 'active',
  INACTIVE: 'inactive',
  SUSPENDED: 'suspended',
});
const USER_STATUS_VALUES = Object.values(USER_STATUS);

const ORGANIZATION_STATUS = Object.freeze({
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
  INACTIVE: 'inactive',
});
const ORGANIZATION_STATUS_VALUES = Object.values(ORGANIZATION_STATUS);

const PROJECT_STATUS = Object.freeze({
  PLANNING: 'planning',
  ACTIVE: 'active',
  ON_HOLD: 'on_hold',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
});
const PROJECT_STATUS_VALUES = Object.values(PROJECT_STATUS);
const PROJECT_STATUS_VALUES_FINAL = [PROJECT_STATUS.COMPLETED, PROJECT_STATUS.CANCELLED];

const TASK_STATUS = Object.freeze({
  TODO: 'todo',
  IN_PROGRESS: 'in_progress',
  IN_REVIEW: 'in_review',
  DONE: 'done',
});
const TASK_STATUS_VALUES = Object.values(TASK_STATUS);

const PRIORITY = Object.freeze({
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  URGENT: 'urgent',
});
const PRIORITY_VALUES = Object.values(PRIORITY);

const ATTENDANCE_STATUS = Object.freeze({
  PRESENT: 'present',
  LATE: 'late',
  HALF_DAY: 'half_day',
  ABSENT: 'absent',
  ON_LEAVE: 'on_leave',
});
const ATTENDANCE_STATUS_VALUES = Object.values(ATTENDANCE_STATUS);

const NOTIFICATION_TYPE_VALUES = ['info', 'success', 'warning', 'error', 'task', 'project', 'attendance', 'workflow', 'system'];
const NOTIFICATION_PRIORITY_VALUES = ['low', 'normal', 'high'];
const NOTIFICATION_RELATED_MODELS = ['Task', 'Project', 'Document', 'Attendance', 'Workflow', 'User'];

const DOCUMENT_CATEGORIES = ['general', 'contract', 'invoice', 'report', 'specification', 'image', 'other'];
const DOCUMENT_VISIBILITY = ['organization', 'project', 'private'];

const WORKFLOW_STATUS = Object.freeze({
  DRAFT: 'draft',
  ACTIVE: 'active',
  INACTIVE: 'inactive',
});
const WORKFLOW_STATUS_VALUES = Object.values(WORKFLOW_STATUS);

const WORKFLOW_TRIGGER_TYPES = [
  'task.created',
  'task.assigned',
  'task.status_changed',
  'task.completed',
  'task.overdue',
  'project.created',
  'project.status_changed',
  'project.completed',
  'project.member_added',
  'attendance.checked_in',
  'attendance.checked_out',
  'user.created',
  'document.uploaded',
  'manual',
  'scheduled',
];

const WORKFLOW_ACTION_TYPES = [
  'send_notification',
  'send_email',
  'assign_task',
  'update_task_status',
  'update_task_priority',
  'update_project_status',
  'log_activity',
];

const WORKFLOW_CONDITION_OPERATORS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'contains', 'exists'];

const AUDIT_ACTIONS = Object.freeze({
  LOGIN: 'auth.login',
  LOGIN_FAILED: 'auth.login_failed',
  LOGOUT: 'auth.logout',
  REGISTER: 'auth.register',
  TOKEN_REFRESH: 'auth.token_refresh',
  PASSWORD_CHANGE: 'auth.password_change',
  PASSWORD_RESET: 'auth.password_reset',
  EMAIL_VERIFY: 'auth.email_verify',
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
});

const ENTITY_TYPES = Object.freeze({
  ORGANIZATION: 'Organization',
  USER: 'User',
  DEPARTMENT: 'Department',
  PROJECT: 'Project',
  TASK: 'Task',
  COMMENT: 'Comment',
  DOCUMENT: 'Document',
  ATTENDANCE: 'Attendance',
  NOTIFICATION: 'Notification',
  WORKFLOW: 'Workflow',
  WORKFLOW_EXECUTION: 'WorkflowExecution',
});

const SORTABLE_FIELDS = Object.freeze({
  users: ['createdAt', 'updatedAt', 'firstName', 'lastName', 'email', 'role', 'status', 'dateOfJoining'],
  departments: ['createdAt', 'updatedAt', 'name', 'code', 'status', 'budget'],
  projects: ['createdAt', 'updatedAt', 'name', 'code', 'status', 'priority', 'progress', 'startDate', 'endDate'],
  tasks: ['createdAt', 'updatedAt', 'title', 'status', 'priority', 'dueDate', 'startDate', 'completedAt'],
  documents: ['createdAt', 'updatedAt', 'title', 'originalName', 'size', 'category'],
  attendance: ['createdAt', 'updatedAt', 'date', 'checkIn', 'checkOut', 'status', 'workedMinutes'],
  notifications: ['createdAt', 'updatedAt', 'type', 'isRead', 'priority'],
  workflows: ['createdAt', 'updatedAt', 'name', 'status', 'lastExecutedAt', 'executionCount'],
  organizations: ['createdAt', 'updatedAt', 'name', 'slug', 'status'],
  auditLogs: ['createdAt', 'action', 'resource', 'success'],
  activityLogs: ['createdAt', 'action', 'entityType'],
});

const MAX_PAGE_SIZE = 100;

module.exports = {
  ROLES,
  ROLE_VALUES,
  ROLE_LABELS,
  PERMISSION_DEFINITIONS,
  ALL_PERMISSION_KEYS,
  ROLE_PERMISSIONS,
  USER_STATUS,
  USER_STATUS_VALUES,
  ORGANIZATION_STATUS,
  ORGANIZATION_STATUS_VALUES,
  PROJECT_STATUS,
  PROJECT_STATUS_VALUES,
  PROJECT_STATUS_VALUES_FINAL,
  TASK_STATUS,
  TASK_STATUS_VALUES,
  PRIORITY,
  PRIORITY_VALUES,
  ATTENDANCE_STATUS,
  ATTENDANCE_STATUS_VALUES,
  NOTIFICATION_TYPE_VALUES,
  NOTIFICATION_PRIORITY_VALUES,
  NOTIFICATION_RELATED_MODELS,
  DOCUMENT_CATEGORIES,
  DOCUMENT_VISIBILITY,
  WORKFLOW_STATUS,
  WORKFLOW_STATUS_VALUES,
  WORKFLOW_TRIGGER_TYPES,
  WORKFLOW_ACTION_TYPES,
  WORKFLOW_CONDITION_OPERATORS,
  AUDIT_ACTIONS,
  ENTITY_TYPES,
  SORTABLE_FIELDS,
  MAX_PAGE_SIZE,
};
