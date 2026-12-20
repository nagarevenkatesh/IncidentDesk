import { Incident } from '../models/Incident.js';
import { User } from '../models/User.js';
import { createNotificationService } from './notificationService.js';
import { evaluateSla, mongoSlaStateExpression, ACTIVE_INCIDENT_STATUSES } from './slaService.js';

const MAX_NOTIFICATION_BATCH_ATTEMPTS = 2;

export function createSlaMonitor({ IncidentModel = Incident, UserModel = User, notificationService = createNotificationService({ UserModel }), now = () => new Date(), intervalMs = 60_000, batchSize = 500 } = {}) {
  let timer;
  let running = false;
  let cursorId = null;
  return {
    async runOnce() {
      if (running) return { skipped: true, inspected: 0 };
      running = true;
      try {
        const current = now();
        const baseFilter = { status: { $in: ACTIVE_INCIDENT_STATUSES }, $or: [mongoSlaStateExpression('at_risk', current), mongoSlaStateExpression('breached', current)] };
        const loadBatch = (afterId) => IncidentModel.find(afterId ? { ...baseFilter, _id: { $gt: afterId } } : baseFilter)
          .select('_id referenceNumber title priority status createdAt resolvedAt assignedTo slaDueAt slaTargetMinutes slaPolicyVersion')
          .sort({ _id: 1 }).limit(batchSize).lean();
        let incidents = await loadBatch(cursorId);
        if (!incidents.length && cursorId) { cursorId = null; incidents = await loadBatch(null); }
        if (!incidents.length) return { skipped: false, inspected: 0, notificationsRecorded: true };
        const administrators = await UserModel.find({ role: 'admin', isActive: true }).select('_id').sort({ _id: 1 }).limit(100).lean();
        const technicianIds = [...new Set(incidents.map((incident) => incident.assignedTo).filter(Boolean).map(String))];
        const technicians = technicianIds.length ? await UserModel.find({ _id: { $in: technicianIds }, role: 'technician', isActive: true }).select('_id').lean() : [];
        const activeTechnicians = new Map(technicians.map((technician) => [String(technician._id), technician._id]));
        const events = [];
        for (const incident of incidents) {
          const sla = evaluateSla(incident, current);
          if (!['at_risk', 'breached'].includes(sla.status)) continue;
          const deadline = sla.dueAt.toISOString();
          const type = sla.status === 'at_risk' ? 'sla_at_risk' : 'sla_breached';
          const technician = incident.assignedTo ? activeTechnicians.get(String(incident.assignedTo)) : null;
          const recipients = [...administrators.map((admin) => admin._id), ...(technician ? [technician] : [])];
          events.push({ recipientIds: recipients, incidentId: incident._id, type, message: `Incident ${incident.referenceNumber} is ${sla.status === 'at_risk' ? 'approaching its SLA deadline' : 'past its SLA deadline'}.`, deduplicationKey: `${incident._id}:${type}:${deadline}` });
        }
        let notificationsRecorded = true;
        if (events.length) {
          notificationsRecorded = false;
          for (let attempt = 0; attempt < MAX_NOTIFICATION_BATCH_ATTEMPTS && !notificationsRecorded; attempt += 1) {
            try { notificationsRecorded = await notificationService.sendBatch(events); }
            catch { console.error('SLA notification batch attempt failed'); }
          }
        }
        // Advance after bounded retries even on persistent failure so one bad batch cannot starve later incidents.
        // A later cursor wrap revisits it; recipient/event upserts make partial retries idempotent.
        cursorId = incidents.at(-1)._id;
        return { skipped: false, inspected: incidents.length, notificationsRecorded: events.length ? notificationsRecorded : true };
      } catch {
        console.error('SLA monitor run failed');
        return { skipped: false, failed: true, inspected: 0 };
      } finally { running = false; }
    },
    start() {
      if (timer) return;
      void this.runOnce();
      timer = setInterval(() => { void this.runOnce(); }, intervalMs);
      timer.unref?.();
    },
    stop() { if (timer) clearInterval(timer); timer = undefined; },
  };
}
