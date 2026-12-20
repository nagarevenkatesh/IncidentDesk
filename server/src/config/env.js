import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:5173'),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/incidentdesk'),
  MONGODB_TEST_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/incidentdesk_test'),
  JWT_SECRET: z.string().min(32),
  CSRF_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().regex(/^\d+[smhd]$/).default('15m'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
}).superRefine((config, context) => {
  if (config.JWT_SECRET === config.CSRF_SECRET) context.addIssue({ code: 'custom', path: ['CSRF_SECRET'], message: 'must be different from JWT_SECRET' });
});

export function parseEnvironment(input = process.env) {
  const result = envSchema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}
