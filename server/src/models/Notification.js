import mongoose from 'mongoose';

export const NOTIFICATION_TYPES = ['incident_assigned', 'incident_reassigned', 'incident_status_updated', 'incident_resolved', 'incident_closed', 'sla_at_risk', 'sla_breached'];

const notificationSchema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', required: true },
  type: { type: String, enum: NOTIFICATION_TYPES, required: true },
  message: { type: String, required: true, trim: true, maxlength: 240 },
  deduplicationKey: { type: String, trim: true, maxlength: 240, default: undefined },
  readAt: { type: Date, default: null },
}, { timestamps: { createdAt: true, updatedAt: false } });

notificationSchema.index({ recipient: 1, createdAt: -1, _id: -1 });
notificationSchema.index({ recipient: 1, readAt: 1 });
notificationSchema.index({ recipient: 1, deduplicationKey: 1 }, { unique: true, partialFilterExpression: { deduplicationKey: { $type: 'string' } } });

export const Notification = mongoose.models.Notification ?? mongoose.model('Notification', notificationSchema);
