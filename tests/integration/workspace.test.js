const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  startTestEnv,
  stopTestEnv,
  resetDatabase,
  getRequest,
  registerOrganization,
  createAndLoginUser,
  uniqueEmail,
  authHeader,
} = require('../helpers/testEnv');

let orgAdmin;
let token;

before(async () => startTestEnv());
after(async () => stopTestEnv());

beforeEach(async () => {
  await resetDatabase();
  orgAdmin = await registerOrganization('Workspace Org', uniqueEmail('admin'));
  token = orgAdmin.accessToken;
});

test('Attendance check-in, check-out, duplicate prevention and reports', async () => {
  const request = getRequest();
  const employee = await createAndLoginUser(token, { role: 'employee', email: 'att@ws.test' });
  const other = await createAndLoginUser(token, { role: 'employee', email: 'att2@ws.test' });

  const checkIn = await request
    .post('/api/v1/attendance/check-in')
    .set(authHeader(employee.auth.accessToken))
    .send({ location: 'Office' });
  assert.equal(checkIn.status, 201);
  assert.ok(['present', 'late'].includes(checkIn.body.data.status));
  assert.ok(checkIn.body.data.checkIn);

  const secondCheckIn = await request
    .post('/api/v1/attendance/check-in')
    .set(authHeader(employee.auth.accessToken))
    .send({});
  assert.equal(secondCheckIn.status, 409);

  const checkOut = await request
    .post('/api/v1/attendance/check-out')
    .set(authHeader(employee.auth.accessToken))
    .send({ notes: 'Done for the day' });
  assert.equal(checkOut.status, 200);
  assert.ok(checkOut.body.data.checkOut);
  assert.ok(checkOut.body.data.workedMinutes >= 0);

  const secondCheckOut = await request
    .post('/api/v1/attendance/check-out')
    .set(authHeader(employee.auth.accessToken))
    .send({});
  assert.equal(secondCheckOut.status, 409);

  const noCheckIn = await request
    .post('/api/v1/attendance/check-out')
    .set(authHeader(other.auth.accessToken))
    .send({});
  assert.equal(noCheckIn.status, 400);

  const myAttendance = await request.get('/api/v1/attendance/me').set(authHeader(employee.auth.accessToken));
  assert.equal(myAttendance.status, 200);
  assert.equal(myAttendance.body.data.length, 1);
  const recordId = myAttendance.body.data[0]._id;

  const employeeList = await request.get('/api/v1/attendance').set(authHeader(employee.auth.accessToken));
  assert.equal(employeeList.status, 403);

  const adminList = await request.get('/api/v1/attendance').set(authHeader(token));
  assert.equal(adminList.status, 200);
  assert.equal(adminList.body.data.length, 1);

  const otherGet = await request.get(`/api/v1/attendance/${recordId}`).set(authHeader(other.auth.accessToken));
  assert.equal(otherGet.status, 403);

  const ownGet = await request.get(`/api/v1/attendance/${recordId}`).set(authHeader(employee.auth.accessToken));
  assert.equal(ownGet.status, 200);

  const daily = await request.get('/api/v1/attendance/reports/daily').set(authHeader(token));
  assert.equal(daily.status, 200);
  assert.equal(daily.body.data.summary.totalRecords, 1);
  assert.ok(daily.body.data.records.length === 1);

  const monthly = await request.get('/api/v1/attendance/reports/monthly').set(authHeader(token));
  assert.equal(monthly.status, 200);
  assert.ok(Array.isArray(monthly.body.data.employees));
  assert.equal(monthly.body.data.employees.length, 1);
  assert.ok(monthly.body.data.summary.totalDays >= 1);

  const employeeReport = await request
    .get(`/api/v1/attendance/employee/${employee.user._id}`)
    .set(authHeader(token));
  assert.equal(employeeReport.status, 200);
  assert.equal(employeeReport.body.data.length, 1);

  const employeeOwnReport = await request
    .get(`/api/v1/attendance/employee/${employee.user._id}`)
    .set(authHeader(employee.auth.accessToken));
  assert.equal(employeeOwnReport.status, 200);

  const employeeOtherReport = await request
    .get(`/api/v1/attendance/employee/${other.user._id}`)
    .set(authHeader(employee.auth.accessToken));
  assert.equal(employeeOtherReport.status, 403);

  const invalidDate = await request.get('/api/v1/attendance/reports/daily?date=bad-date').set(authHeader(token));
  assert.equal(invalidDate.status, 400);

  const updated = await request
    .patch(`/api/v1/attendance/${recordId}`)
    .set(authHeader(token))
    .send({ notes: 'Regularized by admin', isRegularized: true });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.isRegularized, true);

  const employeeUpdate = await request
    .patch(`/api/v1/attendance/${recordId}`)
    .set(authHeader(employee.auth.accessToken))
    .send({ status: 'present' });
  assert.equal(employeeUpdate.status, 403);
});

test('Notification creation, listing, read status and deletion', async () => {
  const request = getRequest();
  const employee = await createAndLoginUser(token, { role: 'employee', email: 'notif@ws.test' });
  const other = await createAndLoginUser(token, { role: 'employee', email: 'notif2@ws.test' });

  const noPermission = await request
    .post('/api/v1/notifications')
    .set(authHeader(employee.auth.accessToken))
    .send({ recipient: other.user._id, title: 'Hi', message: 'Hello' });
  assert.equal(noPermission.status, 403);

  const created = await request
    .post('/api/v1/notifications')
    .set(authHeader(token))
    .send({ recipient: employee.user._id, title: 'Welcome', message: 'Welcome to WorkSphere', type: 'info' });
  assert.equal(created.status, 201);
  const notificationId = created.body.data._id;

  const invalidRecipient = await request
    .post('/api/v1/notifications')
    .set(authHeader(token))
    .send({ recipient: other.user._id, title: 'X' });
  assert.equal(invalidRecipient.status, 400);

  const list = await request.get('/api/v1/notifications').set(authHeader(employee.auth.accessToken));
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);
  assert.equal(list.body.meta.unreadCount, 1);

  const unread = await request.get('/api/v1/notifications/unread').set(authHeader(employee.auth.accessToken));
  assert.equal(unread.status, 200);
  assert.equal(unread.body.data.length, 1);

  const otherGet = await request
    .get(`/api/v1/notifications/${notificationId}`)
    .set(authHeader(other.auth.accessToken));
  assert.equal(otherGet.status, 404);

  const markRead = await request
    .patch(`/api/v1/notifications/${notificationId}/read`)
    .set(authHeader(employee.auth.accessToken));
  assert.equal(markRead.status, 200);
  assert.equal(markRead.body.data.isRead, true);

  await request
    .post('/api/v1/notifications')
    .set(authHeader(token))
    .send({ recipient: employee.user._id, title: 'Second', message: 'Second message' });

  const markAll = await request.patch('/api/v1/notifications/read-all').set(authHeader(employee.auth.accessToken));
  assert.equal(markAll.status, 200);

  const unreadAfter = await request.get('/api/v1/notifications/unread').set(authHeader(employee.auth.accessToken));
  assert.equal(unreadAfter.body.data.length, 0);

  const removed = await request
    .delete(`/api/v1/notifications/${notificationId}`)
    .set(authHeader(employee.auth.accessToken));
  assert.equal(removed.status, 200);
  const afterDelete = await request
    .get(`/api/v1/notifications/${notificationId}`)
    .set(authHeader(employee.auth.accessToken));
  assert.equal(afterDelete.status, 404);
});

test('Document upload, access control, download and deletion', async () => {
  const request = getRequest();
  const member = await createAndLoginUser(token, { role: 'employee', email: 'doc.member@ws.test' });
  const outsider = await createAndLoginUser(token, { role: 'employee', email: 'doc.out@ws.test' });

  const project = await request
    .post('/api/v1/projects')
    .set(authHeader(token))
    .send({ name: 'Docs Project', code: 'DOCS', members: [member.user._id] });
  assert.equal(project.status, 201);
  const projectId = project.body.data._id;

  const upload = await request
    .post('/api/v1/documents/upload')
    .set(authHeader(token))
    .field('title', 'Project Notes')
    .field('project', projectId)
    .field('category', 'specification')
    .attach('file', Buffer.from('hello worksphere document'), { filename: 'notes.txt', contentType: 'text/plain' });
  assert.equal(upload.status, 201);
  assert.equal(upload.body.data.title, 'Project Notes');
  assert.equal(upload.body.data.visibility, 'project');
  const documentId = upload.body.data._id;

  const badType = await request
    .post('/api/v1/documents/upload')
    .set(authHeader(token))
    .attach('file', Buffer.from('binary'), { filename: 'virus.exe', contentType: 'application/x-msdownload' });
  assert.equal(badType.status, 400);

  const fetched = await request.get(`/api/v1/documents/${documentId}`).set(authHeader(member.auth.accessToken));
  assert.equal(fetched.status, 200);

  const outsiderGet = await request.get(`/api/v1/documents/${documentId}`).set(authHeader(outsider.auth.accessToken));
  assert.equal(outsiderGet.status, 403);

  const outsiderDownload = await request
    .get(`/api/v1/documents/${documentId}/download`)
    .set(authHeader(outsider.auth.accessToken));
  assert.equal(outsiderDownload.status, 403);

  const download = await request
    .get(`/api/v1/documents/${documentId}/download`)
    .set(authHeader(member.auth.accessToken));
  assert.equal(download.status, 200);
  assert.match(download.headers['content-disposition'], /attachment/);
  assert.equal(download.text, 'hello worksphere document');

  const projectDocs = await request
    .get(`/api/v1/projects/${projectId}/documents`)
    .set(authHeader(member.auth.accessToken));
  assert.equal(projectDocs.status, 200);
  assert.equal(projectDocs.body.data.length, 1);

  const outsiderProjectDocs = await request
    .get(`/api/v1/projects/${projectId}/documents`)
    .set(authHeader(outsider.auth.accessToken));
  assert.equal(outsiderProjectDocs.status, 403);

  const updated = await request
    .patch(`/api/v1/documents/${documentId}`)
    .set(authHeader(token))
    .send({ title: 'Renamed Notes', description: 'Updated metadata' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.title, 'Renamed Notes');

  const outsiderDelete = await request
    .delete(`/api/v1/documents/${documentId}`)
    .set(authHeader(outsider.auth.accessToken));
  assert.equal(outsiderDelete.status, 403);

  const removed = await request.delete(`/api/v1/documents/${documentId}`).set(authHeader(token));
  assert.equal(removed.status, 200);
  const afterDelete = await request.get(`/api/v1/documents/${documentId}`).set(authHeader(token));
  assert.equal(afterDelete.status, 404);
});

test('Workflow CRUD, activation, execution, history and scheduled job', async () => {
  const request = getRequest();
  const { runWorkflowJob } = require('../../src/jobs/workflow.job');
  const employee = await createAndLoginUser(token, { role: 'employee', email: 'wf@ws.test' });
  const project = await request
    .post('/api/v1/projects')
    .set(authHeader(token))
    .send({ name: 'Workflow Project', code: 'WFPROJ', members: [employee.user._id] });
  const projectId = project.body.data._id;
  const task = await request
    .post('/api/v1/tasks')
    .set(authHeader(token))
    .send({ project: projectId, title: 'Urgent workflow task', assignee: employee.user._id, priority: 'urgent' });
  const taskId = task.body.data._id;

  const invalidAction = await request
    .post('/api/v1/workflows')
    .set(authHeader(token))
    .send({ name: 'Bad Workflow', trigger: { type: 'manual' }, actions: [{ type: 'send_notification', config: {} }] });
  assert.equal(invalidAction.status, 400);

  const invalidCron = await request
    .post('/api/v1/workflows')
    .set(authHeader(token))
    .send({ name: 'Bad Schedule', trigger: { type: 'scheduled', config: { cron: 'not-a-cron' } }, actions: [{ type: 'log_activity', config: { description: 'x' } }] });
  assert.equal(invalidCron.status, 400);

  const invalidTrigger = await request
    .post('/api/v1/workflows')
    .set(authHeader(token))
    .send({ name: 'Bad Trigger', trigger: { type: 'unknown' }, actions: [] });
  assert.equal(invalidTrigger.status, 400);

  const created = await request
    .post('/api/v1/workflows')
    .set(authHeader(token))
    .send({
      name: 'Urgent Task Workflow',
      description: 'Notify assignee when urgent task changes',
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
        { type: 'log_activity', order: 1, config: { description: 'Workflow ran for {{task.title}}' } },
      ],
    });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.status, 'draft');
  const workflowId = created.body.data._id;

  const executeDraft = await request
    .post(`/api/v1/workflows/${workflowId}/execute`)
    .set(authHeader(token))
    .send({ entityType: 'Task', entityId: taskId });
  assert.equal(executeDraft.status, 400);

  const activated = await request.post(`/api/v1/workflows/${workflowId}/activate`).set(authHeader(token));
  assert.equal(activated.status, 200);
  assert.equal(activated.body.data.status, 'active');

  const editActive = await request
    .patch(`/api/v1/workflows/${workflowId}`)
    .set(authHeader(token))
    .send({ description: 'Changed' });
  assert.equal(editActive.status, 400);

  const manualExecute = await request
    .post(`/api/v1/workflows/${workflowId}/execute`)
    .set(authHeader(token))
    .send({ entityType: 'Task', entityId: taskId, input: { reason: 'manual test' } });
  assert.equal(manualExecute.status, 201);
  assert.equal(manualExecute.body.data.status, 'success');
  assert.equal(manualExecute.body.data.steps.length, 2);
  assert.equal(manualExecute.body.data.steps[0].status, 'success');
  const executionId = manualExecute.body.data._id;

  const executions = await request.get(`/api/v1/workflows/${workflowId}/executions`).set(authHeader(token));
  assert.equal(executions.status, 200);
  assert.ok(executions.body.data.length >= 1);

  const execution = await request
    .get(`/api/v1/workflows/${workflowId}/executions/${executionId}`)
    .set(authHeader(token));
  assert.equal(execution.status, 200);
  assert.equal(execution.body.data.status, 'success');

  const notifications = await request.get('/api/v1/notifications').set(authHeader(employee.auth.accessToken));
  assert.equal(notifications.status, 200);
  assert.ok(notifications.body.data.some((item) => item.title === 'Urgent task update'));

  // Triggered execution through task status change (async event dispatch)
  const statusChange = await request
    .patch(`/api/v1/tasks/${taskId}/status`)
    .set(authHeader(token))
    .send({ status: 'in_progress' });
  assert.equal(statusChange.status, 200);

  let triggered = 0;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    // eslint-disable-next-line no-await-in-loop
    const listRes = await request.get(`/api/v1/workflows/${workflowId}/executions`).set(authHeader(token));
    triggered = listRes.body.data.filter((item) => item.triggerType === 'task.status_changed').length;
    if (triggered >= 1) break;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(triggered >= 1, 'task.status_changed should trigger workflow execution');

  const deactivated = await request.post(`/api/v1/workflows/${workflowId}/deactivate`).set(authHeader(token));
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.body.data.status, 'inactive');

  const executeInactive = await request
    .post(`/api/v1/workflows/${workflowId}/execute`)
    .set(authHeader(token))
    .send({});
  assert.equal(executeInactive.status, 400);

  // Scheduled workflow executed by the cron job
  const scheduled = await request
    .post('/api/v1/workflows')
    .set(authHeader(token))
    .send({
      name: 'Scheduled Activity Workflow',
      trigger: { type: 'scheduled', config: { cron: '* * * * *' } },
      actions: [{ type: 'log_activity', config: { description: 'Scheduled workflow ran for {{workflow.name}}' } }],
    });
  assert.equal(scheduled.status, 201);
  const scheduledId = scheduled.body.data._id;
  const scheduledActivate = await request.post(`/api/v1/workflows/${scheduledId}/activate`).set(authHeader(token));
  assert.equal(scheduledActivate.status, 200);

  const jobResult = await runWorkflowJob(new Date());
  assert.ok(jobResult.executed >= 1);

  const scheduledExecutions = await request.get(`/api/v1/workflows/${scheduledId}/executions`).set(authHeader(token));
  assert.ok(scheduledExecutions.body.data.length >= 1);
  assert.equal(scheduledExecutions.body.data[0].triggerType, 'scheduled');

  const list = await request.get('/api/v1/workflows?status=inactive').set(authHeader(token));
  assert.equal(list.status, 200);

  const removed = await request.delete(`/api/v1/workflows/${workflowId}`).set(authHeader(token));
  assert.equal(removed.status, 200);
  const afterDelete = await request.get(`/api/v1/workflows/${workflowId}`).set(authHeader(token));
  assert.equal(afterDelete.status, 404);
});
