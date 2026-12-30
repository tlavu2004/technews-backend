import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { sendResult, InputBody, RouteParams } from '../../../common/http.js';
import { AdminOrManagerGuard, JwtAuthGuard } from '../../../common/auth.guards.js';
import { TagsService } from '../services/tags.service.js';

@Controller('tags')
export class TagsController {
  constructor(@Inject(TagsService) private readonly service: TagsService) {}

  @Get()
  async getTags(
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getTags());
  }

  @Get('manage')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async getManagedTags(@Res({ passthrough: true }) response: Response) {
    return sendResult(response, await this.service.getTags(true));
  }

  @Post()
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async createTag(
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.createTag(body));
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async updateTag(
    @Param() params: RouteParams,
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.updateTag(params, body));
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async deleteTag(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.deleteTag(params));
  }
}
