const { validationResult } = require('express-validator');
const ApiError = require('../utils/ApiError');

const validate = (validations = []) => async (req, res, next) => {
  for (const validation of validations) {
    // eslint-disable-next-line no-await-in-loop
    await validation.run(req);
  }
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();

  const formatted = errors.array({ onlyFirstError: false }).map((error) => ({
    field: error.path || error.param,
    message: error.msg,
    location: error.location,
  }));
  return next(ApiError.badRequest('Validation failed', formatted));
};

function sanitizeValue(value) {
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    // Preserve plain objects but strip operator keys that enable NoSQL injection.
    if (value.constructor && value.constructor.name !== 'Object' && !Buffer.isBuffer(value)) {
      return value;
    }
    const output = {};
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.')) continue;
      output[key] = sanitizeValue(val);
    }
    return output;
  }
  return value;
}

/**
 * Global sanitizer that removes MongoDB operator keys from body, query and params.
 */
function sanitizeInput(req, res, next) {
  if (req.body && typeof req.body === 'object') req.body = sanitizeValue(req.body);
  if (req.query && typeof req.query === 'object') {
    const cleanQuery = sanitizeValue(req.query);
    for (const key of Object.keys(req.query)) {
      if (!(key in cleanQuery)) delete req.query[key];
    }
    Object.assign(req.query, cleanQuery);
  }
  if (req.params && typeof req.params === 'object') req.params = sanitizeValue(req.params);
  next();
}

module.exports = { validate, sanitizeInput, sanitizeValue };
