import { Module } from '@nestjs/common';
import { CommentsController } from './controllers/comments.controller.js';
import { CommentsService } from './services/comments.service.js';

@Module({
  controllers: [CommentsController],
  providers: [CommentsService],
})
export class CommentsModule {}
