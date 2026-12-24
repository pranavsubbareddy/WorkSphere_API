const express = require('express');
const { config } = require('../config/environment');

const authRoutes = require('./auth.routes');
const organizationRoutes = require('./organization.routes');
const userRoutes = require('./user.routes');
const departmentRoutes = require('./department.routes');
const projectRoutes = require('./project.routes');
const taskRoutes = require('./task.routes');
const documentRoutes = require('./document.routes');
const attendanceRoutes = require('./attendance.routes');
const notificationRoutes = require('./notification.routes');
const workflowRoutes = require('./workflow.routes');
const analyticsRoutes = require('./analytics.routes');
const reportRoutes = require('./report.routes');
const importRoutes = require('./import.routes');
const exportRoutes = require('./export.routes');
const auditLogRoutes = require('./auditLog.routes');
const systemRoutes = require('./system.routes');

const router = express.Router();

router.use('/auth', authRoutes);
router.use('/organizations', organizationRoutes);
router.use('/users', userRoutes);
router.use('/departments', departmentRoutes);
router.use('/projects', projectRoutes);
router.use('/tasks', taskRoutes);
router.use('/', documentRoutes);
router.use('/attendance', attendanceRoutes);
router.use('/notifications', notificationRoutes);
router.use('/workflows', workflowRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/reports', reportRoutes);
router.use('/import', importRoutes);
router.use('/export', exportRoutes);
router.use('/system', systemRoutes);
router.use('/', auditLogRoutes);

router.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'WorkSphere API',
    data: {
      name: 'WorkSphere API',
      version: require('../../package.json').version,
      apiBase: config.apiPrefix,
      health: `${config.apiPrefix}/system/health`,
    },
  });
});

module.exports = router;
