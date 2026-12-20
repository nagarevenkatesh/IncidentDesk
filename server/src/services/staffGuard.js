import { randomUUID } from 'node:crypto';
import { SystemLock } from '../models/SystemLock.js';

function conflict() { return Object.assign(new Error('Another administrator or assignment change is in progress'), { status: 409, code: 'STAFF_CHANGE_IN_PROGRESS' }); }

export async function withStaffGuard(operation) {
  const owner = randomUUID();
  const now = new Date();
  try {
    await SystemLock.findOneAndUpdate({ _id: 'staff-assignment-guard', $or: [{ lockedUntil: { $lte: now } }, { lockedUntil: { $exists: false } }] }, { $set: { owner, lockedUntil: new Date(now.getTime() + 30000) } }, { upsert: true, returnDocument: 'after' });
  } catch (error) {
    if (error?.code === 11000) throw conflict();
    throw error;
  }
  try { return await operation(); }
  finally { await SystemLock.deleteOne({ _id: 'staff-assignment-guard', owner }).catch(() => {}); }
}
