const cron = require('node-cron');
const logger = require('../config/logger');
const { markAbsenteesForDate } = require('../services/attendance.service');

let scheduledTask = null;

async function runAttendanceJob(targetDate = new Date()) {
  try {
    const result = await markAbsenteesForDate(targetDate);
    logger.info('Attendance absence job finished', result);
    return result;
  } catch (error) {
    logger.error('Attendance absence job failed', { error: error.message });
    return { error: error.message };
  }
}

function startAttendanceJob(schedule) {
  if (scheduledTask) return scheduledTask;
  if (!cron.validate(schedule)) {
    logger.error('Invalid attendance job cron expression', { schedule });
    return null;
  }
  scheduledTask = cron.schedule(schedule, () => {
    runAttendanceJob().catch((error) => logger.error('Attendance job error', { error: error.message }));
  });
  logger.info('Attendance job scheduled', { schedule });
  return scheduledTask;
}

function stopAttendanceJob() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}

module.exports = { runAttendanceJob, startAttendanceJob, stopAttendanceJob };
