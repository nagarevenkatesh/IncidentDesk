import { z } from 'zod';
import { objectIdSchema } from './incidentSchemas.js';

export const notificationListSchema = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }).strict();
export const notificationIdSchema = objectIdSchema;
