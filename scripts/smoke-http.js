#!/usr/bin/env node
/**
 * End-to-end HTTP smoke test against a running WorkSphere API and a real MongoDB database.
 * Usage: node scripts/smoke-http.js
 * Optional: SMOKE_BASE_URL=http://127.0.0.1:3000/api/v1
 */
const { config } = require('../src/config/environment');

const baseUrl = (process.env.SMOKE_BASE_URL || `http://127.0.0.1:${config.port}${config.apiPrefix}`).replace(/\/$/, '');

let passed = 0;

function assert(condition, label, detail = '') {
  if (!condition) {
    throw new Error(`Assertion failed: ${label}${detail ? ` (${detail})` : ''}`);
  }
  passed += 1;
  console.log(`PASS ${label}`);
}

async function api(method, path, { token, json, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (form) {
    body = form;
  } else if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  const response = await fetch(`${baseUrl}${path}`, { method, headers, body });
  const contentType = response.headers.get('content-type') || '';
  let payload;
  let text = '';
  if (contentType.includes('application/json')) {
    payload = await response.json();
  } else {
    text = await response.text();
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  return { status: response.status, headers: response.headers, body: payload, text };
}

async function expectStatus(res, expected, label) {
  if (res.status !== expected) {
    const detail = res.body ? JSON.stringify(res.body).slice(0, 800) : res.text.slice(0, 800);
    throw new Error(`${label} failed: expected HTTP ${expected}, got ${res.status}. ${detail}`);
  }
  passed += 1;
  console.log(`PASS ${label} (HTTP ${res.status})`);
  return res;
}

async function main() {
  const unique = Date.now().toString(36);
  const adminEmail = `smoke.admin.${unique}@example.test`;
  const employeeEmail = `smoke.employee.${unique}@example.test`;
  const password = 'SmokePass123!';
  const orgName = `Smoke Org ${unique}`;

  let superToken = null;
  let organizationId = null;
  let organizationDeleted = false;

  try {
    console.log(`Smoke target: ${baseUrl}`);

    const health = await api('GET', '/system/health');
    await expectStatus(health, 200, 'Health check');
    assert(health.body?.data?.database === 'connected', 'Health check reports database connected');

    const superLogin = await api('POST', '/auth/login', {
      json: { email: config.superAdmin.email, password: config.superAdmin.password },
    });
    await expectStatus(superLogin, 200, 'Super admin login');
    superToken = superLogin.body.data.accessToken;
    let superRefresh = superLogin.body.data.refreshToken;
    assert(Boolean(superToken), 'Super admin access token returned');

    const superMe = await api('GET', '/auth/me', { token: superToken });
    await expectStatus(superMe, 200, 'Super admin profile');
    assert(superMe.body.data.user.role === 'super_admin', 'Super admin role confirmed');

    const dbStatus = await api('GET', '/system/database-status', { token: superToken });
    await expectStatus(dbStatus, 200, 'Database status');
    assert(dbStatus.body.data.connected === true, 'Database status reports connected');
    console.log(`INFO database=${dbStatus.body.data.databaseName} host=${dbStatus.body.data.host} transactionSupport=${dbStatus.body.data.transactionSupport}`);

    const refreshed = await api('POST', '/auth/refresh-token', { json: { refreshToken: superRefresh } });
    await expectStatus(refreshed, 200, 'Refresh token rotation');
    superToken = refreshed.body.data.accessToken;
    superRefresh = refreshed.body.data.refreshToken;
    assert(superRefresh !== superLogin.body.data.refreshToken, 'Refresh token rotated');

    const register = await api('POST', '/auth/register', {
      json: {
        firstName: 'Smoke',
        lastName: 'Admin',
        email: adminEmail,
        password,
        organizationName: orgName,
      },
    });
    await expectStatus(register, 201, 'Register organization and org admin');
    organizationId = register.body.data.organization.id || register.body.data.organization._id;
    let adminToken = register.body.data.accessToken;
    assert(register.body.data.user.role === 'org_admin', 'Registered user is org_admin');
    assert(Boolean(organizationId), 'Organization created');

    const adminMe = await api('GET', '/auth/me', { token: adminToken });
    await expectStatus(adminMe, 200, 'Org admin profile');
    const adminMeOrg = adminMe.body.data.user.organization;
    const adminMeOrgId = typeof adminMeOrg === 'string' ? adminMeOrg : adminMeOrg?.id || adminMeOrg?._id;
    assert(adminMeOrgId === organizationId, 'Org admin bound to created organization');

    const settings = await api('GET', `/organizations/${organizationId}/settings`, { token: adminToken });
    await expectStatus(settings, 200, 'Get organization settings');

    const updatedSettings = await api('PATCH', `/organizations/${organizationId}/settings`, {
      token: adminToken,
      json: { lateGraceMinutes: 10 },
    });
    await expectStatus(updatedSettings, 200, 'Update organization settings');

    const department = await api('POST', '/departments', {
      token: adminToken,
      json: { name: 'Engineering', code: 'ENG' },
    });
    await expectStatus(department, 201, 'Create department');
    const departmentId = department.body.data._id;

    const employee = await api('POST', '/users', {
      token: adminToken,
      json: {
        firstName: 'Smoke',
        lastName: 'Employee',
        email: employeeEmail,
        password,
        role: 'employee',
        department: departmentId,
        designation: 'QA',
      },
    });
    await expectStatus(employee, 201, 'Create employee');
    const employeeId = employee.body.data._id;

    const employeeLogin = await api('POST', '/auth/login', {
      json: { email: employeeEmail, password },
    });
    await expectStatus(employeeLogin, 200, 'Employee login');
    const employeeToken = employeeLogin.body.data.accessToken;
    const employeeRefresh = employeeLogin.body.data.refreshToken;
    assert(Boolean(employeeToken), 'Employee access token returned');

    const project = await api('POST', '/projects', {
      token: adminToken,
      json: {
        name: 'Smoke Project',
        code: 'SMK1',
        department: departmentId,
        members: [employeeId],
        priority: 'high',
      },
    });
    await expectStatus(project, 201, 'Create project');
    const projectId = project.body.data._id;

    const projectDetails = await api('GET', `/projects/${projectId}`, { token: adminToken });
    await expectStatus(projectDetails, 200, 'Get project details');

    const task = await api('POST', '/tasks', {
      token: adminToken,
      json: {
        project: projectId,
        title: 'Smoke Task',
        assignee: employeeId,
        priority: 'urgent',
        dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      },
    });
    await expectStatus(task, 201, 'Create task');
    const taskId = task.body.data._id;

    const comment = await api('POST', `/tasks/${taskId}/comments`, {
      token: employeeToken,
      json: { content: 'Smoke comment from employee' },
    });
    await expectStatus(comment, 201, 'Employee adds task comment');

    const assigned = await api('PATCH', `/tasks/${taskId}/assign`, {
      token: adminToken,
      json: { assignee: employeeId },
    });
    await expectStatus(assigned, 200, 'Assign task');

    const inProgress = await api('PATCH', `/tasks/${taskId}/status`, {
      token: employeeToken,
      json: { status: 'in_progress' },
    });
    await expectStatus(inProgress, 200, 'Employee starts task');

    const done = await api('PATCH', `/tasks/${taskId}/status`, {
      token: employeeToken,
      json: { status: 'done' },
    });
    await expectStatus(done, 200, 'Employee completes task');
    assert(done.body.data.status === 'done', 'Task status saved as done');

    const checkIn = await api('POST', '/attendance/check-in', {
      token: employeeToken,
      json: { location: 'Office' },
    });
    await expectStatus(checkIn, 201, 'Employee check-in');

    const checkOut = await api('POST', '/attendance/check-out', {
      token: employeeToken,
      json: { notes: 'Smoke checkout' },
    });
    await expectStatus(checkOut, 200, 'Employee check-out');
    assert(typeof checkOut.body.data.workedMinutes === 'number', 'Worked minutes calculated');

    const myAttendance = await api('GET', '/attendance/me', { token: employeeToken });
    await expectStatus(myAttendance, 200, 'Employee attendance list');
    assert(Array.isArray(myAttendance.body.data) && myAttendance.body.data.length >= 1, 'Attendance record listed');

    const dailyReport = await api('GET', '/attendance/reports/daily', { token: adminToken });
    await expectStatus(dailyReport, 200, 'Daily attendance report');
    assert(dailyReport.body.data.summary.totalRecords >= 1, 'Daily report includes attendance record');

    const monthlyReport = await api('GET', '/attendance/reports/monthly', { token: adminToken });
    await expectStatus(monthlyReport, 200, 'Monthly attendance report');
    assert(Array.isArray(monthlyReport.body.data.employees) && monthlyReport.body.data.employees.length >= 1, 'Monthly report includes employee');

    const notification = await api('POST', '/notifications', {
      token: adminToken,
      json: {
        recipient: employeeId,
        title: 'Smoke notice',
        message: 'Hello from the HTTP smoke test',
        type: 'info',
      },
    });
    await expectStatus(notification, 201, 'Create notification');
    const notificationId = notification.body.data._id;

    const notifications = await api('GET', '/notifications', { token: employeeToken });
    await expectStatus(notifications, 200, 'Employee lists notifications');
    assert(notifications.body.data.some((item) => item._id === notificationId), 'Notification delivered to recipient');

    const readNotification = await api('PATCH', `/notifications/${notificationId}/read`, { token: employeeToken });
    await expectStatus(readNotification, 200, 'Mark notification read');
    assert(readNotification.body.data.isRead === true, 'Notification marked as read');

    const workflow = await api('POST', '/workflows', {
      token: adminToken,
      json: {
        name: 'Smoke Workflow',
        description: 'Manual workflow created by the HTTP smoke test',
        trigger: { type: 'manual' },
        actions: [
          {
            type: 'send_notification',
            order: 0,
            config: {
              recipientField: 'task.assignee',
              title: 'Smoke workflow alert',
              message: 'Task {{task.title}} reached {{task.status}}',
              type: 'task',
            },
          },
          { type: 'log_activity', order: 1, config: { description: 'Smoke workflow ran for {{task.title}}' } },
        ],
      },
    });
    await expectStatus(workflow, 201, 'Create workflow');
    const workflowId = workflow.body.data._id;
    assert(workflow.body.data.status === 'draft', 'Workflow starts as draft');

    const activated = await api('POST', `/workflows/${workflowId}/activate`, { token: adminToken });
    await expectStatus(activated, 200, 'Activate workflow');
    assert(activated.body.data.status === 'active', 'Workflow is active');

    const execution = await api('POST', `/workflows/${workflowId}/execute`, {
      token: adminToken,
      json: { entityType: 'Task', entityId: taskId, input: { reason: 'smoke' } },
    });
    await expectStatus(execution, 201, 'Execute workflow manually');
    assert(execution.body.data.status === 'success', 'Workflow execution succeeded');
    assert(execution.body.data.steps.length === 2, 'Workflow ran both actions');

    const executions = await api('GET', `/workflows/${workflowId}/executions`, { token: adminToken });
    await expectStatus(executions, 200, 'Workflow execution history');
    assert(executions.body.data.length >= 1, 'Execution history contains the run');

    const executionDetail = await api('GET', `/workflows/${workflowId}/executions/${execution.body.data._id}`, { token: adminToken });
    await expectStatus(executionDetail, 200, 'Workflow execution details');

    const uploadForm = new FormData();
    uploadForm.append('title', 'Smoke Notes');
    uploadForm.append('project', projectId);
    uploadForm.append('category', 'specification');
    uploadForm.append('file', new Blob(['smoke document content'], { type: 'text/plain' }), 'smoke.txt');
    const upload = await api('POST', '/documents/upload', { token: adminToken, form: uploadForm });
    await expectStatus(upload, 201, 'Upload project document');
    const documentId = upload.body.data._id;

    const download = await api('GET', `/documents/${documentId}/download`, { token: employeeToken });
    await expectStatus(download, 200, 'Employee downloads project document');
    assert(download.text === 'smoke document content', 'Downloaded document content matches');

    const deleteDocument = await api('DELETE', `/documents/${documentId}`, { token: adminToken });
    await expectStatus(deleteDocument, 200, 'Delete document');

    const importForm = new FormData();
    importForm.append('file', new Blob(['name,code\nSales,SAL\n'], { type: 'text/csv' }), 'departments.csv');
    const imported = await api('POST', '/import/departments', { token: adminToken, form: importForm });
    await expectStatus(imported, 200, 'Import departments from CSV');
    assert(imported.body.data.totalRows === 1 && imported.body.data.created === 1 && imported.body.data.failed === 0, 'Import created one department');

    const dashboard = await api('GET', '/analytics/dashboard', { token: adminToken });
    await expectStatus(dashboard, 200, 'Analytics dashboard');
    assert(dashboard.body.data.projects.total >= 1 && dashboard.body.data.tasks.total >= 1, 'Dashboard reflects created data');

    const tasksAnalytics = await api('GET', '/analytics/tasks', { token: adminToken });
    await expectStatus(tasksAnalytics, 200, 'Task analytics');

    const tasksReport = await api('GET', '/reports/tasks', { token: adminToken });
    await expectStatus(tasksReport, 200, 'Tasks report JSON');
    assert(tasksReport.body.data.summary.total >= 1 && Array.isArray(tasksReport.body.data.records), 'Report contains created task');

    const tasksReportCsv = await api('GET', '/reports/tasks?format=csv', { token: adminToken });
    await expectStatus(tasksReportCsv, 200, 'Tasks report CSV');
    assert((tasksReportCsv.headers.get('content-type') || '').includes('text/csv'), 'Report CSV content type is text/csv');
    assert(tasksReportCsv.text.includes('Smoke Task'), 'Report CSV contains task data');

    const tasksExport = await api('GET', '/export/tasks', { token: adminToken });
    await expectStatus(tasksExport, 200, 'Export tasks CSV');
    assert((tasksExport.headers.get('content-type') || '').includes('text/csv'), 'Export content type is text/csv');
    assert(tasksExport.text.includes('Smoke Task'), 'Export CSV contains task data');

    const auditLogs = await api('GET', '/audit-logs?limit=5', { token: adminToken });
    await expectStatus(auditLogs, 200, 'Audit logs');
    assert(Array.isArray(auditLogs.body.data) && auditLogs.body.data.length >= 1, 'Audit log entries exist');

    const activityLogs = await api('GET', '/activity-logs?limit=5', { token: adminToken });
    await expectStatus(activityLogs, 200, 'Activity logs');
    assert(Array.isArray(activityLogs.body.data) && activityLogs.body.data.length >= 1, 'Activity log entries exist');

    const logout = await api('POST', '/auth/logout', {
      token: employeeToken,
      json: { refreshToken: employeeRefresh },
    });
    await expectStatus(logout, 200, 'Employee logout');

    const reusedRefresh = await api('POST', '/auth/refresh-token', { json: { refreshToken: employeeRefresh } });
    await expectStatus(reusedRefresh, 401, 'Revoked refresh token rejected');

    const deleteOrg = await api('DELETE', `/organizations/${organizationId}`, { token: superToken });
    await expectStatus(deleteOrg, 200, 'Delete smoke organization');
    organizationDeleted = true;

    console.log(`\nSmoke test passed: ${passed} checks.`);
  } finally {
    if (organizationId && !organizationDeleted && superToken) {
      try {
        const cleanup = await api('DELETE', `/organizations/${organizationId}`, { token: superToken });
        if (cleanup.status === 200) console.log('Cleanup removed the smoke organization.');
      } catch (error) {
        console.error(`Cleanup failed: ${error.message}`);
      }
    }
  }
}

main().catch((error) => {
  console.error(`Smoke test failed: ${error.message}`);
  process.exit(1);
});
