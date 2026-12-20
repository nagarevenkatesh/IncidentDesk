import { errorResponse, successResponse } from '../utils/apiResponse.js';
import { notificationIdSchema, notificationListSchema } from '../validation/notificationSchemas.js';

export function createNotificationController({ notificationService }) {
  return {
    async list(req, res, next) {
      const parsed = notificationListSchema.safeParse(req.query);
      if (!parsed.success) return errorResponse(res, 'Please check notification pagination', 400, 'VALIDATION_ERROR');
      try { return successResponse(res, await notificationService.list(req.user, parsed.data), 'Notifications loaded'); } catch (error) { return next(error); }
    },
    async unreadCount(req, res, next) {
      try { return successResponse(res, { count: await notificationService.unreadCount(req.user) }, 'Unread count loaded'); } catch (error) { return next(error); }
    },
    async markRead(req, res, next) {
      const id = notificationIdSchema.safeParse(req.params.id);
      if (!id.success) return errorResponse(res, 'Notification was not found', 404, 'NOTIFICATION_NOT_FOUND');
      try { return successResponse(res, await notificationService.markRead(req.user, id.data), 'Notification marked as read'); } catch (error) { return next(error); }
    },
    async markAllRead(req, res, next) {
      try { return successResponse(res, await notificationService.markAllRead(req.user), 'Notifications marked as read'); } catch (error) { return next(error); }
    },
  };
}
