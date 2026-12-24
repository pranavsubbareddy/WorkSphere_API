const mongoose = require('mongoose');
const {
  PROJECT_STATUS,
  PROJECT_STATUS_VALUES,
  PRIORITY,
  PRIORITY_VALUES,
} = require('../config/constants');

const projectSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 150 },
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 30 },
    description: { type: String, trim: true, default: '', maxlength: 3000 },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
    members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    status: {
      type: String,
      enum: PROJECT_STATUS_VALUES,
      default: PROJECT_STATUS.PLANNING,
      index: true,
    },
    priority: { type: String, enum: PRIORITY_VALUES, default: PRIORITY.MEDIUM },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    progress: { type: Number, default: 0, min: 0, max: 100 },
    budget: { type: Number, default: 0, min: 0 },
    tags: [{ type: String, trim: true }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    isArchived: { type: Boolean, default: false },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

projectSchema.index({ organization: 1, code: 1 }, { unique: true });
projectSchema.index({ organization: 1, status: 1 });
projectSchema.index({ organization: 1, department: 1 });
projectSchema.index({ organization: 1, members: 1 });
projectSchema.index({ organization: 1, name: 'text', description: 'text' });

module.exports = mongoose.model('Project', projectSchema);
