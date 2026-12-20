import { z } from 'zod';

export const BCRYPT_MAX_PASSWORD_BYTES = 72;
export const newPasswordSchema = z.string()
  .min(12, 'Password must be at least 12 characters.')
  .max(128, 'Password must be no more than 128 characters.')
  .regex(/[A-Z]/, 'Password must contain an uppercase letter.')
  .regex(/[a-z]/, 'Password must contain a lowercase letter.')
  .regex(/\d/, 'Password must contain a number.')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_PASSWORD_BYTES, 'Password must not exceed 72 UTF-8 bytes.');

export const loginPasswordSchema = z.string().min(1).max(128);

export function isWithinBcryptByteLimit(password) {
  return typeof password === 'string' && Buffer.byteLength(password, 'utf8') <= BCRYPT_MAX_PASSWORD_BYTES;
}
