const User = require('../models/User');
const Organization = require('../models/Organization');
const RefreshToken = require('../models/RefreshToken');
const Role = require('../models/Role');
const ApiError = require('../utils/ApiError');
const { config } = require('../config/environment');
const {
  ROLES,
  USER_STATUS,
  ORGANIZATION_STATUS,
  AUDIT_ACTIONS,
  ENTITY_TYPES,
} = require('../config/constants');
const {
  signAccessToken,
  generateRawToken,
  hashToken,
  refreshExpiryDate,
} = require('../utils/generateTokens');
const { comparePassword, sha256 } = require('../utils/passwordUtils');
const { sendEmail, verificationEmailTemplate, passwordResetEmailTemplate } = require('../utils/emailUtils');
const { runInTransaction } = require('../config/database');
const { logAudit, logActivity } = require('./auditLog.service');
const { getPermissionsForRole } = require('../middleware/permission.middleware');
const { generateUniqueSlug } = require('../utils/slugUtils');
const logger = require('../config/logger');

async function issueTokenPair(user, meta = {}) {
  const rawRefreshToken = generateRawToken();
  const tokenHash = hashToken(rawRefreshToken);
  const expiresAt = refreshExpiryDate();

  await RefreshToken.create({
    user: user._id,
    organization: user.organization || null,
    tokenHash,
    expiresAt,
    userAgent: meta.userAgent || '',
    ipAddress: meta.ip || '',
  });

  const accessToken = signAccessToken(user);
  return { accessToken, refreshToken: rawRefreshToken, refreshTokenHash: tokenHash, refreshExpiresAt: expiresAt };
}

async function revokeAllUserTokens(userId, exceptHash = null) {
  const filter = { user: userId, revokedAt: null };
  if (exceptHash) filter.tokenHash = { $ne: exceptHash };
  await RefreshToken.updateMany(filter, { $set: { revokedAt: new Date() } });
}

function publicUser(user) {
  const object = user.toObject({ virtuals: true, transform: (doc, ret) => ret });
  delete object.password;
  delete object.emailVerificationToken;
  delete object.emailVerificationExpiresAt;
  delete object.passwordResetToken;
  delete object.passwordResetExpiresAt;
  delete object.loginAttempts;
  delete object.lockedUntil;
  delete object.id;
  return object;
}

async function sendVerificationFor(user) {
  const rawToken = generateRawToken(24);
  user.emailVerificationToken = sha256(rawToken);
  user.emailVerificationExpiresAt = new Date(Date.now() + config.tokens.emailVerifyExpiryHours * 60 * 60 * 1000);
  await user.save({ validateBeforeSave: false });

  const link = `${config.clientUrl}/verify-email?token=${rawToken}`;
  const template = verificationEmailTemplate({ firstName: user.firstName, link });
  sendEmail({ to: user.email, ...template }).catch((error) =>
    logger.error('Verification email failed', { error: error.message })
  );
  return rawToken;
}

async function register(payload, meta = {}) {
  const {
    firstName, lastName, email, password,
    organizationName, organizationId, organizationSlug,
    phone, designation,
  } = payload;

  let organization = null;
  let role = ROLES.EMPLOYEE;
  let createdOrganization = false;

  if (organizationId || organizationSlug) {
    const filter = organizationId ? { _id: organizationId } : { slug: String(organizationSlug).toLowerCase() };
    organization = await Organization.findOne({ ...filter, isDeleted: false });
    if (!organization) throw ApiError.notFound('Organization not found');
    if (organization.status !== ORGANIZATION_STATUS.ACTIVE) {
      throw ApiError.forbidden('Organization is not active', 'ACCOUNT_INACTIVE');
    }
    if (!organization.settings || !organization.settings.allowSelfRegistration) {
      throw ApiError.forbidden('Self registration is disabled for this organization');
    }
    role = ROLES.EMPLOYEE;
  } else if (organizationName) {
    const slug = await generateUniqueSlug(Organization, organizationName);
    const result = await runInTransaction(async (session) => {
      const options = session ? { session } : {};
      const [newOrganization] = await Organization.create(
        [
          {
            name: organizationName,
            slug,
            email,
            phone: phone || '',
            status: ORGANIZATION_STATUS.ACTIVE,
            settings: { allowSelfRegistration: false },
          },
        ],
        options
      );
      const [newUser] = await User.create(
        [
          {
            organization: newOrganization._id,
            firstName,
            lastName,
            email,
            password,
            role: ROLES.ORG_ADMIN,
            phone: phone || '',
            designation: designation || 'Organization Admin',
            status: USER_STATUS.ACTIVE,
            dateOfJoining: new Date(),
          },
        ],
        options
      );
      newOrganization.createdBy = newUser._id;
      await newOrganization.save(options);
      return { organization: newOrganization, user: newUser };
    });
    organization = result.organization;
    role = ROLES.ORG_ADMIN;
    createdOrganization = true;
  } else {
    throw ApiError.badRequest('organizationName, organizationId or organizationSlug is required');
  }

  let user;
  if (createdOrganization) {
    user = await User.findOne({ organization: organization._id, email, isDeleted: false });
    if (!user) throw ApiError.internal('Organization registration failed');
  } else {
    const existing = await User.findOne({ organization: organization._id, email, isDeleted: false });
    if (existing) throw ApiError.conflict('Email is already registered in this organization', [{ field: 'email', message: 'Email is already registered in this organization' }]);

    if (organization.settings && organization.settings.maxUsers > 0) {
      const userCount = await User.countDocuments({ organization: organization._id, isDeleted: false });
      if (userCount >= organization.settings.maxUsers) {
        throw ApiError.forbidden('Organization user limit reached');
      }
    }

    user = await User.create({
      organization: organization._id,
      firstName,
      lastName,
      email,
      password,
      role,
      phone: phone || '',
      designation: designation || '',
      status: USER_STATUS.ACTIVE,
      dateOfJoining: new Date(),
    });
  }

  await sendVerificationFor(user);

  const tokens = await issueTokenPair(user, meta);

  const ctx = { user: publicUser(user), organizationId: String(organization._id), ip: meta.ip, userAgent: meta.userAgent };
  await logAudit(ctx, {
    action: createdOrganization ? 'organization.create' : AUDIT_ACTIONS.REGISTER,
    resource: createdOrganization ? ENTITY_TYPES.ORGANIZATION : ENTITY_TYPES.USER,
    resourceId: createdOrganization ? organization._id : user._id,
    statusCode: 201,
    message: createdOrganization ? 'Organization created through registration' : 'User registered',
  });
  await logActivity(ctx, {
    action: 'registered',
    entityType: ENTITY_TYPES.USER,
    entityId: user._id,
    description: `${firstName} ${lastName} registered`,
  });

  const freshUser = await User.findById(user._id).populate('department', 'name code');
  return {
    user: publicUser(freshUser),
    organization: { id: String(organization._id), name: organization.name, slug: organization.slug },
    ...tokens,
  };
}

async function resolveOrganizationForLogin({ organizationId, organizationSlug }) {
  if (organizationId) {
    const org = await Organization.findOne({ _id: organizationId, isDeleted: false });
    if (!org) throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    return org;
  }
  if (organizationSlug) {
    const org = await Organization.findOne({ slug: String(organizationSlug).toLowerCase(), isDeleted: false });
    if (!org) throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    return org;
  }
  return null;
}

async function login(payload, meta = {}) {
  const { email, password } = payload;
  const organization = await resolveOrganizationForLogin(payload);

  const filter = { email: String(email).toLowerCase(), isDeleted: false };
  if (organization) filter.organization = organization._id;

  const candidates = await User.find(filter).select('+password');
  if (!candidates.length) {
    await logAudit({ ip: meta.ip, userAgent: meta.userAgent }, {
      action: AUDIT_ACTIONS.LOGIN_FAILED,
      userEmail: email,
      success: false,
      statusCode: 401,
      message: 'Login failed: unknown email',
    });
    throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (!organization && candidates.length > 1) {
    throw ApiError.badRequest('This email exists in multiple organizations. Provide organizationId or organizationSlug.', [], 'MULTIPLE_ORGANIZATIONS');
  }

  const user = candidates[0];

  if (user.isLocked()) {
    throw ApiError.tooManyRequests('Account is temporarily locked due to too many failed login attempts. Try again later.', 'ACCOUNT_LOCKED');
  }

  const passwordMatches = await comparePassword(password, user.password);
  if (!passwordMatches) {
    user.loginAttempts = (user.loginAttempts || 0) + 1;
    if (user.loginAttempts >= config.auth.maxLoginAttempts) {
      user.lockedUntil = new Date(Date.now() + config.auth.lockoutMinutes * 60 * 1000);
      user.loginAttempts = 0;
    }
    await user.save({ validateBeforeSave: false });
    await logAudit(
      { organizationId: user.organization, userId: user._id, userEmail: user.email, ip: meta.ip, userAgent: meta.userAgent },
      { action: AUDIT_ACTIONS.LOGIN_FAILED, success: false, statusCode: 401, message: 'Invalid password' }
    );
    throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (user.status !== USER_STATUS.ACTIVE) {
    throw ApiError.forbidden('Account is not active. Contact your organization administrator.', 'ACCOUNT_INACTIVE');
  }

  if (user.organization) {
    const userOrg = await Organization.findOne({ _id: user.organization, isDeleted: false }).select('status');
    if (!userOrg) throw ApiError.unauthorized('Organization not found');
    if (userOrg.status !== ORGANIZATION_STATUS.ACTIVE && user.role !== ROLES.SUPER_ADMIN) {
      throw ApiError.forbidden('Organization is not active', 'ACCOUNT_INACTIVE');
    }
  }

  user.loginAttempts = 0;
  user.lockedUntil = null;
  user.lastLoginAt = new Date();
  user.lastLoginIp = meta.ip || '';
  await user.save({ validateBeforeSave: false });

  const tokens = await issueTokenPair(user, meta);

  await logAudit(
    { organizationId: user.organization, userId: user._id, userEmail: user.email, userRole: user.role, ip: meta.ip, userAgent: meta.userAgent },
    { action: AUDIT_ACTIONS.LOGIN, resource: ENTITY_TYPES.USER, resourceId: user._id, message: 'Login successful' }
  );

  const freshUser = await User.findById(user._id).populate('department', 'name code').populate('organization', 'name slug status');
  return { user: publicUser(freshUser), ...tokens };
}

async function refreshToken(rawToken, meta = {}) {
  if (!rawToken) throw ApiError.unauthorized('Refresh token is required');
  const tokenHash = hashToken(rawToken);
  const record = await RefreshToken.findOne({ tokenHash });
  if (!record) throw ApiError.unauthorized('Invalid refresh token');

  if (record.revokedAt) {
    // Reuse of a rotated/revoked token: revoke the whole family.
    await revokeAllUserTokens(record.user);
    await logAudit({ organizationId: record.organization, userId: record.user, ip: meta.ip, userAgent: meta.userAgent }, {
      action: 'auth.refresh_token_reuse',
      success: false,
      statusCode: 401,
      message: 'Revoked refresh token reuse detected',
    });
    throw ApiError.unauthorized('Refresh token has been revoked');
  }

  if (record.expiresAt <= new Date()) {
    throw ApiError.unauthorized('Refresh token has expired');
  }

  const user = await User.findOne({ _id: record.user, isDeleted: false });
  if (!user) throw ApiError.unauthorized('User account no longer exists');
  if (user.status !== USER_STATUS.ACTIVE) throw ApiError.forbidden('Account is not active');

  if (user.organization) {
    const userOrg = await Organization.findOne({ _id: user.organization, isDeleted: false }).select('status');
    if (!userOrg) throw ApiError.unauthorized('Organization not found');
    if (userOrg.status !== ORGANIZATION_STATUS.ACTIVE && user.role !== ROLES.SUPER_ADMIN) {
      throw ApiError.forbidden('Organization is not active', 'ACCOUNT_INACTIVE');
    }
  }

  const newRawToken = generateRawToken();
  const newHash = hashToken(newRawToken);
  const expiresAt = refreshExpiryDate();

  record.revokedAt = new Date();
  record.replacedByTokenHash = newHash;
  await record.save();

  await RefreshToken.create({
    user: user._id,
    organization: user.organization || null,
    tokenHash: newHash,
    expiresAt,
    userAgent: meta.userAgent || '',
    ipAddress: meta.ip || '',
  });

  const accessToken = signAccessToken(user);

  await logAudit({ organizationId: user.organization, userId: user._id, userEmail: user.email, ip: meta.ip, userAgent: meta.userAgent }, {
    action: AUDIT_ACTIONS.TOKEN_REFRESH,
    message: 'Access token refreshed',
  });

  const freshUser = await User.findById(user._id).populate('department', 'name code');
  return {
    user: publicUser(freshUser),
    accessToken,
    refreshToken: newRawToken,
    refreshTokenHash: newHash,
    refreshExpiresAt: expiresAt,
  };
}

async function logout(rawToken, ctx = {}) {
  if (rawToken) {
    await RefreshToken.updateOne({ tokenHash: hashToken(rawToken), revokedAt: null }, { $set: { revokedAt: new Date() } });
  } else if (ctx.user) {
    await revokeAllUserTokens(ctx.user._id);
  }
  if (ctx.user) {
    await logAudit(ctx, { action: AUDIT_ACTIONS.LOGOUT, resource: ENTITY_TYPES.USER, resourceId: ctx.user._id, message: 'Logout' });
  }
  return { loggedOut: true };
}

async function forgotPassword(payload, meta = {}) {
  const organization = await resolveOrganizationForLogin(payload);
  const filter = { email: String(payload.email).toLowerCase(), isDeleted: false };
  if (organization) filter.organization = organization._id;

  const users = await User.find(filter).select('+passwordResetToken');
  // Always succeed to avoid account enumeration.
  if (users.length !== 1) {
    return { message: 'If an account with that email exists, a password reset link has been sent.' };
  }

  const user = users[0];
  const rawToken = generateRawToken(24);
  user.passwordResetToken = sha256(rawToken);
  user.passwordResetExpiresAt = new Date(Date.now() + config.tokens.passwordResetExpiryMinutes * 60 * 1000);
  await user.save({ validateBeforeSave: false });

  const link = `${config.clientUrl}/reset-password?token=${rawToken}`;
  const template = passwordResetEmailTemplate({ firstName: user.firstName, link });
  sendEmail({ to: user.email, ...template }).catch((error) =>
    logger.error('Password reset email failed', { error: error.message })
  );

  await logAudit(
    { organizationId: user.organization, userId: user._id, userEmail: user.email, ip: meta.ip, userAgent: meta.userAgent },
    { action: 'auth.forgot_password', message: 'Password reset requested' }
  );

  return { message: 'If an account with that email exists, a password reset link has been sent.' };
}

async function resetPassword(payload, meta = {}) {
  const { token, password } = payload;
  const tokenHash = sha256(token);
  const user = await User.findOne({
    passwordResetToken: tokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
    isDeleted: false,
  }).select('+passwordResetToken +passwordResetExpiresAt');

  if (!user) throw ApiError.badRequest('Invalid or expired password reset token');

  user.password = password;
  user.passwordResetToken = null;
  user.passwordResetExpiresAt = null;
  user.loginAttempts = 0;
  user.lockedUntil = null;
  await user.save();

  await revokeAllUserTokens(user._id);

  await logAudit(
    { organizationId: user.organization, userId: user._id, userEmail: user.email, ip: meta.ip, userAgent: meta.userAgent },
    { action: AUDIT_ACTIONS.PASSWORD_RESET, resource: ENTITY_TYPES.USER, resourceId: user._id, message: 'Password reset completed' }
  );

  return { message: 'Password has been reset successfully. Please log in with your new password.' };
}

async function changePassword(userId, payload, meta = {}) {
  const user = await User.findOne({ _id: userId, isDeleted: false }).select('+password');
  if (!user) throw ApiError.notFound('User not found');

  const matches = await comparePassword(payload.currentPassword, user.password);
  if (!matches) throw ApiError.badRequest('Current password is incorrect');

  if (payload.currentPassword === payload.newPassword) {
    throw ApiError.badRequest('New password must be different from the current password');
  }

  user.password = payload.newPassword;
  await user.save();
  await revokeAllUserTokens(user._id);

  await logAudit(
    { organizationId: user.organization, userId: user._id, userEmail: user.email, ip: meta.ip, userAgent: meta.userAgent },
    { action: AUDIT_ACTIONS.PASSWORD_CHANGE, resource: ENTITY_TYPES.USER, resourceId: user._id, message: 'Password changed' }
  );

  return { message: 'Password changed successfully. Please log in again.' };
}

async function verifyEmail(payload, meta = {}) {
  const tokenHash = sha256(payload.token);
  const user = await User.findOne({
    emailVerificationToken: tokenHash,
    emailVerificationExpiresAt: { $gt: new Date() },
    isDeleted: false,
  }).select('+emailVerificationToken +emailVerificationExpiresAt');

  if (!user) throw ApiError.badRequest('Invalid or expired verification token');

  user.isEmailVerified = true;
  user.emailVerificationToken = null;
  user.emailVerificationExpiresAt = null;
  await user.save({ validateBeforeSave: false });

  await logAudit(
    { organizationId: user.organization, userId: user._id, userEmail: user.email, ip: meta.ip, userAgent: meta.userAgent },
    { action: AUDIT_ACTIONS.EMAIL_VERIFY, resource: ENTITY_TYPES.USER, resourceId: user._id, message: 'Email verified' }
  );

  return { message: 'Email verified successfully' };
}

async function resendVerification(userId, meta = {}) {
  const user = await User.findOne({ _id: userId, isDeleted: false }).select('+emailVerificationToken +emailVerificationExpiresAt');
  if (!user) throw ApiError.notFound('User not found');
  if (user.isEmailVerified) throw ApiError.badRequest('Email is already verified');

  await sendVerificationFor(user);
  await logAudit(
    { organizationId: user.organization, userId: user._id, userEmail: user.email, ip: meta.ip, userAgent: meta.userAgent },
    { action: 'auth.resend_verification', message: 'Verification email resent' }
  );
  return { message: 'Verification email has been sent' };
}

async function getMe(authUser) {
  const user = await User.findOne({ _id: authUser._id, isDeleted: false })
    .populate('department', 'name code')
    .populate('manager', 'firstName lastName email designation')
    .populate('organization', 'name slug status settings');
  if (!user) throw ApiError.notFound('User not found');

  const permissions = await getPermissionsForRole(user.role);
  const role = await Role.findOne({ name: user.role }).lean();

  return {
    user: publicUser(user),
    role: role ? { name: role.name, label: role.label, permissions: role.permissions } : { name: user.role, permissions },
    permissions,
  };
}

module.exports = {
  register,
  login,
  refreshToken,
  logout,
  forgotPassword,
  resetPassword,
  changePassword,
  verifyEmail,
  resendVerification,
  getMe,
  issueTokenPair,
  revokeAllUserTokens,
  publicUser,
};
