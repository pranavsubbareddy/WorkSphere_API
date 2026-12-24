const fs = require('fs');
const path = require('path');
const winston = require('winston');
const { config } = require('./environment');

fs.mkdirSync(config.logs.dir, { recursive: true });

const redact = winston.format((info) => {
  const sensitive = ['password', 'token', 'refreshToken', 'accessToken', 'authorization', 'secret', 'passwordResetToken'];
  const clean = (value) => {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(clean);
    const output = {};
    for (const [key, val] of Object.entries(value)) {
      output[key] = sensitive.includes(key.toLowerCase()) ? '[REDACTED]' : clean(val);
    }
    return output;
  };
  return clean(info);
});

const logger = winston.createLogger({
  level: config.logs.level,
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    redact(),
    winston.format.json()
  ),
  defaultMeta: { service: 'worksphere-api' },
  transports: [
    new winston.transports.File({
      filename: path.join(config.logs.dir, 'error.log'),
      level: 'error',
      maxsize: 5 * 1024 * 1024,
      maxFiles: 5,
    }),
    new winston.transports.File({
      filename: path.join(config.logs.dir, 'app.log'),
      maxsize: 10 * 1024 * 1024,
      maxFiles: 5,
    }),
  ],
});

if (!config.isProduction) {
  logger.add(
    new winston.transports.Console({
      format: winston.format.combine(winston.format.colorize(), winston.format.simple()),
    })
  );
}

logger.stream = {
  write: (message) => logger.http(String(message).trim()),
};

module.exports = logger;
