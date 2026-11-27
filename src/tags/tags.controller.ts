import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { sendResult, InputBody, RouteParams } from '../common/http.js';
import { JwtAuthGuard } from '../common/auth.guards.js';
import { TagsService } from './tags.service.js';

@Controller('tags')
export class TagsController {
  constructor(@Inject(TagsService) private readonly service: TagsService) {}

  @Get()
  async getTags(
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getTags());
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  async createTag(
    @Body() body: InputBody,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.createTag(body));
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard)
  async updateTag(
    @Param() params: RouteParams,
    @Body() body: InputBody,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.updateTag(params, body));
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  async deleteTag(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.deleteTag(params));
  }
}
