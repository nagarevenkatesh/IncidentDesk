import mongoose from 'mongoose';

const incidentCommentSchema = new mongoose.Schema({
  incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', required: true, index: false },
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: false },
  body: { type: String, required: true, trim: true, minlength: 1, maxlength: 2000 },
  visibility: { type: String, enum: ['public', 'internal'], required: true, default: 'public' },
  createdAt: { type: Date, required: true, default: Date.now },
}, { versionKey: false });

incidentCommentSchema.index({ incident: 1, visibility: 1, createdAt: 1, _id: 1 });

export const IncidentComment = mongoose.models.IncidentComment ?? mongoose.model('IncidentComment', incidentCommentSchema);
