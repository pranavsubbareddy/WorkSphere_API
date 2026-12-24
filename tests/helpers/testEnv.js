const path = require('path');
const fs = require('fs');

process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_ENABLED = 'false';
process.env.ENABLE_CRON = 'false';
process.env.JWT_ACCESS_SECRET = 'test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';
process.env.BCRYPT_SALT_ROUNDS = '4';
process.env.LOG_DIR = path.join(__dirname, '..', 'tmp', 'logs');
process.env.UPLOAD_DIR = path.join(__dirname, '..', 'tmp', 'uploads');
process.env.SUPER_ADMIN_EMAIL = 'superadmin@worksphere.test';
process.env.SUPER_ADMIN_PASSWORD = 'SuperAdmin123!';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.AUTH_MAX_LOGIN_ATTEMPTS = '5';
process.env.AUTH_LOCKOUT_MINUTES = '15';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const supertest = require('supertest');

let mongod = null;
let request = null;
let app = null;

async function startTestEnv() {
  mongod = await MongoMemoryServer.create();
  const database = require('../../src/config/database');
  const seed = require('../../src/config/seed');
  await database.connectDB(mongod.getUri());
  await seed.seedDatabase();
  app = require('../../src/app');
  request = supertest(app);
  return { app, request };
}

async function stopTestEnv() {
  const database = require('../../src/config/database');
  await database.disconnectDB();
  if (mongod) {
    await mongod.stop();
    mongod = null;
  }
}

async function resetDatabase() {
  const collections = await mongoose.connection.db.collections();
  for (const collection of collections) {
    // eslint-disable-next-line no-await-in-loop
    await collection.deleteMany({});
  }
  const seed = require('../../src/config/seed');
  await seed.seedDatabase();
}

function getRequest() {
  if (!request) throw new Error('Test environment not started');
  return request;
}

const SUPER_ADMIN = { email: 'superadmin@worksphere.test', password: 'SuperAdmin123!' };

async function login(email, password, extra = {}) {
  return getRequest().post('/api/v1/auth/login').send({ email, password, ...extra });
}

async function loginSuperAdmin() {
  const res = await login(SUPER_ADMIN.email, SUPER_ADMIN.password);
  if (res.status !== 200) throw new Error(`Super admin login failed: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

async function registerOrganization(organizationName, email, password = 'Password123') {
  const res = await getRequest().post('/api/v1/auth/register').send({
    firstName: 'Org',
    lastName: 'Admin',
    email,
    password,
    organizationName,
  });
  if (res.status !== 201) throw new Error(`Register failed: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

let uniqueCounter = 0;
function uniqueEmail(prefix = 'user') {
  uniqueCounter += 1;
  return `${prefix}${Date.now()}_${uniqueCounter}_${Math.random().toString(36).slice(2, 6)}@test.local`;
}

function authHeader(token) {
  return { Authorization: `Bearer ${token}` };
}

async function createUser(adminToken, overrides = {}) {
  const payload = {
    firstName: 'Test',
    lastName: 'User',
    email: uniqueEmail(),
    password: 'Password123',
    role: 'employee',
    ...overrides,
  };
  const res = await getRequest().post('/api/v1/users').set(authHeader(adminToken)).send(payload);
  return { res, payload };
}

async function createAndLoginUser(adminToken, overrides = {}) {
  const { res, payload } = await createUser(adminToken, overrides);
  if (res.status !== 201) throw new Error(`Create user failed: ${JSON.stringify(res.body)}`);
  const loginRes = await login(payload.email, payload.password, overrides.organizationId ? { organizationId: overrides.organizationId } : {});
  if (loginRes.status !== 200) throw new Error(`User login failed: ${JSON.stringify(loginRes.body)}`);
  return { user: res.body.data, payload, auth: loginRes.body.data };
}

async function readLastEmailFor(email) {
  const emailLogPath = path.join(process.env.LOG_DIR, 'emails.log');
  if (!fs.existsSync(emailLogPath)) return null;
  const lines = fs.readFileSync(emailLogPath, 'utf8').split(/\r?\n/).filter(Boolean);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    try {
      const entry = JSON.parse(lines[index]);
      if (entry.to === email) return entry;
    } catch (error) {
      // ignore malformed lines
    }
  }
  return null;
}

function extractTokenFromEmail(entry) {
  if (!entry || !entry.text) return null;
  const match = /token=([a-f0-9]+)/i.exec(entry.text);
  return match ? match[1] : null;
}

module.exports = {
  startTestEnv,
  stopTestEnv,
  resetDatabase,
  getRequest,
  login,
  loginSuperAdmin,
  registerOrganization,
  createUser,
  createAndLoginUser,
  uniqueEmail,
  authHeader,
  readLastEmailFor,
  extractTokenFromEmail,
  SUPER_ADMIN,
};
