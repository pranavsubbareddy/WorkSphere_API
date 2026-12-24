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
} = require('./helpers/testEnv');

let orgAdmin;
let token;

before(async () => startTestEnv());
after(async () => stopTestEnv());

beforeEach(async () => {
  await resetDatabase();
  orgAdmin = await registerOrganization('Tasks Org', uniqueEmail('admin'));
  token = orgAdmin.accessToken;
});

test('Task lifecycle, comments, progress and permissions', async () => {
  const request = getRequest();
  const pm = await createAndLoginUser(token, { role: 'project_manager', email: 'pm@tasks.test' });
  const assignee = await createAndLoginUser(token, { role: 'employee', email: 'assignee@tasks.test' });
  const teammate = await createAndLoginUser(token, { role: 'employee', email: 'teammate@tasks.test' });

  const dept = await request.post('/api/v1/departments').set(authHeader(token)).send({ name: 'Engineering', code: 'ENG' });
  const departmentId = dept.body.data._id;
  const project = await request
    .post('/api/v1/projects')
    .set(authHeader(token))
    .send({ name: 'Task Project', code: 'TPROJ', manager: pm.user._id, department: departmentId, members: [assignee.user._id, teammate.user._id] });
  const projectId = project.body.data._id;

  const invalidTask = await request
    .post('/api/v1/tasks')
    .set(authHeader(token))
    .send({ project: projectId, title: 'Bad dates', startDate: '2026-12-31', dueDate: '2026-01-01' });
  assert.equal(invalidTask.status, 400);

  const created = await request
    .post('/api/v1/tasks')
    .set(authHeader(token))
    .send({
      project: projectId,
      title: 'Build auth module',
      description: 'Implement JWT authentication',
      assignee: assignee.user._id,
      priority: 'high',
      dueDate: '2026-12-31',
      estimatedHours: 8,
      tags: ['backend', 'auth'],
    });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.status, 'todo');
  assert.equal(created.body.data.assignee._id, assignee.user._id);
  const taskId = created.body.data._id;

  // Assignee sees task, teammate (non-assignee employee) does not
  const assigneeGet = await request.get(`/api/v1/tasks/${taskId}`).set(authHeader(assignee.auth.accessToken));
  assert.equal(assigneeGet.status, 200);

  const teammateGet = await request.get(`/api/v1/tasks/${taskId}`).set(authHeader(teammate.auth.accessToken));
  assert.equal(teammateGet.status, 403);

  const assigneeList = await request.get('/api/v1/tasks?status=todo&priority=high&search=auth').set(authHeader(assignee.auth.accessToken));
  assert.equal(assigneeList.status, 200);
  assert.equal(assigneeList.body.data.length, 1);

  const teammateList = await request.get('/api/v1/tasks').set(authHeader(teammate.auth.accessToken));
  assert.equal(teammateList.status, 200);
  assert.equal(teammateList.body.data.length, 0);

  // Assignee can update status and logged hours, but not title or assignee
  const statusUpdate = await request
    .patch(`/api/v1/tasks/${taskId}/status`)
    .set(authHeader(assignee.auth.accessToken))
    .send({ status: 'in_progress' });
  assert.equal(statusUpdate.status, 200);
  assert.equal(statusUpdate.body.data.status, 'in_progress');

  const logged = await request
    .patch(`/api/v1/tasks/${taskId}`)
    .set(authHeader(assignee.auth.accessToken))
    .send({ loggedHours: 3 });
  assert.equal(logged.status, 200);
  assert.equal(logged.body.data.loggedHours, 3);

  const titleUpdate = await request
    .patch(`/api/v1/tasks/${taskId}`)
    .set(authHeader(assignee.auth.accessToken))
    .send({ title: 'Hacked title' });
  assert.equal(titleUpdate.status, 403);

  const assignAttempt = await request
    .patch(`/api/v1/tasks/${taskId}/assign`)
    .set(authHeader(assignee.auth.accessToken))
    .send({ assignee: teammate.user._id });
  assert.equal(assignAttempt.status, 403);

  const done = await request
    .patch(`/api/v1/tasks/${taskId}/status`)
    .set(authHeader(assignee.auth.accessToken))
    .send({ status: 'done' });
  assert.equal(done.status, 200);
  assert.ok(done.body.data.completedAt);

  const projectAfterDone = await request.get(`/api/v1/projects/${projectId}`).set(authHeader(token));
  assert.equal(projectAfterDone.body.data.progress, 100);

  // Priority update by manager
  const priorityUpdate = await request
    .patch(`/api/v1/tasks/${taskId}/priority`)
    .set(authHeader(pm.auth.accessToken))
    .send({ priority: 'urgent' });
  assert.equal(priorityUpdate.status, 200);
  assert.equal(priorityUpdate.body.data.priority, 'urgent');

  // Comments
  const comment = await request
    .post(`/api/v1/tasks/${taskId}/comments`)
    .set(authHeader(assignee.auth.accessToken))
    .send({ content: 'Completed the module.' });
  assert.equal(comment.status, 201);
  const commentId = comment.body.data._id;

  const commentList = await request.get(`/api/v1/tasks/${taskId}/comments`).set(authHeader(assignee.auth.accessToken));
  assert.equal(commentList.status, 200);
  assert.equal(commentList.body.data.length, 1);

  const teammateComment = await request
    .post(`/api/v1/tasks/${taskId}/comments`)
    .set(authHeader(teammate.auth.accessToken))
    .send({ content: 'Not allowed' });
  assert.equal(teammateComment.status, 403);

  const commentEdit = await request
    .patch(`/api/v1/tasks/${taskId}/comments/${commentId}`)
    .set(authHeader(assignee.auth.accessToken))
    .send({ content: 'Completed and tested the module.' });
  assert.equal(commentEdit.status, 200);
  assert.equal(commentEdit.body.data.isEdited, true);

  const commentDelete = await request
    .delete(`/api/v1/tasks/${taskId}/comments/${commentId}`)
    .set(authHeader(assignee.auth.accessToken));
  assert.equal(commentDelete.status, 200);

  const activity = await request.get(`/api/v1/tasks/${taskId}/activity`).set(authHeader(assignee.auth.accessToken));
  assert.equal(activity.status, 200);
  assert.ok(activity.body.meta.total >= 3);

  // Reassign to teammate
  const reassign = await request
    .patch(`/api/v1/tasks/${taskId}/assign`)
    .set(authHeader(pm.auth.accessToken))
    .send({ assignee: teammate.user._id });
  assert.equal(reassign.status, 200);
  assert.equal(reassign.body.data.assignee._id, teammate.user._id);

  const newAssigneeGet = await request.get(`/api/v1/tasks/${taskId}`).set(authHeader(teammate.auth.accessToken));
  assert.equal(newAssigneeGet.status, 200);

  // Validation and delete
  const invalidId = await request.get('/api/v1/tasks/not-an-id').set(authHeader(token));
  assert.equal(invalidId.status, 400);

  const teammateDelete = await request.delete(`/api/v1/tasks/${taskId}`).set(authHeader(teammate.auth.accessToken));
  assert.equal(teammateDelete.status, 403);

  const removed = await request.delete(`/api/v1/tasks/${taskId}`).set(authHeader(pm.auth.accessToken));
  assert.equal(removed.status, 200);
  const afterDelete = await request.get(`/api/v1/tasks/${taskId}`).set(authHeader(pm.auth.accessToken));
  assert.equal(afterDelete.status, 404);
});
