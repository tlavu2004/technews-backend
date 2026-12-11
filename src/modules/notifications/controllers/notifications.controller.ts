import { Body, Controller, Get, Inject, Param, Patch, Post, Res, Sse, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { sendResult, InputBody, RouteParams, CurrentUser, AuthenticatedUser } from '../../../common/http.js';
import { AdminGuard, JwtAuthGuard } from '../../../common/auth.guards.js';
import { streamNotificationChanges } from '../events/notification-events.js';
import { NotificationsService } from '../services/notifications.service.js';

@Controller('notifications')
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly service: NotificationsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, AdminGuard)
  async createNotification(
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.createNotification(body));
  }

  @Patch(':id/read')
  @UseGuards(JwtAuthGuard)
  async markRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.markRead(params, user));
  }

  @Sse('stream')
  @UseGuards(JwtAuthGuard)
  stream(@CurrentUser() user: AuthenticatedUser) {
    return streamNotificationChanges(user._id.toString());
  }

  @Get('unread-count')
  @UseGuards(JwtAuthGuard)
  async getUnreadCount(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return sendResult(response, await this.service.getUnreadCount(user));
  }

  @Get(':userId')
  @UseGuards(JwtAuthGuard)
  async getNotifications(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getNotifications(params, user));
  }
}
