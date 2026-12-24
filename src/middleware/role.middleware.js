const ApiError = require('../utils/ApiError');
const { ROLES } = require('../config/constants');

const authorize = (...allowedRoles) => (req, res, next) => {
  if (!req.user) return next(ApiError.unauthorized('Authentication required'));
  if (req.user.role === ROLES.SUPER_ADMIN) return next();
  if (!allowedRoles.includes(req.user.role)) {
    return next(ApiError.forbidden('You do not have permission to perform this action'));
  }
  return next();
};

module.exports = { authorize };
