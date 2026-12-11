import mongoose from 'mongoose';
import { Module, OnApplicationShutdown } from '@nestjs/common';
import { AuthModule } from './modules/auth/auth.module.js';
import { CategoriesModule } from './modules/categories/categories.module.js';
import { CommentsModule } from './modules/comments/comments.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { PostsModule } from './modules/posts/posts.module.js';
import { TagsModule } from './modules/tags/tags.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({
  imports: [AuthModule, CategoriesModule, CommentsModule, NotificationsModule, PostsModule, TagsModule, UsersModule],
})
export class AppModule implements OnApplicationShutdown {
  async onApplicationShutdown() {
    await mongoose.disconnect();
  }
}
