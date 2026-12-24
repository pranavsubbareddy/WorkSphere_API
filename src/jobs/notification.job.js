const cron = require('node-cron');
const Task = require('../models/Task');
const logger = require('../config/logger');
const { notifyUsers } = require('../services/notification.service');
const { emitWorkflowEvent } = require('../services/workflow.service');

let scheduledTask = null;

/**
 * Sends one reminder per assignee per organization for tasks that are overdue
 * or due within the next 24 hours.
 */
async function runTaskReminderJob(now = new Date()) {
  try {
    const soon = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const tasks = await Task.find({
      isDeleted: false,
      status: { $ne: 'done' },
      assignee: { $ne: null },
      dueDate: { $ne: null, $lte: soon },
    })
      .populate('project', 'name code status manager department')
      .lean();

    const groups = new Map();
    for (const task of tasks) {
      const overdue = new Date(task.dueDate) < now;
      const key = `${task.organization}:${task.assignee}`;
      if (!groups.has(key)) {
        groups.set(key, {
          organization: task.organization,
          assignee: task.assignee,
          overdue: [],
          dueSoon: [],
        });
      }
      const group = groups.get(key);
      if (overdue) group.overdue.push(task);
      else group.dueSoon.push(task);
    }

    let notified = 0;
    for (const group of groups.values()) {
      for (const task of group.overdue) {
        // eslint-disable-next-line no-await-in-loop
        await emitWorkflowEvent({
          organizationId: group.organization,
          triggerType: 'task.overdue',
          entityType: 'Task',
          entityId: task._id,
          data: {
            task: { ...task, isOverdue: true },
            project: task.project || null,
          },
          triggeredBy: null,
        }).catch(() => {});
      }

      const parts = [];
      if (group.overdue.length) {
        parts.push(`${group.overdue.length} overdue task(s): ${group.overdue.slice(0, 3).map((task) => `"${task.title}"`).join(', ')}`);
      }
      if (group.dueSoon.length) {
        parts.push(`${group.dueSoon.length} task(s) due within 24 hours: ${group.dueSoon.slice(0, 3).map((task) => `"${task.title}"`).join(', ')}`);
      }
      if (!parts.length) continue;

      // eslint-disable-next-line no-await-in-loop
      const count = await notifyUsers(
        group.organization,
        [group.assignee],
        {
          title: group.overdue.length ? 'Task deadline reminder' : 'Upcoming task deadline',
          message: `You have ${parts.join('. ')}.`,
          type: 'task',
          priority: group.overdue.length ? 'high' : 'normal',
          relatedModel: 'Task',
          relatedId: (group.overdue[0] || group.dueSoon[0])._id,
        },
        null
      );
      notified += count;
    }

    logger.info('Task reminder job finished', { tasks: tasks.length, assignees: groups.size, notified });
    return { tasks: tasks.length, assignees: groups.size, notified };
  } catch (error) {
    logger.error('Task reminder job failed', { error: error.message });
    return { error: error.message };
  }
}

function startNotificationJob(schedule) {
  if (scheduledTask) return scheduledTask;
  if (!cron.validate(schedule)) {
    logger.error('Invalid notification job cron expression', { schedule });
    return null;
  }
  scheduledTask = cron.schedule(schedule, () => {
    runTaskReminderJob().catch((error) => logger.error('Notification job error', { error: error.message }));
  });
  logger.info('Notification job scheduled', { schedule });
  return scheduledTask;
}

function stopNotificationJob() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}

module.exports = { runTaskReminderJob, startNotificationJob, stopNotificationJob };
