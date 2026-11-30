import { CallHandler, ExecutionContext, HttpException, mixin, NestInterceptor } from '@nestjs/common';
import cloudinary from 'cloudinary';
import type { Request, Response } from 'express';
import multer from 'multer';
import { CloudinaryStorage } from 'multer-storage-cloudinary';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { reply, UploadedImage } from './http.js';

const allowedTypes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/gif']);

export function CloudinaryImageInterceptor(field: string) {
  class ImageInterceptor implements NestInterceptor {
    async intercept(context: ExecutionContext, next: CallHandler) {
      const http = context.switchToHttp();
      const request = http.getRequest<Request>();
      const response = http.getResponse<Response>();
      await new Promise<void>((resolve, reject) => {
        upload.single(field)(request, response, (error) => {
          if (!error) return resolve();
          if (error instanceof HttpException) return reject(error);
          if (error instanceof multer.MulterError) {
            return reject(new HttpException({ success: false, message: error.message }, 500));
          }
          return reject(new HttpException({ success: false, message: 'Image upload failed' }, 500));
        });
      });
      return next.handle();
    }
  }
  return mixin(ImageInterceptor);
}

const upload = multer({
  storage: new CloudinaryStorage({
    cloudinary: cloudinary.v2,
    params: (_request, file) => {
      const extension = path.extname(file.originalname);
      const format = extension.toLowerCase();
      return {
        folder: 'TechNew/Blog',
        format: format === '.png' || format === '.gif' ? format.slice(1) : 'jpg',
        public_id: randomUUID(),
        overwrite: false,
      };
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 * 1024 },
  fileFilter: (_request, file, callback) => {
    if (!allowedTypes.has(file.mimetype)) {
      return callback(new HttpException({
        success: false,
        message: 'Invalid file type. Only jpg, png, and gif files are allowed.',
      }, 400));
    }
    callback(null, true);
  },
});

export function imageUploadResult(file: UploadedImage | undefined) {
  return file
    ? reply(200, { success: true, url: file.path })
    : reply(400, { success: false, message: 'No file uploaded' });
}
