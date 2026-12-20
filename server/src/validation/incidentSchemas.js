import { z } from 'zod';
import { INCIDENT_CATEGORIES, INCIDENT_PRIORITIES, INCIDENT_STATUSES } from '../models/Incident.js';
import { SLA_FILTER_STATES } from '../services/slaService.js';

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid identifier');
const optionalId = objectIdSchema.optional();
const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const versionSchema = z.number().int().nonnegative();

export const createIncidentSchema = z.object({
  title: z.string().trim().min(4).max(160),
  description: z.string().trim().min(10).max(10000),
  category: z.enum(INCIDENT_CATEGORIES),
  priority: z.enum(INCIDENT_PRIORITIES).default('medium'),
}).strict();

export const updateIncidentSchema = z.object({
  title: z.string().trim().min(4).max(160).optional(),
  description: z.string().trim().min(10).max(10000).optional(),
  category: z.enum(INCIDENT_CATEGORIES).optional(),
  priority: z.enum(INCIDENT_PRIORITIES).optional(),
  version: versionSchema,
}).strict().refine((value) => Object.keys(value).some((key) => key !== 'version'), { message: 'At least one incident field is required' });

export const assignmentSchema = z.object({ assigneeId: objectIdSchema, version: versionSchema }).strict();
export const statusSchema = z.object({
  status: z.enum(INCIDENT_STATUSES),
  version: versionSchema,
  resolutionNotes: z.string().trim().min(10).max(4000).optional(),
}).strict().superRefine((value, context) => {
  if (value.status === 'resolved' && !value.resolutionNotes) context.addIssue({ code: 'custom', path: ['resolutionNotes'], message: 'Resolution notes are required' });
  if (value.status !== 'resolved' && value.resolutionNotes !== undefined) context.addIssue({ code: 'custom', path: ['resolutionNotes'], message: 'Resolution notes are only accepted when resolving an incident' });
});

export const incidentListQuerySchema = z.object({
  page: pageSchema,
  pageSize: pageSizeSchema,
  status: z.enum(INCIDENT_STATUSES).optional(),
  priority: z.enum(INCIDENT_PRIORITIES).optional(),
  category: z.enum(INCIDENT_CATEGORIES).optional(),
  assigneeId: optionalId,
  reporterId: optionalId,
  mine: z.enum(['reported', 'assigned']).optional(),
  active: z.enum(['true']).optional(),
  unassigned: z.enum(['true']).optional(),
  slaStatus: z.enum([...SLA_FILTER_STATES, 'attention']).optional(),
  search: z.string().trim().max(100).optional(),
  sort: z.enum(['createdAt', 'updatedAt', 'priority', 'referenceNumber']).default('updatedAt'),
  direction: z.enum(['asc', 'desc']).default('desc'),
}).strict();

export const activityQuerySchema = z.object({ page: pageSchema, pageSize: pageSizeSchema }).strict();

export const userListQuerySchema = z.object({
  page: pageSchema,
  pageSize: pageSizeSchema,
  search: z.string().trim().max(100).optional(),
  role: z.enum(['admin', 'technician', 'reporter']).optional(),
  isActive: z.enum(['true', 'false']).optional(),
}).strict();

export const roleChangeSchema = z.object({ role: z.enum(['admin', 'technician', 'reporter']) }).strict();
export const accountStatusSchema = z.object({ isActive: z.boolean() }).strict();
