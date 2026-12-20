import { Notification } from '../models/Notification.js';
import { Incident } from '../models/Incident.js';
import { User } from '../models/User.js';
import { incidentVisibilityFilter } from './incidentScope.js';

function genericMessage(type) {
  if (type === 'incident_reassigned') return 'An incident assignment changed and is no longer assigned to you.';
  if (type.startsWith('sla_')) return 'An incident you can access has an SLA update.';
  return 'An incident you can access was updated.';
}

export function createNotificationService({ NotificationModel = Notification, UserModel = User } = {}) {
  async function sendBatch(events) {
    const normalized = events.map((event) => ({ ...event, recipientIds: [...new Set(event.recipientIds.map(String))].filter((id) => id !== String(event.actorId)) })).filter((event) => event.recipientIds.length);
    const ids = [...new Set(normalized.flatMap((event) => event.recipientIds))];
    if (!ids.length) return true;
    try {
      const activeUsers = await UserModel.find({ _id: { $in: ids }, isActive: true }).select('_id').lean();
      const active = new Map(activeUsers.map((user) => [String(user._id), user]));
      const operations = [];
      for (const event of normalized) for (const recipient of event.recipientIds) {
        const user = active.get(recipient);
        if (!user) continue;
        const values = { recipient: user._id, incident: event.incidentId, type: event.type, message: event.message };
        if (event.deduplicationKey) {
          const deduplicationKey = `${event.deduplicationKey}:${recipient}`;
          operations.push({ updateOne: { filter: { recipient: user._id, deduplicationKey }, update: { $setOnInsert: { ...values, deduplicationKey } }, upsert: true } });
        } else operations.push({ insertOne: { document: values } });
      }
      if (operations.length) await NotificationModel.bulkWrite(operations, { ordered: false });
      return true;
    } catch (error) {
      if (error?.code === 11000 || error?.writeErrors?.length && error.writeErrors.every((item) => item.code === 11000)) return true;
      console.error('Notification persistence failed for a batch of events');
      return false;
    }
  }
  return {
    send(event) { return sendBatch([event]); },
    sendBatch,

    async list(user, { page, pageSize }) {
      const filter = { recipient: user._id ?? user.id };
      const skip = (page - 1) * pageSize;
      const [rows, total] = await Promise.all([
        NotificationModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(pageSize).lean(),
        NotificationModel.countDocuments(filter),
      ]);
      const incidentIds = [...new Set(rows.map((row) => String(row.incident)))];
      const visibleRows = incidentIds.length ? await Incident.find({ _id: { $in: incidentIds }, ...incidentVisibilityFilter(user) }).select('referenceNumber title').lean() : [];
      const visible = new Map(visibleRows.map((incident) => [String(incident._id), incident]));
      const notifications = rows.map((row) => {
        const incident = visible.get(String(row.incident));
        return { id: String(row._id), type: row.type, message: incident ? row.message : genericMessage(row.type), createdAt: row.createdAt, readAt: row.readAt, incident: incident ? { id: String(incident._id), referenceNumber: incident.referenceNumber, title: incident.title } : null };
      });
      return { notifications, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
    },

    unreadCount(user) { return NotificationModel.countDocuments({ recipient: user._id ?? user.id, readAt: null }); },

    async markRead(user, id) {
      const row = await NotificationModel.findOneAndUpdate({ _id: id, recipient: user._id ?? user.id, readAt: null }, { $set: { readAt: new Date() } }, { returnDocument: 'after' }).select('_id readAt')
        ?? await NotificationModel.findOne({ _id: id, recipient: user._id ?? user.id }).select('_id readAt');
      if (!row) throw Object.assign(new Error('Notification was not found'), { status: 404, code: 'NOTIFICATION_NOT_FOUND' });
      return { id: String(row._id), readAt: row.readAt };
    },

    async markAllRead(user) {
      const result = await NotificationModel.updateMany({ recipient: user._id ?? user.id, readAt: null }, { $set: { readAt: new Date() } });
      return { updated: result.modifiedCount ?? 0 };
    },
  };
}
