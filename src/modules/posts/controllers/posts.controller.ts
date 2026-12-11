import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { sendResult, InputBody, RouteParams, QueryParams, CurrentUser, AuthenticatedUser, UploadedImage } from '../../../common/http.js';
import { JwtAuthGuard, PostAuthorGuard, AdminOrManagerGuard, OptionalJwtAuthGuard } from '../../../common/auth.guards.js';
import { CloudinaryImageInterceptor, imageUploadResult } from '../../media/interceptors/upload.interceptor.js';
import { PostsService } from '../services/posts.service.js';

@Controller('posts')
export class PostsController {
  constructor(@Inject(PostsService) private readonly service: PostsService) {}

  @Post('search')
  @UseGuards(OptionalJwtAuthGuard)
  async searchPosts(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: QueryParams,
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.searchPosts(query, body, user));
  }

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  async getPosts(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getPosts(user));
  }

  @Post('uploads')
  @UseInterceptors(CloudinaryImageInterceptor('image'))
  uploadImage(
    @UploadedFile() file: UploadedImage | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, imageUploadResult(file));
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(CloudinaryImageInterceptor('thumbnail'))
  async createPost(
    @Body() body: InputBody = {},
    @UploadedFile() file: UploadedImage | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.createPost(body, file, user));
  }

  @Delete()
  @UseGuards(JwtAuthGuard)
  async deleteMultiplePosts(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.deleteMultiplePosts(body, user));
  }

  @Get('pending')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async getPendingPosts(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getPendingPosts(user));
  }

  @Get('metrics')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async getDashBoardMetrics(
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getDashBoardMetrics());
  }

  @Get(':id/working-copy')
  @UseGuards(JwtAuthGuard)
  async getWorkingCopy(
    @Param() params: RouteParams,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return sendResult(response, await this.service.getWorkingCopy(params, user));
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  async getPostById(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getPostById(params, user));
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, PostAuthorGuard)
  @UseInterceptors(CloudinaryImageInterceptor('thumbnail'))
  async updatePost(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: RouteParams,
    @Body() body: InputBody = {},
    @UploadedFile() file: UploadedImage | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.updatePost(params, body, file, user));
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, PostAuthorGuard)
  async deletePost(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.deletePost(params));
  }

  @Get(':id/comments')
  @UseGuards(OptionalJwtAuthGuard)
  async getPostComments(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getPostComments(params, user));
  }

  @Patch(':id/view')
  async increaseViewCount(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.increaseViewCount(params));
  }

  @Patch(':id/upvote')
  @UseGuards(JwtAuthGuard)
  async toggleUpvoteCount(
    @Param() params: RouteParams,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.toggleUpvoteCount(params, user));
  }

  @Patch(':id/downvote')
  @UseGuards(JwtAuthGuard)
  async toggleDownvoteCount(
    @Param() params: RouteParams,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.toggleDownvoteCount(params, user));
  }

  @Patch(':id/bookmark')
  @UseGuards(JwtAuthGuard)
  async toggleBookmark(
    @Param() params: RouteParams,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.toggleBookmark(params, user));
  }

  @Post(':id/resubmit')
  @UseGuards(JwtAuthGuard)
  async resubmitPost(
    @Param() params: RouteParams,
    @Body() body: InputBody = {},
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.resubmitPost(params, body, user));
  }

  @Get(':id/moderation-history')
  @UseGuards(JwtAuthGuard)
  async getModerationHistory(
    @Param() params: RouteParams,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return sendResult(response, await this.service.getModerationHistory(params, user));
  }

  @Post(':id/approve')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async approvePost(
    @Param() params: RouteParams,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.approvePost(params, body, user));
  }

  @Post(':id/reject')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async rejectPost(
    @Param() params: RouteParams,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.rejectPost(params, body, user));
  }

  @Patch(':id/emergency-visibility')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async setEmergencyVisibility(
    @Param() params: RouteParams,
    @Body() body: InputBody = {},
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.setEmergencyVisibility(params, body, user));
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async updatePostStatus(
    @Param() params: RouteParams,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.updatePostStatus(params, body, user));
  }
}
