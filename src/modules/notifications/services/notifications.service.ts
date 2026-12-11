import { Injectable } from '@nestjs/common';
import { reply, InputBody, RouteParams, AuthenticatedUser } from '../../../common/http.js';
import mongoose from 'mongoose';
import { notifyRecipient } from '../events/notification-events.js';
import Notification from '../models/notification.model.js';

@Injectable()
export class NotificationsService {
  async createNotification(body: InputBody) {
    const { userId, message, type, url } = body;

    try {
      const notification = new Notification({
        userId,
        message,
        type,
        url,
        createdAt: new Date()
      });
      await notification.save();
      notifyRecipient(notification.userId);
      return reply(201, { success: true, data: notification });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async getUnreadCount(user: AuthenticatedUser) {
    const count = await Notification.countDocuments({ userId: user._id, isRead: { $ne: true } });
    return reply(200, { success: true, data: { count } });
  }

  async markRead({ id }: RouteParams, user: AuthenticatedUser) {
    if (!mongoose.isObjectIdOrHexString(id)) {
      return reply(400, { success: false, message: 'Invalid notification ID' });
    }
    const found = await Notification.findOneAndUpdate(
      { _id: id, userId: user._id },
      { $set: { isRead: true } },
    );
    if (found && !found.isRead) notifyRecipient(user._id);
    return found
      ? reply(200, { success: true, message: 'Notification marked as read' })
      : reply(404, { success: false, message: 'Notification not found' });
  }

  async getNotifications(params: RouteParams, user: AuthenticatedUser) {
    const { userId } = params;
    if (!user._id.equals(userId)) {
      return reply(403, { success: false, message: 'Access denied. Notification recipient required.' });
    }

    try {
      const notifications = await Notification.find({ userId }).sort({ createdAt: -1 });
      return reply(200, { success: true, data: notifications });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }
}
