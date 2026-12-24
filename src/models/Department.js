const mongoose = require('mongoose');

const departmentSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 20 },
    description: { type: String, trim: true, default: '', maxlength: 1000 },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    parentDepartment: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    location: { type: String, trim: true, default: '' },
    budget: { type: Number, default: 0, min: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

departmentSchema.index({ organization: 1, name: 1 }, { unique: true });
departmentSchema.index({ organization: 1, code: 1 }, { unique: true });
departmentSchema.index({ organization: 1, status: 1 });

module.exports = mongoose.model('Department', departmentSchema);
