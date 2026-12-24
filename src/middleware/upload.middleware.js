const multer = require('multer');
const path = require('path');
const { config } = require('../config/environment');
const ApiError = require('../utils/ApiError');
const {
  ensureUploadDirs,
  buildStoredName,
  isAllowedExtension,
  isAllowedMimeType,
  safeUnlink,
} = require('../utils/fileUtils');

ensureUploadDirs();

function buildStorage(destination) {
  return multer.diskStorage({
    destination: (req, file, callback) => {
      ensureUploadDirs();
      callback(null, destination);
    },
    filename: (req, file, callback) => {
      callback(null, buildStoredName(file.originalname));
    },
  });
}

function documentFileFilter(req, file, callback) {
  const extensionOk = isAllowedExtension(file.originalname);
  const mimeOk = isAllowedMimeType(file.mimetype);
  if (!extensionOk || !mimeOk) {
    return callback(ApiError.badRequest(`Unsupported file type: ${path.extname(file.originalname) || file.mimetype}`));
  }
  return callback(null, true);
}

function csvFileFilter(req, file, callback) {
  const extensionOk = ['.csv'].includes(path.extname(file.originalname || '').toLowerCase());
  const mimeOk = ['text/csv', 'application/csv', 'text/plain', 'application/vnd.ms-excel'].includes(file.mimetype);
  if (!extensionOk || !mimeOk) return callback(ApiError.badRequest('Only CSV files are allowed'));
  return callback(null, true);
}

const documentUpload = multer({
  storage: buildStorage(config.upload.temporaryDir),
  fileFilter: documentFileFilter,
  limits: { fileSize: config.upload.maxFileSizeMB * 1024 * 1024, files: 1 },
});

const csvUpload = multer({
  storage: buildStorage(config.upload.temporaryDir),
  fileFilter: csvFileFilter,
  limits: { fileSize: config.upload.maxCsvSizeMB * 1024 * 1024, files: 1 },
});

const profileUpload = multer({
  storage: buildStorage(config.upload.profilesDir),
  fileFilter: (req, file, callback) => {
    const allowed = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
    if (!allowed.includes(path.extname(file.originalname || '').toLowerCase())) {
      return callback(ApiError.badRequest('Invalid profile image type'));
    }
    return callback(null, true);
  },
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
});

function uploadSingle(uploader, fieldName) {
  return (req, res, next) => {
    uploader.single(fieldName)(req, res, async (error) => {
      if (error) {
        if (req.file && req.file.path) await safeUnlink(req.file.path).catch(() => {});
        if (error instanceof multer.MulterError) return next(error);
        return next(error);
      }
      if (!req.file) return next(ApiError.badRequest(`File field "${fieldName}" is required`));
      return next();
    });
  };
}

const uploadDocumentFile = uploadSingle(documentUpload, 'file');
const uploadCsvFile = uploadSingle(csvUpload, 'file');
const uploadProfileImage = uploadSingle(profileUpload, 'avatar');

module.exports = {
  uploadDocumentFile,
  uploadCsvFile,
  uploadProfileImage,
  documentUpload,
  csvUpload,
  profileUpload,
};
