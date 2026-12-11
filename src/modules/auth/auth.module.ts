import { Module } from '@nestjs/common';
import { AuthController } from './controllers/auth.controller.js';
import { AuthService } from './services/auth.service.js';
import { PasswordResetMailer } from './services/send-email.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, PasswordResetMailer],
})
export class AuthModule {}
