import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, NestExpressApplication } from '@nestjs/platform-express';
import cloudinary from 'cloudinary';
import mongoose from 'mongoose';
import { AppModule } from './app.module.js';
import { cloudinaryMediaRoot } from './modules/media/config/media-paths.js';
import getMongoDbConfig from './mongodb-config.cjs';

export async function createApp() {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is required');
  }
  cloudinaryMediaRoot();
  cloudinary.v2.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });

  const { url, databaseName } = getMongoDbConfig();
  await mongoose.connect(url, {
    dbName: databaseName,
  });

  try {
    const app = await NestFactory.create<NestExpressApplication>(
      AppModule, new ExpressAdapter(), { abortOnError: false },
    );
    app.set('query parser', 'extended');
    app.setGlobalPrefix('api/v1');
    app.enableCors();
    return app;
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }
}
