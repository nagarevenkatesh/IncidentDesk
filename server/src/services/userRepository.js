import { User } from '../models/User.js';

export function createUserRepository(model = User) {
  return {
    findByEmail(email, includePassword = false) {
      const query = model.findOne({ email: email.toLowerCase() });
      return includePassword ? query.select('+passwordHash +passwordPolicyVersion +authVersion') : query.select('+authVersion');
    },
    findById(id) {
      return model.findById(id).select('+authVersion');
    },
    findByIdWithPassword(id) {
      return model.findById(id).select('+passwordHash +passwordPolicyVersion +authVersion');
    },
    updateProfileName(id, name) {
      return model.findByIdAndUpdate(id, { $set: { name } }, { runValidators: true, returnDocument: 'after' }).select('+authVersion');
    },
    changePassword({ id, currentHash, currentAuthVersion, passwordHash }) {
      const versionCondition = currentAuthVersion === 0
        ? [{ authVersion: 0 }, { authVersion: { $exists: false } }]
        : [{ authVersion: currentAuthVersion }];
      return model.findOneAndUpdate(
        { _id: id, passwordHash: currentHash, $or: versionCondition },
        { $set: { passwordHash, passwordPolicyVersion: 2 }, $inc: { authVersion: 1 } },
        { runValidators: true, returnDocument: 'after' },
      ).select('+passwordHash +passwordPolicyVersion +authVersion');
    },
    create(values) {
      return model.create(values);
    },
    updateLastLogin(user) {
      user.lastLoginAt = new Date();
      return user.save();
    },
  };
}
