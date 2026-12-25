const path = require('path');
const dotenv = require('dotenv');

dotenv.config();

const toBool = (value, fallback = false) => {
  if (value === undefined || value === '') return fallback;
  return ['true', '1', 'yes', 'on'].includes(String(value).toLowerCase());
};

const toInt = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  const parsed = parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
};

const DURATION_UNITS = { ms: 1, s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };
const toDurationMs = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)$/i.exec(String(value).trim());
  if (!match) return fallback;
  return Math.round(parseFloat(match[1]) * DURATION_UNITS[match[2].toLowerCase()]);
};

const env = process.env.NODE_ENV || 'development';
const isProduction = env === 'production';

const devSecret = (name) => {
  if (isProduction) {
    throw new Error(`${name} must be set in production`);
  }
  return `worksphere-${name.toLowerCase()}-development-secret-change-in-env`;
};

const uploadRoot = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.join(__dirname, '..', 'uploads');

const config = {
  env,
  isProduction,
  port: toInt(process.env.PORT, 3000),
  apiPrefix: process.env.API_PREFIX || '/api/v1',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/worksphere',
  mongoDnsServers: (process.env.MONGODB_DNS_SERVERS || '')
    .split(',')
    .map((server) => server.trim())
    .filter(Boolean),

  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET || devSecret('ACCESS'),
    refreshSecret: process.env.JWT_REFRESH_SECRET || devSecret('REFRESH'),
    accessExpiry: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    accessExpiryMs: toDurationMs(process.env.JWT_ACCESS_EXPIRES_IN || '15m', 15 * 60 * 1000),
    refreshExpiryDays: toInt(process.env.JWT_REFRESH_EXPIRES_DAYS, 7),
    issuer: process.env.JWT_ISSUER || 'worksphere',
  },

  auth: {
    maxLoginAttempts: toInt(process.env.AUTH_MAX_LOGIN_ATTEMPTS, 5),
    lockoutMinutes: toInt(process.env.AUTH_LOCKOUT_MINUTES, 15),
  },

  bcrypt: {
    saltRounds: toInt(process.env.BCRYPT_SALT_ROUNDS, 10),
  },

  upload: {
    root: uploadRoot,
    documentsDir: path.join(uploadRoot, 'documents'),
    profilesDir: path.join(uploadRoot, 'profiles'),
    temporaryDir: path.join(uploadRoot, 'temporary'),
    maxFileSizeMB: toInt(process.env.MAX_FILE_SIZE_MB, 10),
    maxCsvSizeMB: toInt(process.env.MAX_CSV_SIZE_MB, 20),
    allowedMimeTypes: [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/plain',
      'text/csv',
      'application/csv',
      'image/png',
      'image/jpeg',
      'image/gif',
      'image/webp',
      'application/zip',
      'application/x-zip-compressed',
    ],
    allowedExtensions: [
      '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
      '.txt', '.csv', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.zip',
    ],
  },

  logs: {
    dir: process.env.LOG_DIR ? path.resolve(process.env.LOG_DIR) : path.join(__dirname, '..', 'logs'),
    level: process.env.LOG_LEVEL || 'info',
  },

  rateLimit: {
    enabled: toBool(process.env.RATE_LIMIT_ENABLED, true),
    windowMinutes: toInt(process.env.RATE_LIMIT_WINDOW_MINUTES, 15),
    generalMax: toInt(process.env.RATE_LIMIT_MAX, 600),
    authMax: toInt(process.env.AUTH_RATE_LIMIT_MAX, 30),
  },

  cors: {
    origins: (process.env.CORS_ORIGINS || '*')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  },

  cookie: {
    secure: toBool(process.env.COOKIE_SECURE, isProduction),
    sameSite: process.env.COOKIE_SAME_SITE || (isProduction ? 'strict' : 'lax'),
    refreshCookieName: process.env.REFRESH_COOKIE_NAME || 'worksphere_refresh_token',
    accessCookieName: process.env.ACCESS_COOKIE_NAME || 'worksphere_access_token',
  },

  email: {
    host: process.env.SMTP_HOST || '',
    port: toInt(process.env.SMTP_PORT, 587),
    secure: toBool(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.EMAIL_FROM || 'WorkSphere <no-reply@worksphere.local>',
  },

  tokens: {
    passwordResetExpiryMinutes: toInt(process.env.PASSWORD_RESET_EXPIRY_MINUTES, 30),
    emailVerifyExpiryHours: toInt(process.env.EMAIL_VERIFY_EXPIRY_HOURS, 24),
  },

  attendance: {
    timezone: process.env.ATTENDANCE_TIMEZONE || 'UTC',
    standardStart: process.env.STANDARD_WORK_START || '09:00',
    standardEnd: process.env.STANDARD_WORK_END || '18:00',
    lateGraceMinutes: toInt(process.env.LATE_GRACE_MINUTES, 15),
    standardWorkMinutes: toInt(process.env.STANDARD_WORK_MINUTES, 480),
  },

  cron: {
    enabled: toBool(process.env.ENABLE_CRON, true),
    attendanceMarkAbsent: process.env.CRON_ATTENDANCE_ABSENT || '0 23 * * *',
    taskReminders: process.env.CRON_TASK_REMINDERS || '0 8 * * *',
    workflowSchedules: process.env.CRON_WORKFLOW_SCHEDULES || '* * * * *',
    cleanup: process.env.CRON_CLEANUP || '0 3 * * *',
  },

  superAdmin: {
    email: process.env.SUPER_ADMIN_EMAIL || '',
    password: process.env.SUPER_ADMIN_PASSWORD || '',
    firstName: process.env.SUPER_ADMIN_FIRST_NAME || 'Super',
    lastName: process.env.SUPER_ADMIN_LAST_NAME || 'Admin',
  },
};

module.exports = { config, config_helpers: { toBool, toInt, toDurationMs } };
