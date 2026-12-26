const { rateLimit } = require('express-rate-limit');
const { config } = require('../config/environment');

const disabled = () => !config.rateLimit.enabled || config.env === 'test';

const handler = (req, res) => {
  res.status(429).json({
    success: false,
    code: 'RATE_LIMITED',
    message: 'Too many requests. Please try again later.',
    errors: [],
  });
};

const windowMs = config.rateLimit.windowMinutes * 60 * 1000;

const generalLimiter = rateLimit({
  windowMs,
  limit: config.rateLimit.generalMax,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler,
  skip: disabled,
});

const authLimiter = rateLimit({
  windowMs,
  limit: config.rateLimit.authMax,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler,
  skip: disabled,
  skipSuccessfulRequests: false,
});

module.exports = { generalLimiter, authLimiter };
