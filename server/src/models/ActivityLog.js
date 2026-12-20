import mongoose from 'mongoose';

const credentialKey = /password|passwordhash|secret|token|authorization|cookie|credential/i;

function containsCredentialKey(value) {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, nested]) => credentialKey.test(key) || containsCredentialKey(nested));
}

const activityLogSchema = new mongoose.Schema({
  incidentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', required: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, enum: ['incident_created', 'incident_updated', 'technician_assigned', 'technician_reassigned', 'status_changed', 'incident_resolved', 'incident_closed'], required: true, trim: true },
  previousValue: { type: mongoose.Schema.Types.Mixed, default: null },
  newValue: { type: mongoose.Schema.Types.Mixed, default: null },
  metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
}, { timestamps: { createdAt: true, updatedAt: false } });

activityLogSchema.index({ incidentId: 1, createdAt: -1 });
activityLogSchema.index({ actorId: 1, createdAt: -1 });
activityLogSchema.index({ createdAt: -1, _id: -1 });
activityLogSchema.pre('validate', function preventCredentialLogging() {
  if ([this.previousValue, this.newValue, this.metadata].some(containsCredentialKey)) {
    this.invalidate('metadata', 'Sensitive credentials cannot be stored in activity logs');
  }
});

export const ActivityLog = mongoose.models.ActivityLog ?? mongoose.model('ActivityLog', activityLogSchema);
