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
  login,
} = require('./helpers/testEnv');

let orgAdmin;
let token;

before(async () => {
  await startTestEnv();
});

after(async () => stopTestEnv());

beforeEach(async () => {
  await resetDatabase();
  orgAdmin = await registerOrganization('People Org', uniqueEmail('admin'));
  token = orgAdmin.accessToken;
});

test('User CRUD with search, filter and pagination', async () => {
  const request = getRequest();
  const { res: created } = await createUser(token, {
    firstName: 'Alice',
    lastName: 'Walker',
    email: 'alice@people.test',
    role: 'project_manager',
    designation: 'PM',
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.email, 'alice@people.test');
  assert.equal(created.body.data.password, undefined);
  const userId = created.body.data._id;

  const { res: second } = await createUser(token, { firstName: 'Bob', email: 'bob@people.test' });
  assert.equal(second.status, 201);

  const duplicate = await createUser(token, { email: 'alice@people.test' });
  assert.equal(duplicate.res.status, 409);

  const list = await request.get('/api/v1/users?page=1&limit=1&sortBy=firstName&sortOrder=asc').set(authHeader(token));
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);
  assert.equal(list.body.meta.total, 3); // org admin + alice + bob
  assert.equal(list.body.meta.totalPages, 3);

  const search = await request.get('/api/v1/users?search=alice&role=project_manager').set(authHeader(token));
  assert.equal(search.status, 200);
  assert.equal(search.body.data.length, 1);
  assert.equal(search.body.data[0].firstName, 'Alice');

  const fetched = await request.get(`/api/v1/users/${userId}`).set(authHeader(token));
  assert.equal(fetched.status, 200);
  assert.equal(fetched.body.data.designation, 'PM');

  const updated = await request
    .patch(`/api/v1/users/${userId}`)
    .set(authHeader(token))
    .send({ designation: 'Senior PM', phone: '9999999999' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.designation, 'Senior PM');

  const invalidId = await request.get('/api/v1/users/bad-id').set(authHeader(token));
  assert.equal(invalidId.status, 400);

  const removed = await request.delete(`/api/v1/users/${second.body.data._id}`).set(authHeader(token));
  assert.equal(removed.status, 200);
  const afterDelete = await request.get(`/api/v1/users/${second.body.data._id}`).set(authHeader(token));
  assert.equal(afterDelete.status, 404);
});

test('Role, status and department assignment follow RBAC and hierarchy', async () => {
  const request = getRequest();
  const superAdminCreate = await createUser(token, { role: 'super_admin' });
  assert.equal(superAdminCreate.res.status, 403);

  const deptRes = await request
    .post('/api/v1/departments')
    .set(authHeader(token))
    .send({ name: 'Engineering', code: 'ENG' });
  assert.equal(deptRes.status, 201);
  const departmentId = deptRes.body.data._id;

  const { res: userRes, payload } = await createUser(token, { email: 'jane@people.test' });
  assert.equal(userRes.status, 201);
  const userId = userRes.body.data._id;

  const roleRes = await request
    .patch(`/api/v1/users/${userId}/role`)
    .set(authHeader(token))
    .send({ role: 'hr_manager' });
  assert.equal(roleRes.status, 200);
  assert.equal(roleRes.body.data.role, 'hr_manager');

  const deptAssign = await request
    .patch(`/api/v1/users/${userId}/department`)
    .set(authHeader(token))
    .send({ department: departmentId });
  assert.equal(deptAssign.status, 200);
  assert.equal(deptAssign.body.data.department._id, departmentId);

  const statusRes = await request
    .patch(`/api/v1/users/${userId}/status`)
    .set(authHeader(token))
    .send({ status: 'suspended' });
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.body.data.status, 'suspended');

  const blockedLogin = await login(payload.email, payload.password);
  assert.equal(blockedLogin.status, 403);

  // Employee cannot manage users
  const { auth: employeeAuth } = await createAndLoginUser(token);
  const forbidden = await request
    .post('/api/v1/users')
    .set(authHeader(employeeAuth.accessToken))
    .send({ firstName: 'X', lastName: 'Y', email: uniqueEmail(), password: 'Password123' });
  assert.equal(forbidden.status, 403);

  const forbiddenList = await request.get('/api/v1/users').set(authHeader(employeeAuth.accessToken));
  assert.equal(forbiddenList.status, 403);
});

test('User projects, tasks and activity endpoints enforce self access', async () => {
  const request = getRequest();
  const { user: employee, auth: employeeAuth } = await createAndLoginUser(token, { email: 'emp@people.test' });
  const { auth: otherAuth } = await createAndLoginUser(token, { email: 'other@people.test' });

  const ownProjects = await request.get(`/api/v1/users/${employee._id}/projects`).set(authHeader(employeeAuth.accessToken));
  assert.equal(ownProjects.status, 200);
  assert.ok(Array.isArray(ownProjects.body.data));

  const ownTasks = await request.get(`/api/v1/users/${employee._id}/tasks`).set(authHeader(employeeAuth.accessToken));
  assert.equal(ownTasks.status, 200);

  const ownActivity = await request.get(`/api/v1/users/${employee._id}/activity`).set(authHeader(employeeAuth.accessToken));
  assert.equal(ownActivity.status, 200);
  assert.ok(ownActivity.body.meta.total >= 1);

  const otherTasks = await request.get(`/api/v1/users/${employee._id}/tasks`).set(authHeader(otherAuth.accessToken));
  assert.equal(otherTasks.status, 403);

  // Employee can read own profile, not another user's
  const ownProfile = await request.get(`/api/v1/users/${employee._id}`).set(authHeader(employeeAuth.accessToken));
  assert.equal(ownProfile.status, 200);
  const otherProfile = await request.get(`/api/v1/users/${orgAdmin.user._id}`).set(authHeader(employeeAuth.accessToken));
  assert.equal(otherProfile.status, 403);
});
