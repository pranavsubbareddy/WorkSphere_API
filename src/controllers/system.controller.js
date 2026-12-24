const fs = require('fs');
const path = require('path');
const os = require('os');
const mongoose = require('mongoose');
const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const { config } = require('../config/environment');
const { isConnected, supportsTransactions } = require('../config/database');
const { formatDateKey } = require('../utils/dateUtils');

const startedAt = new Date();

const health = asyncHandler(async (req, res) => {
  const database = isConnected() ? 'connected' : 'disconnected';
  const healthy = database === 'connected';
  return new ApiResponse(healthy ? 200 : 503, {
    status: healthy ? 'healthy' : 'unhealthy',
    uptimeSeconds: Math.floor(process.uptime()),
    database,
    timestamp: new Date().toISOString(),
  }, healthy ? 'Service is healthy' : 'Service is unhealthy').send(res);
});

async function pingDatabase() {
  if (!isConnected()) return { connected: false, latencyMs: null };
  const start = Date.now();
  try {
    await mongoose.connection.db.admin().command({ ping: 1 });
    return { connected: true, latencyMs: Date.now() - start };
  } catch (error) {
    return { connected: false, latencyMs: null, error: error.message };
  }
}

const status = asyncHandler(async (req, res) => {
  const dbPing = await pingDatabase();
  const memory = process.memoryUsage();
  return ApiResponse.ok(
    res,
    {
      application: {
        name: 'WorkSphere API',
        version: require('../../package.json').version,
        environment: config.env,
        nodeVersion: process.version,
        startedAt: startedAt.toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        pid: process.pid,
        platform: os.platform(),
        hostname: os.hostname(),
      },
      database: {
        connected: dbPing.connected,
        state: mongoose.connection.readyState,
        name: mongoose.connection.name || null,
        latencyMs: dbPing.latencyMs,
      },
      memory: {
        rssMb: Math.round((memory.rss / 1024 / 1024) * 100) / 100,
        heapUsedMb: Math.round((memory.heapUsed / 1024 / 1024) * 100) / 100,
        heapTotalMb: Math.round((memory.heapTotal / 1024 / 1024) * 100) / 100,
      },
      system: {
        cpus: os.cpus().length,
        totalMemoryMb: Math.round(os.totalmem() / 1024 / 1024),
        freeMemoryMb: Math.round(os.freemem() / 1024 / 1024),
        loadAverage: os.loadavg(),
      },
      cron: { enabled: config.cron.enabled },
    },
    'System status fetched successfully'
  );
});

const databaseStatus = asyncHandler(async (req, res) => {
  const dbPing = await pingDatabase();
  let collections = [];
  if (dbPing.connected) {
    try {
      collections = (await mongoose.connection.db.listCollections().toArray()).map((collection) => collection.name).sort();
    } catch (error) {
      collections = [];
    }
  }
  const transactionSupport = dbPing.connected ? await supportsTransactions() : false;
  return ApiResponse.ok(
    res,
    {
      connected: dbPing.connected,
      readyState: mongoose.connection.readyState,
      databaseName: mongoose.connection.name || null,
      host: mongoose.connection.host || null,
      latencyMs: dbPing.latencyMs,
      collections,
      transactionSupport,
    },
    dbPing.connected ? 'Database is connected' : 'Database is not connected'
  );
});

async function readLogTail(filePath, maxLines = 200) {
  if (!fs.existsSync(filePath)) return [];
  const stat = await fs.promises.stat(filePath);
  const maxBytes = 512 * 1024;
  const start = Math.max(0, stat.size - maxBytes);
  const length = stat.size - start;
  if (length <= 0) return [];
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, start);
    const lines = buffer.toString('utf8').split(/\r?\n/).filter(Boolean);
    return lines.slice(-maxLines);
  } finally {
    await handle.close();
  }
}

const logs = asyncHandler(async (req, res) => {
  const level = String(req.query.level || 'app').toLowerCase();
  const lines = parseInt(req.query.lines, 10);
  const maxLines = Number.isNaN(lines) || lines < 1 ? 200 : Math.min(lines, 1000);
  const fileMap = {
    app: path.join(config.logs.dir, 'app.log'),
    error: path.join(config.logs.dir, 'error.log'),
    emails: path.join(config.logs.dir, 'emails.log'),
  };
  if (!fileMap[level]) throw ApiError.badRequest('level must be one of: app, error, emails');

  const rawLines = await readLogTail(fileMap[level], maxLines);
  const entries = rawLines.map((line) => {
    try {
      return JSON.parse(line);
    } catch (error) {
      return { raw: line };
    }
  });

  return ApiResponse.ok(
    res,
    {
      level,
      file: path.basename(fileMap[level]),
      date: formatDateKey(new Date()),
      count: entries.length,
      entries,
    },
    'System logs fetched successfully'
  );
});

module.exports = { health, status, databaseStatus, logs };
