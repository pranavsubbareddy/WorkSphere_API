const mongoose = require('mongoose');

const stepSchema = new mongoose.Schema(
  {
    actionType: { type: String, required: true },
    order: { type: Number, default: 0 },
    status: { type: String, enum: ['pending', 'success', 'failed', 'skipped'], default: 'pending' },
    message: { type: String, default: '' },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { _id: false }
);

const workflowExecutionSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    workflow: { type: mongoose.Schema.Types.ObjectId, ref: 'Workflow', required: true, index: true },
    triggerType: { type: String, required: true },
    triggeredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    entityType: { type: String, default: null },
    entityId: { type: mongoose.Schema.Types.ObjectId, default: null },
    status: {
      type: String,
      enum: ['pending', 'running', 'success', 'failed', 'partial'],
      default: 'pending',
      index: true,
    },
    input: { type: mongoose.Schema.Types.Mixed, default: {} },
    steps: { type: [stepSchema], default: [] },
    error: { type: String, default: '' },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    durationMs: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false }
);

workflowExecutionSchema.index({ organization: 1, workflow: 1, createdAt: -1 });
workflowExecutionSchema.index({ organization: 1, status: 1 });

module.exports = mongoose.model('WorkflowExecution', workflowExecutionSchema);
