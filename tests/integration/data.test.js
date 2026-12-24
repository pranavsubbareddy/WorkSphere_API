const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const {
  startTestEnv,
  stopTestEnv,
  resetDatabase,
  getRequest,
  registerOrganization,
  createAndLoginUser,
  loginSuperAdmin,
  uniqueEmail,
  authHeader,
} = require('../helpers/testEnv');

before(async () => startTestEnv());
after(async () => stopTestEnv());

async function seedWorkspace() {
  await resetDatabase();
  const request = getRequest();
  const orgAdmin = await registerOrganization('Data Org', uniqueEmail('admin'));
  const token = orgAdmin.accessToken;

  const department = await request
    .post('/api/v1/departments')
    .set(authHeader(token))
    .send({ name: 'Engineering', code: 'ENG', budget: 50000 });
  const departmentId = department.body.data._id;

  const employee = await createAndLoginUser(token, { role: 'employee', email: 'data.employee@test.local', department: departmentId });
  const manager = await createAndLoginUser(token, { role: 'project_manager', email: 'data.manager@test.local', department: departmentId });

  const project = await request
    .post('/api/v1/projects')
    .set(authHeader(token))
    .send({
      name: 'Data Project',
      code: 'DATA',
      manager: manager.user._id,
      department: departmentId,
      members: [employee.user._id],
      status: 'active',
      priority: 'high',
      budget: 20000,
    });
  const projectId = project.body.data._id;

  const task = await request
    .post('/api/v1/tasks')
    .set(authHeader(token))
    .send({
      project: projectId,
      title: 'Seed Task',
      assignee: employee.user._id,
      priority: 'high',
      dueDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
      estimatedHours: 4,
    });

  return {
    orgAdmin,
    token,
    departmentId,
    employee,
    manager,
    projectId,
    taskId: task.body.data._id,
  };
}

test('Analytics endpoints return aggregation results and enforce permissions', async () => {
  const request = getRequest();
  const setup = await seedWorkspace();

  const endpoints = ['dashboard', 'employees', 'departments', 'projects', 'tasks', 'attendance', 'workflows'];
  for (const endpoint of endpoints) {
    // eslint-disable-next-line no-await-in-loop
    const res = await request.get(`/api/v1/analytics/${endpoint}`).set(authHeader(setup.token));
    assert.equal(res.status, 200, `analytics/${endpoint} should succeed`);
    assert.equal(res.body.success, true);
  }

  const dashboard = await request.get('/api/v1/analytics/dashboard').set(authHeader(setup.token));
  assert.ok(dashboard.body.data.employees.total >= 3);
  assert.equal(dashboard.body.data.projects.total, 1);
  assert.equal(dashboard.body.data.tasks.total, 1);
  assert.ok(dashboard.body.data.departments.total === 1);
  assert.ok(dashboard.body.data.recentActivity.length >= 1);

  const employees = await request.get('/api/v1/analytics/employees').set(authHeader(setup.token));
  assert.equal(employees.body.data.summary.total, 3);
  assert.ok(employees.body.data.byRole.length >= 1);

  const departments = await request.get('/api/v1/analytics/departments').set(authHeader(setup.token));
  assert.equal(departments.body.data.departments.length, 1);
  assert.ok(departments.body.data.departments[0].employeeCount >= 2);

  const tasks = await request.get('/api/v1/analytics/tasks').set(authHeader(setup.token));
  assert.equal(tasks.body.data.summary.total, 1);
  assert.ok(tasks.body.data.byProject.length >= 1);

  const employeeForbidden = await request
    .get('/api/v1/analytics/dashboard')
    .set(authHeader(setup.employee.auth.accessToken));
  assert.equal(employeeForbidden.status, 403);

  const invalidQuery = await request
    .get('/api/v1/analytics/attendance?startDate=not-a-date')
    .set(authHeader(setup.token));
  assert.equal(invalidQuery.status, 400);
});

test('Reports return JSON summaries and CSV downloads', async () => {
  const request = getRequest();
  const setup = await seedWorkspace();
  await request.post('/api/v1/attendance/check-in').set(authHeader(setup.employee.auth.accessToken)).send({});

  const types = ['employees', 'departments', 'projects', 'tasks', 'attendance', 'workflows'];
  for (const type of types) {
    // eslint-disable-next-line no-await-in-loop
    const res = await request.get(`/api/v1/reports/${type}`).set(authHeader(setup.token));
    assert.equal(res.status, 200, `reports/${type} should succeed`);
    assert.ok(res.body.data.summary);
    assert.ok(Array.isArray(res.body.data.records));
    assert.ok(res.body.data.generatedAt);
  }

  const employeesCsv = await request.get('/api/v1/reports/employees?format=csv').set(authHeader(setup.token));
  assert.equal(employeesCsv.status, 200);
  assert.match(employeesCsv.headers['content-type'], /text\/csv/);
  assert.match(employeesCsv.text, /employeeId,firstName/);
  assert.match(employeesCsv.text, /data\.employee@test\.local/);

  const tasksCsv = await request.get('/api/v1/reports/tasks?format=csv').set(authHeader(setup.token));
  assert.equal(tasksCsv.status, 200);
  assert.match(tasksCsv.text, /Seed Task/);

  const badFormat = await request.get('/api/v1/reports/employees?format=xml').set(authHeader(setup.token));
  assert.equal(badFormat.status, 400);

  const attendanceJson = await request
    .get(`/api/v1/reports/attendance?startDate=${new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()}`)
    .set(authHeader(setup.token));
  assert.equal(attendanceJson.status, 200);
  assert.ok(attendanceJson.body.data.summary.totalRecords >= 1);

  const employeeForbidden = await request
    .get('/api/v1/reports/employees')
    .set(authHeader(setup.employee.auth.accessToken));
  assert.equal(employeeForbidden.status, 403);
});

test('CSV import handles creation, duplicates and validation errors', async () => {
  const request = getRequest();
  const setup = await seedWorkspace();

  const employeesCsv = [
    'firstName,lastName,email,role,department,designation',
    'Imported,One,imported1@data.test,employee,Engineering,Developer',
    'Imported,Two,imported2@data.test,project_manager,ENG,Manager',
    'Duplicate,User,imported1@data.test,employee,ENG,Developer',
    'Missing,Email,,employee,ENG,Developer',
  ].join('\n');

  const employeesImport = await request
    .post('/api/v1/import/employees')
    .set(authHeader(setup.token))
    .attach('file', Buffer.from(employeesCsv), 'employees.csv');
  assert.equal(employeesImport.status, 200);
  assert.equal(employeesImport.body.data.totalRows, 4);
  assert.equal(employeesImport.body.data.created, 2);
  assert.equal(employeesImport.body.data.skipped, 1);
  assert.equal(employeesImport.body.data.failed, 1);
  assert.equal(employeesImport.body.data.errors[0].row, 4);

  const departmentsCsv = [
    'name,code,manager_email,budget',
    'Marketing,MKT,,5000',
    'Engineering,ENG9,,6000',
    'Broken Row',
  ].join('\n');
  const departmentsImport = await request
    .post('/api/v1/import/departments')
    .set(authHeader(setup.token))
    .attach('file', Buffer.from(departmentsCsv), 'departments.csv');
  assert.equal(departmentsImport.status, 200);
  assert.equal(departmentsImport.body.data.created, 1);
  assert.equal(departmentsImport.body.data.skipped, 1);
  assert.equal(departmentsImport.body.data.failed, 1);

  const projectsCsv = [
    'name,code,manager_email,department,status,priority,start_date,end_date,budget',
    'Imported Project,IMPP,imported2@data.test,ENG,active,high,2026-01-01,2026-06-30,10000',
    'Duplicate Project,IMPP,imported2@data.test,ENG,active,medium,,,1000',
    'Bad Manager Project,BADP,unknown@data.test,ENG,active,medium,,,1000',
  ].join('\n');
  const projectsImport = await request
    .post('/api/v1/import/projects')
    .set(authHeader(setup.token))
    .attach('file', Buffer.from(projectsCsv), 'projects.csv');
  assert.equal(projectsImport.status, 200);
  assert.equal(projectsImport.body.data.created, 1);
  assert.equal(projectsImport.body.data.skipped, 1);
  assert.equal(projectsImport.body.data.failed, 1);

  const tasksCsv = [
    'project_code,title,assignee_email,status,priority,due_date,estimated_hours,tags',
    'IMPP,Imported Task One,imported1@data.test,todo,high,2026-12-31,4,backend;api',
    'IMPP,Imported Task One,imported1@data.test,todo,low,2026-12-31,2,dup',
    'IMPP,Bad Assignee Task,nobody@data.test,todo,low,2026-12-31,2,x',
  ].join('\n');
  const tasksImport = await request
    .post('/api/v1/import/tasks')
    .set(authHeader(setup.token))
    .attach('file', Buffer.from(tasksCsv), 'tasks.csv');
  assert.equal(tasksImport.status, 200);
  assert.equal(tasksImport.body.data.created, 1);
  assert.equal(tasksImport.body.data.skipped, 1);
  assert.equal(tasksImport.body.data.failed, 1);

  const tasks = await request.get('/api/v1/tasks?search=Imported%20Task%20One').set(authHeader(setup.token));
  assert.equal(tasks.body.meta.total, 1);

  const nonCsv = await request
    .post('/api/v1/import/employees')
    .set(authHeader(setup.token))
    .attach('file', Buffer.from('not csv'), 'employees.txt');
  assert.equal(nonCsv.status, 400);

  const employeeForbidden = await request
    .post('/api/v1/import/employees')
    .set(authHeader(setup.employee.auth.accessToken))
    .attach('file', Buffer.from(employeesCsv), 'employees.csv');
  assert.equal(employeeForbidden.status, 403);

  // Temporary files should be cleaned up after import
  const tempDir = path.join(process.env.UPLOAD_DIR, 'temporary');
  const tempFiles = fs.existsSync(tempDir) ? fs.readdirSync(tempDir).filter((name) => name !== '.gitkeep') : [];
  assert.equal(tempFiles.length, 0);
});

test('CSV export streams data for all supported modules', async () => {
  const request = getRequest();
  const setup = await seedWorkspace();
  await request.post('/api/v1/attendance/check-in').set(authHeader(setup.employee.auth.accessToken)).send({});

  const employeesCsv = await request.get('/api/v1/export/employees').set(authHeader(setup.token));
  assert.equal(employeesCsv.status, 200);
  assert.match(employeesCsv.headers['content-type'], /text\/csv/);
  assert.match(employeesCsv.headers['content-disposition'], /employees-/);
  assert.match(employeesCsv.text, /data\.employee@test\.local/);

  const departmentsCsv = await request.get('/api/v1/export/departments').set(authHeader(setup.token));
  assert.equal(departmentsCsv.status, 200);
  assert.match(departmentsCsv.text, /ENG/);

  const projectsCsv = await request.get('/api/v1/export/projects').set(authHeader(setup.token));
  assert.equal(projectsCsv.status, 200);
  assert.match(projectsCsv.text, /Data Project/);

  const tasksCsv = await request.get('/api/v1/export/tasks').set(authHeader(setup.token));
  assert.equal(tasksCsv.status, 200);
  assert.match(tasksCsv.text, /Seed Task/);

  const attendanceCsv = await request.get('/api/v1/export/attendance').set(authHeader(setup.token));
  assert.equal(attendanceCsv.status, 200);
  assert.match(attendanceCsv.text, /data\.employee@test\.local/);

  const filtered = await request.get('/api/v1/export/employees?search=nobody-matches-this').set(authHeader(setup.token));
  assert.equal(filtered.status, 200);
  assert.match(filtered.text, /^employeeId,firstName/);

  const employeeForbidden = await request
    .get('/api/v1/export/employees')
    .set(authHeader(setup.employee.auth.accessToken));
  assert.equal(employeeForbidden.status, 403);
});

test('Audit logs, activity logs and system endpoints', async () => {
  const request = getRequest();
  const setup = await seedWorkspace();

  const auditLogs = await request.get('/api/v1/audit-logs').set(authHeader(setup.token));
  assert.equal(auditLogs.status, 200);
  assert.ok(auditLogs.body.meta.total >= 1);
  const firstLogId = auditLogs.body.data[0]._id;

  const auditLog = await request.get(`/api/v1/audit-logs/${firstLogId}`).set(authHeader(setup.token));
  assert.equal(auditLog.status, 200);
  assert.equal(auditLog.body.data._id, firstLogId);

  const filteredAudit = await request.get('/api/v1/audit-logs?action=task.create').set(authHeader(setup.token));
  assert.equal(filteredAudit.status, 200);
  assert.ok(filteredAudit.body.data.every((log) => log.action === 'task.create'));

  const activityLogs = await request.get('/api/v1/activity-logs?entityType=Task').set(authHeader(setup.token));
  assert.equal(activityLogs.status, 200);
  assert.ok(activityLogs.body.meta.total >= 1);

  const ownAudit = await request
    .get(`/api/v1/users/${setup.orgAdmin.user._id}/audit-logs`)
    .set(authHeader(setup.token));
  assert.equal(ownAudit.status, 200);
  assert.ok(ownAudit.body.meta.total >= 1);

  const employeeAudit = await request
    .get(`/api/v1/users/${setup.employee.user._id}/audit-logs`)
    .set(authHeader(setup.employee.auth.accessToken));
  assert.equal(employeeAudit.status, 200);

  const employeeForbidden = await request
    .get('/api/v1/audit-logs')
    .set(authHeader(setup.employee.auth.accessToken));
  assert.equal(employeeForbidden.status, 403);

  const health = await request.get('/api/v1/system/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.data.status, 'healthy');
  assert.equal(health.body.data.database, 'connected');

  const orgAdminStatus = await request.get('/api/v1/system/status').set(authHeader(setup.token));
  assert.equal(orgAdminStatus.status, 403);

  const superAdmin = await loginSuperAdmin();
  const status = await request.get('/api/v1/system/status').set(authHeader(superAdmin.accessToken));
  assert.equal(status.status, 200);
  assert.equal(status.body.data.database.connected, true);

  const dbStatus = await request.get('/api/v1/system/database-status').set(authHeader(superAdmin.accessToken));
  assert.equal(dbStatus.status, 200);
  assert.equal(dbStatus.body.data.connected, true);
  assert.ok(Array.isArray(dbStatus.body.data.collections));

  const logs = await request.get('/api/v1/system/logs?level=app&lines=5').set(authHeader(superAdmin.accessToken));
  assert.equal(logs.status, 200);
  assert.ok(Array.isArray(logs.body.data.entries));

  const badLogLevel = await request.get('/api/v1/system/logs?level=unknown').set(authHeader(superAdmin.accessToken));
  assert.equal(badLogLevel.status, 400);

  const notFound = await request.get('/api/v1/does-not-exist');
  assert.equal(notFound.status, 404);
  assert.equal(notFound.body.success, false);
});

test('Organization isolation holds across all scoped resources', async () => {
  const request = getRequest();
  const setup = await seedWorkspace();
  const orgB = await registerOrganization('Other Org', uniqueEmail('orgb'));
  const tokenB = orgB.accessToken;

  const userFromB = await request.get(`/api/v1/users/${setup.employee.user._id}`).set(authHeader(tokenB));
  assert.equal(userFromB.status, 404);

  const updateFromB = await request
    .patch(`/api/v1/users/${setup.employee.user._id}`)
    .set(authHeader(tokenB))
    .send({ designation: 'Hacked' });
  assert.equal(updateFromB.status, 404);

  const departmentFromB = await request.get(`/api/v1/departments/${setup.departmentId}`).set(authHeader(tokenB));
  assert.equal(departmentFromB.status, 404);

  const projectFromB = await request.get(`/api/v1/projects/${setup.projectId}`).set(authHeader(tokenB));
  assert.equal(projectFromB.status, 404);

  const taskFromB = await request.get(`/api/v1/tasks/${setup.taskId}`).set(authHeader(tokenB));
  assert.equal(taskFromB.status, 404);

  const createTaskInOrgA = await request
    .post('/api/v1/tasks')
    .set(authHeader(tokenB))
    .send({ project: setup.projectId, title: 'Cross org task' });
  assert.equal(createTaskInOrgA.status, 404);

  const usersB = await request.get('/api/v1/users').set(authHeader(tokenB));
  assert.equal(usersB.status, 200);
  assert.equal(usersB.body.data.length, 1);

  const departmentsB = await request.get('/api/v1/departments').set(authHeader(tokenB));
  assert.equal(departmentsB.status, 200);
  assert.equal(departmentsB.body.data.length, 0);

  const projectsB = await request.get('/api/v1/projects').set(authHeader(tokenB));
  assert.equal(projectsB.status, 200);
  assert.equal(projectsB.body.data.length, 0);

  // Super admin can operate on a selected organization with the header
  const superAdmin = await loginSuperAdmin();
  const superUsers = await request
    .get('/api/v1/users')
    .set(authHeader(superAdmin.accessToken))
    .set('x-organization-id', orgB.organization.id);
  assert.equal(superUsers.status, 200);
  assert.equal(superUsers.body.data.length, 1);
});

test('Background jobs run and report results', async () => {
  const request = getRequest();
  const setup = await seedWorkspace();
  const { runTaskReminderJob } = require('../../src/jobs/notification.job');
  const { runCleanupJob } = require('../../src/jobs/cleanup.job');
  const { runAttendanceJob } = require('../../src/jobs/attendance.job');

  const dueTask = await request
    .post('/api/v1/tasks')
    .set(authHeader(setup.token))
    .send({
      project: setup.projectId,
      title: 'Due Soon Task',
      assignee: setup.employee.user._id,
      dueDate: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    });
  assert.equal(dueTask.status, 201);

  const reminder = await runTaskReminderJob(new Date());
  assert.ok(reminder.tasks >= 1);
  assert.ok(reminder.notified >= 1);

  const notifications = await request.get('/api/v1/notifications').set(authHeader(setup.employee.auth.accessToken));
  assert.ok(notifications.body.data.some((item) => item.title.includes('deadline') || item.title.includes('deadline reminder')));

  const cleanup = await runCleanupJob();
  assert.equal(typeof cleanup.expiredRefreshTokensRemoved, 'number');
  assert.equal(typeof cleanup.temporaryFilesRemoved, 'number');

  const attendance = await runAttendanceJob(new Date());
  assert.equal(typeof attendance, 'object');
});
