import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, NestExpressApplication } from '@nestjs/platform-express';
import cloudinary from 'cloudinary';
import mongoose from 'mongoose';
import { AppModule } from './app.module.js';

export async function createApp() {
  if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
    throw new Error('MONGODB_URI and JWT_SECRET are required');
  }
  cloudinary.v2.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });

  await mongoose.connect(process.env.MONGODB_URI, {
    dbName: process.env.MONGODB_DATABASE_NAME || undefined,
  });

  try {
    const app = await NestFactory.create<NestExpressApplication>(
      AppModule, new ExpressAdapter(), { abortOnError: false },
    );
    app.set('query parser', 'extended');
    app.setGlobalPrefix('api');
    app.enableCors();
    return app;
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }
}
