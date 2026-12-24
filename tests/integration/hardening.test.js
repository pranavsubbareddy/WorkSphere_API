const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  startTestEnv,
  stopTestEnv,
  resetDatabase,
  getRequest,
  login,
  loginSuperAdmin,
  registerOrganization,
  createAndLoginUser,
  uniqueEmail,
  authHeader,
} = require('../helpers/testEnv');

before(async () => startTestEnv());
after(async () => stopTestEnv());

function dateKeyInTimeZone(date, timeZone) {
  const parts = {};
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return `${parts.year}-${parts.month}-${parts.day}`;
}

async function pollUntil(fn, attempts = 25, delayMs = 100) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    // eslint-disable-next-line no-await-in-loop
    const result = await fn();
    if (result) return result;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return null;
}

test('Auth cookies follow configured expiry, login lockout applies, and suspended org refresh is blocked', async () => {
  const request = getRequest();
  const { config } = require('../../src/config/environment');

  const email = uniqueEmail('hardening-auth');
  const registered = await request.post('/api/v1/auth/register').send({
    firstName: 'Auth',
    lastName: 'Tester',
    email,
    password: 'Password123',
    organizationName: 'Hardening Auth Org',
  });
  assert.equal(registered.status, 201);
  const cookies = registered.headers['set-cookie'] || [];
  const accessCookie = cookies.find((cookie) => cookie.startsWith(`${config.cookie.accessCookieName}=`));
  assert.ok(accessCookie, 'access cookie should be set');
  const expectedMaxAge = Math.floor(config.jwt.accessExpiryMs / 1000);
  assert.match(accessCookie, new RegExp(`Max-Age=${expectedMaxAge}`));

  for (let attempt = 0; attempt < config.auth.maxLoginAttempts; attempt += 1) {
    // eslint-disable-next-line no-await-in-loop
    const failed = await login(email, 'WrongPassword1');
    assert.equal(failed.status, 401);
  }
  const locked = await login(email, 'Password123');
  assert.equal(locked.status, 429);

  const refreshOrg = await registerOrganization('Suspended Org', uniqueEmail('suspended'));
  const superAdmin = await loginSuperAdmin();
  const suspend = await request
    .patch(`/api/v1/organizations/${refreshOrg.organization.id}`)
    .set(authHeader(superAdmin.accessToken))
    .send({ status: 'suspended' });
  assert.equal(suspend.status, 200);

  const refresh = await request
    .post('/api/v1/auth/refresh-token')
    .send({ refreshToken: refreshOrg.refreshToken });
  assert.equal(refresh.status, 403);
});

test('Attendance uses organization timezone, daily report matches, and employee summary covers all records', async () => {
  const request = getRequest();
  const Attendance = require('../../src/models/Attendance');
  const org = await registerOrganization('Timezone Org', uniqueEmail('tzadmin'));

  const settings = await request
    .patch(`/api/v1/organizations/${org.organization.id}/settings`)
    .set(authHeader(org.accessToken))
    .send({ timezone: 'Asia/Kolkata' });
  assert.equal(settings.status, 200);

  const employee = await createAndLoginUser(org.accessToken, { role: 'employee' });
  const checkIn = await request
    .post('/api/v1/attendance/check-in')
    .set(authHeader(employee.auth.accessToken))
    .send({ location: 'Office' });
  assert.equal(checkIn.status, 201);

  const expectedKey = dateKeyInTimeZone(new Date(), 'Asia/Kolkata');
  assert.equal(checkIn.body.data.dateKey, expectedKey);
  assert.equal(new Date(checkIn.body.data.date).toISOString().slice(0, 10), expectedKey);

  const daily = await request
    .get(`/api/v1/attendance/reports/daily?date=${expectedKey}`)
    .set(authHeader(org.accessToken));
  assert.equal(daily.status, 200);
  assert.equal(daily.body.data.date, expectedKey);
  assert.equal(daily.body.data.summary.totalRecords, 1);
  assert.equal(daily.body.data.records[0].user._id, employee.user._id);

  const today = new Date();
  for (let offset = 1; offset <= 2; offset += 1) {
    const past = new Date(today.getTime() - offset * 24 * 60 * 60 * 1000);
    const dateKey = dateKeyInTimeZone(past, 'Asia/Kolkata');
    // eslint-disable-next-line no-await-in-loop
    await Attendance.create({
      organization: org.organization.id,
      user: employee.user._id,
      date: new Date(`${dateKey}T00:00:00.000Z`),
      dateKey,
      checkIn: new Date(`${dateKey}T03:30:00.000Z`),
      checkOut: new Date(`${dateKey}T12:30:00.000Z`),
      status: 'present',
      workedMinutes: 540,
      overtimeMinutes: 60,
    });
  }

  const report = await request
    .get(`/api/v1/attendance/employee/${employee.user._id}?limit=1`)
    .set(authHeader(org.accessToken));
  assert.equal(report.status, 200);
  assert.equal(report.body.data.length, 1);
  assert.equal(report.body.meta.total, 3);
  assert.equal(report.body.meta.summary.totalDays, 3);
  assert.equal(report.body.meta.summary.totalWorkedMinutes, 1080);
  assert.equal(
    (report.body.meta.summary.byStatus.present || 0) + (report.body.meta.summary.byStatus.late || 0),
    3
  );
});

test('Document task upload checks project access and task creation validates related records', async () => {
  const request = getRequest();
  const org = await registerOrganization('Docs Access Org', uniqueEmail('docsadmin'));
  const member = await createAndLoginUser(org.accessToken, { role: 'employee', email: uniqueEmail('member') });
  const outsider = await createAndLoginUser(org.accessToken, { role: 'employee', email: uniqueEmail('outsider') });

  const project = await request
    .post('/api/v1/projects')
    .set(authHeader(org.accessToken))
    .send({ name: 'Access Project', code: 'ACCP', members: [member.user._id] });
  assert.equal(project.status, 201);
  const projectId = project.body.data._id;

  const task = await request
    .post('/api/v1/tasks')
    .set(authHeader(org.accessToken))
    .send({ project: projectId, title: 'Private Task', assignee: member.user._id });
  assert.equal(task.status, 201);
  const taskId = task.body.data._id;

  const outsiderUpload = await request
    .post('/api/v1/documents/upload')
    .set(authHeader(outsider.auth.accessToken))
    .field('title', 'Hidden Task File')
    .field('task', taskId)
    .attach('file', Buffer.from('private data'), { filename: 'secret.txt', contentType: 'text/plain' });
  assert.equal(outsiderUpload.status, 403);

  const memberUpload = await request
    .post('/api/v1/documents/upload')
    .set(authHeader(member.auth.accessToken))
    .field('title', 'Task File')
    .field('task', taskId)
    .attach('file', Buffer.from('task data'), { filename: 'task.txt', contentType: 'text/plain' });
  assert.equal(memberUpload.status, 201);
  assert.equal(memberUpload.body.data.project._id, projectId);
  assert.equal(memberUpload.body.data.visibility, 'project');

  const badDepartment = await request
    .post('/api/v1/tasks')
    .set(authHeader(org.accessToken))
    .send({
      project: projectId,
      title: 'Bad Department Task',
      department: '64b7f0f0f0f0f0f0f0f0f0f0',
    });
  assert.equal(badDepartment.status, 400);

  const otherProject = await request
    .post('/api/v1/projects')
    .set(authHeader(org.accessToken))
    .send({ name: 'Other Project', code: 'OTHP' });
  assert.equal(otherProject.status, 201);
  const otherTask = await request
    .post('/api/v1/tasks')
    .set(authHeader(org.accessToken))
    .send({ project: otherProject.body.data._id, title: 'Other Task' });
  assert.equal(otherTask.status, 201);

  const badParent = await request
    .post('/api/v1/tasks')
    .set(authHeader(org.accessToken))
    .send({ project: projectId, title: 'Wrong Parent', parentTask: otherTask.body.data._id });
  assert.equal(badParent.status, 400);

  // A project manager cannot move a document into a project they do not manage.
  const pm1 = await createAndLoginUser(org.accessToken, { role: 'project_manager', email: uniqueEmail('pm1') });
  const pm2 = await createAndLoginUser(org.accessToken, { role: 'project_manager', email: uniqueEmail('pm2') });
  const pmProject = await request
    .post('/api/v1/projects')
    .set(authHeader(org.accessToken))
    .send({ name: 'PM Project', code: 'PMP', manager: pm1.user._id });
  assert.equal(pmProject.status, 201);

  const personalDoc = await request
    .post('/api/v1/documents/upload')
    .set(authHeader(pm2.auth.accessToken))
    .field('title', 'PM2 File')
    .attach('file', Buffer.from('personal'), { filename: 'personal.txt', contentType: 'text/plain' });
  assert.equal(personalDoc.status, 201);

  const moveDoc = await request
    .patch(`/api/v1/documents/${personalDoc.body.data._id}`)
    .set(authHeader(pm2.auth.accessToken))
    .send({ project: pmProject.body.data._id });
  assert.equal(moveDoc.status, 403);
});

test('Task overdue counts are visibility scoped, analytics scopes department managers, and validators reject bad filters', async () => {
  const request = getRequest();
  const org = await registerOrganization('Scope Org', uniqueEmail('scopeadmin'));

  const deptA = await request.post('/api/v1/departments').set(authHeader(org.accessToken)).send({ name: 'Alpha', code: 'ALP' });
  const deptB = await request.post('/api/v1/departments').set(authHeader(org.accessToken)).send({ name: 'Beta', code: 'BET' });
  assert.equal(deptA.status, 201);
  assert.equal(deptB.status, 201);
  const deptAId = deptA.body.data._id;
  const deptBId = deptB.body.data._id;

  const employeeA = await createAndLoginUser(org.accessToken, { role: 'employee', department: deptAId });
  const employeeB = await createAndLoginUser(org.accessToken, { role: 'employee', department: deptBId });
  const deptManagerA = await createAndLoginUser(org.accessToken, { role: 'department_manager', department: deptAId });

  const projectA = await request
    .post('/api/v1/projects')
    .set(authHeader(org.accessToken))
    .send({ name: 'Alpha Project', code: 'APROJ', department: deptAId, members: [employeeA.user._id] });
  const projectB = await request
    .post('/api/v1/projects')
    .set(authHeader(org.accessToken))
    .send({ name: 'Beta Project', code: 'BPROJ', department: deptBId, members: [employeeB.user._id] });
  assert.equal(projectA.status, 201);
  assert.equal(projectB.status, 201);

  const overdueDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  for (const [project, assignee] of [
    [projectA.body.data._id, employeeA.user._id],
    [projectB.body.data._id, employeeB.user._id],
  ]) {
    // eslint-disable-next-line no-await-in-loop
    const taskRes = await request
      .post('/api/v1/tasks')
      .set(authHeader(org.accessToken))
      .send({ project, title: `Overdue ${assignee}`, assignee, dueDate: overdueDate });
    assert.equal(taskRes.status, 201);
  }

  const employeeATasks = await request
    .get('/api/v1/tasks?overdue=true')
    .set(authHeader(employeeA.auth.accessToken));
  assert.equal(employeeATasks.status, 200);
  assert.equal(employeeATasks.body.data.length, 1);
  assert.equal(employeeATasks.body.meta.overdueCount, 1);

  const managerDashboard = await request
    .get('/api/v1/analytics/dashboard')
    .set(authHeader(deptManagerA.auth.accessToken));
  assert.equal(managerDashboard.status, 200);
  assert.equal(managerDashboard.body.data.employees.total, 2);
  assert.equal(managerDashboard.body.data.projects.total, 1);
  assert.equal(managerDashboard.body.data.tasks.total, 1);

  const managerEmployees = await request
    .get('/api/v1/analytics/employees')
    .set(authHeader(deptManagerA.auth.accessToken));
  assert.equal(managerEmployees.status, 200);
  assert.equal(managerEmployees.body.data.summary.total, 2);

  const superAdmin = await loginSuperAdmin();
  const dbStatus = await request
    .get('/api/v1/system/database-status')
    .set(authHeader(superAdmin.accessToken));
  assert.equal(dbStatus.status, 200);
  assert.equal(typeof dbStatus.body.data.transactionSupport, 'boolean');

  const invalidReportRole = await request
    .get('/api/v1/reports/employees?role=not-a-role')
    .set(authHeader(org.accessToken));
  assert.equal(invalidReportRole.status, 400);

  const invalidReportDue = await request
    .get('/api/v1/reports/tasks?dueFrom=not-a-date')
    .set(authHeader(org.accessToken));
  assert.equal(invalidReportDue.status, 400);

  const invalidReportTrigger = await request
    .get('/api/v1/reports/workflows?triggerType=nope')
    .set(authHeader(org.accessToken));
  assert.equal(invalidReportTrigger.status, 400);

  const invalidExportStatus = await request
    .get('/api/v1/export/employees?status=invalid')
    .set(authHeader(org.accessToken));
  assert.equal(invalidExportStatus.status, 400);
});

test('Workflow overdue trigger fires, numeric conditions work, manual execution validates entity pair, and priorities are sanitized', async () => {
  const request = getRequest();
  const { evaluateCondition } = require('../../src/services/workflow.service');
  const { runTaskReminderJob } = require('../../src/jobs/notification.job');

  assert.equal(evaluateCondition({ field: 'task.estimatedHours', operator: 'gt', value: '2' }, { task: { estimatedHours: 10 } }), true);
  assert.equal(evaluateCondition({ field: 'task.estimatedHours', operator: 'gt', value: '2' }, { task: { estimatedHours: 1 } }), false);
  assert.equal(evaluateCondition({ field: 'task.estimatedHours', operator: 'lte', value: '2' }, { task: { estimatedHours: '2' } }), true);

  const org = await registerOrganization('Workflow Hardening Org', uniqueEmail('wfhard'));
  const employee = await createAndLoginUser(org.accessToken, { role: 'employee' });
  const project = await request
    .post('/api/v1/projects')
    .set(authHeader(org.accessToken))
    .send({ name: 'Overdue Project', code: 'OVDP', members: [employee.user._id] });
  assert.equal(project.status, 201);

  const overdueTask = await request
    .post('/api/v1/tasks')
    .set(authHeader(org.accessToken))
    .send({
      project: project.body.data._id,
      title: 'Overdue Workflow Task',
      assignee: employee.user._id,
      dueDate: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    });
  assert.equal(overdueTask.status, 201);

  const overdueWorkflow = await request
    .post('/api/v1/workflows')
    .set(authHeader(org.accessToken))
    .send({
      name: 'Overdue Workflow',
      trigger: { type: 'task.overdue' },
      actions: [{ type: 'log_activity', config: { description: 'Overdue: {{task.title}}' } }],
    });
  assert.equal(overdueWorkflow.status, 201);
  const overdueWorkflowId = overdueWorkflow.body.data._id;
  const activateOverdue = await request
    .post(`/api/v1/workflows/${overdueWorkflowId}/activate`)
    .set(authHeader(org.accessToken));
  assert.equal(activateOverdue.status, 200);

  const jobResult = await runTaskReminderJob(new Date());
  assert.ok(jobResult.tasks >= 1);

  const overdueExecution = await pollUntil(async () => {
    const res = await request
      .get(`/api/v1/workflows/${overdueWorkflowId}/executions`)
      .set(authHeader(org.accessToken));
    return res.body.data.find((execution) => execution.triggerType === 'task.overdue') || null;
  });
  assert.ok(overdueExecution, 'task.overdue workflow should execute for overdue tasks');

  const manualWorkflow = await request
    .post('/api/v1/workflows')
    .set(authHeader(org.accessToken))
    .send({
      name: 'Manual Priority Workflow',
      trigger: { type: 'manual' },
      actions: [
        {
          type: 'send_notification',
          config: {
            recipientField: 'actor._id',
            title: 'Priority Sanitized Notification',
            message: 'Notification body',
            type: 'task',
            priority: 'extreme',
          },
        },
      ],
    });
  assert.equal(manualWorkflow.status, 201);
  const manualWorkflowId = manualWorkflow.body.data._id;
  const activateManual = await request
    .post(`/api/v1/workflows/${manualWorkflowId}/activate`)
    .set(authHeader(org.accessToken));
  assert.equal(activateManual.status, 200);

  const invalidEntityPair = await request
    .post(`/api/v1/workflows/${manualWorkflowId}/execute`)
    .set(authHeader(org.accessToken))
    .send({ entityType: 'Task' });
  assert.equal(invalidEntityPair.status, 400);

  const executed = await request
    .post(`/api/v1/workflows/${manualWorkflowId}/execute`)
    .set(authHeader(org.accessToken))
    .send({});
  assert.equal(executed.status, 201);
  assert.equal(executed.body.data.status, 'success');

  const notifications = await request.get('/api/v1/notifications').set(authHeader(org.accessToken));
  assert.equal(notifications.status, 200);
  const created = notifications.body.data.find((item) => item.title === 'Priority Sanitized Notification');
  assert.ok(created, 'manual workflow should create the notification');
  assert.equal(created.priority, 'normal');
});
