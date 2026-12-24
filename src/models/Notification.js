const mongoose = require('mongoose');
const { NOTIFICATION_TYPE_VALUES, NOTIFICATION_PRIORITY_VALUES, NOTIFICATION_RELATED_MODELS } = require('../config/constants');

const notificationSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    type: { type: String, enum: NOTIFICATION_TYPE_VALUES, default: 'info' },
    priority: { type: String, enum: NOTIFICATION_PRIORITY_VALUES, default: 'normal' },
    relatedModel: { type: String, enum: [...NOTIFICATION_RELATED_MODELS, null], default: null },
    relatedId: { type: mongoose.Schema.Types.ObjectId, default: null },
    actionUrl: { type: String, trim: true, default: '' },
    isRead: { type: Boolean, default: false, index: true },
    readAt: { type: Date, default: null },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

notificationSchema.index({ organization: 1, recipient: 1, isRead: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
