const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestEnv, stopTestEnv, getRequest, registerOrganization, uniqueEmail } = require('../helpers/testEnv');

before(async () => startTestEnv());
after(async () => stopTestEnv());

test('Refresh-token reuse revokes the token family (race risk documentation)', async () => {
  const request = getRequest();
  const registered = await registerOrganization('Race Org', uniqueEmail('race'));
  const oldRefresh = registered.refreshToken;

  const refreshed = await request.post('/api/v1/auth/refresh-token').send({ refreshToken: oldRefresh });
  assert.equal(refreshed.status, 200);

  const reuse = await request.post('/api/v1/auth/refresh-token').send({ refreshToken: oldRefresh });
  assert.equal(reuse.status, 401);

  // Current behavior: reuse revokes all tokens, including the rotated one.
  const afterReuse = await request.post('/api/v1/auth/refresh-token').send({ refreshToken: refreshed.body.data.refreshToken });
  assert.equal(afterReuse.status, 401);
});