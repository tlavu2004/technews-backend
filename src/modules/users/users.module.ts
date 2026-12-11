import { Module } from '@nestjs/common';
import { UsersController } from './controllers/users.controller.js';
import { AvatarService } from './services/avatar.service.js';
import { UsersService } from './services/users.service.js';

@Module({
  controllers: [UsersController],
  providers: [UsersService, AvatarService],
})
export class UsersModule {}
