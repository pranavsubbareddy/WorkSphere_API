const app = require('./app');
const { config } = require('./config/environment');
const logger = require('./config/logger');
const { connectDB, disconnectDB } = require('./config/database');
const { seedDatabase } = require('./config/seed');
const { startAttendanceJob, stopAttendanceJob } = require('./jobs/attendance.job');
const { startNotificationJob, stopNotificationJob } = require('./jobs/notification.job');
const { startWorkflowJob, stopWorkflowJob } = require('./jobs/workflow.job');
const { startCleanupJob, stopCleanupJob } = require('./jobs/cleanup.job');

let httpServer = null;

function startJobs() {
  startAttendanceJob(config.cron.attendanceMarkAbsent);
  startNotificationJob(config.cron.taskReminders);
  startWorkflowJob(config.cron.workflowSchedules);
  startCleanupJob(config.cron.cleanup);
}

function stopJobs() {
  stopAttendanceJob();
  stopNotificationJob();
  stopWorkflowJob();
  stopCleanupJob();
}

async function start() {
  if (config.isProduction && config.cors.origins.includes('*')) {
    throw new Error('CORS_ORIGINS must not be "*" in production');
  }
  await connectDB();
  await seedDatabase();

  if (config.cron.enabled) startJobs();

  httpServer = app.listen(config.port, () => {
    logger.info(`WorkSphere API listening on port ${config.port}`, {
      environment: config.env,
      apiPrefix: config.apiPrefix,
    });
    console.log(`WorkSphere API running at http://localhost:${config.port}${config.apiPrefix}`);
  });

  httpServer.on('error', (error) => {
    logger.error('HTTP server error', { error: error.message });
  });

  return httpServer;
}

async function shutdown(signal) {
  logger.info(`Received ${signal}. Shutting down gracefully.`);
  stopJobs();
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(resolve));
  }
  await disconnectDB();
  process.exit(0);
}

['SIGINT', 'SIGTERM'].forEach((signal) => {
  process.on(signal, () => {
    shutdown(signal).catch((error) => {
      logger.error('Shutdown error', { error: error.message });
      process.exit(1);
    });
  });
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', { reason: reason instanceof Error ? reason.message : String(reason) });
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception', { error: error.message, stack: error.stack });
});

if (require.main === module) {
  start().catch((error) => {
    logger.error('Failed to start WorkSphere API', { error: error.message });
    console.error('Failed to start WorkSphere API:', error.message);
    process.exit(1);
  });
}

module.exports = { start, shutdown };
