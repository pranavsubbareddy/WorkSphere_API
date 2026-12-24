/**
 * Appends missing configuration keys to .env without overwriting existing values.
 * Generates cryptographically random JWT secrets and a random super admin password.
 * Prints only the names of the added keys, never their values.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const envPath = path.join(__dirname, '..', '.env');
const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
const existingKeys = new Set(
  existing
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && line.includes('='))
    .map((line) => line.split('=')[0].trim())
);

const randomSecret = () => crypto.randomBytes(48).toString('hex');
const randomPassword = () => `Ws${crypto.randomBytes(8).toString('base64url')}9!`;

const desired = [
  ['NODE_ENV', 'development'],
  ['PORT', '3000'],
  ['API_PREFIX', '/api/v1'],
  ['CLIENT_URL', 'http://localhost:5173'],
  ['JWT_ACCESS_SECRET', randomSecret()],
  ['JWT_REFRESH_SECRET', randomSecret()],
  ['JWT_ACCESS_EXPIRES_IN', '15m'],
  ['JWT_REFRESH_EXPIRES_DAYS', '7'],
  ['BCRYPT_SALT_ROUNDS', '10'],
  ['AUTH_MAX_LOGIN_ATTEMPTS', '5'],
  ['AUTH_LOCKOUT_MINUTES', '15'],
  ['CORS_ORIGINS', '*'],
  ['COOKIE_SECURE', 'false'],
  ['UPLOAD_DIR', ''],
  ['MAX_FILE_SIZE_MB', '10'],
  ['MAX_CSV_SIZE_MB', '20'],
  ['LOG_LEVEL', 'info'],
  ['LOG_DIR', ''],
  ['RATE_LIMIT_ENABLED', 'true'],
  ['RATE_LIMIT_WINDOW_MINUTES', '15'],
  ['RATE_LIMIT_MAX', '600'],
  ['AUTH_RATE_LIMIT_MAX', '30'],
  ['ENABLE_CRON', 'true'],
  ['CRON_ATTENDANCE_ABSENT', '0 23 * * *'],
  ['CRON_TASK_REMINDERS', '0 8 * * *'],
  ['CRON_WORKFLOW_SCHEDULES', '* * * * *'],
  ['CRON_CLEANUP', '0 3 * * *'],
  ['ATTENDANCE_TIMEZONE', 'UTC'],
  ['STANDARD_WORK_START', '09:00'],
  ['STANDARD_WORK_END', '18:00'],
  ['LATE_GRACE_MINUTES', '15'],
  ['STANDARD_WORK_MINUTES', '480'],
  ['PASSWORD_RESET_EXPIRY_MINUTES', '30'],
  ['EMAIL_VERIFY_EXPIRY_HOURS', '24'],
  ['SMTP_HOST', ''],
  ['SMTP_PORT', '587'],
  ['SMTP_SECURE', 'false'],
  ['SMTP_USER', ''],
  ['SMTP_PASS', ''],
  ['EMAIL_FROM', 'WorkSphere <no-reply@worksphere.local>'],
  ['SUPER_ADMIN_EMAIL', 'superadmin@worksphere.local'],
  ['SUPER_ADMIN_PASSWORD', randomPassword()],
  ['SUPER_ADMIN_FIRST_NAME', 'Super'],
  ['SUPER_ADMIN_LAST_NAME', 'Admin'],
];

const added = [];
for (const [key, value] of desired) {
  if (existingKeys.has(key)) continue;
  if (key === 'UPLOAD_DIR' || key === 'LOG_DIR') continue;
  added.push(`${key}=${value}`);
}

if (added.length) {
  const prefix = existing && !existing.endsWith('\n') ? '\n' : '';
  fs.appendFileSync(envPath, `${prefix}${added.join('\n')}\n`);
}

console.log(`Added ${added.length} missing keys to .env: ${added.map((line) => line.split('=')[0]).join(', ') || 'none'}`);
