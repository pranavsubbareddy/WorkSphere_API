const mongoose = require('mongoose');
const Attendance = require('../models/Attendance');
const User = require('../models/User');
const Organization = require('../models/Organization');
const ApiError = require('../utils/ApiError');
const { config } = require('../config/environment');
const { parsePagination, paginationMeta, normalizeSort } = require('../utils/pagination');
const {
  SORTABLE_FIELDS,
  ROLES,
  ATTENDANCE_STATUS,
  ATTENDANCE_STATUS_VALUES,
  ENTITY_TYPES,
  USER_STATUS,
} = require('../config/constants');
const {
  startOfDay,
  formatDateKeyInTimeZone,
  getDatePartsInTimeZone,
  zonedDateTimeToUtc,
  localDayStartUtc,
  normalizeTimeZone,
  addMinutes,
  diffMinutes,
  minutesToHours,
  parseTimeToMinutes,
} = require('../utils/dateUtils');
const { idOf } = require('../utils/accessControl');
const { getPermissionsForRole, userHasPermission } = require('../middleware/permission.middleware');
const { logAudit, logActivity } = require('./auditLog.service');
const { emitWorkflowEvent } = require('./workflow.service');
const { notifyUsers } = require('./notification.service');

const ADMIN_ROLE_LIST = [ROLES.SUPER_ADMIN, ROLES.ORG_ADMIN, ROLES.HR_MANAGER];

async function getOrganizationSettings(organizationId) {
  const organization = await Organization.findById(organizationId).select('settings');
  return (organization && organization.settings) || {};
}

function oid(value) {
  if (!value) return null;
  return value instanceof mongoose.Types.ObjectId ? value : new mongoose.Types.ObjectId(String(value));
}

function resolveTimeZone(settings = {}) {
  return normalizeTimeZone(settings.timezone || config.attendance.timezone || 'UTC', 'UTC');
}

function resolveWorkSettings(settings = {}) {
  return {
    timezone: resolveTimeZone(settings),
    workStart: (settings.workingHours && settings.workingHours.start) || config.attendance.standardStart,
    lateGraceMinutes:
      settings.lateGraceMinutes !== undefined ? settings.lateGraceMinutes : config.attendance.lateGraceMinutes,
    halfDayMinutes: settings.halfDayMinutes !== undefined ? settings.halfDayMinutes : 240,
  };
}

function computeLateMinutes(now, dateParts, timeZone, workStart, graceMinutes) {
  const startMinutes = parseTimeToMinutes(workStart);
  if (startMinutes === null) return 0;
  const scheduledStart = zonedDateTimeToUtc(
    {
      year: dateParts.year,
      month: dateParts.month,
      day: dateParts.day,
      hour: Math.floor(startMinutes / 60),
      minute: startMinutes % 60,
    },
    timeZone
  );
  const graceEnd = addMinutes(scheduledStart, graceMinutes);
  return now > graceEnd ? diffMinutes(graceEnd, now) : 0;
}

async function hasPermission(ctx, key) {
  if (ctx.user.role === ROLES.SUPER_ADMIN) return true;
  const permissions = await getPermissionsForRole(ctx.user.role);
  return userHasPermission(permissions, key);
}

function canReadAllForRole(user) {
  return ADMIN_ROLE_LIST.includes(user.role);
}

async function departmentUserIds(organizationId, departmentId) {
  return User.find({
    organization: organizationId,
    department: departmentId,
    isDeleted: false,
  }).distinct('_id');
}

async function checkIn(ctx, payload = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  const now = new Date();
  const settings = await getOrganizationSettings(ctx.organizationId);
  const workSettings = resolveWorkSettings(settings);
  const dateKey = formatDateKeyInTimeZone(now, workSettings.timezone);
  const date = localDayStartUtc(now, workSettings.timezone);

  const existing = await Attendance.findOne({
    organization: ctx.organizationId,
    user: ctx.user._id,
    dateKey,
  });
  if (existing && existing.checkIn) {
    throw ApiError.conflict('You have already checked in today', [{ field: 'checkIn', message: 'You have already checked in today' }]);
  }

  const dateParts = getDatePartsInTimeZone(now, workSettings.timezone);
  const lateMinutes = computeLateMinutes(
    now,
    dateParts,
    workSettings.timezone,
    workSettings.workStart,
    workSettings.lateGraceMinutes
  );
  const status = lateMinutes > 0 ? ATTENDANCE_STATUS.LATE : ATTENDANCE_STATUS.PRESENT;

  let record;
  if (existing) {
    existing.checkIn = now;
    existing.status = status;
    existing.lateMinutes = lateMinutes;
    existing.checkInIp = ctx.ip || '';
    existing.location = payload.location || existing.location || '';
    existing.notes = payload.notes || existing.notes || '';
    record = await existing.save();
  } else {
    record = await Attendance.create({
      organization: ctx.organizationId,
      user: ctx.user._id,
      date,
      dateKey,
      checkIn: now,
      checkOut: null,
      status,
      lateMinutes,
      checkInIp: ctx.ip || '',
      location: payload.location || '',
      notes: payload.notes || '',
    });
  }

  await logAudit(ctx, {
    action: 'attendance.checkin',
    resource: ENTITY_TYPES.ATTENDANCE,
    resourceId: record._id,
    statusCode: 201,
    message: `Checked in at ${now.toISOString()} (${status})`,
  });
  await logActivity(ctx, {
    action: 'checked_in',
    entityType: ENTITY_TYPES.ATTENDANCE,
    entityId: record._id,
    description: `Checked in (${status})`,
  });

  emitWorkflowEvent({
    organizationId: ctx.organizationId,
    triggerType: 'attendance.checked_in',
    entityType: 'Attendance',
    entityId: record._id,
    data: {
      attendance: record.toObject(),
      user: ctx.user.toObject ? ctx.user.toObject() : ctx.user,
      actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user,
    },
    triggeredBy: ctx.user._id,
  }).catch(() => {});

  return record.populate('user', 'firstName lastName email designation');
}

async function checkOut(ctx, payload = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  const now = new Date();
  const settings = await getOrganizationSettings(ctx.organizationId);
  const workSettings = resolveWorkSettings(settings);
  const dateKey = formatDateKeyInTimeZone(now, workSettings.timezone);

  const record = await Attendance.findOne({
    organization: ctx.organizationId,
    user: ctx.user._id,
    dateKey,
  });
  if (!record || !record.checkIn) throw ApiError.badRequest('No check-in found for today');
  if (record.checkOut) throw ApiError.conflict('You have already checked out today', [{ field: 'checkOut', message: 'You have already checked out today' }]);
  if (now < record.checkIn) throw ApiError.badRequest('Check-out time cannot be before check-in time');

  const standardMinutes = config.attendance.standardWorkMinutes;
  const halfDayMinutes = workSettings.halfDayMinutes;

  const workedMinutes = diffMinutes(record.checkIn, now);
  record.checkOut = now;
  record.workedMinutes = workedMinutes;
  record.overtimeMinutes = Math.max(0, workedMinutes - standardMinutes);
  record.checkOutIp = ctx.ip || '';
  if (payload.notes) record.notes = payload.notes;
  if (workedMinutes < halfDayMinutes && [ATTENDANCE_STATUS.PRESENT, ATTENDANCE_STATUS.LATE].includes(record.status)) {
    record.status = ATTENDANCE_STATUS.HALF_DAY;
  }

  await record.save();

  await logAudit(ctx, {
    action: 'attendance.checkout',
    resource: ENTITY_TYPES.ATTENDANCE,
    resourceId: record._id,
    message: `Checked out at ${now.toISOString()} (${workedMinutes} minutes worked)`,
  });
  await logActivity(ctx, {
    action: 'checked_out',
    entityType: ENTITY_TYPES.ATTENDANCE,
    entityId: record._id,
    description: `Checked out after ${minutesToHours(workedMinutes)} hours`,
  });

  emitWorkflowEvent({
    organizationId: ctx.organizationId,
    triggerType: 'attendance.checked_out',
    entityType: 'Attendance',
    entityId: record._id,
    data: {
      attendance: record.toObject(),
      user: ctx.user.toObject ? ctx.user.toObject() : ctx.user,
      actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user,
    },
    triggeredBy: ctx.user._id,
  }).catch(() => {});

  return Attendance.findById(record._id).populate('user', 'firstName lastName email designation');
}

async function getToday(ctx) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  const now = new Date();
  const settings = await getOrganizationSettings(ctx.organizationId);
  const workSettings = resolveWorkSettings(settings);
  const dateKey = formatDateKeyInTimeZone(now, workSettings.timezone);

  const record = await Attendance.findOne({
    organization: ctx.organizationId,
    user: ctx.user._id,
    dateKey,
  }).populate('user', 'firstName lastName email designation').lean();

  const hasCheckIn = Boolean(record && record.checkIn);
  const hasCheckOut = Boolean(record && record.checkOut);
  return {
    record: record || null,
    canCheckIn: !hasCheckIn,
    canCheckOut: hasCheckIn && !hasCheckOut,
  };
}

async function canViewUserAttendance(ctx, targetUserId, targetDepartmentId) {
  if (String(ctx.user._id) === String(targetUserId)) return true;
  if (canReadAllForRole(ctx.user)) return true;
  if (ctx.user.role === ROLES.DEPARTMENT_MANAGER) {
    if (!ctx.user.department) return false;
    if (targetDepartmentId) return String(targetDepartmentId) === String(ctx.user.department);
    const target = await User.findById(targetUserId).select('department').lean();
    return Boolean(target && target.department && String(target.department) === String(ctx.user.department));
  }
  return false;
}

async function buildAccessFilter(ctx, query = {}) {
  const filter = { organization: ctx.organizationId };

  if (canReadAllForRole(ctx.user)) {
    if (query.user) filter.user = query.user;
    if (query.department) filter.user = { $in: await departmentUserIds(ctx.organizationId, query.department) };
    if (query.user && query.department) {
      const ids = await departmentUserIds(ctx.organizationId, query.department);
      filter.user = ids.some((id) => String(id) === String(query.user)) ? query.user : { $in: [] };
    }
  } else if (ctx.user.role === ROLES.DEPARTMENT_MANAGER && (await hasPermission(ctx, 'attendance:read'))) {
    const ids = await departmentUserIds(ctx.organizationId, ctx.user.department);
    const allowed = [String(ctx.user._id), ...ids.map(String)];
    if (query.user && !allowed.includes(String(query.user))) {
      throw ApiError.forbidden('You can only view attendance of your department');
    }
    filter.user = query.user ? query.user : { $in: allowed };
  } else {
    if (query.user && String(query.user) !== String(ctx.user._id)) {
      throw ApiError.forbidden('You can only view your own attendance');
    }
    filter.user = ctx.user._id;
  }

  return filter;
}

function applyAttendanceQueryFilters(filter, query = {}) {
  if (query.status) filter.status = query.status;
  if (query.startDate || query.endDate) {
    filter.date = {};
    if (query.startDate) filter.date.$gte = startOfDay(query.startDate);
    if (query.endDate) {
      const end = startOfDay(query.endDate);
      filter.date.$lte = new Date(end.getTime() + 24 * 60 * 60 * 1000 - 1);
    }
  }
  return filter;
}

async function listAttendance(ctx, query = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  const filter = await buildAccessFilter(ctx, query);
  applyAttendanceQueryFilters(filter, query);

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'date',
    defaultSortOrder: 'desc',
  });
  const sort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.attendance, { date: -1 });

  const [items, total] = await Promise.all([
    Attendance.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('user', 'firstName lastName email designation department')
      .lean(),
    Attendance.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getMyAttendance(ctx, query = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  const filter = { organization: ctx.organizationId, user: ctx.user._id };
  applyAttendanceQueryFilters(filter, query);

  const { page, limit, skip } = parsePagination(query, { defaultSortBy: 'date', defaultSortOrder: 'desc' });
  const [items, total] = await Promise.all([
    Attendance.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    Attendance.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getAttendance(ctx, id) {
  const filter = { _id: id };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  const record = await Attendance.findOne(filter).populate('user', 'firstName lastName email designation department');
  if (!record) throw ApiError.notFound('Attendance record not found');

  const userId = idOf(record.user);
  const departmentId = record.user && record.user.department ? idOf(record.user.department) : null;
  if (!(await canViewUserAttendance(ctx, userId, departmentId))) {
    throw ApiError.forbidden('You do not have access to this attendance record');
  }
  return record;
}

async function updateAttendance(ctx, id, payload = {}) {
  const filter = { _id: id };
  if (ctx.organizationId) filter.organization = ctx.organizationId;
  const record = await Attendance.findOne(filter).populate('user', 'firstName lastName email designation department');
  if (!record) throw ApiError.notFound('Attendance record not found');

  const userId = idOf(record.user);
  const departmentId = record.user && record.user.department ? idOf(record.user.department) : null;
  if (!(await canViewUserAttendance(ctx, userId, departmentId)) || !(await hasPermission(ctx, 'attendance:update'))) {
    throw ApiError.forbidden('You do not have permission to update this attendance record');
  }

  const before = record.toObject();
  const settings = await getOrganizationSettings(record.organization);
  const workSettings = resolveWorkSettings(settings);

  if (payload.checkIn !== undefined) record.checkIn = payload.checkIn ? new Date(payload.checkIn) : null;
  if (payload.checkOut !== undefined) record.checkOut = payload.checkOut ? new Date(payload.checkOut) : null;
  if (record.checkIn && record.checkOut && new Date(record.checkOut) < new Date(record.checkIn)) {
    throw ApiError.badRequest('checkOut must be after checkIn');
  }

  if (payload.status !== undefined) {
    if (!ATTENDANCE_STATUS_VALUES.includes(payload.status)) throw ApiError.badRequest('Invalid attendance status');
    record.status = payload.status;
  }
  if (payload.notes !== undefined) record.notes = payload.notes;
  if (payload.location !== undefined) record.location = payload.location;
  if (payload.isRegularized !== undefined) record.isRegularized = payload.isRegularized;
  record.approvedBy = ctx.user._id;

  if (record.checkIn) {
    const dateParts = getDatePartsInTimeZone(record.checkIn, workSettings.timezone);
    record.lateMinutes = computeLateMinutes(
      record.checkIn,
      dateParts,
      workSettings.timezone,
      workSettings.workStart,
      workSettings.lateGraceMinutes
    );
    if (payload.status === undefined && [ATTENDANCE_STATUS.PRESENT, ATTENDANCE_STATUS.LATE].includes(record.status)) {
      record.status = record.lateMinutes > 0 ? ATTENDANCE_STATUS.LATE : ATTENDANCE_STATUS.PRESENT;
    }
  } else {
    record.lateMinutes = 0;
  }

  if (record.checkIn && record.checkOut) {
    const workedMinutes = diffMinutes(record.checkIn, record.checkOut);
    record.workedMinutes = workedMinutes;
    record.overtimeMinutes = Math.max(0, workedMinutes - config.attendance.standardWorkMinutes);
    if (payload.status === undefined && workedMinutes < workSettings.halfDayMinutes) {
      record.status = ATTENDANCE_STATUS.HALF_DAY;
    }
  } else {
    record.workedMinutes = 0;
    record.overtimeMinutes = 0;
    if (payload.status === undefined && !record.checkIn && !record.checkOut) {
      record.status = ATTENDANCE_STATUS.ABSENT;
    }
  }

  await record.save();

  await logAudit(ctx, {
    action: 'attendance.update',
    resource: ENTITY_TYPES.ATTENDANCE,
    resourceId: record._id,
    changes: { before, after: record.toObject() },
    message: 'Attendance record updated',
  });
  await logActivity(ctx, {
    action: 'updated',
    entityType: ENTITY_TYPES.ATTENDANCE,
    entityId: record._id,
    description: 'Attendance record updated by administrator',
  });

  return record;
}

async function dailyReport(ctx, query = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  const settings = await getOrganizationSettings(ctx.organizationId);
  const timezone = resolveTimeZone(settings);
  let dateKey;
  if (query.date) {
    const rawDate = String(query.date).trim();
    const reportDate = new Date(rawDate);
    if (Number.isNaN(reportDate.getTime())) throw ApiError.badRequest('Invalid date');
    dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : formatDateKeyInTimeZone(reportDate, timezone);
  } else {
    dateKey = formatDateKeyInTimeZone(new Date(), timezone);
  }

  const match = { organization: ctx.organizationId, dateKey };
  if (query.department) {
    const ids = await departmentUserIds(ctx.organizationId, query.department);
    match.user = { $in: ids };
  }
  if (!canReadAllForRole(ctx.user)) {
    if (ctx.user.role === ROLES.DEPARTMENT_MANAGER) {
      const ids = await departmentUserIds(ctx.organizationId, ctx.user.department);
      const allowed = [String(ctx.user._id), ...ids.map(String)];
      match.user = { $in: allowed };
    } else {
      match.user = ctx.user._id;
    }
  }

  const records = await Attendance.find(match)
    .populate('user', 'firstName lastName email designation department')
    .sort({ checkIn: 1 })
    .lean();

  const summary = {
    totalRecords: records.length,
    present: 0,
    late: 0,
    halfDay: 0,
    absent: 0,
    onLeave: 0,
    totalWorkedMinutes: 0,
    averageWorkedMinutes: 0,
  };

  for (const record of records) {
    if (record.status === ATTENDANCE_STATUS.PRESENT) summary.present += 1;
    else if (record.status === ATTENDANCE_STATUS.LATE) summary.late += 1;
    else if (record.status === ATTENDANCE_STATUS.HALF_DAY) summary.halfDay += 1;
    else if (record.status === ATTENDANCE_STATUS.ABSENT) summary.absent += 1;
    else if (record.status === ATTENDANCE_STATUS.ON_LEAVE) summary.onLeave += 1;
    summary.totalWorkedMinutes += record.workedMinutes || 0;
  }
  summary.averageWorkedMinutes = records.length ? Math.round(summary.totalWorkedMinutes / records.length) : 0;

  return {
    date: dateKey,
    summary: { ...summary, totalWorkedHours: minutesToHours(summary.totalWorkedMinutes) },
    records,
  };
}

async function monthlyReport(ctx, query = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');

  let start;
  let end;
  let periodLabel;
  if (query.month) {
    const [year, month] = query.month.split('-').map(Number);
    start = new Date(Date.UTC(year, month - 1, 1));
    end = new Date(Date.UTC(year, month, 1) - 1);
    periodLabel = query.month;
  } else if (query.year) {
    start = new Date(Date.UTC(Number(query.year), 0, 1));
    end = new Date(Date.UTC(Number(query.year) + 1, 0, 1) - 1);
    periodLabel = String(query.year);
  } else {
    const now = new Date();
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - 1);
    periodLabel = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  const match = { organization: oid(ctx.organizationId), date: { $gte: start, $lte: end } };
  if (ctx.user.role === ROLES.DEPARTMENT_MANAGER && !canReadAllForRole(ctx.user)) {
    const ids = await departmentUserIds(ctx.organizationId, ctx.user.department);
    const allowed = [ctx.user._id, ...ids];
    match.user = { $in: allowed.map((id) => oid(id)) };
  } else if (!canReadAllForRole(ctx.user)) {
    match.user = oid(ctx.user._id);
  }
  if (query.user) {
    if (match.user && match.user.$in && !match.user.$in.some((id) => String(id) === String(query.user))) {
      throw ApiError.forbidden('You cannot view this employee attendance report');
    }
    match.user = oid(query.user);
  }
  if (query.department) {
    const ids = await departmentUserIds(ctx.organizationId, query.department);
    if (match.user && match.user.$in) {
      const allowed = new Set(match.user.$in.map(String));
      match.user = { $in: ids.filter((id) => allowed.has(String(id))) };
    } else if (match.user) {
      match.user = ids.some((id) => String(id) === String(match.user)) ? match.user : { $in: [] };
    } else {
      match.user = { $in: ids.map((id) => oid(id)) };
    }
  }

  const rows = await Attendance.aggregate([
    { $match: match },
    {
      $group: {
        _id: '$user',
        totalDays: { $sum: 1 },
        presentDays: { $sum: { $cond: [{ $eq: ['$status', ATTENDANCE_STATUS.PRESENT] }, 1, 0] } },
        lateDays: { $sum: { $cond: [{ $eq: ['$status', ATTENDANCE_STATUS.LATE] }, 1, 0] } },
        halfDays: { $sum: { $cond: [{ $eq: ['$status', ATTENDANCE_STATUS.HALF_DAY] }, 1, 0] } },
        absentDays: { $sum: { $cond: [{ $eq: ['$status', ATTENDANCE_STATUS.ABSENT] }, 1, 0] } },
        onLeaveDays: { $sum: { $cond: [{ $eq: ['$status', ATTENDANCE_STATUS.ON_LEAVE] }, 1, 0] } },
        totalWorkedMinutes: { $sum: '$workedMinutes' },
        totalOvertimeMinutes: { $sum: '$overtimeMinutes' },
        totalLateMinutes: { $sum: '$lateMinutes' },
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: '_id',
        foreignField: '_id',
        as: 'user',
      },
    },
    { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 0,
        userId: '$_id',
        firstName: '$user.firstName',
        lastName: '$user.lastName',
        email: '$user.email',
        designation: '$user.designation',
        department: '$user.department',
        totalDays: 1,
        presentDays: 1,
        lateDays: 1,
        halfDays: 1,
        absentDays: 1,
        onLeaveDays: 1,
        totalWorkedMinutes: 1,
        totalOvertimeMinutes: 1,
        totalLateMinutes: 1,
      },
    },
    { $sort: { firstName: 1, lastName: 1 } },
  ]);

  const summary = rows.reduce(
    (acc, row) => ({
      employees: acc.employees + 1,
      totalDays: acc.totalDays + row.totalDays,
      presentDays: acc.presentDays + row.presentDays,
      lateDays: acc.lateDays + row.lateDays,
      halfDays: acc.halfDays + row.halfDays,
      absentDays: acc.absentDays + row.absentDays,
      onLeaveDays: acc.onLeaveDays + row.onLeaveDays,
      totalWorkedMinutes: acc.totalWorkedMinutes + row.totalWorkedMinutes,
      totalOvertimeMinutes: acc.totalOvertimeMinutes + row.totalOvertimeMinutes,
    }),
    {
      employees: 0,
      totalDays: 0,
      presentDays: 0,
      lateDays: 0,
      halfDays: 0,
      absentDays: 0,
      onLeaveDays: 0,
      totalWorkedMinutes: 0,
      totalOvertimeMinutes: 0,
    }
  );

  return {
    period: { label: periodLabel, startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) },
    summary: {
      ...summary,
      totalWorkedHours: minutesToHours(summary.totalWorkedMinutes),
      totalOvertimeHours: minutesToHours(summary.totalOvertimeMinutes),
    },
    employees: rows.map((row) => ({
      ...row,
      totalWorkedHours: minutesToHours(row.totalWorkedMinutes),
      totalOvertimeHours: minutesToHours(row.totalOvertimeMinutes),
    })),
  };
}

async function employeeAttendanceReport(ctx, userId, query = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  const target = await User.findOne({
    _id: userId,
    organization: ctx.organizationId,
    isDeleted: false,
  }).select('_id department firstName lastName email designation');
  if (!target) throw ApiError.notFound('User not found');

  if (!(await canViewUserAttendance(ctx, target._id, target.department))) {
    throw ApiError.forbidden('You do not have access to this employee attendance');
  }

  const filter = { organization: ctx.organizationId, user: target._id };
  applyAttendanceQueryFilters(filter, query);

  const aggregateMatch = { organization: oid(ctx.organizationId), user: oid(target._id) };
  if (filter.date) aggregateMatch.date = filter.date;
  const summaryRows = await Attendance.aggregate([
    { $match: aggregateMatch },
    {
      $group: {
        _id: '$status',
        count: { $sum: 1 },
        worked: { $sum: '$workedMinutes' },
        overtime: { $sum: '$overtimeMinutes' },
        late: { $sum: '$lateMinutes' },
      },
    },
  ]);

  const { page, limit, skip } = parsePagination(query, { defaultSortBy: 'date', defaultSortOrder: 'desc' });
  const [items, total] = await Promise.all([
    Attendance.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    Attendance.countDocuments(filter),
  ]);

  const summary = summaryRows.reduce(
    (acc, row) => {
      acc.totalDays += row.count;
      acc.totalWorkedMinutes += row.worked || 0;
      acc.totalOvertimeMinutes += row.overtime || 0;
      acc.totalLateMinutes += row.late || 0;
      if (row._id) acc.byStatus[row._id] = row.count;
      return acc;
    },
    { totalDays: 0, totalWorkedMinutes: 0, totalOvertimeMinutes: 0, totalLateMinutes: 0, byStatus: {} }
  );

  return {
    employee: {
      id: String(target._id),
      firstName: target.firstName,
      lastName: target.lastName,
      email: target.email,
      designation: target.designation,
    },
    summary: {
      ...summary,
      totalWorkedHours: minutesToHours(summary.totalWorkedMinutes),
      totalOvertimeHours: minutesToHours(summary.totalOvertimeMinutes),
    },
    items,
    meta: paginationMeta(total, page, limit),
  };
}

/**
 * Job helper: marks active employees without an attendance record today as absent.
 */
async function markAbsenteesForDate(targetDate = new Date()) {
  const organizations = await Organization.find({ isDeleted: false, status: 'active' }).select('_id settings').lean();
  let marked = 0;

  for (const organization of organizations) {
    const settings = organization.settings || {};
    const workSettings = resolveWorkSettings(settings);
    const dateKey = formatDateKeyInTimeZone(targetDate, workSettings.timezone);
    const date = localDayStartUtc(targetDate, workSettings.timezone);
    const workingDays = settings.workingDays || [1, 2, 3, 4, 5];
    const weekday = getDatePartsInTimeZone(targetDate, workSettings.timezone).weekday;
    if (!workingDays.includes(weekday)) continue;

    // eslint-disable-next-line no-await-in-loop
    const existingUserIds = await Attendance.find({ organization: organization._id, dateKey }).distinct('user');

    // eslint-disable-next-line no-await-in-loop
    const users = await User.find({
      organization: organization._id,
      isDeleted: false,
      status: USER_STATUS.ACTIVE,
      _id: { $nin: existingUserIds },
    }).select('_id').lean();

    if (!users.length) continue;
    const docs = users.map((user) => ({
      organization: organization._id,
      user: user._id,
      date,
      dateKey,
      status: ATTENDANCE_STATUS.ABSENT,
      workedMinutes: 0,
    }));
    // eslint-disable-next-line no-await-in-loop
    const result = await Attendance.insertMany(docs, { ordered: false }).catch(() => []);
    marked += result.length;
  }

  return { date: formatDateKeyInTimeZone(targetDate, config.attendance.timezone || 'UTC'), marked };
}

module.exports = {
  getToday,
  checkIn,
  checkOut,
  listAttendance,
  getMyAttendance,
  getAttendance,
  updateAttendance,
  dailyReport,
  monthlyReport,
  employeeAttendanceReport,
  markAbsenteesForDate,
};
