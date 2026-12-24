const crypto = require('crypto');
const morgan = require('morgan');
const logger = require('../config/logger');
const { config } = require('../config/environment');

function requestId(req, res, next) {
  req.requestId = req.headers['x-request-id'] || crypto.randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
}

const morganMiddleware = morgan(
  ':method :url :status :res[content-length] - :response-time ms - :req[x-request-id]',
  {
    stream: logger.stream,
    skip: () => config.env === 'test',
  }
);

module.exports = { requestId, morganMiddleware };
