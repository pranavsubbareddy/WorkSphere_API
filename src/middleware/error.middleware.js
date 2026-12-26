const ApiError = require('../utils/ApiError');
const { config } = require('../config/environment');
const logger = require('../config/logger');

function normalizeError(err) {
  if (err instanceof ApiError) return err;

  if (err && err.name === 'ValidationError' && err.errors) {
    const errors = Object.values(err.errors).map((item) => ({
      field: item.path,
      message: item.message,
    }));
    return new ApiError(400, 'Validation failed', errors);
  }

  if (err && err.name === 'CastError') {
    return new ApiError(400, `Invalid value for ${err.path}`, [{ field: err.path, message: 'Invalid identifier or value' }]);
  }

  if (err && err.code === 11000) {
    const fields = Object.keys(err.keyPattern || err.keyValue || {});
    return new ApiError(
      409,
      `Duplicate value for ${fields.join(', ') || 'unique field'}`,
      fields.map((field) => ({ field, message: 'Value already exists' }))
    );
  }

  if (err && err.name === 'JsonWebTokenError') return new ApiError(401, 'Invalid token');
  if (err && err.name === 'TokenExpiredError') return new ApiError(401, 'Token expired');

  if (err && err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') return new ApiError(400, 'Uploaded file is too large');
    return new ApiError(400, `File upload error: ${err.message}`);
  }

  if (err && err.type === 'entity.parse.failed') {
    return new ApiError(400, 'Invalid JSON payload');
  }

  if (err && err.type === 'entity.too.large') {
    return new ApiError(413, 'Request payload is too large');
  }

  if (err && err.code === 'LIMIT_UNEXPECTED_FILE') {
    return new ApiError(400, 'Unexpected file field');
  }

  return new ApiError(500, 'Internal server error', [], false);
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const error = normalizeError(err);

  const logPayload = {
    requestId: req.requestId,
    method: req.method,
    path: req.originalUrl,
    statusCode: error.statusCode,
    userId: req.user ? String(req.user._id) : null,
    message: error.message,
  };
  if (error.statusCode >= 500) {
    logger.error(err.stack || err.message, logPayload);
  } else {
    logger.warn('Request failed', logPayload);
  }

  const body = {
    success: false,
    code: error.code,
    message: error.statusCode >= 500 && config.isProduction ? 'Internal server error' : error.message,
    errors: error.errors || [],
  };

  if (res.headersSent) return next(err);
  return res.status(error.statusCode).json(body);
}

module.exports = { errorHandler, normalizeError };
