import mongoose from 'mongoose';

const lockSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  owner: { type: String, required: true },
  lockedUntil: { type: Date, required: true },
}, { versionKey: false });

export const SystemLock = mongoose.models.SystemLock ?? mongoose.model('SystemLock', lockSchema);
