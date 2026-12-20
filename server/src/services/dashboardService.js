import { ActivityLog } from '../models/ActivityLog.js';
import { Incident } from '../models/Incident.js';
import { User } from '../models/User.js';
import { incidentVisibilityFilter } from './incidentScope.js';
import { evaluateSla, mongoSlaStateExpression } from './slaService.js';

const activeStatuses = ['reported', 'assigned', 'in_progress'];
const completedStatuses = ['resolved', 'closed'];
const priorities = ['low', 'medium', 'high', 'critical'];
const statuses = ['reported', 'assigned', 'in_progress', 'resolved', 'closed'];
const categories = ['hardware', 'software', 'network', 'security', 'access', 'other'];
const hourMs = 60 * 60 * 1000;

export function normalizeDistribution(rows = [], keys) {
  const counts = new Map(rows.map((row) => [row._id, row.count]));
  return keys.map((key) => ({ key, count: counts.get(key) ?? 0 }));
}

function makeUtcRange(range, now) {
  const days = Number.parseInt(range, 10);
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(today.getTime() - (days - 1) * 24 * hourMs);
  const endExclusive = new Date(today.getTime() + 24 * hourMs);
  const dates = Array.from({ length: days }, (_unused, index) => new Date(start.getTime() + index * 24 * hourMs).toISOString().slice(0, 10));
  return { start, endExclusive, dates };
}

function conditionCount(condition) { return { $sum: { $cond: [condition, 1, 0] } }; }
const inStatus = (field, values) => ({ $in: [field, values] });

function countStage() {
  return { $group: {
    _id: null,
    total: { $sum: 1 },
    active: conditionCount(inStatus('$status', activeStatuses)),
    unassigned: conditionCount({ $and: [inStatus('$status', activeStatuses), { $eq: [{ $ifNull: ['$assignedTo', null] }, null] }] }),
    criticalActive: conditionCount({ $and: [{ $eq: ['$priority', 'critical'] }, inStatus('$status', activeStatuses)] }),
    awaitingWork: conditionCount({ $eq: ['$status', 'assigned'] }),
    inProgress: conditionCount({ $eq: ['$status', 'in_progress'] }),
    resolved: conditionCount({ $eq: ['$status', 'resolved'] }),
    closed: conditionCount({ $eq: ['$status', 'closed'] }),
  } };
}

function firstOrCounts(rows) {
  return rows?.[0] ?? { total: 0, active: 0, unassigned: 0, criticalActive: 0, awaitingWork: 0, inProgress: 0, resolved: 0, closed: 0 };
}

function toPublicIncident(incident) {
  const sla = evaluateSla(incident);
  return {
    id: String(incident._id),
    referenceNumber: incident.referenceNumber,
    title: incident.title,
    priority: incident.priority,
    status: incident.status,
    category: incident.category,
    updatedAt: incident.updatedAt,
    slaStatus: sla.status,
    slaDueAt: sla.dueAt,
    slaRemainingMinutes: sla.remainingMinutes,
    slaOverdueMinutes: sla.overdueMinutes,
    reportedBy: incident.reportedBy ? { id: String(incident.reportedBy._id), name: incident.reportedBy.name } : null,
    assignedTo: incident.assignedTo ? { id: String(incident.assignedTo._id), name: incident.assignedTo.name } : null,
  };
}

async function loadPriorityQueue(IncidentModel, UserModel, match) {
  const rows = await IncidentModel.aggregate([
    { $match: match },
    { $addFields: { priorityRank: { $switch: { branches: [
      { case: { $eq: ['$priority', 'critical'] }, then: 0 },
      { case: { $eq: ['$priority', 'high'] }, then: 1 },
      { case: { $eq: ['$priority', 'medium'] }, then: 2 },
    ], default: 3 } } } },
    { $sort: { priorityRank: 1, updatedAt: -1, _id: -1 } },
    { $limit: 6 },
  ]);
  const ids = [...new Set(rows.flatMap((row) => [row.reportedBy, row.assignedTo].filter(Boolean).map(String)))];
  const people = ids.length ? await UserModel.find({ _id: { $in: ids } }).select('name').lean() : [];
  const names = new Map(people.map((person) => [String(person._id), person]));
  return rows.map((row) => ({ ...row, reportedBy: names.get(String(row.reportedBy)) ?? null, assignedTo: row.assignedTo ? names.get(String(row.assignedTo)) ?? null : null }));
}

async function metricSummary(IncidentModel, scope, user, { start, endExclusive }, current) {
  const userId = user._id ?? user.id;
  const [facets] = await IncidentModel.aggregate([
    { $match: scope },
    { $facet: {
      snapshot: [countStage()],
      assigned: [{ $match: { assignedTo: userId } }, countStage()],
      reported: [{ $match: { reportedBy: userId } }, countStage()],
      creationCohort: [
        { $match: { createdAt: { $gte: start, $lt: endExclusive } } },
        { $group: { _id: null, created: { $sum: 1 }, completed: conditionCount(inStatus('$status', completedStatuses)) } },
      ],
      resolutionEvents: [
        { $match: { $expr: { $and: [inStatus('$status', completedStatuses), { $ne: ['$resolvedAt', null] }, { $gte: ['$resolvedAt', start] }, { $lt: ['$resolvedAt', endExclusive] }, { $lte: ['$createdAt', '$resolvedAt'] }] } } },
        { $group: { _id: null, averageHours: { $avg: { $divide: [{ $subtract: ['$resolvedAt', '$createdAt'] }, hourMs] } }, sampleCount: { $sum: 1 } } },
      ],
      breachedSla: [{ $match: mongoSlaStateExpression('breached', current) }, { $count: 'count' }],
      atRiskSla: [{ $match: mongoSlaStateExpression('at_risk', current) }, { $count: 'count' }],
      onTrackSla: [{ $match: mongoSlaStateExpression('on_track', current) }, { $count: 'count' }],
      metSla: [{ $match: { $and: [mongoSlaStateExpression('met', current), { resolvedAt: { $gte: start, $lt: endExclusive } }] } }, { $count: 'count' }],
      missedSla: [{ $match: { $and: [mongoSlaStateExpression('missed', current), { resolvedAt: { $gte: start, $lt: endExclusive } }] } }, { $count: 'count' }],
    } },
  ]);

  const cohort = facets?.creationCohort?.[0] ?? { created: 0, completed: 0 };
  const resolution = facets?.resolutionEvents?.[0] ?? { averageHours: null, sampleCount: 0 };
  const countFacet = (rows) => rows?.[0]?.count ?? 0;
  const slaMet = countFacet(facets?.metSla);
  const slaMissed = countFacet(facets?.missedSla);
  const slaCompleted = slaMet + slaMissed;
  const sla = { activeBreached: countFacet(facets?.breachedSla), approachingDeadline: countFacet(facets?.atRiskSla), activeOnTrack: countFacet(facets?.onTrackSla), completedMet: slaMet, completedMissed: slaMissed, completedWithOutcome: slaCompleted, complianceRate: slaCompleted ? (slaMet / slaCompleted) * 100 : null };
  if (user.role === 'admin') {
    const snapshot = firstOrCounts(facets?.snapshot);
    return {
      role: 'admin', total: snapshot.total, active: snapshot.active, unassigned: snapshot.unassigned,
      criticalActive: snapshot.criticalActive, resolved: snapshot.resolved, closed: snapshot.closed,
      resolutionRate: cohort.created ? (cohort.completed / cohort.created) * 100 : 0,
      resolutionCohortCreated: cohort.created,
      averageResolutionHours: resolution.sampleCount ? resolution.averageHours : null,
      resolutionSamples: resolution.sampleCount, sla,
    };
  }
  if (user.role === 'technician') {
    const assigned = firstOrCounts(facets?.assigned);
    const reported = firstOrCounts(facets?.reported);
    return {
      role: 'technician',
      assigned: { total: assigned.total, active: assigned.active, awaitingWork: assigned.awaitingWork, inProgress: assigned.inProgress, criticalActive: assigned.criticalActive, resolved: assigned.resolved, closed: assigned.closed },
      reported: { total: reported.total, active: reported.active, resolved: reported.resolved, closed: reported.closed }, sla,
    };
  }
  const reported = firstOrCounts(facets?.reported);
  return { role: 'reporter', reported: { total: reported.total, active: reported.active, resolved: reported.resolved, closed: reported.closed }, sla };
}

async function loadTrends(IncidentModel, scope, { start, endExclusive, dates }) {
  async function series(field, statusFilter = null) {
    const match = { ...scope, [field]: { $gte: start, $lt: endExclusive } };
    if (statusFilter) match.status = { $in: statusFilter };
    const rows = await IncidentModel.aggregate([
      { $match: match },
      ...(field === 'resolvedAt' ? [{ $match: { $expr: { $lte: ['$createdAt', '$resolvedAt'] } } }] : []),
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: `$${field}`, timezone: 'UTC' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]);
    const byDate = new Map(rows.map((row) => [row._id, row.count]));
    return dates.map((date) => ({ date, count: byDate.get(date) ?? 0 }));
  }
  const [created, resolved] = await Promise.all([series('createdAt'), series('resolvedAt', completedStatuses)]);
  return { created, resolved };
}

async function loadDistribution(IncidentModel, scope) {
  const [result] = await IncidentModel.aggregate([
    { $match: scope },
    { $facet: {
      priorities: [{ $group: { _id: '$priority', count: { $sum: 1 } } }],
      statuses: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
      categories: [{ $group: { _id: '$category', count: { $sum: 1 } } }],
    } },
  ]);
  return {
    priorities: normalizeDistribution(result?.priorities, priorities),
    statuses: normalizeDistribution(result?.statuses, statuses),
    categories: normalizeDistribution(result?.categories, categories),
  };
}

async function loadTechnicianWorkload(IncidentModel, UserModel) {
  const [technicians, grouped] = await Promise.all([
    UserModel.find({ role: 'technician' }).select('name isActive').sort({ name: 1, _id: 1 }).limit(50).lean(),
    IncidentModel.aggregate([
      { $match: { assignedTo: { $ne: null } } },
      { $group: { _id: '$assignedTo', total: { $sum: 1 }, active: conditionCount(inStatus('$status', activeStatuses)), awaitingWork: conditionCount({ $eq: ['$status', 'assigned'] }), inProgress: conditionCount({ $eq: ['$status', 'in_progress'] }), resolved: conditionCount({ $eq: ['$status', 'resolved'] }) } },
      { $sort: { active: -1, total: -1, _id: 1 } },
      { $limit: 100 },
    ]),
  ]);
  const counts = new Map(grouped.map((row) => [String(row._id), row]));
  return technicians.map((technician) => {
    const row = counts.get(String(technician._id));
    return { id: String(technician._id), name: technician.name, isActive: technician.isActive, total: row?.total ?? 0, active: row?.active ?? 0, awaitingWork: row?.awaitingWork ?? 0, inProgress: row?.inProgress ?? 0, resolved: row?.resolved ?? 0 };
  });
}

async function loadRecentActivity(ActivityModel, IncidentModel, UserModel, scope) {
  const incidentMatch = { $expr: { $eq: ['$_id', '$$incidentId'] }, ...scope };
  return ActivityModel.aggregate([
    { $lookup: { from: IncidentModel.collection.name, let: { incidentId: '$incidentId' }, pipeline: [{ $match: incidentMatch }, { $project: { referenceNumber: 1, title: 1 } }], as: 'incident' } },
    { $unwind: '$incident' },
    { $sort: { createdAt: -1, _id: -1 } },
    { $limit: 8 },
    { $lookup: { from: UserModel.collection.name, localField: 'actorId', foreignField: '_id', as: 'actor' } },
    { $unwind: { path: '$actor', preserveNullAndEmptyArrays: true } },
    { $project: { _id: 0, id: { $toString: '$_id' }, action: 1, createdAt: 1, incident: { id: { $toString: '$incident._id' }, referenceNumber: '$incident.referenceNumber', title: '$incident.title' }, actor: { id: { $toString: '$actor._id' }, name: '$actor.name', role: '$actor.role' } } },
  ]);
}

export function createDashboardService({ IncidentModel = Incident, ActivityModel = ActivityLog, UserModel = User, now = () => new Date() } = {}) {
  return {
    async overview(range, user) {
      const scope = incidentVisibilityFilter(user);
      const current = now();
      const utcRange = makeUtcRange(range, current);
      const [summary, trends, distribution, recentIncidents, recentActivity, technicianWorkload] = await Promise.all([
        metricSummary(IncidentModel, scope, user, utcRange, current),
        loadTrends(IncidentModel, scope, utcRange),
        loadDistribution(IncidentModel, scope),
        IncidentModel.find(scope).select('referenceNumber title priority status category reportedBy assignedTo createdAt resolvedAt updatedAt slaDueAt slaTargetMinutes slaPolicyVersion').sort({ updatedAt: -1, _id: -1 }).limit(8).populate([{ path: 'reportedBy', select: 'name' }, { path: 'assignedTo', select: 'name' }]),
        loadRecentActivity(ActivityModel, IncidentModel, UserModel, scope),
        user.role === 'admin' ? loadTechnicianWorkload(IncidentModel, UserModel) : Promise.resolve(null),
      ]);
      const adminQueues = user.role === 'admin' ? {
        unassigned: await loadPriorityQueue(IncidentModel, UserModel, { status: { $in: activeStatuses }, assignedTo: null }),
      } : null;
      const assignedQueue = user.role === 'technician' ? await loadPriorityQueue(IncidentModel, UserModel, { assignedTo: user._id ?? user.id, status: { $in: activeStatuses } }) : null;
      const slaQueue = await loadPriorityQueue(IncidentModel, UserModel, { $and: [scope, { status: { $in: activeStatuses } }, { $or: [mongoSlaStateExpression('at_risk', current), mongoSlaStateExpression('breached', current)] }] });
      return {
        role: user.role,
        range: { key: range, start: utcRange.dates[0], end: utcRange.dates.at(-1), timezone: 'UTC' },
        summary,
        trends,
        distribution,
        technicianWorkload,
        queues: { unassigned: adminQueues?.unassigned?.map(toPublicIncident) ?? [], assignedToMe: assignedQueue?.map(toPublicIncident) ?? [], slaAttention: slaQueue.map(toPublicIncident) },
        recentIncidents: recentIncidents.map(toPublicIncident),
        recentActivity,
      };
    },
  };
}

export { makeUtcRange };
