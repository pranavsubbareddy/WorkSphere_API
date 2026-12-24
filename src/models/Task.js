const mongoose = require('mongoose');
const {
  TASK_STATUS,
  TASK_STATUS_VALUES,
  PRIORITY,
  PRIORITY_VALUES,
} = require('../config/constants');

const taskSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    title: { type: String, required: true, trim: true, minlength: 1, maxlength: 200 },
    description: { type: String, trim: true, default: '', maxlength: 5000 },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    reporter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
    status: {
      type: String,
      enum: TASK_STATUS_VALUES,
      default: TASK_STATUS.TODO,
      index: true,
    },
    priority: { type: String, enum: PRIORITY_VALUES, default: PRIORITY.MEDIUM, index: true },
    startDate: { type: Date, default: null },
    dueDate: { type: Date, default: null, index: true },
    completedAt: { type: Date, default: null },
    estimatedHours: { type: Number, default: 0, min: 0 },
    loggedHours: { type: Number, default: 0, min: 0 },
    tags: [{ type: String, trim: true }],
    parentTask: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', default: null },
    position: { type: Number, default: 0 },
    commentCount: { type: Number, default: 0, min: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

taskSchema.virtual('isOverdue').get(function isOverdue() {
  if (!this.dueDate) return false;
  const finalStatuses = [TASK_STATUS.DONE];
  return !finalStatuses.includes(this.status) && new Date(this.dueDate) < new Date();
});

taskSchema.index({ organization: 1, project: 1, status: 1 });
taskSchema.index({ organization: 1, assignee: 1, status: 1 });
taskSchema.index({ organization: 1, dueDate: 1 });
taskSchema.index({ organization: 1, title: 'text', description: 'text' });

module.exports = mongoose.model('Task', taskSchema);
