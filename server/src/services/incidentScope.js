export function incidentVisibilityFilter(user) {
  if (user.role === 'admin') return {};
  if (user.role === 'technician') return { $or: [{ assignedTo: user._id ?? user.id }, { reportedBy: user._id ?? user.id }] };
  return { reportedBy: user._id ?? user.id };
}
