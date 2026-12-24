const cron = require('node-cron');
const logger = require('../config/logger');
const { runScheduledWorkflows } = require('../services/workflow.service');

let scheduledTask = null;

async function runWorkflowJob(date = new Date()) {
  try {
    const executions = await runScheduledWorkflows(date);
    if (executions.length) {
      logger.info('Workflow scheduler job finished', { executed: executions.length });
    }
    return { executed: executions.length };
  } catch (error) {
    logger.error('Workflow scheduler job failed', { error: error.message });
    return { error: error.message, executed: 0 };
  }
}

function startWorkflowJob(schedule) {
  if (scheduledTask) return scheduledTask;
  if (!cron.validate(schedule)) {
    logger.error('Invalid workflow job cron expression', { schedule });
    return null;
  }
  scheduledTask = cron.schedule(schedule, () => {
    runWorkflowJob().catch((error) => logger.error('Workflow job error', { error: error.message }));
  });
  logger.info('Workflow job scheduled', { schedule });
  return scheduledTask;
}

function stopWorkflowJob() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}

module.exports = { runWorkflowJob, startWorkflowJob, stopWorkflowJob };
