import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordResetMailer } from './send-email.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, PasswordResetMailer],
})
export class AuthModule {}
