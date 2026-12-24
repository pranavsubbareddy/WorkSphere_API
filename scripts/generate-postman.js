/**
 * Generates postman/WorkSphere.postman_collection.json from the API route map.
 * Run: node scripts/generate-postman.js
 */
const fs = require('fs');
const path = require('path');

const AUTH_TEST = `const d = pm.response.json().data || {};
if (d.accessToken) { pm.collectionVariables.set('accessToken', d.accessToken); }
if (d.refreshToken) { pm.collectionVariables.set('refreshToken', d.refreshToken); }
if (d.organization && d.organization.id) { pm.collectionVariables.set('organizationId', d.organization.id); }
if (d.user && d.user._id && !pm.collectionVariables.get('userId')) { pm.collectionVariables.set('userId', d.user._id); }`;

const saveTest = (variable) => `const d = pm.response.json().data;
if (d && d._id) { pm.collectionVariables.set('${variable}', d._id); }`;

function urlWithQuery(urlPath, query) {
  if (!query) return `{{baseUrl}}${urlPath}`;
  const entries = Object.entries(query);
  if (!entries.length) return `{{baseUrl}}${urlPath}`;
  const qs = entries.map(([key, value]) => `${key}=${value}`).join('&');
  return `{{baseUrl}}${urlPath}?${qs}`;
}

function makeRequest(folder, def) {
  const { name, method, path: p, body, query, noauth, save, formdata, description, tests } = def;
  const request = {
    name,
    request: {
      method,
      header: [],
      url: urlWithQuery(p, query),
      description: description || '',
    },
    event: [],
  };

  if (body !== undefined) {
    request.request.header.push({ key: 'Content-Type', value: 'application/json' });
    request.request.body = {
      mode: 'raw',
      raw: JSON.stringify(body, null, 2),
      options: { raw: { language: 'json' } },
    };
  }

  if (formdata) {
    request.request.body = {
      mode: 'formdata',
      formdata: formdata.map((field) => (field.type === 'file'
        ? { key: field.key, type: 'file', src: [], description: field.description || '' }
        : { key: field.key, value: field.value, type: 'text', description: field.description || '' })),
    };
  }

  if (noauth) {
    request.request.auth = { type: 'noauth' };
  }

  const scripts = [AUTH_TEST, tests, save ? saveTest(save) : null].filter(Boolean);
  // Only attach the auth-token script to auth endpoints; entity requests only save their id.
  const finalScripts = def.authScript ? [AUTH_TEST] : [save ? saveTest(save) : null, tests].filter(Boolean);
  if (finalScripts.length) {
    request.event.push({
      listen: 'test',
      script: { type: 'text/javascript', exec: finalScripts.join('\n').split('\n') },
    });
  }

  return request;
}

function folder(name, description, items) {
  return {
    name,
    description,
    item: items.map((item) => makeRequest(name, item)),
  };
}

const sampleTaskBody = {
  project: '{{projectId}}',
  title: 'Implement login page',
  description: 'Create the login page and connect it to /auth/login',
  assignee: '{{userId}}',
  priority: 'high',
  dueDate: '2026-12-31T00:00:00.000Z',
  estimatedHours: 6,
  tags: ['frontend'],
};

const collection = {
  info: {
    name: 'WorkSphere API',
    description:
      'Enterprise Resource & Workflow Management System - complete REST API collection. ' +
      'Run Auth > Login (or Auth > Register) first to populate accessToken and refreshToken. ' +
      'Create an organization, user, department, project, task, etc. in order so the id variables are populated. ' +
      'For super admin requests, log in with the SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD values from .env.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{accessToken}}', type: 'string' }] },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:3000/api/v1' },
    { key: 'accessToken', value: '' },
    { key: 'refreshToken', value: '' },
    { key: 'organizationId', value: '' },
    { key: 'userId', value: '' },
    { key: 'departmentId', value: '' },
    { key: 'projectId', value: '' },
    { key: 'taskId', value: '' },
    { key: 'commentId', value: '' },
    { key: 'documentId', value: '' },
    { key: 'attendanceId', value: '' },
    { key: 'notificationId', value: '' },
    { key: 'workflowId', value: '' },
    { key: 'executionId', value: '' },
    { key: 'auditLogId', value: '' },
  ],
  item: [
    folder('System', 'Health, monitoring, database status and logs', [
      { name: 'Health Check', method: 'GET', path: '/system/health', noauth: true },
      { name: 'System Status', method: 'GET', path: '/system/status' },
      { name: 'Database Status', method: 'GET', path: '/system/database-status' },
      { name: 'System Logs', method: 'GET', path: '/system/logs', query: { level: 'app', lines: 50 } },
    ]),
    folder('Auth', 'Registration, login, tokens, password and email verification', [
      {
        name: 'Register Organization + Admin',
        method: 'POST',
        path: '/auth/register',
        noauth: true,
        authScript: true,
        body: {
          firstName: 'Org',
          lastName: 'Admin',
          email: 'admin@example.com',
          password: 'Password123',
          organizationName: 'Example Corp',
        },
      },
      {
        name: 'Login',
        method: 'POST',
        path: '/auth/login',
        noauth: true,
        authScript: true,
        body: { email: 'admin@example.com', password: 'Password123' },
      },
      { name: 'Logout', method: 'POST', path: '/auth/logout', body: { refreshToken: '{{refreshToken}}' } },
      { name: 'Refresh Token', method: 'POST', path: '/auth/refresh-token', noauth: true, authScript: true, body: { refreshToken: '{{refreshToken}}' } },
      { name: 'Forgot Password', method: 'POST', path: '/auth/forgot-password', noauth: true, body: { email: 'admin@example.com' } },
      { name: 'Reset Password', method: 'POST', path: '/auth/reset-password', noauth: true, body: { token: 'reset-token-from-email', password: 'NewPassword123' } },
      { name: 'Change Password', method: 'POST', path: '/auth/change-password', body: { currentPassword: 'Password123', newPassword: 'NewPassword123' } },
      { name: 'Verify Email', method: 'POST', path: '/auth/verify-email', noauth: true, body: { token: 'verification-token-from-email' } },
      { name: 'Resend Verification Email', method: 'POST', path: '/auth/resend-verification' },
      { name: 'Current User (Me)', method: 'GET', path: '/auth/me' },
    ]),
    folder('Organizations', 'Organization management and settings (super admin / org admin)', [
      {
        name: 'Create Organization',
        method: 'POST',
        path: '/organizations',
        save: 'organizationId',
        body: { name: 'Example Corp', email: 'contact@example.com', website: 'https://example.com', industry: 'Technology' },
      },
      { name: 'List Organizations', method: 'GET', path: '/organizations', query: { page: 1, limit: 10 } },
      { name: 'Get Organization', method: 'GET', path: '/organizations/{{organizationId}}' },
      { name: 'Update Organization', method: 'PATCH', path: '/organizations/{{organizationId}}', body: { phone: '9876543210', city: 'Hyderabad' } },
      { name: 'Delete Organization', method: 'DELETE', path: '/organizations/{{organizationId}}' },
      { name: 'Get Organization Settings', method: 'GET', path: '/organizations/{{organizationId}}/settings' },
      {
        name: 'Update Organization Settings',
        method: 'PATCH',
        path: '/organizations/{{organizationId}}/settings',
        body: { timezone: 'Asia/Kolkata', lateGraceMinutes: 15, workingHours: { start: '09:00', end: '18:00' }, allowSelfRegistration: true },
      },
    ]),
    folder('Users', 'Employee management, role/department assignment and user activity', [
      {
        name: 'Create User',
        method: 'POST',
        path: '/users',
        save: 'userId',
        body: {
          firstName: 'Jane',
          lastName: 'Doe',
          email: 'jane@example.com',
          password: 'Password123',
          role: 'employee',
          department: '{{departmentId}}',
          designation: 'Software Engineer',
          employeeId: 'EMP-001',
        },
      },
      { name: 'List Users', method: 'GET', path: '/users', query: { page: 1, limit: 10, sortBy: 'createdAt', sortOrder: 'desc' } },
      { name: 'Get User', method: 'GET', path: '/users/{{userId}}' },
      { name: 'Update User', method: 'PATCH', path: '/users/{{userId}}', body: { designation: 'Senior Software Engineer', phone: '9999999999' } },
      { name: 'Delete User', method: 'DELETE', path: '/users/{{userId}}' },
      { name: 'Assign Role', method: 'PATCH', path: '/users/{{userId}}/role', body: { role: 'project_manager' } },
      { name: 'Update Status', method: 'PATCH', path: '/users/{{userId}}/status', body: { status: 'active' } },
      { name: 'Assign Department', method: 'PATCH', path: '/users/{{userId}}/department', body: { department: '{{departmentId}}' } },
      { name: 'Get User Projects', method: 'GET', path: '/users/{{userId}}/projects' },
      { name: 'Get User Tasks', method: 'GET', path: '/users/{{userId}}/tasks' },
      { name: 'Get User Activity', method: 'GET', path: '/users/{{userId}}/activity' },
    ]),
    folder('Departments', 'Department CRUD, manager assignment and statistics', [
      {
        name: 'Create Department',
        method: 'POST',
        path: '/departments',
        save: 'departmentId',
        body: { name: 'Engineering', code: 'ENG', description: 'Product engineering', budget: 100000, location: 'Hyderabad' },
      },
      { name: 'List Departments', method: 'GET', path: '/departments', query: { page: 1, limit: 10 } },
      { name: 'Get Department', method: 'GET', path: '/departments/{{departmentId}}' },
      { name: 'Update Department', method: 'PATCH', path: '/departments/{{departmentId}}', body: { description: 'Platform engineering', budget: 150000 } },
      { name: 'Delete Department', method: 'DELETE', path: '/departments/{{departmentId}}' },
      { name: 'Assign Manager', method: 'PATCH', path: '/departments/{{departmentId}}/manager', body: { manager: '{{userId}}' } },
      { name: 'Get Department Employees', method: 'GET', path: '/departments/{{departmentId}}/employees' },
      { name: 'Get Department Projects', method: 'GET', path: '/departments/{{departmentId}}/projects' },
      { name: 'Get Department Statistics', method: 'GET', path: '/departments/{{departmentId}}/statistics' },
    ]),
    folder('Projects', 'Projects, members, status, tasks, documents and activity', [
      {
        name: 'Create Project',
        method: 'POST',
        path: '/projects',
        save: 'projectId',
        body: {
          name: 'WorkSphere Platform',
          code: 'WS',
          description: 'Enterprise resource and workflow management platform',
          manager: '{{userId}}',
          department: '{{departmentId}}',
          members: ['{{userId}}'],
          status: 'planning',
          priority: 'high',
          startDate: '2026-01-01',
          endDate: '2026-12-31',
          budget: 50000,
        },
      },
      { name: 'List Projects', method: 'GET', path: '/projects', query: { page: 1, limit: 10 } },
      { name: 'Get Project', method: 'GET', path: '/projects/{{projectId}}' },
      { name: 'Update Project', method: 'PATCH', path: '/projects/{{projectId}}', body: { description: 'Updated description', priority: 'urgent' } },
      { name: 'Delete Project', method: 'DELETE', path: '/projects/{{projectId}}' },
      { name: 'Update Project Status', method: 'PATCH', path: '/projects/{{projectId}}/status', body: { status: 'active' } },
      { name: 'Add Project Member', method: 'POST', path: '/projects/{{projectId}}/members', body: { userId: '{{userId}}' } },
      { name: 'Remove Project Member', method: 'DELETE', path: '/projects/{{projectId}}/members/{{userId}}' },
      { name: 'Get Project Members', method: 'GET', path: '/projects/{{projectId}}/members' },
      { name: 'Get Project Tasks', method: 'GET', path: '/projects/{{projectId}}/tasks' },
      { name: 'Get Project Activity', method: 'GET', path: '/projects/{{projectId}}/activity' },
      { name: 'Get Project Documents', method: 'GET', path: '/projects/{{projectId}}/documents' },
    ]),
    folder('Tasks', 'Tasks, assignment, status, priorities, comments and activity', [
      { name: 'Create Task', method: 'POST', path: '/tasks', save: 'taskId', body: sampleTaskBody },
      { name: 'List Tasks', method: 'GET', path: '/tasks', query: { page: 1, limit: 10, status: 'todo' } },
      { name: 'Get Task', method: 'GET', path: '/tasks/{{taskId}}' },
      { name: 'Update Task', method: 'PATCH', path: '/tasks/{{taskId}}', body: { description: 'Updated task description', loggedHours: 2 } },
      { name: 'Delete Task', method: 'DELETE', path: '/tasks/{{taskId}}' },
      { name: 'Update Task Status', method: 'PATCH', path: '/tasks/{{taskId}}/status', body: { status: 'in_progress' } },
      { name: 'Assign Task', method: 'PATCH', path: '/tasks/{{taskId}}/assign', body: { assignee: '{{userId}}' } },
      { name: 'Update Task Priority', method: 'PATCH', path: '/tasks/{{taskId}}/priority', body: { priority: 'urgent' } },
      { name: 'Create Comment', method: 'POST', path: '/tasks/{{taskId}}/comments', save: 'commentId', body: { content: 'Started working on this task.' } },
      { name: 'List Comments', method: 'GET', path: '/tasks/{{taskId}}/comments' },
      { name: 'Update Comment', method: 'PATCH', path: '/tasks/{{taskId}}/comments/{{commentId}}', body: { content: 'Updated comment.' } },
      { name: 'Delete Comment', method: 'DELETE', path: '/tasks/{{taskId}}/comments/{{commentId}}' },
      { name: 'Get Task Activity', method: 'GET', path: '/tasks/{{taskId}}/activity' },
    ]),
    folder('Documents', 'Secure file upload, metadata, download and deletion', [
      {
        name: 'Upload Document',
        method: 'POST',
        path: '/documents/upload',
        save: 'documentId',
        formdata: [
          { key: 'title', value: 'Project Specification', type: 'text' },
          { key: 'project', value: '{{projectId}}', type: 'text' },
          { key: 'category', value: 'specification', type: 'text' },
          { key: 'visibility', value: 'project', type: 'text' },
          { key: 'file', type: 'file', description: 'Select a PDF/DOCX/XLSX/TXT/PNG/JPEG file (max 10 MB)' },
        ],
      },
      { name: 'List Documents', method: 'GET', path: '/documents', query: { page: 1, limit: 10 } },
      { name: 'Get Document', method: 'GET', path: '/documents/{{documentId}}' },
      { name: 'Download Document', method: 'GET', path: '/documents/{{documentId}}/download' },
      { name: 'Update Document', method: 'PATCH', path: '/documents/{{documentId}}', body: { title: 'Renamed Specification', description: 'Updated metadata' } },
      { name: 'Delete Document', method: 'DELETE', path: '/documents/{{documentId}}' },
    ]),
    folder('Attendance', 'Check-in, check-out, records and reports', [
      { name: 'Check In', method: 'POST', path: '/attendance/check-in', save: 'attendanceId', body: { location: 'Office', notes: 'Starting the day' } },
      { name: 'Check Out', method: 'POST', path: '/attendance/check-out', body: { notes: 'Finished for the day' } },
      { name: 'List Attendance', method: 'GET', path: '/attendance', query: { page: 1, limit: 10 } },
      { name: 'My Attendance', method: 'GET', path: '/attendance/me', query: { page: 1, limit: 10 } },
      { name: 'Get Attendance Record', method: 'GET', path: '/attendance/{{attendanceId}}' },
      { name: 'Update Attendance', method: 'PATCH', path: '/attendance/{{attendanceId}}', body: { status: 'present', notes: 'Regularized by admin', isRegularized: true } },
      { name: 'Daily Report', method: 'GET', path: '/attendance/reports/daily', query: { date: '2026-12-24' } },
      { name: 'Monthly Report', method: 'GET', path: '/attendance/reports/monthly', query: { month: '2026-12' } },
      { name: 'Employee Attendance', method: 'GET', path: '/attendance/employee/{{userId}}', query: { page: 1, limit: 10 } },
    ]),
    folder('Notifications', 'User notifications and read status', [
      {
        name: 'Create Notification',
        method: 'POST',
        path: '/notifications',
        save: 'notificationId',
        body: { recipient: '{{userId}}', title: 'Welcome', message: 'Welcome to WorkSphere!', type: 'info', priority: 'normal' },
      },
      { name: 'List Notifications', method: 'GET', path: '/notifications', query: { page: 1, limit: 10 } },
      { name: 'Unread Notifications', method: 'GET', path: '/notifications/unread' },
      { name: 'Get Notification', method: 'GET', path: '/notifications/{{notificationId}}' },
      { name: 'Mark As Read', method: 'PATCH', path: '/notifications/{{notificationId}}/read' },
      { name: 'Mark All As Read', method: 'PATCH', path: '/notifications/read-all' },
      { name: 'Delete Notification', method: 'DELETE', path: '/notifications/{{notificationId}}' },
    ]),
    folder('Workflows', 'Automation rules, activation, execution and history', [
      {
        name: 'Create Workflow',
        method: 'POST',
        path: '/workflows',
        save: 'workflowId',
        body: {
          name: 'Urgent Task Workflow',
          description: 'Notify the assignee when an urgent task changes status',
          trigger: {
            type: 'task.status_changed',
            conditions: [{ field: 'task.priority', operator: 'eq', value: 'urgent' }],
          },
          actions: [
            {
              type: 'send_notification',
              order: 0,
              config: {
                recipientField: 'task.assignee',
                title: 'Urgent task update',
                message: 'Task {{task.title}} is now {{task.status}}',
                type: 'task',
              },
            },
          ],
        },
      },
      { name: 'List Workflows', method: 'GET', path: '/workflows', query: { page: 1, limit: 10 } },
      { name: 'Get Workflow', method: 'GET', path: '/workflows/{{workflowId}}' },
      { name: 'Update Workflow', method: 'PATCH', path: '/workflows/{{workflowId}}', body: { description: 'Updated workflow description' } },
      { name: 'Delete Workflow', method: 'DELETE', path: '/workflows/{{workflowId}}' },
      { name: 'Activate Workflow', method: 'POST', path: '/workflows/{{workflowId}}/activate' },
      { name: 'Deactivate Workflow', method: 'POST', path: '/workflows/{{workflowId}}/deactivate' },
      {
        name: 'Execute Workflow (manual)',
        method: 'POST',
        path: '/workflows/{{workflowId}}/execute',
        save: 'executionId',
        body: { entityType: 'Task', entityId: '{{taskId}}', input: { reason: 'manual run' } },
      },
      { name: 'List Executions', method: 'GET', path: '/workflows/{{workflowId}}/executions', query: { page: 1, limit: 10 } },
      { name: 'Get Execution', method: 'GET', path: '/workflows/{{workflowId}}/executions/{{executionId}}' },
    ]),
    folder('Analytics', 'Aggregation-based analytics and dashboards', [
      { name: 'Dashboard', method: 'GET', path: '/analytics/dashboard' },
      { name: 'Employee Analytics', method: 'GET', path: '/analytics/employees' },
      { name: 'Department Analytics', method: 'GET', path: '/analytics/departments' },
      { name: 'Project Analytics', method: 'GET', path: '/analytics/projects' },
      { name: 'Task Analytics', method: 'GET', path: '/analytics/tasks' },
      { name: 'Attendance Analytics', method: 'GET', path: '/analytics/attendance' },
      { name: 'Workflow Analytics', method: 'GET', path: '/analytics/workflows' },
    ]),
    folder('Reports', 'Reports with summaries, filters and CSV output (add ?format=csv)', [
      { name: 'Employee Report', method: 'GET', path: '/reports/employees', query: { format: 'json', page: 1, limit: 50 } },
      { name: 'Department Report', method: 'GET', path: '/reports/departments', query: { format: 'json' } },
      { name: 'Project Report', method: 'GET', path: '/reports/projects', query: { format: 'json' } },
      { name: 'Task Report', method: 'GET', path: '/reports/tasks', query: { format: 'json' } },
      { name: 'Attendance Report', method: 'GET', path: '/reports/attendance', query: { format: 'json' } },
      { name: 'Workflow Report', method: 'GET', path: '/reports/workflows', query: { format: 'json' } },
    ]),
    folder('Import', 'CSV import with streaming, duplicate detection and row errors', [
      {
        name: 'Import Employees',
        method: 'POST',
        path: '/import/employees',
        formdata: [{ key: 'file', type: 'file', description: 'CSV file with columns: firstName,lastName,email,role,department,designation' }],
      },
      {
        name: 'Import Departments',
        method: 'POST',
        path: '/import/departments',
        formdata: [{ key: 'file', type: 'file', description: 'CSV file with columns: name,code,description,manager_email,status,location,budget' }],
      },
      {
        name: 'Import Projects',
        method: 'POST',
        path: '/import/projects',
        formdata: [{ key: 'file', type: 'file', description: 'CSV file with columns: name,code,manager_email,department,status,priority,start_date,end_date,budget,member_emails' }],
      },
      {
        name: 'Import Tasks',
        method: 'POST',
        path: '/import/tasks',
        formdata: [{ key: 'file', type: 'file', description: 'CSV file with columns: project_code,title,description,assignee_email,status,priority,start_date,due_date,estimated_hours,tags' }],
      },
    ]),
    folder('Export', 'Streamed CSV exports', [
      { name: 'Export Employees', method: 'GET', path: '/export/employees' },
      { name: 'Export Departments', method: 'GET', path: '/export/departments' },
      { name: 'Export Projects', method: 'GET', path: '/export/projects' },
      { name: 'Export Tasks', method: 'GET', path: '/export/tasks' },
      { name: 'Export Attendance', method: 'GET', path: '/export/attendance' },
    ]),
    folder('Audit Logs', 'Audit logs and entity activity logs', [
      { name: 'List Audit Logs', method: 'GET', path: '/audit-logs', query: { page: 1, limit: 10 }, save: 'auditLogId' },
      { name: 'Get Audit Log', method: 'GET', path: '/audit-logs/{{auditLogId}}' },
      { name: 'List Activity Logs', method: 'GET', path: '/activity-logs', query: { page: 1, limit: 10 } },
      { name: 'User Audit Logs', method: 'GET', path: '/users/{{userId}}/audit-logs', query: { page: 1, limit: 10 } },
    ]),
  ],
};

let totalRequests = 0;
for (const f of collection.item) totalRequests += f.item.length;

const outputDir = path.join(__dirname, '..', 'postman');
fs.mkdirSync(outputDir, { recursive: true });
const outputPath = path.join(outputDir, 'WorkSphere.postman_collection.json');
fs.writeFileSync(outputPath, JSON.stringify(collection, null, 2));
console.log(`Postman collection written to ${outputPath} (${collection.item.length} folders, ${totalRequests} requests)`);
