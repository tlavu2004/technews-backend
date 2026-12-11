import { Body, Controller, Get, Inject, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { sendResult, InputBody, CurrentUser, AuthenticatedUser } from '../../../common/http.js';
import { CheckTokenHeaderGuard, JwtAuthGuard } from '../../../common/auth.guards.js';
import { AuthService } from '../services/auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly service: AuthService) {}

  @Post('sign-up')
  async signup(
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.signup(body));
  }

  @Post('sign-in')
  async signin(
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.signin(body));
  }

  @Post('forgot-password')
  async forgotPassword(
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.forgotPassword(body));
  }

  @Post('reset-password')
  async resetPassword(
    @Body() body: InputBody = {},
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.resetPassword(body));
  }

  @Get('check-token')
  @UseGuards(JwtAuthGuard, CheckTokenHeaderGuard)
  async checkToken(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    return sendResult(response, await this.service.checkToken(user));
  }
}
