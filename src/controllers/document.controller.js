const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const documentService = require('../services/document.service');
const { streamFileToResponse } = require('../streams/fileDownload.stream');

const uploadDocument = asyncHandler(async (req, res) => {
  const document = await documentService.uploadDocument(buildContext(req), req.file, req.body);
  return ApiResponse.created(res, document, 'Document uploaded successfully');
});

const listDocuments = asyncHandler(async (req, res) => {
  const result = await documentService.listDocuments(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Documents fetched successfully', result.meta);
});

const getDocument = asyncHandler(async (req, res) => {
  const document = await documentService.getDocument(buildContext(req), req.params.id);
  return ApiResponse.ok(res, document, 'Document fetched successfully');
});

const downloadDocument = asyncHandler(async (req, res) => {
  const { document, filePath } = await documentService.getDocumentForDownload(buildContext(req), req.params.id);
  await streamFileToResponse(res, filePath, {
    fileName: document.originalName,
    mimeType: document.mimeType,
    download: true,
  });
});

const updateDocument = asyncHandler(async (req, res) => {
  const document = await documentService.updateDocument(buildContext(req), req.params.id, req.body);
  return ApiResponse.ok(res, document, 'Document updated successfully');
});

const deleteDocument = asyncHandler(async (req, res) => {
  const result = await documentService.deleteDocument(buildContext(req), req.params.id);
  return ApiResponse.ok(res, result, 'Document deleted successfully');
});

const getProjectDocuments = asyncHandler(async (req, res) => {
  const result = await documentService.getProjectDocuments(buildContext(req), req.params.id, req.query);
  return ApiResponse.ok(res, result.items, 'Project documents fetched successfully', result.meta);
});

module.exports = {
  uploadDocument,
  listDocuments,
  getDocument,
  downloadDocument,
  updateDocument,
  deleteDocument,
  getProjectDocuments,
};
