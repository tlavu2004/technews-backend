import { Injectable } from '@nestjs/common';
import { reply, InputBody, RouteParams, AuthenticatedUser } from '../common/http.js';
import Notification from '../models/notificationModel.js';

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
      return reply(201, { success: true, data: notification });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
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
