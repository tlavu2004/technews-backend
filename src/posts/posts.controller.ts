import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { sendResult, InputBody, RouteParams, QueryParams, CurrentUser, AuthenticatedUser, UploadedImage } from '../common/http.js';
import { JwtAuthGuard, PostAuthorGuard, AdminOrManagerGuard } from '../common/auth.guards.js';
import { CloudinaryImageInterceptor, imageUploadResult } from '../common/upload.interceptor.js';
import { PostsService } from './posts.service.js';

@Controller('posts')
export class PostsController {
  constructor(@Inject(PostsService) private readonly service: PostsService) {}

  @Post('search')
  async searchPosts(
    @Query() query: QueryParams,
    @Body() body: InputBody,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.searchPosts(query, body));
  }

  @Get()
  async getPosts(
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getPosts());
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
    @Body() body: InputBody,
    @UploadedFile() file: UploadedImage | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.createPost(body, file, user));
  }

  @Delete()
  @UseGuards(JwtAuthGuard)
  async deleteMultiplePosts(
    @Body() body: InputBody,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.deleteMultiplePosts(body));
  }

  @Get('pending')
  async getPendingPosts(
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getPendingPosts());
  }

  @Get('metrics')
  async getDashBoardMetrics(
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getDashBoardMetrics());
  }

  @Get(':id')
  async getPostById(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getPostById(params));
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, PostAuthorGuard)
  @UseInterceptors(CloudinaryImageInterceptor('thumbnail'))
  async updatePost(
    @Param() params: RouteParams,
    @Body() body: InputBody,
    @UploadedFile() file: UploadedImage | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.updatePost(params, body, file));
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  async deletePost(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.deletePost(params));
  }

  @Get(':id/comments')
  async getPostComments(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getPostComments(params));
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

  @Post(':id/approve')
  @UseGuards(JwtAuthGuard)
  async approvePost(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.approvePost(params));
  }

  @Post(':id/reject')
  @UseGuards(JwtAuthGuard)
  async rejectPost(
    @Param() params: RouteParams,
    @Body() body: InputBody,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.rejectPost(params, body));
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async updatePostStatus(
    @Param() params: RouteParams,
    @Body() body: InputBody,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.updatePostStatus(params, body));
  }
}
