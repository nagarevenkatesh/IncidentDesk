import { errorResponse, successResponse } from '../utils/apiResponse.js';
import { commentIncidentIdSchema, commentQuerySchema, createCommentSchema } from '../validation/commentSchemas.js';

function parse(schema, value, res) {
  const result = schema.safeParse(value);
  if (!result.success) {
    errorResponse(res, 'Please check the submitted information', 400, 'VALIDATION_ERROR');
    return null;
  }
  return result.data;
}

export function createIncidentCommentController({ commentService }) {
  return {
    async list(req, res, next) {
      const id = parse(commentIncidentIdSchema, req.params.id, res);
      const query = parse(commentQuerySchema, req.query, res);
      if (!id || !query) return;
      try { return successResponse(res, await commentService.list(id, query, req.user), 'Comments loaded'); } catch (error) { return next(error); }
    },
    async create(req, res, next) {
      const id = parse(commentIncidentIdSchema, req.params.id, res);
      const input = parse(createCommentSchema, req.body, res);
      if (!id || !input) return;
      try { return successResponse(res, await commentService.create(id, input, req.user), 'Comment added', 201); } catch (error) { return next(error); }
    },
  };
}
