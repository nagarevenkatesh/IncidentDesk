import { ActivityLog } from '../models/ActivityLog.js';
import { Counter } from '../models/Counter.js';
import { Incident } from '../models/Incident.js';
import { User } from '../models/User.js';
import { withStaffGuard } from './staffGuard.js';
import { calculateSla, evaluateSla, mongoSlaStateExpression } from './slaService.js';
import { createNotificationService } from './notificationService.js';
import { incidentVisibilityFilter } from './incidentScope.js';
import { createIncidentCsv, CSV_EXPORT_LIMIT } from './csvExportService.js';

const safePopulation = [{ path: 'reportedBy', select: 'name role' }, { path: 'assignedTo', select: 'name role isActive' }];

function fail(message, status, code) { return Object.assign(new Error(message), { status, code }); }
function idOf(user) { return String(user.id ?? user._id); }
function notFound() { return fail('Incident was not found', 404, 'INCIDENT_NOT_FOUND'); }
function isReferenceNumberDuplicate(error) {
  return error?.code === 11000 && (error.keyPattern?.referenceNumber === 1 || Object.hasOwn(error.keyValue ?? {}, 'referenceNumber'));
}
async function allocateIncidentSequence(CounterModel, counterId) {
  try {
    return await CounterModel.findOneAndUpdate({ _id: counterId }, { $inc: { sequence: 1 } }, { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true });
  } catch (error) {
    // Concurrent first-use upserts can race on the unique _id; retry the atomic increment without another upsert.
    if (error?.code !== 11000) throw error;
    return CounterModel.findOneAndUpdate({ _id: counterId }, { $inc: { sequence: 1 } }, { returnDocument: 'after' });
  }
}
async function reconcileIncidentCounter({ IncidentModel, CounterModel, counterId, year, attemptedSequence }) {
  const matches = await IncidentModel.aggregate([
    { $match: { referenceNumber: { $regex: `^INC-${year}-\\d+$` } } },
    { $project: { suffix: { $arrayElemAt: [{ $split: ['$referenceNumber', '-'] }, 2] } } },
    { $project: { sequence: { $convert: { input: '$suffix', to: 'long', onError: 0, onNull: 0 } } } },
    { $group: { _id: null, maxSequence: { $max: '$sequence' } } },
  ]);
  const existingMaximum = Number(matches[0]?.maxSequence ?? 0);
  const safeMaximum = Math.max(attemptedSequence, existingMaximum);
  if (!Number.isSafeInteger(safeMaximum)) throw new Error('Incident reference counter is outside the supported integer range');
  // $max is atomic and never moves a concurrently advanced counter backwards.
  await CounterModel.updateOne({ _id: counterId }, { $max: { sequence: safeMaximum } });
}
function serialize(incident) {
  const value = typeof incident.toObject === 'function' ? incident.toObject({ versionKey: false }) : { ...incident };
  value.id = String(incident._id ?? incident.id);
  delete value._id;
  value.version = incident.__v ?? value.__v ?? 0;
  delete value.__v;
  for (const key of ['reportedBy', 'assignedTo']) {
    const user = value[key];
    if (user?._id) value[key] = { id: String(user._id), name: user.name, role: user.role, ...(user.isActive === undefined ? {} : { isActive: user.isActive }) };
    else if (user) value[key] = String(user);
  }
  const sla = evaluateSla(incident);
  value.slaDueAt = sla.dueAt;
  value.slaTargetMinutes = sla.targetMinutes;
  value.slaStatus = sla.status;
  value.slaOutcome = sla.outcome;
  value.slaRemainingMinutes = sla.remainingMinutes;
  value.slaOverdueMinutes = sla.overdueMinutes;
  value.slaPolicyVersion = incident.slaPolicyVersion ?? 'legacy-derived-v1';
  return value;
}
export { incidentVisibilityFilter } from './incidentScope.js';
function textPattern(search) {
  return new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}
export function buildIncidentFilter(query, user, now = new Date()) {
  const filter = { ...incidentVisibilityFilter(user) };
  if (query.mine) {
    const allowed = (query.mine === 'assigned' && user.role === 'technician') || (query.mine === 'reported' && ['reporter', 'technician'].includes(user.role));
    if (!allowed) throw fail('This filter is not available for your role', 403, 'FORBIDDEN');
    filter[query.mine === 'assigned' ? 'assignedTo' : 'reportedBy'] = idOf(user);
  }
  if (query.status) filter.status = query.active
    ? { $in: ['reported', 'assigned', 'in_progress'].includes(query.status) ? [query.status] : [] }
    : query.status;
  if (query.priority) filter.priority = query.priority;
  if (query.category) filter.category = query.category;
  if (query.assigneeId && user.role === 'admin') filter.assignedTo = query.assigneeId;
  if (query.reporterId && user.role === 'admin') filter.reportedBy = query.reporterId;
  if ((query.active || query.unassigned) && user.role !== 'admin') throw fail('This filter is not available for your role', 403, 'FORBIDDEN');
  if (query.active && !query.status) filter.status = { $in: ['reported', 'assigned', 'in_progress'] };
  if (query.unassigned) filter.assignedTo = null;
  if (query.slaStatus) {
    const slaFilter = query.slaStatus === 'attention'
      ? { $or: [mongoSlaStateExpression('at_risk', now), mongoSlaStateExpression('breached', now)] }
      : mongoSlaStateExpression(query.slaStatus, now);
    filter.$and = [...(filter.$and ?? []), slaFilter];
  }
  if (query.search) {
    const searchFilter = { $or: [{ referenceNumber: textPattern(query.search) }, { title: textPattern(query.search) }] };
    if (filter.$or) {
      filter.$and = [...(filter.$and ?? []), { $or: filter.$or }, searchFilter];
      delete filter.$or;
    } else if (filter.$and) filter.$and.push(searchFilter);
    else Object.assign(filter, searchFilter);
  }
  return filter;
}
async function logActivity({ incidentId, actorId, action, previousValue = null, newValue = null, metadata = {} }, ActivityModel = ActivityLog) {
  try {
    await ActivityModel.create({ incidentId, actorId, action, previousValue, newValue, metadata });
    return true;
  } catch {
    // The incident write has already succeeded. Report partial history persistence without logging request content.
    console.error(`Activity history persistence failed for action ${action}`);
    return false;
  }
}
function withActivity(incident, activityRecorded) { return { incident: serialize(incident), activityRecorded }; }
async function findAuthorized(id, user, extra = {}, IncidentModel = Incident) {
  const incident = await IncidentModel.findOne({ _id: id, ...incidentVisibilityFilter(user), ...extra }).populate(safePopulation);
  if (!incident) throw notFound();
  return incident;
}
async function applyVersionedUpdate({ incident, user, version, changes, action, previousValue, newValue, metadata, IncidentModel = Incident, ActivityModel = ActivityLog }) {
  if (incident.__v !== version) throw fail('This incident changed since you opened it. Refresh and try again.', 409, 'VERSION_CONFLICT');
  const scope = incidentVisibilityFilter(user);
  const updated = await IncidentModel.findOneAndUpdate({ _id: incident._id, __v: version, ...scope }, { $set: changes, $inc: { __v: 1 } }, { returnDocument: 'after', runValidators: true }).populate(safePopulation);
  if (!updated) {
    const visible = await IncidentModel.exists({ _id: incident._id, ...scope });
    if (!visible) throw notFound();
    throw fail('This incident changed since you opened it. Refresh and try again.', 409, 'VERSION_CONFLICT');
  }
  const activityRecorded = await logActivity({ incidentId: incident._id, actorId: idOf(user), action, previousValue, newValue, metadata }, ActivityModel);
  return withActivity(updated, activityRecorded);
}

export function createIncidentService({ IncidentModel = Incident, CounterModel = Counter, ActivityModel = ActivityLog, UserModel = User, NotificationModel, now = () => new Date() } = {}) {
  const incidentStore = IncidentModel;
  const notificationService = createNotificationService({ UserModel, ...(NotificationModel ? { NotificationModel } : {}) });
  async function notifyLifecycle(result, incident, user, type, phrase) {
    const recipients = [incident.reportedBy?._id ?? incident.reportedBy, incident.assignedTo?._id ?? incident.assignedTo].filter(Boolean);
    const notificationRecorded = await notificationService.send({ recipientIds: recipients, actorId: idOf(user), incidentId: incident._id, type, message: `Incident ${incident.referenceNumber} ${phrase}.` });
    return { ...result, notificationRecorded };
  }
  return {
    async create(input, user) {
      const year = new Date().getUTCFullYear();
      const counterId = `incident:${year}`;
      const createdAt = now();
      let incident;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const counter = await allocateIncidentSequence(CounterModel, counterId);
        const sequence = Number(counter?.sequence);
        if (!Number.isSafeInteger(sequence) || sequence < 1) throw new Error('Incident reference counter returned an invalid sequence');
        try {
          incident = await IncidentModel.create({ ...input, ...calculateSla({ priority: input.priority, createdAt }), createdAt, referenceNumber: `INC-${year}-${String(sequence).padStart(6, '0')}`, reportedBy: idOf(user), status: 'reported' });
          break;
        } catch (error) {
          if (!isReferenceNumberDuplicate(error) || attempt === 2) throw error;
          await reconcileIncidentCounter({ IncidentModel, CounterModel, counterId, year, attemptedSequence: sequence });
        }
      }
      const activityRecorded = await logActivity({ incidentId: incident._id, actorId: idOf(user), action: 'incident_created', metadata: { changedFields: ['title', 'description', 'category', 'priority'] } }, ActivityModel);
      await incident.populate(safePopulation);
      return withActivity(incident, activityRecorded);
    },
    async list(query, user) {
      const filter = buildIncidentFilter(query, user, now());
      const direction = query.direction === 'asc' ? 1 : -1;
      const sort = query.sort === 'priority' ? { priority: direction, updatedAt: -1, _id: -1 } : { [query.sort]: direction, _id: direction };
      const skip = (query.page - 1) * query.pageSize;
      const [items, total] = await Promise.all([
        incidentStore.find(filter).sort(sort).skip(skip).limit(query.pageSize).populate(safePopulation),
        incidentStore.countDocuments(filter),
      ]);
      const incidents = items.map(serialize);
      return { incidents, pagination: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) } };
    },
    async export(query, user) {
      const filter = buildIncidentFilter(query, user, now());
      const total = await IncidentModel.countDocuments(filter);
      if (total > CSV_EXPORT_LIMIT) throw fail(`Export contains more than ${CSV_EXPORT_LIMIT} incidents; narrow the filters and try again`, 413, 'EXPORT_LIMIT_EXCEEDED');
      const incidents = await IncidentModel.find(filter).sort({ createdAt: -1, _id: -1 }).limit(CSV_EXPORT_LIMIT + 1).populate(safePopulation);
      if (incidents.length > CSV_EXPORT_LIMIT) throw fail(`Export contains more than ${CSV_EXPORT_LIMIT} incidents; narrow the filters and try again`, 413, 'EXPORT_LIMIT_EXCEEDED');
      return createIncidentCsv(incidents, now());
    },
    async get(id, user) { return serialize(await findAuthorized(id, user, {}, IncidentModel)); },
    async update(id, input, user) {
      const incident = await findAuthorized(id, user, {}, IncidentModel);
      if (incident.status === 'closed') throw fail('Closed incidents are read-only', 409, 'INCIDENT_CLOSED');
      const isAdmin = user.role === 'admin';
      const isReporterBeforeAssignment = user.role === 'reporter' && String(incident.reportedBy._id) === idOf(user) && incident.status === 'reported' && !incident.assignedTo;
      if (!isAdmin && !isReporterBeforeAssignment) throw fail('You cannot edit this incident', 403, 'FORBIDDEN');
      const changes = Object.fromEntries(Object.entries(input).filter(([key]) => key !== 'version'));
      const priorityChanged = changes.priority && changes.priority !== incident.priority;
      const slaDeadlineRecalculated = Boolean(priorityChanged && ['reported', 'assigned', 'in_progress'].includes(incident.status));
      if (slaDeadlineRecalculated) Object.assign(changes, calculateSla({ priority: changes.priority, createdAt: incident.createdAt }));
      const slaHistoricalOutcomePreserved = Boolean(priorityChanged && ['resolved', 'closed'].includes(incident.status) && (!incident.slaDueAt || !incident.slaTargetMinutes));
      if (slaHistoricalOutcomePreserved) Object.assign(changes, calculateSla({ priority: incident.priority, createdAt: incident.createdAt }), { slaPolicyVersion: 'legacy-derived-v1' });
      const oldSla = calculateSla({ priority: incident.priority, createdAt: incident.createdAt });
      return applyVersionedUpdate({ incident, user, version: input.version, changes, action: 'incident_updated', previousValue: priorityChanged ? { priority: incident.priority, slaDueAt: incident.slaDueAt ?? oldSla?.slaDueAt } : null, newValue: priorityChanged ? { priority: changes.priority, slaDueAt: changes.slaDueAt ?? incident.slaDueAt ?? oldSla?.slaDueAt } : null, metadata: { changedFields: Object.keys(changes), ...(slaDeadlineRecalculated ? { slaPolicyVersion: changes.slaPolicyVersion, deadlineBasedOnOriginalCreation: true } : {}), ...(slaHistoricalOutcomePreserved ? { legacySlaDeadlineFrozenBeforePriorityChange: true } : {}) }, IncidentModel, ActivityModel });
    },
    async assign(id, input, user) {
      if (user.role !== 'admin') throw fail('Only administrators can assign incidents', 403, 'FORBIDDEN');
      return withStaffGuard(async () => {
        const incident = await findAuthorized(id, user, {}, IncidentModel);
        if (incident.status === 'closed' || incident.status === 'resolved') throw fail('Resolved or closed incidents cannot be assigned', 409, 'INVALID_TRANSITION');
        const technician = await UserModel.findOne({ _id: input.assigneeId, role: 'technician', isActive: true }).select('_id');
        if (!technician) throw fail('Select an active technician', 400, 'INVALID_ASSIGNEE');
        const oldId = incident.assignedTo?._id ? String(incident.assignedTo._id) : null;
        const nextId = String(technician._id);
        const isReassignment = oldId !== null && oldId !== nextId;
        const changes = { assignedTo: technician._id, assignedAt: now() };
        if (incident.status === 'reported') changes.status = 'assigned';
        const result = await applyVersionedUpdate({ incident, user, version: input.version, changes, action: isReassignment ? 'technician_reassigned' : 'technician_assigned', previousValue: oldId, newValue: nextId, metadata: { changedFields: ['assignedTo', ...(changes.status ? ['status'] : [])] }, IncidentModel, ActivityModel });
        const currentMessage = `Incident ${incident.referenceNumber} was ${isReassignment ? 'reassigned' : 'assigned'} to you.`;
        const currentNotice = await notificationService.send({ recipientIds: [nextId], actorId: idOf(user), incidentId: incident._id, type: isReassignment ? 'incident_reassigned' : 'incident_assigned', message: currentMessage });
        const previousNotice = isReassignment ? await notificationService.send({ recipientIds: [oldId], actorId: idOf(user), incidentId: incident._id, type: 'incident_reassigned', message: 'An incident assignment changed and is no longer assigned to you.' }) : true;
        return { ...result, notificationRecorded: currentNotice && previousNotice };
      });
    },
    async changeStatus(id, input, user) {
      const incident = await findAuthorized(id, user, {}, IncidentModel);
      if (incident.status === 'closed') throw fail('Closed incidents are read-only', 409, 'INCIDENT_CLOSED');
      const isAdmin = user.role === 'admin';
      const isAssignedTechnician = user.role === 'technician' && String(incident.assignedTo?._id ?? incident.assignedTo) === idOf(user);
      if (input.status === 'in_progress') {
        if (!['assigned'].includes(incident.status) || (!isAdmin && !isAssignedTechnician)) throw fail('This status transition is not allowed', 409, 'INVALID_TRANSITION');
        return notifyLifecycle(await applyVersionedUpdate({ incident, user, version: input.version, changes: { status: 'in_progress', startedAt: incident.startedAt ?? now() }, action: 'status_changed', previousValue: incident.status, newValue: 'in_progress', IncidentModel, ActivityModel }), incident, user, 'incident_status_updated', 'moved to in progress');
      }
      if (input.status === 'resolved') {
        if (incident.status !== 'in_progress' || (!isAdmin && !isAssignedTechnician)) throw fail('This status transition is not allowed', 409, 'INVALID_TRANSITION');
        return notifyLifecycle(await applyVersionedUpdate({ incident, user, version: input.version, changes: { status: 'resolved', resolutionNotes: input.resolutionNotes, resolvedAt: now() }, action: 'incident_resolved', previousValue: incident.status, newValue: 'resolved', metadata: { changedFields: ['status', 'resolutionNotes'] }, IncidentModel, ActivityModel }), incident, user, 'incident_resolved', 'was resolved');
      }
      if (input.status === 'closed') {
        if (!isAdmin) throw fail('Only administrators can close incidents', 403, 'FORBIDDEN');
        if (incident.status !== 'resolved') throw fail('Only resolved incidents can be closed', 409, 'INVALID_TRANSITION');
        return notifyLifecycle(await applyVersionedUpdate({ incident, user, version: input.version, changes: { status: 'closed', closedAt: now() }, action: 'incident_closed', previousValue: 'resolved', newValue: 'closed', IncidentModel, ActivityModel }), incident, user, 'incident_closed', 'was closed');
      }
      throw fail('Use the assignment action to move an incident to assigned', 409, 'INVALID_TRANSITION');
    },
    async activity(id, { page, pageSize }, user) {
      await findAuthorized(id, user, {}, IncidentModel);
      const filter = { incidentId: id };
      const skip = (page - 1) * pageSize;
      const [items, total] = await Promise.all([
        ActivityModel.find(filter).sort({ createdAt: 1, _id: 1 }).skip(skip).limit(pageSize).populate('actorId', 'name role'),
        ActivityModel.countDocuments(filter),
      ]);
      const activities = items.map((item) => ({ id: item.id, action: item.action, previousValue: item.previousValue, newValue: item.newValue, metadata: item.metadata, createdAt: item.createdAt, actor: item.actorId ? { id: String(item.actorId._id), name: item.actorId.name, role: item.actorId.role } : null }));
      return { activities, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
    },
  };
}

export function escapeSearch(search) { return textPattern(search); }
