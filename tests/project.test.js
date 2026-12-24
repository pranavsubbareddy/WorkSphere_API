const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  startTestEnv,
  stopTestEnv,
  resetDatabase,
  getRequest,
  registerOrganization,
  createUser,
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
  orgAdmin = await registerOrganization('Projects Org', uniqueEmail('admin'));
  token = orgAdmin.accessToken;
});

test('Project lifecycle with members, status and activity', async () => {
  const request = getRequest();
  const pm = await createAndLoginUser(token, { role: 'project_manager', email: 'pm@proj.test' });
  const member1 = await createAndLoginUser(token, { role: 'employee', email: 'member1@proj.test' });
  const member2 = await createAndLoginUser(token, { role: 'employee', email: 'member2@proj.test' });
  const outsider = await createAndLoginUser(token, { role: 'employee', email: 'outsider@proj.test' });

  const dept = await request.post('/api/v1/departments').set(authHeader(token)).send({ name: 'Platform', code: 'PLAT' });
  const departmentId = dept.body.data._id;

  const invalidDates = await request
    .post('/api/v1/projects')
    .set(authHeader(token))
    .send({ name: 'Bad Dates', code: 'BADD', startDate: '2026-12-31', endDate: '2026-01-01' });
  assert.equal(invalidDates.status, 400);

  const created = await request
    .post('/api/v1/projects')
    .set(authHeader(token))
    .send({
      name: 'WorkSphere Core',
      code: 'core',
      description: 'Main platform',
      manager: pm.user._id,
      department: departmentId,
      members: [member1.user._id],
      priority: 'high',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      budget: 50000,
    });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.code, 'CORE');
  assert.equal(created.body.data.members.length, 2);
  const projectId = created.body.data._id;

  const duplicateCode = await request
    .post('/api/v1/projects')
    .set(authHeader(token))
    .send({ name: 'Another', code: 'CORE' });
  assert.equal(duplicateCode.status, 409);

  // Visibility: member sees it, outsider does not
  const memberList = await request.get('/api/v1/projects').set(authHeader(member1.auth.accessToken));
  assert.equal(memberList.status, 200);
  assert.equal(memberList.body.data.length, 1);

  const outsiderList = await request.get('/api/v1/projects').set(authHeader(outsider.auth.accessToken));
  assert.equal(outsiderList.status, 200);
  assert.equal(outsiderList.body.data.length, 0);

  const outsiderGet = await request.get(`/api/v1/projects/${projectId}`).set(authHeader(outsider.auth.accessToken));
  assert.equal(outsiderGet.status, 403);

  const outsiderCreate = await request
    .post('/api/v1/projects')
    .set(authHeader(outsider.auth.accessToken))
    .send({ name: 'Nope', code: 'NOPE' });
  assert.equal(outsiderCreate.status, 403);

  // Project manager can update and change status
  const pmUpdate = await request
    .patch(`/api/v1/projects/${projectId}`)
    .set(authHeader(pm.auth.accessToken))
    .send({ description: 'Updated description', priority: 'urgent' });
  assert.equal(pmUpdate.status, 200);
  assert.equal(pmUpdate.body.data.priority, 'urgent');

  const statusUpdate = await request
    .patch(`/api/v1/projects/${projectId}/status`)
    .set(authHeader(pm.auth.accessToken))
    .send({ status: 'active' });
  assert.equal(statusUpdate.status, 200);
  assert.equal(statusUpdate.body.data.status, 'active');

  // Members management
  const addMember = await request
    .post(`/api/v1/projects/${projectId}/members`)
    .set(authHeader(pm.auth.accessToken))
    .send({ userId: member2.user._id });
  assert.equal(addMember.status, 200);
  assert.equal(addMember.body.data.members.length, 3);

  const members = await request.get(`/api/v1/projects/${projectId}/members`).set(authHeader(member1.auth.accessToken));
  assert.equal(members.status, 200);
  assert.equal(members.body.data.members.length, 3);

  const removeManager = await request
    .delete(`/api/v1/projects/${projectId}/members/${pm.user._id}`)
    .set(authHeader(pm.auth.accessToken));
  assert.equal(removeManager.status, 400);

  const removeMember = await request
    .delete(`/api/v1/projects/${projectId}/members/${member2.user._id}`)
    .set(authHeader(pm.auth.accessToken));
  assert.equal(removeMember.status, 200);
  assert.equal(removeMember.body.data.members.length, 2);

  const tasks = await request.get(`/api/v1/projects/${projectId}/tasks`).set(authHeader(member1.auth.accessToken));
  assert.equal(tasks.status, 200);
  assert.equal(tasks.body.data.length, 0);

  const activity = await request.get(`/api/v1/projects/${projectId}/activity`).set(authHeader(token));
  assert.equal(activity.status, 200);
  assert.ok(activity.body.meta.total >= 3);

  const incomplete = await request.patch(`/api/v1/projects/${projectId}/status`).set(authHeader(pm.auth.accessToken)).send({ status: 'unknown' });
  assert.equal(incomplete.status, 400);

  const removed = await request.delete(`/api/v1/projects/${projectId}`).set(authHeader(token));
  assert.equal(removed.status, 200);
  const afterDelete = await request.get(`/api/v1/projects/${projectId}`).set(authHeader(token));
  assert.equal(afterDelete.status, 404);
});
