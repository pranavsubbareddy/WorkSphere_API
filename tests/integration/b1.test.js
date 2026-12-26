const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestEnv, stopTestEnv, getRequest } = require('../helpers/testEnv');

before(async () => startTestEnv());
after(async () => stopTestEnv());

test('CORS exposes Content-Disposition and X-Request-Id headers', async () => {
  const request = getRequest();
  const res = await request.get('/api/v1/system/health').set('Origin', 'http://localhost:5173');
  assert.equal(res.status, 200);
  const exposed = res.headers['access-control-expose-headers'] || '';
  assert.match(exposed, /Content-Disposition/i);
  assert.match(exposed, /X-Request-Id/i);
});