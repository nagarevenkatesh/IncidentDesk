import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  passwordPolicyVersion: { type: Number, enum: [1, 2], default: 1, select: false },
  authVersion: { type: Number, min: 0, default: 0, select: false },
  role: { type: String, enum: ['admin', 'technician', 'reporter'], default: 'reporter', required: true, index: true },
  isActive: { type: Boolean, default: true, required: true, index: true },
  lastLoginAt: { type: Date, default: null },
}, {
  timestamps: true,
  toJSON: { transform: (_document, value) => { delete value.passwordHash; delete value.passwordPolicyVersion; delete value.__v; return value; } },
  toObject: { transform: (_document, value) => { delete value.passwordHash; delete value.passwordPolicyVersion; delete value.__v; return value; } },
});

userSchema.index({ role: 1, isActive: 1 });

export const User = mongoose.models.User ?? mongoose.model('User', userSchema);
