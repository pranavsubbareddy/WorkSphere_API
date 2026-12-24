const mongoose = require('mongoose');
const { ORGANIZATION_STATUS, ORGANIZATION_STATUS_VALUES } = require('../config/constants');
const { config } = require('../config/environment');

const workingHoursSchema = new mongoose.Schema(
  {
    start: { type: String, default: () => config.attendance.standardStart, match: /^([01]\d|2[0-3]):([0-5]\d)$/ },
    end: { type: String, default: () => config.attendance.standardEnd, match: /^([01]\d|2[0-3]):([0-5]\d)$/ },
  },
  { _id: false }
);

const settingsSchema = new mongoose.Schema(
  {
    timezone: { type: String, default: () => config.attendance.timezone },
    workingHours: { type: workingHoursSchema, default: () => ({}) },
    workingDays: {
      type: [Number],
      default: [1, 2, 3, 4, 5],
      validate: {
        validator: (days) => days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6),
        message: 'Working days must be integers from 0 (Sunday) to 6 (Saturday)',
      },
    },
    lateGraceMinutes: { type: Number, default: () => config.attendance.lateGraceMinutes, min: 0, max: 180 },
    halfDayMinutes: { type: Number, default: 240, min: 0, max: 720 },
    currency: { type: String, default: 'USD', uppercase: true, trim: true },
    dateFormat: { type: String, default: 'YYYY-MM-DD' },
    allowSelfRegistration: { type: Boolean, default: false },
    notifications: {
      email: { type: Boolean, default: true },
      inApp: { type: Boolean, default: true },
    },
    features: {
      attendance: { type: Boolean, default: true },
      workflows: { type: Boolean, default: true },
      documents: { type: Boolean, default: true },
    },
    maxUsers: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const organizationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 150 },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    email: { type: String, trim: true, lowercase: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    country: { type: String, trim: true, default: '' },
    postalCode: { type: String, trim: true, default: '' },
    website: { type: String, trim: true, default: '' },
    logoUrl: { type: String, trim: true, default: '' },
    industry: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ORGANIZATION_STATUS_VALUES,
      default: ORGANIZATION_STATUS.ACTIVE,
    },
    settings: { type: settingsSchema, default: () => ({}) },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

organizationSchema.index({ status: 1 });
organizationSchema.index({ name: 'text' });

module.exports = mongoose.model('Organization', organizationSchema);
