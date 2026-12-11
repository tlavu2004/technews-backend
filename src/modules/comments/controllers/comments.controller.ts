import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { sendResult, InputBody, RouteParams, CurrentUser, AuthenticatedUser } from '../../../common/http.js';
import { JwtAuthGuard } from '../../../common/auth.guards.js';
import { CommentsService } from '../services/comments.service.js';

@Controller('comments')
export class CommentsController {
  constructor(@Inject(CommentsService) private readonly service: CommentsService) {}

  @Get()
  async getComments(
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getComments());
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  async createComment(
    @Body() body: InputBody = {},
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.createComment(body, user));
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard)
  async updateComment(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RouteParams,
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.updateComment(params, body, user));
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  async deleteComment(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.deleteComment(params, user));
  }
}
