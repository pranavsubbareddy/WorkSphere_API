const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const {
  ROLE_VALUES,
  ROLES,
  USER_STATUS,
  USER_STATUS_VALUES,
} = require('../config/constants');
const { config } = require('../config/environment');

const userSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      default: null,
      index: true,
    },
    firstName: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    lastName: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    email: { type: String, required: true, trim: true, lowercase: true },
    password: { type: String, required: true, select: false, minlength: 8 },
    role: {
      type: String,
      enum: ROLE_VALUES,
      default: ROLES.EMPLOYEE,
      index: true,
    },
    designation: { type: String, trim: true, default: '' },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    employeeId: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    dateOfBirth: { type: Date, default: null },
    dateOfJoining: { type: Date, default: null },
    gender: { type: String, enum: ['male', 'female', 'other', ''], default: '' },
    address: { type: String, trim: true, default: '' },
    avatarUrl: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: USER_STATUS_VALUES,
      default: USER_STATUS.ACTIVE,
      index: true,
    },
    isEmailVerified: { type: Boolean, default: false },
    emailVerificationToken: { type: String, default: null, select: false },
    emailVerificationExpiresAt: { type: Date, default: null, select: false },
    passwordResetToken: { type: String, default: null, select: false },
    passwordResetExpiresAt: { type: Date, default: null, select: false },
    passwordChangedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    lastLoginIp: { type: String, default: '' },
    loginAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    preferences: {
      theme: { type: String, enum: ['light', 'dark', 'system'], default: 'system' },
      emailNotifications: { type: Boolean, default: true },
      inAppNotifications: { type: Boolean, default: true },
      language: { type: String, default: 'en' },
    },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      virtuals: true,
      transform: (doc, ret) => {
        delete ret.password;
        delete ret.emailVerificationToken;
        delete ret.emailVerificationExpiresAt;
        delete ret.passwordResetToken;
        delete ret.passwordResetExpiresAt;
        delete ret.loginAttempts;
        delete ret.lockedUntil;
        delete ret.id;
        return ret;
      },
    },
    toObject: {
      virtuals: true,
      transform: (doc, ret) => {
        delete ret.password;
        delete ret.emailVerificationToken;
        delete ret.passwordResetToken;
        delete ret.id;
        return ret;
      },
    },
  }
);

userSchema.virtual('fullName').get(function fullName() {
  return `${this.firstName} ${this.lastName}`.trim();
});

userSchema.index({ organization: 1, email: 1 }, { unique: true });
userSchema.index(
  { organization: 1, employeeId: 1 },
  { unique: true, partialFilterExpression: { employeeId: { $type: 'string', $gt: '' } } }
);
userSchema.index({ organization: 1, role: 1, status: 1 });
userSchema.index({ firstName: 'text', lastName: 'text', email: 'text' });

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, config.bcrypt.saltRounds);
  if (!this.isNew) this.passwordChangedAt = new Date();
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

userSchema.methods.isLocked = function isLocked() {
  return Boolean(this.lockedUntil && this.lockedUntil > new Date());
};

userSchema.statics.findByCredentials = function findByCredentials({ email, organization, includePassword = true }) {
  const filter = { email: String(email).toLowerCase(), isDeleted: false };
  if (organization) filter.organization = organization;
  const query = this.findOne(filter);
  if (includePassword) query.select('+password');
  return query;
};

userSchema.statics.sanitizeForAuth = function sanitizeForAuth(user) {
  const object = user.toObject({ virtuals: true, transform: (doc, ret) => ret });
  delete object.password;
  delete object.emailVerificationToken;
  delete object.passwordResetToken;
  return object;
};

module.exports = mongoose.model('User', userSchema);
