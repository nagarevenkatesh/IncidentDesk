import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { parseEnvironment } from '../config/env.js';
import { isWithinBcryptByteLimit, newPasswordSchema } from '../validation/password.js';

const registrationSchemaValues = ({ name, email, password }) => ({
  name: name.trim(),
  email: email.trim().toLowerCase(),
  passwordHash: password,
});

export function serializePublicUser(user) {
  return { id: String(user._id ?? user.id), name: user.name, email: user.email, role: user.role, isActive: user.isActive, lastLoginAt: user.lastLoginAt, createdAt: user.createdAt };
}

export function createAuthService({ userRepository, config = parseEnvironment(), passwordHasher = bcrypt } = {}) {
  return {
    async register(input) {
      newPasswordSchema.parse(input.password);
      const values = registrationSchemaValues(input);
      const existing = await userRepository.findByEmail(values.email);
      if (existing) throw Object.assign(new Error('An account with this email already exists'), { status: 409, code: 'EMAIL_EXISTS' });
      const passwordHash = await passwordHasher.hash(input.password, config.BCRYPT_ROUNDS);
      try {
        const user = await userRepository.create({ name: values.name, email: values.email, passwordHash, passwordPolicyVersion: 2, role: 'reporter' });
        return { user: serializePublicUser(user), token: issueToken(user, config) };
      } catch (error) {
        if (error?.code === 11000) throw Object.assign(new Error('An account with this email already exists'), { status: 409, code: 'EMAIL_EXISTS' });
        throw error;
      }
    },
    async login({ email, password }) {
      const user = await userRepository.findByEmail(email.trim().toLowerCase(), true);
      const validPassword = user ? await passwordHasher.compare(password, user.passwordHash) : false;
      const overLimitForNewPolicy = user?.passwordPolicyVersion >= 2 && !isWithinBcryptByteLimit(password);
      if (!user || !user.isActive || !validPassword || overLimitForNewPolicy) {
        throw Object.assign(new Error('Email or password is incorrect'), { status: 401, code: 'INVALID_CREDENTIALS' });
      }
      await userRepository.updateLastLogin(user);
      return { user: serializePublicUser(user), token: issueToken(user, config) };
    },
    async updateProfile(userId, input) {
      const user = await userRepository.updateProfileName(userId, input.name.trim());
      if (!user) throw Object.assign(new Error('User was not found'), { status: 404, code: 'USER_NOT_FOUND' });
      return serializePublicUser(user);
    },
    async changePassword(userId, { currentPassword, newPassword }) {
      newPasswordSchema.parse(newPassword);
      const user = await userRepository.findByIdWithPassword(userId);
      if (!user || !user.isActive) throw Object.assign(new Error('Authentication required'), { status: 401, code: 'UNAUTHENTICATED' });
      const currentHash = user.passwordHash;
      const currentAuthVersion = user.authVersion ?? 0;
      if (!await passwordHasher.compare(currentPassword, currentHash)) {
        throw Object.assign(new Error('Current password is incorrect'), { status: 400, code: 'CURRENT_PASSWORD_INVALID' });
      }
      if (await passwordHasher.compare(newPassword, currentHash)) {
        throw Object.assign(new Error('Choose a new password that is different from your current password'), { status: 400, code: 'PASSWORD_REUSED' });
      }
      const passwordHash = await passwordHasher.hash(newPassword, config.BCRYPT_ROUNDS);
      const updated = await userRepository.changePassword({
        id: userId,
        currentHash,
        currentAuthVersion,
        passwordHash,
      });
      if (!updated) throw Object.assign(new Error('Password changed in another request. Sign in again and retry.'), { status: 409, code: 'PASSWORD_CHANGE_CONFLICT' });
      return { changed: true };
    },
  };
}

function issueToken(user, config) {
  return jwt.sign({ av: user.authVersion ?? 0 }, config.JWT_SECRET, { subject: String(user._id ?? user.id), expiresIn: config.JWT_EXPIRES_IN, issuer: 'incidentdesk', audience: 'incidentdesk-client' });
}
