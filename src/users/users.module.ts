import { Module } from '@nestjs/common';
import { UsersController } from './users.controller.js';
import { AvatarService } from './avatar.service.js';
import { UsersService } from './users.service.js';

@Module({
  controllers: [UsersController],
  providers: [UsersService, AvatarService],
})
export class UsersModule {}
