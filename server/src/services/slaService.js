export const SLA_POLICY_VERSION = '1';
export const SLA_TARGET_MINUTES = Object.freeze({ critical: 240, high: 1440, medium: 2880, low: 4320 });
export const ACTIVE_INCIDENT_STATUSES = Object.freeze(['reported', 'assigned', 'in_progress']);
export const COMPLETED_INCIDENT_STATUSES = Object.freeze(['resolved', 'closed']);
export const SLA_FILTER_STATES = Object.freeze(['on_track', 'at_risk', 'breached', 'met', 'missed']);

export function calculateSla({ priority, createdAt, policy = SLA_TARGET_MINUTES, policyVersion = SLA_POLICY_VERSION }) {
  const targetMinutes = policy[priority];
  const created = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (!Number.isFinite(targetMinutes) || Number.isNaN(created.getTime())) return null;
  return { slaTargetMinutes: targetMinutes, slaDueAt: new Date(created.getTime() + targetMinutes * 60_000), slaPolicyVersion: policyVersion };
}

export function evaluateSla(incident, now = new Date()) {
  const calculated = calculateSla({ priority: incident.priority, createdAt: incident.createdAt });
  const targetMinutes = incident.slaTargetMinutes ?? calculated?.slaTargetMinutes;
  const dueAt = incident.slaDueAt ? new Date(incident.slaDueAt) : calculated?.slaDueAt;
  const createdAt = incident.createdAt ? new Date(incident.createdAt) : null;
  const current = now instanceof Date ? now : new Date(now);
  if (!targetMinutes || !dueAt || !Number.isFinite(dueAt.getTime()) || !createdAt || Number.isNaN(createdAt.getTime())) {
    return { dueAt: dueAt && !Number.isNaN(dueAt.getTime()) ? dueAt : null, targetMinutes: targetMinutes ?? null, status: null, outcome: null, remainingMinutes: null, overdueMinutes: null };
  }
  if (COMPLETED_INCIDENT_STATUSES.includes(incident.status)) {
    const resolvedAt = incident.resolvedAt ? new Date(incident.resolvedAt) : null;
    if (!resolvedAt || Number.isNaN(resolvedAt.getTime()) || resolvedAt < createdAt) {
      return { dueAt, targetMinutes, status: null, outcome: null, remainingMinutes: null, overdueMinutes: null };
    }
    const outcome = resolvedAt <= dueAt ? 'met' : 'missed';
    return { dueAt, targetMinutes, status: outcome, outcome, remainingMinutes: Math.max(0, Math.ceil((dueAt - resolvedAt) / 60_000)), overdueMinutes: Math.max(0, Math.ceil((resolvedAt - dueAt) / 60_000)) };
  }
  const remaining = dueAt - current;
  if (remaining < 0) return { dueAt, targetMinutes, status: 'breached', outcome: null, remainingMinutes: 0, overdueMinutes: Math.ceil(-remaining / 60_000) };
  return { dueAt, targetMinutes, status: remaining <= targetMinutes * 60_000 * 0.25 ? 'at_risk' : 'on_track', outcome: null, remainingMinutes: Math.ceil(remaining / 60_000), overdueMinutes: 0 };
}

export function mongoSlaStateExpression(state, now = new Date()) {
  const effectiveTarget = { $ifNull: ['$slaTargetMinutes', { $switch: { branches: Object.entries(SLA_TARGET_MINUTES).map(([priority, minutes]) => ({ case: { $eq: ['$priority', priority] }, then: minutes })), default: null } }] };
  const calculatedDue = { $dateAdd: { startDate: '$createdAt', unit: 'minute', amount: effectiveTarget } };
  const deadline = { $ifNull: ['$slaDueAt', calculatedDue] };
  const active = { $in: ['$status', ACTIVE_INCIDENT_STATUSES] };
  const completed = { $in: ['$status', COMPLETED_INCIDENT_STATUSES] };
  const resolvedAt = '$resolvedAt';
  const current = now;
  const finalState = state === 'met'
    ? { $and: [completed, { $ne: [resolvedAt, null] }, { $lte: [resolvedAt, deadline] }, { $gte: [resolvedAt, '$createdAt'] }] }
    : state === 'missed'
      ? { $and: [completed, { $ne: [resolvedAt, null] }, { $gt: [resolvedAt, deadline] }] }
      : state === 'breached'
        ? { $and: [active, { $gt: [current, deadline] }] }
        : state === 'at_risk'
          ? { $and: [active, { $gte: [deadline, current] }, { $lte: [{ $subtract: [deadline, current] }, { $multiply: [effectiveTarget, 60_000, 0.25] }] }] }
          : { $and: [active, { $lt: [{ $add: [current, { $multiply: [effectiveTarget, 60_000, 0.25] }] }, deadline] }] };
  return { $expr: finalState };
}
