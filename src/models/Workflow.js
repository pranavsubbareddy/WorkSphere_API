const mongoose = require('mongoose');
const {
  WORKFLOW_STATUS,
  WORKFLOW_STATUS_VALUES,
  WORKFLOW_TRIGGER_TYPES,
  WORKFLOW_ACTION_TYPES,
  WORKFLOW_CONDITION_OPERATORS,
} = require('../config/constants');

const conditionSchema = new mongoose.Schema(
  {
    field: { type: String, required: true, trim: true },
    operator: { type: String, enum: WORKFLOW_CONDITION_OPERATORS, default: 'eq' },
    value: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { _id: false }
);

const actionSchema = new mongoose.Schema(
  {
    type: { type: String, required: true, enum: WORKFLOW_ACTION_TYPES },
    order: { type: Number, default: 0 },
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
    stopOnError: { type: Boolean, default: false },
  },
  { _id: false }
);

const workflowSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 150 },
    description: { type: String, trim: true, default: '', maxlength: 2000 },
    trigger: {
      type: {
        type: String,
        required: true,
        enum: WORKFLOW_TRIGGER_TYPES,
      },
      conditions: { type: [conditionSchema], default: [] },
      config: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    actions: {
      type: [actionSchema],
      default: [],
      validate: {
        validator: (actions) => Array.isArray(actions),
        message: 'Actions must be an array',
      },
    },
    status: {
      type: String,
      enum: WORKFLOW_STATUS_VALUES,
      default: WORKFLOW_STATUS.DRAFT,
      index: true,
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    executionCount: { type: Number, default: 0, min: 0 },
    successCount: { type: Number, default: 0, min: 0 },
    failureCount: { type: Number, default: 0, min: 0 },
    lastExecutedAt: { type: Date, default: null },
    lastExecutionStatus: { type: String, enum: ['success', 'failed', 'partial', null], default: null },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

workflowSchema.index({ organization: 1, status: 1 });
workflowSchema.index({ organization: 1, 'trigger.type': 1, status: 1 });
workflowSchema.index({ organization: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Workflow', workflowSchema);
