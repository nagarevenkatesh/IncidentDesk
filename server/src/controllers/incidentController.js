import { errorResponse, successResponse } from '../utils/apiResponse.js';
import { activityQuerySchema, assignmentSchema, createIncidentSchema, incidentListQuerySchema, objectIdSchema, statusSchema, updateIncidentSchema } from '../validation/incidentSchemas.js';

function validated(schema, value, res) {
  const result = schema.safeParse(value);
  if (!result.success) {
    errorResponse(res, 'Please check the submitted information', 400, 'VALIDATION_ERROR');
    return null;
  }
  return result.data;
}

export function createIncidentController({ incidentService }) {
  return {
    async create(req, res, next) {
      const input = validated(createIncidentSchema, req.body, res);
      if (!input) return;
      try { return successResponse(res, await incidentService.create(input, req.user), 'Incident reported', 201); } catch (error) { return next(error); }
    },
    async list(req, res, next) {
      const query = validated(incidentListQuerySchema, req.query, res);
      if (!query) return;
      if (query.reporterId && req.user.role !== 'admin') return errorResponse(res, 'You cannot filter by another reporter', 403, 'FORBIDDEN');
      if (query.assigneeId && req.user.role !== 'admin') return errorResponse(res, 'You cannot filter by another assignee', 403, 'FORBIDDEN');
      try { return successResponse(res, await incidentService.list(query, req.user), 'Incidents loaded'); } catch (error) { return next(error); }
    },
    async export(req, res, next) {
      const query = validated(incidentListQuerySchema, req.query, res);
      if (!query) return;
      if (query.reporterId && req.user.role !== 'admin') return errorResponse(res, 'You cannot filter by another reporter', 403, 'FORBIDDEN');
      if (query.assigneeId && req.user.role !== 'admin') return errorResponse(res, 'You cannot filter by another assignee', 403, 'FORBIDDEN');
      try {
        const csv = await incidentService.export(query, req.user);
        const date = new Date().toISOString().slice(0, 10);
        res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="incidentdesk-incidents-${date}.csv"`, 'Cache-Control': 'no-store, private', Pragma: 'no-cache', 'X-Content-Type-Options': 'nosniff' });
        return res.status(200).send(csv);
      } catch (error) { return next(error); }
    },
    async get(req, res, next) {
      const id = validated(objectIdSchema, req.params.id, res);
      if (!id) return;
      try { return successResponse(res, { incident: await incidentService.get(id, req.user) }, 'Incident loaded'); } catch (error) { return next(error); }
    },
    async update(req, res, next) {
      const id = validated(objectIdSchema, req.params.id, res);
      const input = validated(updateIncidentSchema, req.body, res);
      if (!id || !input) return;
      try { return successResponse(res, await incidentService.update(id, input, req.user), 'Incident updated'); } catch (error) { return next(error); }
    },
    async assign(req, res, next) {
      const id = validated(objectIdSchema, req.params.id, res);
      const input = validated(assignmentSchema, req.body, res);
      if (!id || !input) return;
      try { return successResponse(res, await incidentService.assign(id, input, req.user), 'Incident assigned'); } catch (error) { return next(error); }
    },
    async status(req, res, next) {
      const id = validated(objectIdSchema, req.params.id, res);
      const input = validated(statusSchema, req.body, res);
      if (!id || !input) return;
      try { return successResponse(res, await incidentService.changeStatus(id, input, req.user), 'Incident status updated'); } catch (error) { return next(error); }
    },
    async activity(req, res, next) {
      const id = validated(objectIdSchema, req.params.id, res);
      const query = validated(activityQuerySchema, req.query, res);
      if (!id || !query) return;
      try { return successResponse(res, await incidentService.activity(id, query, req.user), 'Incident activity loaded'); } catch (error) { return next(error); }
    },
  };
}
