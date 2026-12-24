const mongoose = require('mongoose');
const { ROLE_VALUES, ROLE_LABELS } = require('../config/constants');

const roleSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      enum: ROLE_VALUES,
    },
    label: { type: String, default: '' },
    description: { type: String, default: '' },
    permissions: { type: [String], default: [] },
    isSystem: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false }
);

roleSchema.pre('validate', function setLabel() {
  if (!this.label && ROLE_LABELS[this.name]) this.label = ROLE_LABELS[this.name];
});

roleSchema.methods.hasPermission = function hasPermission(permissionKey) {
  if (this.permissions.includes('*')) return true;
  return this.permissions.includes(permissionKey);
};

module.exports = mongoose.model('Role', roleSchema);
