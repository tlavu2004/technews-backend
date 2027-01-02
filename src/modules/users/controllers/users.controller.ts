import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { sendResult, InputBody, RouteParams, QueryParams, CurrentUser, AuthenticatedUser, UploadedImage } from '../../../common/http.js';
import { JwtAuthGuard, AdminOrManagerGuard, AdminGuard, UserSelfGuard } from '../../../common/auth.guards.js';
import { CloudinaryImageInterceptor, imageUploadResult } from '../../media/interceptors/upload.interceptor.js';
import { UsersService } from '../services/users.service.js';

import { AvatarService } from '../services/avatar.service.js';

@Controller('users')
export class UsersController {
  constructor(
    @Inject(UsersService) private readonly service: UsersService,
    @Inject(AvatarService) private readonly avatars: AvatarService,
  ) {}

  @Get('avatar/library')
  @UseGuards(JwtAuthGuard)
  async listAvatars(@CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    return sendResult(response, await this.avatars.list(user));
  }

  @Patch('avatar/library')
  @UseGuards(JwtAuthGuard)
  async changeAvatar(@CurrentUser() user: AuthenticatedUser, @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response) {
    return sendResult(response, await this.avatars.change(user, body));
  }

  @Get('media/settings')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async mediaSettings(@Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    return sendResult(response, await this.avatars.settings());
  }

  @Patch('media/settings')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async updateMediaSettings(@CurrentUser() user: AuthenticatedUser, @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response) {
    return sendResult(response, await this.avatars.updateSettings(body, user));
  }

  @Delete('media/settings/history')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async clearMediaSettingsHistory(@Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    return sendResult(response, await this.avatars.clearSettingsHistory());
  }

  @Post('avatar/upload-signature')
  @UseGuards(JwtAuthGuard)
  async signAvatarUpload(
    @Body() body: InputBody = {},
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return sendResult(response, await this.avatars.sign(body, user));
  }

  @Get('statistics')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async getStatistics(
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getStatistics());
  }

  @Get('statistics/registrations')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async getRegistrationStats(
    @Query() query: QueryParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getRegistrationStats(query));
  }

  @Get('statistics/posts')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async getPostStats(
    @Query() query: QueryParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getPostStats(query));
  }

  @Get('manage-accounts')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async getUsers(
    @Query() query: QueryParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getUsers(query));
  }

  @Get(':id')
  async getUserById(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getUserById(params));
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, UserSelfGuard)
  async updateUser(
    @Param() params: RouteParams,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    if (body.avatarUpload !== undefined) {
      return sendResult(response, await this.avatars.saveProfile(user, body));
    }
    return sendResult(response, await this.service.updateUser(params, body));
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async deleteUser(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.deleteUser(params));
  }

  @Post(':id/follow')
  @UseGuards(JwtAuthGuard)
  async toggleFollow(
    @Param() params: RouteParams,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.toggleFollow(params, user));
  }

  @Patch(':id/toggle-ban')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async toggleBanUser(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.toggleBanUser(params));
  }

  @Patch(':id/toggle-role')
  @UseGuards(JwtAuthGuard, AdminGuard)
  async toggleRole(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.toggleRole(params));
  }

  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  async changePassword(
    @Body() body: InputBody = {},
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.changePassword(body, user));
  }

  @Post('upload')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(CloudinaryImageInterceptor('upload'))
  uploadImage(
    @UploadedFile() file: UploadedImage | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, imageUploadResult(file));
  }
}
