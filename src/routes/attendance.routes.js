const express = require('express');
const controller = require('../controllers/attendance.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization, requireOrganization } = require('../middleware/organization.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  idParam,
  checkInValidator,
  checkOutValidator,
  listAttendanceValidator,
  updateAttendanceValidator,
  dailyReportValidator,
  monthlyReportValidator,
  employeeAttendanceValidator,
} = require('../validators/attendance.validator');

const router = express.Router();

router.use(authenticate, resolveOrganization, requireOrganization);

router.post('/check-in', requirePermission('attendance:checkin'), validate(checkInValidator), controller.checkIn);
router.post('/check-out', requirePermission('attendance:checkin'), validate(checkOutValidator), controller.checkOut);

router.get('/me', validate(listAttendanceValidator), controller.getMyAttendance);
router.get('/today', controller.today);
router.get('/reports/daily', requirePermission('attendance:report'), validate(dailyReportValidator), controller.dailyReport);
router.get('/reports/monthly', requirePermission('attendance:report'), validate(monthlyReportValidator), controller.monthlyReport);
router.get('/employee/:userId', validate(employeeAttendanceValidator), controller.employeeAttendance);

router.get('/', requirePermission('attendance:read'), validate(listAttendanceValidator), controller.listAttendance);
router.get('/:id', validate([idParam]), controller.getAttendance);
router.patch('/:id', requirePermission('attendance:update'), validate(updateAttendanceValidator), controller.updateAttendance);

module.exports = router;
