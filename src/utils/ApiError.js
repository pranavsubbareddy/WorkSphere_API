const STATUS_CODE_MAP = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
};

class ApiError extends Error {
  constructor(statusCode, message, errors = [], isOperational = true, code = null) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = isOperational;
    this.code = code || STATUS_CODE_MAP[statusCode] || 'INTERNAL_ERROR';
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message = 'Bad request', errors = [], code = null) {
    return new ApiError(400, message, errors, true, code);
  }

  static unauthorized(message = 'Unauthorized', code = null) {
    return new ApiError(401, message, [], true, code || 'UNAUTHENTICATED');
  }

  static forbidden(message = 'Forbidden', code = null) {
    return new ApiError(403, message, [], true, code || 'FORBIDDEN');
  }

  static notFound(message = 'Resource not found', code = null) {
    return new ApiError(404, message, [], true, code);
  }

  static conflict(message = 'Resource already exists', errors = [], code = null) {
    return new ApiError(409, message, errors, true, code);
  }

  static tooManyRequests(message = 'Too many requests', code = null) {
    return new ApiError(429, message, [], true, code || 'RATE_LIMITED');
  }

  static internal(message = 'Internal server error', code = null) {
    return new ApiError(500, message, [], false, code);
  }
}

module.exports = ApiError;