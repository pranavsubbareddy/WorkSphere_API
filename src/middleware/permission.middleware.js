const ApiError = require('../utils/ApiError');
const Role = require('../models/Role');
const { ROLES } = require('../config/constants');

const CACHE_TTL_MS = 60 * 1000;
const cache = new Map();

async function getPermissionsForRole(roleName) {
  const cached = cache.get(roleName);
  if (cached && cached.expiresAt > Date.now()) return cached.permissions;

  const role = await Role.findOne({ name: roleName, isActive: true }).select('permissions').lean();
  const permissions = role ? role.permissions : [];
  cache.set(roleName, { permissions, expiresAt: Date.now() + CACHE_TTL_MS });
  return permissions;
}

function clearPermissionCache(roleName) {
  if (roleName) cache.delete(roleName);
  else cache.clear();
}

function userHasPermission(permissions, permissionKey) {
  return permissions.includes('*') || permissions.includes(permissionKey);
}

/**
 * Requires ALL given permissions when called with multiple keys, or the single
 * permission when called with one key.
 */
const requirePermission = (...permissionKeys) => async (req, res, next) => {
  try {
    if (!req.user) return next(ApiError.unauthorized('Authentication required'));
    if (req.user.role === ROLES.SUPER_ADMIN) return next();

    const permissions = await getPermissionsForRole(req.user.role);
    const allowed = permissionKeys.every((key) => userHasPermission(permissions, key));
    if (!allowed) {
      return next(ApiError.forbidden(`Missing required permission: ${permissionKeys.join(', ')}`));
    }
    req.permissions = permissions;
    return next();
  } catch (error) {
    return next(error);
  }
};

const requireAnyPermission = (...permissionKeys) => async (req, res, next) => {
  try {
    if (!req.user) return next(ApiError.unauthorized('Authentication required'));
    if (req.user.role === ROLES.SUPER_ADMIN) return next();

    const permissions = await getPermissionsForRole(req.user.role);
    const allowed = permissionKeys.some((key) => userHasPermission(permissions, key));
    if (!allowed) {
      return next(ApiError.forbidden(`Missing required permission: one of ${permissionKeys.join(', ')}`));
    }
    req.permissions = permissions;
    return next();
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  requirePermission,
  requireAnyPermission,
  getPermissionsForRole,
  clearPermissionCache,
  userHasPermission,
};
