import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { sendResult, InputBody, RouteParams } from '../../../common/http.js';
import { AdminOrManagerGuard, JwtAuthGuard } from '../../../common/auth.guards.js';
import { CategoriesService } from '../services/categories.service.js';

@Controller('categories')
export class CategoriesController {
  constructor(@Inject(CategoriesService) private readonly service: CategoriesService) {}

  @Get()
  async getCategories(
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.getCategories());
  }

  @Get('manage')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async getManagedCategories(@Res({ passthrough: true }) response: Response) {
    return sendResult(response, await this.service.getCategories(true));
  }

  @Post()
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async createCategory(
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.createCategory(body));
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async updateCategory(
    @Param() params: RouteParams,
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.updateCategory(params, body));
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, AdminOrManagerGuard)
  async deleteCategory(
    @Param() params: RouteParams,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.deleteCategory(params));
  }
}
