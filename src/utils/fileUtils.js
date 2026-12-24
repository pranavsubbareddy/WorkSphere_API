const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { config } = require('../config/environment');

function ensureUploadDirs() {
  for (const dir of [config.upload.root, config.upload.documentsDir, config.upload.profilesDir, config.upload.temporaryDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function sanitizeFileName(name = 'file') {
  const base = path.basename(String(name));
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 150) || 'file';
}

function getFileExtension(name = '') {
  return path.extname(String(name)).toLowerCase();
}

function isAllowedExtension(name) {
  return config.upload.allowedExtensions.includes(getFileExtension(name));
}

function isAllowedMimeType(mimeType) {
  return config.upload.allowedMimeTypes.includes(String(mimeType || '').toLowerCase());
}

function buildStoredName(originalName) {
  const ext = getFileExtension(originalName);
  return `${Date.now()}-${crypto.randomUUID()}${ext}`;
}

function resolveUploadPath(relativePath) {
  const root = path.resolve(config.upload.root);
  const full = path.resolve(root, relativePath || '');
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new Error('Invalid file path');
  }
  return full;
}

function toRelativeUploadPath(fullPath) {
  return path.relative(config.upload.root, fullPath).split(path.sep).join('/');
}

async function safeUnlink(fullPath) {
  try {
    await fs.promises.unlink(fullPath);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function fileExists(fullPath) {
  return fs.existsSync(fullPath);
}

module.exports = {
  ensureUploadDirs,
  sanitizeFileName,
  getFileExtension,
  isAllowedExtension,
  isAllowedMimeType,
  buildStoredName,
  resolveUploadPath,
  toRelativeUploadPath,
  safeUnlink,
  fileExists,
};
