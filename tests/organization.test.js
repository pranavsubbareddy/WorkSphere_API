const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  startTestEnv,
  stopTestEnv,
  resetDatabase,
  getRequest,
  loginSuperAdmin,
  registerOrganization,
  uniqueEmail,
  authHeader,
} = require('./helpers/testEnv');

before(async () => startTestEnv());
after(async () => stopTestEnv());
beforeEach(async () => resetDatabase());

test('Organization CRUD and settings as super admin', async () => {
  const request = getRequest();
  const superAdmin = await loginSuperAdmin();

  const created = await request
    .post('/api/v1/organizations')
    .set(authHeader(superAdmin.accessToken))
    .send({ name: 'Global Corp', email: 'contact@global.test', industry: 'Technology' });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.name, 'Global Corp');
  assert.equal(created.body.data.slug, 'global-corp');
  const orgId = created.body.data._id;

  const list = await request.get('/api/v1/organizations').set(authHeader(superAdmin.accessToken));
  assert.equal(list.status, 200);
  assert.ok(list.body.data.length >= 1);
  assert.ok(list.body.meta.total >= 1);

  const fetched = await request.get(`/api/v1/organizations/${orgId}`).set(authHeader(superAdmin.accessToken));
  assert.equal(fetched.status, 200);
  assert.equal(fetched.body.data.stats.users, 0);

  const updated = await request
    .patch(`/api/v1/organizations/${orgId}`)
    .set(authHeader(superAdmin.accessToken))
    .send({ phone: '1234567890', city: 'Hyderabad' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.city, 'Hyderabad');

  const settings = await request
    .patch(`/api/v1/organizations/${orgId}/settings`)
    .set(authHeader(superAdmin.accessToken))
    .send({ lateGraceMinutes: 10, workingHours: { start: '09:30', end: '18:30' }, allowSelfRegistration: true });
  assert.equal(settings.status, 200);
  assert.equal(settings.body.data.settings.lateGraceMinutes, 10);
  assert.equal(settings.body.data.settings.workingHours.start, '09:30');

  const getSettings = await request.get(`/api/v1/organizations/${orgId}/settings`).set(authHeader(superAdmin.accessToken));
  assert.equal(getSettings.status, 200);
  assert.equal(getSettings.body.data.settings.allowSelfRegistration, true);

  const removed = await request.delete(`/api/v1/organizations/${orgId}`).set(authHeader(superAdmin.accessToken));
  assert.equal(removed.status, 200);
  const afterDelete = await request.get(`/api/v1/organizations/${orgId}`).set(authHeader(superAdmin.accessToken));
  assert.equal(afterDelete.status, 404);
});

test('Organization admin cannot access another organization or create organizations', async () => {
  const request = getRequest();
  const superAdmin = await loginSuperAdmin();
  const orgA = await registerOrganization('Alpha Org', uniqueEmail('alpha'));
  const orgB = await registerOrganization('Beta Org', uniqueEmail('beta'));

  const crossRead = await request
    .get(`/api/v1/organizations/${orgB.organization.id}`)
    .set(authHeader(orgA.accessToken));
  assert.equal(crossRead.status, 404);

  const crossPatch = await request
    .patch(`/api/v1/organizations/${orgB.organization.id}`)
    .set(authHeader(orgA.accessToken))
    .send({ name: 'Hacked' });
  assert.equal(crossPatch.status, 404);

  const crossHeader = await request
    .get('/api/v1/users')
    .set(authHeader(orgA.accessToken))
    .set('x-organization-id', orgB.organization.id);
  assert.equal(crossHeader.status, 403);

  const createOrg = await request
    .post('/api/v1/organizations')
    .set(authHeader(orgA.accessToken))
    .send({ name: 'Rogue Org' });
  assert.equal(createOrg.status, 403);

  // Super admin can create an organization and assign its id in the header.
  const created = await request
    .post('/api/v1/organizations')
    .set(authHeader(superAdmin.accessToken))
    .send({ name: 'Gamma Org' });
  assert.equal(created.status, 201);
  const users = await request
    .get('/api/v1/users')
    .set(authHeader(superAdmin.accessToken))
    .set('x-organization-id', created.body.data._id);
  assert.equal(users.status, 200);
  assert.equal(users.body.data.length, 0);
});

test('Organization validation rejects invalid payloads and ids', async () => {
  const request = getRequest();
  const superAdmin = await loginSuperAdmin();

  const invalid = await request
    .post('/api/v1/organizations')
    .set(authHeader(superAdmin.accessToken))
    .send({ name: 'A' });
  assert.equal(invalid.status, 400);

  const invalidId = await request
    .get('/api/v1/organizations/not-an-object-id')
    .set(authHeader(superAdmin.accessToken));
  assert.equal(invalidId.status, 400);

  const missing = await request
    .get('/api/v1/organizations/64b7f0f0f0f0f0f0f0f0f0f0')
    .set(authHeader(superAdmin.accessToken));
  assert.equal(missing.status, 404);
});
