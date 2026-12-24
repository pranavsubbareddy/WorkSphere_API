const mongoose = require('mongoose');
const { DOCUMENT_CATEGORIES, DOCUMENT_VISIBILITY } = require('../config/constants');

const documentSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', default: null, index: true },
    task: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', default: null, index: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    originalName: { type: String, required: true, trim: true },
    storedName: { type: String, required: true, trim: true },
    relativePath: { type: String, required: true, trim: true },
    mimeType: { type: String, required: true, trim: true },
    size: { type: Number, required: true, min: 0 },
    category: { type: String, enum: DOCUMENT_CATEGORIES, default: 'general' },
    description: { type: String, trim: true, default: '', maxlength: 2000 },
    visibility: { type: String, enum: DOCUMENT_VISIBILITY, default: 'organization' },
    version: { type: Number, default: 1, min: 1 },
    downloadCount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['active', 'archived'], default: 'active' },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

documentSchema.index({ organization: 1, project: 1 });
documentSchema.index({ organization: 1, uploadedBy: 1 });
documentSchema.index({ organization: 1, category: 1 });
documentSchema.index({ organization: 1, title: 'text', originalName: 'text' });

module.exports = mongoose.model('Document', documentSchema);
