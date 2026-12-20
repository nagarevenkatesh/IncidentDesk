import { z } from 'zod';
import { objectIdSchema } from './incidentSchemas.js';

export const MAX_COMMENT_PAGE = 1000;
export const MAX_COMMENT_OFFSET = (MAX_COMMENT_PAGE - 1) * 100;

export const commentQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(MAX_COMMENT_PAGE).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

export const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  visibility: z.enum(['public', 'internal']).default('public'),
}).strict();

export const commentIncidentIdSchema = objectIdSchema;
