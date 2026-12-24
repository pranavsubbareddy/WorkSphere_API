const mongoose = require('mongoose');

const activityLogSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    action: { type: String, required: true, trim: true },
    entityType: { type: String, required: true, index: true },
    entityId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    description: { type: String, default: '' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    ipAddress: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

activityLogSchema.index({ organization: 1, entityType: 1, entityId: 1, createdAt: -1 });
activityLogSchema.index({ organization: 1, user: 1, createdAt: -1 });
activityLogSchema.index({ organization: 1, createdAt: -1 });

module.exports = mongoose.model('ActivityLog', activityLogSchema);
