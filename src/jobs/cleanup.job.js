const fs = require('fs');
const path = require('path');
const cron = require('node-cron');
const RefreshToken = require('../models/RefreshToken');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');
const logger = require('../config/logger');
const { config } = require('../config/environment');

let scheduledTask = null;

async function cleanupTemporaryUploads(maxAgeHours = 24) {
  const cutoff = Date.now() - maxAgeHours * 60 * 60 * 1000;
  let removed = 0;
  try {
    const files = await fs.promises.readdir(config.upload.temporaryDir);
    for (const file of files) {
      const filePath = path.join(config.upload.temporaryDir, file);
      // eslint-disable-next-line no-await-in-loop
      const stat = await fs.promises.stat(filePath).catch(() => null);
      if (stat && stat.isFile() && stat.mtimeMs < cutoff) {
        // eslint-disable-next-line no-await-in-loop
        await fs.promises.unlink(filePath).catch(() => { });
        removed += 1;
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') logger.error('Temp upload cleanup failed', { error: error.message });
  }
  return removed;
}

async function runCleanupJob({ auditRetentionDays = 180, notificationRetentionDays = 30 } = {}) {
  try {
    const now = new Date();
    const auditCutoff = new Date(now.getTime() - auditRetentionDays * 24 * 60 * 60 * 1000);
    const notificationCutoff = new Date(now.getTime() - notificationRetentionDays * 24 * 60 * 60 * 1000);

    const [expiredTokens, deletedNotifications, oldAuditLogs, tempFiles] = await Promise.all([
      RefreshToken.deleteMany({ $or: [{ expiresAt: { $lt: now } }, { revokedAt: { $lt: auditCutoff } }] }),
      Notification.deleteMany({ isDeleted: true, deletedAt: { $lt: notificationCutoff } }),
      AuditLog.deleteMany({ createdAt: { $lt: auditCutoff } }),
      cleanupTemporaryUploads(24),
    ]);

    const summary = {
      expiredRefreshTokensRemoved: expiredTokens.deletedCount || 0,
      deletedNotificationsRemoved: deletedNotifications.deletedCount || 0,
      oldAuditLogsRemoved: oldAuditLogs.deletedCount || 0,
      temporaryFilesRemoved: tempFiles,
    };
    logger.info('Cleanup job finished', summary);
    return summary;
  } catch (error) {
    logger.error('Cleanup job failed', { error: error.message });
    return { error: error.message };
  }
}

function startCleanupJob(schedule) {
  if (scheduledTask) return scheduledTask;
  if (!cron.validate(schedule)) {
    logger.error('Invalid cleanup job cron expression', { schedule });
    return null;
  }
  scheduledTask = cron.schedule(schedule, () => {
    runCleanupJob().catch((error) => logger.error('Cleanup job error', { error: error.message }));
  });
  logger.info('Cleanup job scheduled', { schedule });
  return scheduledTask;
}

function stopCleanupJob() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}

module.exports = { runCleanupJob, cleanupTemporaryUploads, startCleanupJob, stopCleanupJob };
