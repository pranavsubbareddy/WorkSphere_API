const { verifyAccessToken } = require('../utils/generateTokens');
const { config } = require('../config/environment');
const { USER_STATUS, ROLES, ORGANIZATION_STATUS } = require('../config/constants');
const ApiError = require('../utils/ApiError');
const User = require('../models/User');

function extractToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim() || null;
  if (req.cookies && req.cookies[config.cookie.accessCookieName]) {
    return req.cookies[config.cookie.accessCookieName];
  }
  return null;
}

async function authenticate(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) return next(ApiError.unauthorized('Authentication required'));

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch (error) {
      if (error.name === 'TokenExpiredError') return next(ApiError.unauthorized('Access token expired'));
      return next(ApiError.unauthorized('Invalid access token'));
    }

    if (payload.type !== 'access') return next(ApiError.unauthorized('Invalid token type'));

    const user = await User.findOne({ _id: payload.sub, isDeleted: false });
    if (!user) return next(ApiError.unauthorized('User account no longer exists'));
    if (user.status !== USER_STATUS.ACTIVE) return next(ApiError.forbidden('User account is not active', 'ACCOUNT_INACTIVE'));

    if (user.organization) {
      const Organization = require('../models/Organization');
      const organization = await Organization.findOne({ _id: user.organization, isDeleted: false }).select('status');
      if (!organization) return next(ApiError.unauthorized('Organization not found'));
      if (organization.status !== ORGANIZATION_STATUS.ACTIVE && user.role !== ROLES.SUPER_ADMIN) {
        return next(ApiError.forbidden('Organization is not active', 'ACCOUNT_INACTIVE'));
      }
    }

    if (user.passwordChangedAt) {
      const changedAtSeconds = Math.floor(user.passwordChangedAt.getTime() / 1000);
      if (payload.iat < changedAtSeconds) {
        return next(ApiError.unauthorized('Password was changed. Please log in again.'));
      }
    }

    req.user = user;
    req.auth = payload;
    return next();
  } catch (error) {
    return next(error);
  }
}

function optionalAuthenticate(req, res, next) {
  const token = extractToken(req);
  if (!token) return next();
  return authenticate(req, res, (error) => {
    if (error) return next();
    return next();
  });
}

module.exports = { authenticate, optionalAuthenticate, extractToken };
