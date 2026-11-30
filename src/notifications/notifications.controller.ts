import { Body, Controller, Get, Inject, Param, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { sendResult, InputBody, RouteParams, CurrentUser, AuthenticatedUser } from '../common/http.js';
import { AdminGuard, JwtAuthGuard } from '../common/auth.guards.js';
import { NotificationsService } from './notifications.service.js';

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
