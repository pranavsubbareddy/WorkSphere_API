const mongoose = require('mongoose');
const { config } = require('./environment');
const logger = require('./logger');

mongoose.set('strictQuery', true);

let transactionSupport = null;

async function connectDB(uri = config.mongoUri) {
  if (mongoose.connection.readyState === 1) return mongoose.connection;

  mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
  mongoose.connection.on('error', (error) => logger.error('MongoDB connection error', { error: error.message }));
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 15000,
    connectTimeoutMS: 15000,
    autoIndex: config.env !== 'production',
  });

  return mongoose.connection;
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

function isConnected() {
  return mongoose.connection.readyState === 1;
}

async function supportsTransactions() {
  if (transactionSupport !== null) return transactionSupport;
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    transactionSupport = Boolean(hello.setName || hello.isWritablePrimary && hello.hosts);
    if (!hello.setName && !hello.msg) transactionSupport = false;
    return transactionSupport;
  } catch (error) {
    transactionSupport = false;
    return false;
  }
}

/**
 * Runs a callback in a MongoDB transaction when the deployment supports
 * transactions (replica set / Atlas). Falls back to a plain call on standalone.
 */
async function runInTransaction(callback) {
  const supported = await supportsTransactions();
  if (!supported) {
    return callback(null);
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await callback(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

module.exports = { connectDB, disconnectDB, isConnected, supportsTransactions, runInTransaction };
