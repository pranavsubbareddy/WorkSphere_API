const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestEnv, stopTestEnv, getRequest, registerOrganization, uniqueEmail, authHeader } = require('../helpers/testEnv');

before(async () => startTestEnv());
after(async () => stopTestEnv());

test('Error responses include code field', async () => {
  const request = getRequest();
  const loginBad = await request.post('/api/v1/auth/login').send({ email: 'nope@test.local', password: 'Wrong1234' });
  assert.equal(loginBad.status, 401);
  assert.equal(loginBad.body.code, 'INVALID_CREDENTIALS');

  const org = await registerOrganization('Code Org', uniqueEmail('codeadmin'));
  const noOrg = await request.get('/api/v1/attendance/today').set(authHeader(org.accessToken));
  // org exists so not required; test validation code instead
  const badId = await request.get('/api/v1/attendance/abc').set(authHeader(org.accessToken));
  assert.equal(badId.status, 400);
  assert.equal(badId.body.code, 'VALIDATION_FAILED');
});