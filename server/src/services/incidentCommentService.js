import { IncidentComment } from '../models/IncidentComment.js';
import { Incident } from '../models/Incident.js';
import { incidentVisibilityFilter } from './incidentScope.js';

function fail(message, status, code) { return Object.assign(new Error(message), { status, code }); }
function userId(user) { return String(user.id ?? user._id); }
function canSeeInternal(user, incident) {
  return user.role === 'admin' || (user.role === 'technician' && String(incident.assignedTo?._id ?? incident.assignedTo ?? '') === userId(user));
}
function serialize(comment) {
  const author = comment.author;
  return {
    id: String(comment._id ?? comment.id),
    body: comment.body,
    visibility: comment.visibility,
    createdAt: comment.createdAt,
    author: author && typeof author === 'object' ? { id: String(author._id ?? author.id), name: author.name, role: author.role } : null,
  };
}

export function createIncidentCommentService({ IncidentModel = Incident, CommentModel = IncidentComment } = {}) {
  async function findVisibleIncident(id, user) {
    const incident = await IncidentModel.findOne({ _id: id, ...incidentVisibilityFilter(user) }).select('status assignedTo');
    if (!incident) throw fail('Incident was not found', 404, 'INCIDENT_NOT_FOUND');
    return incident;
  }

  return {
    async list(id, { page, pageSize }, user) {
      const incident = await findVisibleIncident(id, user);
      const internalVisible = canSeeInternal(user, incident);
      const filter = { incident: id, ...(internalVisible ? {} : { visibility: 'public' }) };
      const skip = (page - 1) * pageSize;
      const [rows, total] = await Promise.all([
        CommentModel.find(filter).sort({ createdAt: 1, _id: 1 }).skip(skip).limit(pageSize).populate('author', 'name role'),
        CommentModel.countDocuments(filter),
      ]);
      return { comments: rows.map(serialize), pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
    },

    async create(id, input, user) {
      const incident = await findVisibleIncident(id, user);
      if (incident.status === 'closed') throw fail('Closed incidents are read-only', 409, 'INCIDENT_CLOSED');
      if (input.visibility === 'internal' && !canSeeInternal(user, incident)) throw fail('Internal notes are available only to administrators and the currently assigned technician', 403, 'FORBIDDEN');
      const comment = await CommentModel.create({ incident: id, author: userId(user), body: input.body, visibility: input.visibility });
      await comment.populate('author', 'name role');
      return { comment: serialize(comment) };
    },
  };
}
