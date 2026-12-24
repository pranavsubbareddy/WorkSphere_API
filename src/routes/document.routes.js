const express = require('express');
const controller = require('../controllers/document.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { resolveOrganization, requireOrganization } = require('../middleware/organization.middleware');
const { validate } = require('../middleware/validate.middleware');
const { uploadDocumentFile } = require('../middleware/upload.middleware');
const {
  idParam,
  listDocumentsValidator,
  uploadDocumentValidator,
  updateDocumentValidator,
} = require('../validators/document.validator');

const router = express.Router();

const orgChain = [authenticate, resolveOrganization, requireOrganization];

router.post(
  '/documents/upload',
  ...orgChain,
  requirePermission('document:upload'),
  uploadDocumentFile,
  validate(uploadDocumentValidator),
  controller.uploadDocument
);
router.get('/documents', ...orgChain, requirePermission('document:read'), validate(listDocumentsValidator), controller.listDocuments);
router.get('/documents/:id', ...orgChain, requirePermission('document:read'), validate([idParam]), controller.getDocument);
router.get('/documents/:id/download', ...orgChain, requirePermission('document:download'), validate([idParam]), controller.downloadDocument);
router.patch('/documents/:id', ...orgChain, requirePermission('document:update'), validate(updateDocumentValidator), controller.updateDocument);
router.delete('/documents/:id', ...orgChain, requirePermission('document:delete'), validate([idParam]), controller.deleteDocument);
router.get('/projects/:id/documents', ...orgChain, requirePermission('document:read'), validate([idParam]), controller.getProjectDocuments);

module.exports = router;
