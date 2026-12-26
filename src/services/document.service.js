const fs = require('fs');
const path = require('path');
const Document = require('../models/Document');
const Project = require('../models/Project');
const Task = require('../models/Task');
const ApiError = require('../utils/ApiError');
const { config } = require('../config/environment');
const { parsePagination, paginationMeta, escapeRegex, normalizeSort } = require('../utils/pagination');
const { SORTABLE_FIELDS, ROLES, ENTITY_TYPES } = require('../config/constants');
const {
  isAdmin,
  canAccessProject,
  canManageProject,
  projectVisibilityFilter,
  idOf,
} = require('../utils/accessControl');
const { logAudit, logActivity } = require('./auditLog.service');
const { emitWorkflowEvent } = require('./workflow.service');
const { resolveUploadPath, toRelativeUploadPath, sanitizeFileName, safeUnlink, ensureUploadDirs } = require('../utils/fileUtils');

ensureUploadDirs();

async function moveFile(sourcePath, destinationPath) {
  try {
    await fs.promises.rename(sourcePath, destinationPath);
  } catch (error) {
    if (error.code === 'EXDEV') {
      await fs.promises.copyFile(sourcePath, destinationPath);
      await fs.promises.unlink(sourcePath);
    } else {
      throw error;
    }
  }
}

function canAccessDocument(ctx, document, project) {
  if (isAdmin(ctx.user)) return true;
  if (String(document.uploadedBy?._id || document.uploadedBy) === String(ctx.user._id)) return true;
  if (document.visibility === 'private') return false;
  if (document.visibility === 'project') {
    if (!project) return true;
    return canAccessProject(ctx.user, project);
  }
  return true;
}

async function accessibleProjectIds(ctx) {
  if (!ctx.organizationId) return [];
  const visibility = projectVisibilityFilter(ctx.user);
  const filter = { organization: ctx.organizationId, isDeleted: false, ...visibility };
  return Project.find(filter).distinct('_id');
}

async function findDocumentInOrg(ctx, id, populate = true) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  const query = Document.findOne({ _id: id, organization: ctx.organizationId, isDeleted: false });
  if (populate) {
    query
      .populate('uploadedBy', 'firstName lastName email designation')
      .populate('project', 'name code status manager department members')
      .populate('task', 'title status');
  }
  const document = await query;
  if (!document) throw ApiError.notFound('Document not found');
  return document;
}

async function assertDocumentAccess(ctx, document) {
  const project = document.project && document.project._id ? document.project : document.project
    ? await Project.findOne({ _id: document.project, isDeleted: false })
    : null;
  if (!canAccessDocument(ctx, document, project)) {
    throw ApiError.forbidden('You do not have access to this document');
  }
  return project;
}

async function uploadDocument(ctx, file, body = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  if (!file) throw ApiError.badRequest('File is required');

  let project = null;
  if (body.project) {
    project = await Project.findOne({
      _id: body.project,
      organization: ctx.organizationId,
      isDeleted: false,
    });
    if (!project) {
      await safeUnlink(file.path).catch(() => {});
      throw ApiError.notFound('Project not found');
    }
    if (!canAccessProject(ctx.user, project)) {
      await safeUnlink(file.path).catch(() => {});
      throw ApiError.forbidden('You do not have access to this project');
    }
  }

  if (body.task) {
    const task = await Task.findOne({ _id: body.task, organization: ctx.organizationId, isDeleted: false });
    if (!task) {
      await safeUnlink(file.path).catch(() => {});
      throw ApiError.badRequest('Task not found in this organization');
    }
    if (project && String(task.project) !== String(project._id)) {
      await safeUnlink(file.path).catch(() => {});
      throw ApiError.badRequest('Task does not belong to the selected project');
    }
    if (!project) {
      project = await Project.findOne({
        _id: task.project,
        organization: ctx.organizationId,
        isDeleted: false,
      });
      if (!project) {
        await safeUnlink(file.path).catch(() => {});
        throw ApiError.notFound('Project not found');
      }
      if (!canAccessProject(ctx.user, project)) {
        await safeUnlink(file.path).catch(() => {});
        throw ApiError.forbidden('You do not have access to this project');
      }
    }
  }

  ensureUploadDirs();
  const storedName = file.filename;
  const destinationPath = path.join(config.upload.documentsDir, storedName);

  try {
    await moveFile(file.path, destinationPath);
  } catch (error) {
    await safeUnlink(file.path).catch(() => {});
    throw error;
  }

  let document;
  try {
    document = await Document.create({
      organization: ctx.organizationId,
      project: project ? project._id : null,
      task: body.task || null,
      uploadedBy: ctx.user._id,
      title: (body.title && String(body.title).trim()) || sanitizeFileName(file.originalname),
      originalName: sanitizeFileName(file.originalname),
      storedName,
      relativePath: toRelativeUploadPath(destinationPath),
      mimeType: file.mimetype,
      size: file.size,
      category: body.category || 'general',
      description: body.description || '',
      visibility: body.visibility || (project ? 'project' : 'organization'),
    });
  } catch (error) {
    await safeUnlink(destinationPath).catch(() => {});
    throw error;
  }

  const populated = await Document.findById(document._id)
    .populate('uploadedBy', 'firstName lastName email designation')
    .populate('project', 'name code status')
    .populate('task', 'title status');

  await logAudit(ctx, {
    action: 'document.upload',
    resource: ENTITY_TYPES.DOCUMENT,
    resourceId: document._id,
    statusCode: 201,
    message: `Document "${document.title}" uploaded`,
  });
  await logActivity(ctx, {
    action: 'uploaded',
    entityType: ENTITY_TYPES.DOCUMENT,
    entityId: document._id,
    description: `Document "${document.title}" uploaded`,
    metadata: { projectId: document.project ? String(document.project) : null },
  });

  emitWorkflowEvent({
    organizationId: ctx.organizationId,
    triggerType: 'document.uploaded',
    entityType: 'Document',
    entityId: document._id,
    data: {
      document: populated.toObject(),
      project: project ? project.toObject() : null,
      actor: ctx.user.toObject ? ctx.user.toObject() : ctx.user,
    },
    triggeredBy: ctx.user._id,
  }).catch(() => {});

  return populated;
}

async function listDocuments(ctx, query = {}) {
  const filter = { isDeleted: false };
  if (ctx.organizationId) filter.organization = ctx.organizationId;

  if (!isAdmin(ctx.user)) {
    const projectIds = await accessibleProjectIds(ctx);
    const visibilityClause = {
      $or: [
        { uploadedBy: ctx.user._id },
        { visibility: 'organization' },
        { visibility: 'project', project: { $in: projectIds } },
        { visibility: 'project', project: null },
      ],
    };
    filter.$and = [visibilityClause];
  }

  if (query.project) filter.project = query.project;
  if (query.task) filter.task = query.task;
  if (query.category) filter.category = query.category;
  if (query.visibility) filter.visibility = query.visibility;
  if (query.uploadedBy) filter.uploadedBy = query.uploadedBy;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    const searchClause = { $or: [{ title: regex }, { originalName: regex }, { description: regex }] };
    filter.$and = [...(filter.$and || []), searchClause];
  }

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const sort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.documents, { createdAt: -1 });

  const [items, total] = await Promise.all([
    Document.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('uploadedBy', 'firstName lastName email designation')
      .populate('project', 'name code status')
      .populate('task', 'title status')
      .lean(),
    Document.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

async function getDocument(ctx, id) {
  const document = await findDocumentInOrg(ctx, id);
  await assertDocumentAccess(ctx, document);
  return document;
}

async function getDocumentForDownload(ctx, id) {
  const document = await findDocumentInOrg(ctx, id);
  await assertDocumentAccess(ctx, document);

  const filePath = resolveUploadPath(document.relativePath);
  if (!fs.existsSync(filePath)) throw ApiError.notFound('Document file is missing from storage');

  await Document.updateOne({ _id: document._id }, { $inc: { downloadCount: 1 } });

  await logAudit(ctx, {
    action: 'document.download',
    resource: ENTITY_TYPES.DOCUMENT,
    resourceId: document._id,
    message: `Document "${document.title}" downloaded`,
  });

  return { document, filePath };
}

async function updateDocument(ctx, id, payload = {}) {
  const document = await findDocumentInOrg(ctx, id, false);
  const project = document.project
    ? await Project.findOne({ _id: document.project, isDeleted: false })
    : null;
  const isOwner = String(document.uploadedBy) === String(ctx.user._id);
  if (!isOwner && !isAdmin(ctx.user) && !(project && canManageProject(ctx.user, project))) {
    throw ApiError.forbidden('You do not have permission to update this document');
  }

  const before = document.toObject();
  for (const field of ['title', 'description', 'category', 'visibility', 'status']) {
    if (payload[field] !== undefined) document[field] = payload[field];
  }

  if (payload.project !== undefined) {
    if (payload.project === null) {
      document.project = null;
    } else {
      const nextProject = await Project.findOne({
        _id: payload.project,
        organization: document.organization,
        isDeleted: false,
      }).select('_id manager members createdBy department');
      if (!nextProject) throw ApiError.badRequest('Project not found in this organization');
      if (!canAccessProject(ctx.user, nextProject)) {
        throw ApiError.forbidden('You do not have access to the selected project');
      }
      document.project = nextProject._id;
    }
  }

  await document.save();

  await logAudit(ctx, {
    action: 'document.update',
    resource: ENTITY_TYPES.DOCUMENT,
    resourceId: document._id,
    changes: { before, after: document.toObject() },
    message: `Document "${document.title}" updated`,
  });

  return Document.findById(document._id)
    .populate('uploadedBy', 'firstName lastName email designation')
    .populate('project', 'name code status')
    .populate('task', 'title status');
}

async function deleteDocument(ctx, id) {
  const document = await findDocumentInOrg(ctx, id, false);
  const project = document.project
    ? await Project.findOne({ _id: document.project, isDeleted: false })
    : null;
  const isOwner = String(document.uploadedBy) === String(ctx.user._id);
  if (!isOwner && !isAdmin(ctx.user) && !(project && canManageProject(ctx.user, project))) {
    throw ApiError.forbidden('You do not have permission to delete this document');
  }

  const filePath = resolveUploadPath(document.relativePath);
  document.isDeleted = true;
  document.deletedAt = new Date();
  document.status = 'archived';
  await document.save();

  await safeUnlink(filePath).catch(() => {});

  await logAudit(ctx, {
    action: 'document.delete',
    resource: ENTITY_TYPES.DOCUMENT,
    resourceId: document._id,
    message: `Document "${document.title}" deleted`,
  });
  await logActivity(ctx, {
    action: 'deleted',
    entityType: ENTITY_TYPES.DOCUMENT,
    entityId: document._id,
    description: `Document "${document.title}" deleted`,
  });

  return { id: String(document._id), deleted: true };
}

async function getProjectDocuments(ctx, projectId, query = {}) {
  if (!ctx.organizationId) throw ApiError.badRequest('organizationId is required', [], 'ORGANIZATION_REQUIRED');
  const project = await Project.findOne({
    _id: projectId,
    organization: ctx.organizationId,
    isDeleted: false,
  });
  if (!project) throw ApiError.notFound('Project not found');
  if (!canAccessProject(ctx.user, project)) {
    throw ApiError.forbidden('You do not have access to this project');
  }

  const filter = { project: project._id, isDeleted: false, organization: ctx.organizationId };
  if (!isAdmin(ctx.user)) {
    filter.$or = [{ uploadedBy: ctx.user._id }, { visibility: { $in: ['project', 'organization'] } }];
  }
  if (query.category) filter.category = query.category;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$and = [{ $or: [{ title: regex }, { originalName: regex }] }];
  }

  const { page, limit, skip } = parsePagination(query, { defaultSortBy: 'createdAt', defaultSortOrder: 'desc' });
  const [items, total] = await Promise.all([
    Document.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('uploadedBy', 'firstName lastName email designation')
      .populate('task', 'title status')
      .lean(),
    Document.countDocuments(filter),
  ]);

  return { items, meta: paginationMeta(total, page, limit) };
}

module.exports = {
  uploadDocument,
  listDocuments,
  getDocument,
  getDocumentForDownload,
  updateDocument,
  deleteDocument,
  getProjectDocuments,
  canAccessDocument,
};
