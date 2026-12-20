import { Incident } from '../models/Incident.js';
import { User } from '../models/User.js';
import { withStaffGuard } from './staffGuard.js';

function fail(message, status, code) { return Object.assign(new Error(message), { status, code }); }
const unresolvedStatuses = ['reported', 'assigned', 'in_progress'];
function safeUser(user) { return { id: String(user._id ?? user.id), name: user.name, email: user.email, role: user.role, isActive: user.isActive, lastLoginAt: user.lastLoginAt, createdAt: user.createdAt, updatedAt: user.updatedAt }; }

export function createUserManagementService({ UserModel = User, IncidentModel = Incident, staffGuard = withStaffGuard } = {}) {
  return {
    async list(query, techniciansOnly = false) {
      const filter = {};
      if (techniciansOnly) Object.assign(filter, { role: 'technician', isActive: true });
      else {
        if (query.role) filter.role = query.role;
        if (query.isActive !== undefined) filter.isActive = query.isActive === 'true';
      }
      if (query.search) {
        const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.$or = [{ name: new RegExp(escaped, 'i') }, { email: new RegExp(escaped, 'i') }];
      }
      const skip = (query.page - 1) * query.pageSize;
      const [users, total] = await Promise.all([UserModel.find(filter).sort({ name: 1, _id: 1 }).skip(skip).limit(query.pageSize), UserModel.countDocuments(filter)]);
      return { users: users.map(safeUser), pagination: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) } };
    },
    async updateRole(id, role) {
      return staffGuard(async () => {
        const user = await UserModel.findById(id);
        if (!user) throw fail('User was not found', 404, 'USER_NOT_FOUND');
        if (user.role === role) return safeUser(user);
        if (user.role === 'technician' && role !== 'technician' && await IncidentModel.exists({ assignedTo: user._id, status: { $in: unresolvedStatuses } })) {
          throw fail('Reassign unresolved incidents before changing this technician role', 409, 'TECHNICIAN_HAS_OPEN_INCIDENTS');
        }
        if (user.role === 'admin' && user.isActive && role !== 'admin') {
          const activeAdmins = await UserModel.countDocuments({ role: 'admin', isActive: true });
          if (activeAdmins <= 1) throw fail('The last active administrator cannot be demoted', 409, 'LAST_ACTIVE_ADMIN');
        }
        user.role = role;
        await user.save();
        return safeUser(user);
      });
    },
    async updateStatus(id, isActive) {
      return staffGuard(async () => {
        const user = await UserModel.findById(id);
        if (!user) throw fail('User was not found', 404, 'USER_NOT_FOUND');
        if (user.isActive === isActive) return safeUser(user);
        if (!isActive && user.role === 'technician' && await IncidentModel.exists({ assignedTo: user._id, status: { $in: unresolvedStatuses } })) {
          throw fail('Reassign unresolved incidents before deactivating this technician', 409, 'TECHNICIAN_HAS_OPEN_INCIDENTS');
        }
        if (!isActive && user.role === 'admin') {
          const activeAdmins = await UserModel.countDocuments({ role: 'admin', isActive: true });
          if (activeAdmins <= 1) throw fail('The last active administrator cannot be deactivated', 409, 'LAST_ACTIVE_ADMIN');
        }
        user.isActive = isActive;
        await user.save();
        return safeUser(user);
      });
    },
  };
}
