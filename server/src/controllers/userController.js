import { errorResponse, successResponse } from '../utils/apiResponse.js';
import { accountStatusSchema, objectIdSchema, roleChangeSchema, userListQuerySchema } from '../validation/incidentSchemas.js';

function parse(schema, value, res) {
  const result = schema.safeParse(value);
  if (!result.success) { errorResponse(res, 'Please check the submitted information', 400, 'VALIDATION_ERROR'); return null; }
  return result.data;
}

export function createUserController({ userManagementService }) {
  return {
    async list(req, res, next) {
      const query = parse(userListQuerySchema, req.query, res);
      if (!query) return;
      try { return successResponse(res, await userManagementService.list(query), 'Users loaded'); } catch (error) { return next(error); }
    },
    async technicians(req, res, next) {
      const query = parse(userListQuerySchema, req.query, res);
      if (!query) return;
      try { return successResponse(res, await userManagementService.list(query, true), 'Active technicians loaded'); } catch (error) { return next(error); }
    },
    async role(req, res, next) {
      const id = parse(objectIdSchema, req.params.id, res);
      const input = parse(roleChangeSchema, req.body, res);
      if (!id || !input) return;
      try { return successResponse(res, { user: await userManagementService.updateRole(id, input.role) }, 'User role updated'); } catch (error) { return next(error); }
    },
    async status(req, res, next) {
      const id = parse(objectIdSchema, req.params.id, res);
      const input = parse(accountStatusSchema, req.body, res);
      if (!id || !input) return;
      try { return successResponse(res, { user: await userManagementService.updateStatus(id, input.isActive) }, 'User status updated'); } catch (error) { return next(error); }
    },
  };
}
