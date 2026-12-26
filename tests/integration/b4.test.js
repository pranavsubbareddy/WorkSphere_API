const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestEnv, stopTestEnv, getRequest, registerOrganization, uniqueEmail, authHeader, createAndLoginUser } = require('../helpers/testEnv');

before(async () => startTestEnv());
after(async () => stopTestEnv());

test('GET /attendance/today returns state and flags', async () => {
  const request = getRequest();
  const org = await registerOrganization('Today Org', uniqueEmail('todayadmin'));
  const employee = await createAndLoginUser(org.accessToken, { role: 'employee' });

  const beforeCheckIn = await request.get('/api/v1/attendance/today').set(authHeader(employee.auth.accessToken));
  assert.equal(beforeCheckIn.status, 200);
  assert.equal(beforeCheckIn.body.data.record, null);
  assert.equal(beforeCheckIn.body.data.canCheckIn, true);
  assert.equal(beforeCheckIn.body.data.canCheckOut, false);

  const checkIn = await request.post('/api/v1/attendance/check-in').set(authHeader(employee.auth.accessToken)).send({});
  assert.equal(checkIn.status, 201);

  const afterCheckIn = await request.get('/api/v1/attendance/today').set(authHeader(employee.auth.accessToken));
  assert.equal(afterCheckIn.status, 200);
  assert.ok(afterCheckIn.body.data.record);
  assert.equal(afterCheckIn.body.data.canCheckIn, false);
  assert.equal(afterCheckIn.body.data.canCheckOut, true);
});