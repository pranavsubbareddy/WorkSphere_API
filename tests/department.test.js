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
  orgAdmin = await registerOrganization('Departments Org', uniqueEmail('admin'));
  token = orgAdmin.accessToken;
});

test('Department CRUD, manager assignment and statistics', async () => {
  const request = getRequest();

  const created = await request
    .post('/api/v1/departments')
    .set(authHeader(token))
    .send({ name: 'Engineering', code: 'eng', description: 'Builds the product', budget: 100000, location: 'Hyderabad' });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.code, 'ENG');
  const departmentId = created.body.data._id;

  const duplicate = await request
    .post('/api/v1/departments')
    .set(authHeader(token))
    .send({ name: 'Engineering', code: 'ENG2' });
  assert.equal(duplicate.status, 409);

  const invalid = await request.post('/api/v1/departments').set(authHeader(token)).send({ name: 'X' });
  assert.equal(invalid.status, 400);

  const list = await request.get('/api/v1/departments?search=eng').set(authHeader(token));
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);
  assert.equal(list.body.data[0].employeeCount, 0);
  assert.equal(list.body.meta.total, 1);

  const fetched = await request.get(`/api/v1/departments/${departmentId}`).set(authHeader(token));
  assert.equal(fetched.status, 200);
  assert.equal(fetched.body.data.name, 'Engineering');

  const updated = await request
    .patch(`/api/v1/departments/${departmentId}`)
    .set(authHeader(token))
    .send({ description: 'Platform engineering', budget: 200000 });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.budget, 200000);

  const manager = await createAndLoginUser(token, { role: 'department_manager', email: 'dept.manager@dep.test' });
  const managerAssign = await request
    .patch(`/api/v1/departments/${departmentId}/manager`)
    .set(authHeader(token))
    .send({ manager: manager.user._id });
  assert.equal(managerAssign.status, 200);
  assert.equal(managerAssign.body.data.manager._id, manager.user._id);

  const employees = await request.get(`/api/v1/departments/${departmentId}/employees`).set(authHeader(token));
  assert.equal(employees.status, 200);
  assert.equal(employees.body.data.length, 1);
  assert.equal(employees.body.data[0]._id, manager.user._id);

  const project = await request
    .post('/api/v1/projects')
    .set(authHeader(token))
    .send({ name: 'Core Platform', code: 'CORE', department: departmentId });
  assert.equal(project.status, 201);

  const projects = await request.get(`/api/v1/departments/${departmentId}/projects`).set(authHeader(token));
  assert.equal(projects.status, 200);
  assert.equal(projects.body.data.length, 1);

  const stats = await request.get(`/api/v1/departments/${departmentId}/statistics`).set(authHeader(token));
  assert.equal(stats.status, 200);
  assert.equal(stats.body.data.employees.total, 1);
  assert.equal(stats.body.data.projects.total, 1);
  assert.ok(stats.body.data.tasks);
  assert.ok(stats.body.data.attendanceToday);

  // Department managers may update their own department, but not create new ones
  const managerUpdate = await request
    .patch(`/api/v1/departments/${departmentId}`)
    .set(authHeader(manager.auth.accessToken))
    .send({ location: 'Remote' });
  assert.equal(managerUpdate.status, 200);
  assert.equal(managerUpdate.body.data.location, 'Remote');

  const managerCreate = await request
    .post('/api/v1/departments')
    .set(authHeader(manager.auth.accessToken))
    .send({ name: 'Sales', code: 'SALES' });
  assert.equal(managerCreate.status, 403);

  // Employees cannot create or delete departments
  const { auth: employeeAuth } = await createAndLoginUser(token);
  const employeeCreate = await request
    .post('/api/v1/departments')
    .set(authHeader(employeeAuth.accessToken))
    .send({ name: 'HR', code: 'HR' });
  assert.equal(employeeCreate.status, 403);

  const removed = await request.delete(`/api/v1/departments/${departmentId}`).set(authHeader(token));
  assert.equal(removed.status, 200);
  const afterDelete = await request.get(`/api/v1/departments/${departmentId}`).set(authHeader(token));
  assert.equal(afterDelete.status, 404);
});
