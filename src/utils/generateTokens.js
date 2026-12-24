const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { config } = require('../config/environment');

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      org: user.organization ? String(user.organization) : null,
      type: 'access',
    },
    config.jwt.accessSecret,
    {
      expiresIn: config.jwt.accessExpiry,
      issuer: config.jwt.issuer,
    }
  );
}

function verifyAccessToken(token) {
  return jwt.verify(token, config.jwt.accessSecret, { issuer: config.jwt.issuer });
}

function generateRawToken(bytes = 48) {
  return crypto.randomBytes(bytes).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function refreshExpiryDate() {
  return new Date(Date.now() + config.jwt.refreshExpiryDays * 24 * 60 * 60 * 1000);
}

module.exports = {
  signAccessToken,
  verifyAccessToken,
  generateRawToken,
  hashToken,
  refreshExpiryDate,
};
