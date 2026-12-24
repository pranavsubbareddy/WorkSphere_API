const bcrypt = require('bcryptjs');
const { config } = require('../config/environment');

async function hashPassword(password) {
  return bcrypt.hash(password, config.bcrypt.saltRounds);
}

async function comparePassword(password, hash) {
  if (!password || !hash) return false;
  return bcrypt.compare(password, hash);
}

function generateSecureToken(length = 32) {
  const crypto = require('crypto');
  return crypto.randomBytes(length).toString('hex');
}

function sha256(value) {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

module.exports = { hashPassword, comparePassword, generateSecureToken, sha256 };
