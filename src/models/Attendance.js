const mongoose = require('mongoose');
const { ATTENDANCE_STATUS, ATTENDANCE_STATUS_VALUES } = require('../config/constants');

const attendanceSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    date: { type: Date, required: true, index: true },
    dateKey: { type: String, required: true },
    checkIn: { type: Date, default: null },
    checkOut: { type: Date, default: null },
    status: {
      type: String,
      enum: ATTENDANCE_STATUS_VALUES,
      default: ATTENDANCE_STATUS.PRESENT,
      index: true,
    },
    workedMinutes: { type: Number, default: 0, min: 0 },
    overtimeMinutes: { type: Number, default: 0, min: 0 },
    lateMinutes: { type: Number, default: 0, min: 0 },
    notes: { type: String, trim: true, default: '', maxlength: 1000 },
    checkInIp: { type: String, default: '' },
    checkOutIp: { type: String, default: '' },
    location: { type: String, trim: true, default: '' },
    isRegularized: { type: Boolean, default: false },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false }
);

attendanceSchema.index({ organization: 1, user: 1, dateKey: 1 }, { unique: true });
attendanceSchema.index({ organization: 1, date: 1, status: 1 });

module.exports = mongoose.model('Attendance', attendanceSchema);
