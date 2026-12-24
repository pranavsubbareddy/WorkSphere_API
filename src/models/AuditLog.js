const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    userEmail: { type: String, default: '' },
    userRole: { type: String, default: '' },
    action: { type: String, required: true, index: true },
    resource: { type: String, default: '', index: true },
    resourceId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    method: { type: String, default: '' },
    path: { type: String, default: '' },
    statusCode: { type: Number, default: 200 },
    success: { type: Boolean, default: true },
    changes: { type: mongoose.Schema.Types.Mixed, default: null },
    message: { type: String, default: '' },
    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '' },
  },
  { timestamps: true, versionKey: false }
);

auditLogSchema.index({ organization: 1, createdAt: -1 });
auditLogSchema.index({ organization: 1, user: 1, createdAt: -1 });
auditLogSchema.index({ organization: 1, action: 1 });
auditLogSchema.index({ organization: 1, resource: 1, resourceId: 1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
