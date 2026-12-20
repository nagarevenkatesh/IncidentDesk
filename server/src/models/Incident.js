import mongoose from 'mongoose';

export const INCIDENT_CATEGORIES = ['hardware', 'software', 'network', 'security', 'access', 'other'];
export const INCIDENT_PRIORITIES = ['low', 'medium', 'high', 'critical'];
export const INCIDENT_STATUSES = ['reported', 'assigned', 'in_progress', 'resolved', 'closed'];

const incidentSchema = new mongoose.Schema({
  referenceNumber: { type: String, required: true, unique: true, trim: true, uppercase: true, maxlength: 32 },
  title: { type: String, required: true, trim: true, minlength: 4, maxlength: 160 },
  description: { type: String, required: true, trim: true, minlength: 10, maxlength: 10000 },
  category: { type: String, enum: INCIDENT_CATEGORIES, required: true },
  priority: { type: String, enum: INCIDENT_PRIORITIES, default: 'medium', required: true },
  slaDueAt: { type: Date, default: undefined },
  slaTargetMinutes: { type: Number, min: 1, default: undefined },
  slaPolicyVersion: { type: String, trim: true, maxlength: 20, default: undefined },
  status: { type: String, enum: INCIDENT_STATUSES, default: 'reported', required: true },
  reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  resolutionNotes: { type: String, trim: true, maxlength: 4000, default: '' },
  assignedAt: { type: Date, default: null },
  startedAt: { type: Date, default: null },
  resolvedAt: { type: Date, default: null },
  closedAt: { type: Date, default: null },
}, { timestamps: true, optimisticConcurrency: true });

incidentSchema.index({ reportedBy: 1, createdAt: -1 });
incidentSchema.index({ assignedTo: 1, status: 1, updatedAt: -1 });
incidentSchema.index({ status: 1, priority: 1, updatedAt: -1, _id: -1 });
incidentSchema.index({ category: 1, updatedAt: -1, _id: -1 });
incidentSchema.index({ createdAt: -1 });
incidentSchema.index({ resolvedAt: -1 });
incidentSchema.index({ updatedAt: -1, _id: -1 });
export const Incident = mongoose.models.Incident ?? mongoose.model('Incident', incidentSchema);
