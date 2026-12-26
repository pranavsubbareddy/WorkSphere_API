const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const { config } = require('./config/environment');
const { requestId, morganMiddleware } = require('./middleware/requestLogger.middleware');
const { generalLimiter } = require('./middleware/rateLimit.middleware');
const { sanitizeInput } = require('./middleware/validate.middleware');
const { ensureUploadDirs } = require('./utils/fileUtils');
const routes = require('./routes');
const notFoundHandler = require('./middleware/notFound.middleware');
const { errorHandler } = require('./middleware/error.middleware');

ensureUploadDirs();

const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(helmet());

const allowedOrigins = config.cors.origins;
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'X-Organization-Id'],
    exposedHeaders: ['Content-Disposition', 'X-Request-Id'],
  })
);

app.use(compression());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false, limit: '2mb' }));
app.use(cookieParser());
app.use(sanitizeInput);
app.use(requestId);
app.use(morganMiddleware);
app.use(generalLimiter);

app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'WorkSphere API',
    data: {
      name: 'WorkSphere API',
      version: require('../package.json').version,
      apiBase: config.apiPrefix,
      health: `${config.apiPrefix}/system/health`,
    },
  });
});

app.use(config.apiPrefix, routes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
