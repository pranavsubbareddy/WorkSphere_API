const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  startTestEnv,
  stopTestEnv,
  resetDatabase,
  getRequest,
  registerOrganization,
  uniqueEmail,
  authHeader,
  login,
  readLastEmailFor,
  extractTokenFromEmail,
} = require('./helpers/testEnv');

before(async () => startTestEnv());
after(async () => stopTestEnv());
beforeEach(async () => resetDatabase());

test('POST /auth/register creates organization and org admin', async () => {
  const request = getRequest();
  const email = uniqueEmail('founder');
  const res = await request.post('/api/v1/auth/register').send({
    firstName: 'Founder',
    lastName: 'One',
    email,
    password: 'Password123',
    organizationName: 'Nova Labs',
  });

  assert.equal(res.status, 201);
  assert.equal(res.body.success, true);
  assert.ok(res.body.data.accessToken);
  assert.ok(res.body.data.refreshToken);
  assert.equal(res.body.data.user.email, email);
  assert.equal(res.body.data.user.role, 'org_admin');
  assert.equal(res.body.data.user.password, undefined);
  assert.equal(res.body.data.organization.name, 'Nova Labs');
});

test('POST /auth/register rejects invalid payload and duplicate email', async () => {
  const request = getRequest();
  const invalid = await request.post('/api/v1/auth/register').send({ email: 'not-an-email', password: '123' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.success, false);
  assert.ok(Array.isArray(invalid.body.errors));

  const email = uniqueEmail('dup');
  const org = await registerOrganization('Dup Org', email);
  const enableSelfRegistration = await request
    .patch(`/api/v1/organizations/${org.organization.id}/settings`)
    .set(authHeader(org.accessToken))
    .send({ allowSelfRegistration: true });
  assert.equal(enableSelfRegistration.status, 200);

  const duplicate = await request.post('/api/v1/auth/register').send({
    firstName: 'Dup',
    lastName: 'User',
    email,
    password: 'Password123',
    organizationId: org.organization.id,
  });
  assert.equal(duplicate.status, 409);
});

test('POST /auth/login returns tokens and rejects wrong credentials', async () => {
  const request = getRequest();
  const email = uniqueEmail('login');
  await registerOrganization('Login Org', email);

  const wrong = await login(email, 'WrongPassword1');
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.success, false);

  const ok = await login(email, 'Password123');
  assert.equal(ok.status, 200);
  assert.ok(ok.body.data.accessToken);
  assert.ok(ok.body.data.refreshToken);
  assert.ok(ok.body.data.user.lastLoginAt);

  const me = await request.get('/api/v1/auth/me').set(authHeader(ok.body.data.accessToken));
  assert.equal(me.status, 200);
  assert.equal(me.body.data.user.email, email);
  assert.ok(Array.isArray(me.body.data.permissions));
  assert.ok(me.body.data.permissions.includes('user:create'));

  const unauthenticated = await request.get('/api/v1/auth/me');
  assert.equal(unauthenticated.status, 401);
});

test('POST /auth/refresh-token rotates tokens and detects reuse', async () => {
  const request = getRequest();
  const email = uniqueEmail('refresh');
  const registered = await registerOrganization('Refresh Org', email);
  const oldRefresh = registered.refreshToken;

  const refreshed = await request.post('/api/v1/auth/refresh-token').send({ refreshToken: oldRefresh });
  assert.equal(refreshed.status, 200);
  assert.notEqual(refreshed.body.data.refreshToken, oldRefresh);
  assert.ok(refreshed.body.data.accessToken);

  const reuse = await request.post('/api/v1/auth/refresh-token').send({ refreshToken: oldRefresh });
  assert.equal(reuse.status, 401);

  // Reuse detection revokes the token family, so the rotated token is revoked too.
  const afterReuse = await request.post('/api/v1/auth/refresh-token').send({ refreshToken: refreshed.body.data.refreshToken });
  assert.equal(afterReuse.status, 401);

  const freshLogin = await login(email, 'Password123');
  assert.equal(freshLogin.status, 200);
});

test('POST /auth/logout revokes the refresh token', async () => {
  const request = getRequest();
  const email = uniqueEmail('logout');
  const registered = await registerOrganization('Logout Org', email);

  const logout = await request
    .post('/api/v1/auth/logout')
    .set(authHeader(registered.accessToken))
    .send({ refreshToken: registered.refreshToken });
  assert.equal(logout.status, 200);

  const refresh = await request.post('/api/v1/auth/refresh-token').send({ refreshToken: registered.refreshToken });
  assert.equal(refresh.status, 401);
});

test('POST /auth/change-password updates password and invalidates sessions', async () => {
  const request = getRequest();
  const email = uniqueEmail('change');
  const registered = await registerOrganization('Change Org', email);

  const wrongCurrent = await request
    .post('/api/v1/auth/change-password')
    .set(authHeader(registered.accessToken))
    .send({ currentPassword: 'Nope12345', newPassword: 'NewPassword123' });
  assert.equal(wrongCurrent.status, 400);

  const changed = await request
    .post('/api/v1/auth/change-password')
    .set(authHeader(registered.accessToken))
    .send({ currentPassword: 'Password123', newPassword: 'NewPassword123' });
  assert.equal(changed.status, 200);

  const oldLogin = await login(email, 'Password123');
  assert.equal(oldLogin.status, 401);
  const newLogin = await login(email, 'NewPassword123');
  assert.equal(newLogin.status, 200);
});

test('Forget and reset password flow works with emailed token', async () => {
  const request = getRequest();
  const email = uniqueEmail('reset');
  await registerOrganization('Reset Org', email);

  const forgot = await request.post('/api/v1/auth/forgot-password').send({ email });
  assert.equal(forgot.status, 200);

  const emailEntry = await readLastEmailFor(email);
  const token = extractTokenFromEmail(emailEntry);
  assert.ok(token, 'reset token should be found in email log');

  const invalidToken = await request.post('/api/v1/auth/reset-password').send({ token: 'invalid', password: 'ResetPass123' });
  assert.equal(invalidToken.status, 400);

  const reset = await request.post('/api/v1/auth/reset-password').send({ token, password: 'ResetPass123' });
  assert.equal(reset.status, 200);

  const loginNew = await login(email, 'ResetPass123');
  assert.equal(loginNew.status, 200);
});

test('Email verification flow works end to end', async () => {
  const request = getRequest();
  const email = uniqueEmail('verify');
  const registered = await registerOrganization('Verify Org', email);

  const emailEntry = await readLastEmailFor(email);
  const token = extractTokenFromEmail(emailEntry);
  assert.ok(token);

  const verified = await request.post('/api/v1/auth/verify-email').send({ token });
  assert.equal(verified.status, 200);

  const resend = await request
    .post('/api/v1/auth/resend-verification')
    .set(authHeader(registered.accessToken));
  assert.equal(resend.status, 400);
});
