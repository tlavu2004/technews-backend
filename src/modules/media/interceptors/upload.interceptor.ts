import { CallHandler, ExecutionContext, HttpException, mixin, NestInterceptor } from '@nestjs/common';
import cloudinary from 'cloudinary';
import type { Response } from 'express';
import multer from 'multer';
import { pipeline } from 'node:stream';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { reply, AuthenticatedRequest, UploadedImage } from '../../../common/http.js';
import Media from '../models/avatar-upload.model.js';
import { avatarFolder, postImageFolder } from '../config/media-paths.js';

const allowedTypes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/gif']);

type UploadField = 'upload' | 'image' | 'thumbnail';

export function CloudinaryImageInterceptor(field: UploadField) {
  const upload = createUpload(field);
  class ImageInterceptor implements NestInterceptor {
    async intercept(context: ExecutionContext, next: CallHandler) {
      const http = context.switchToHttp();
      const request = http.getRequest<AuthenticatedRequest>();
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

function createUpload(field: UploadField) {
  const storage: multer.StorageEngine = {
    _handleFile(request: AuthenticatedRequest, file, done) {
      if (field === 'upload' && !request.user) {
        return done(new HttpException({ success: false, message: 'Sign in to upload an avatar' }, 401));
      }
      const folder = field === 'upload' && request.user
        ? avatarFolder(request.user._id)
        : postImageFolder(field === 'thumbnail' ? 'thumbnail' : 'inline');
      const extension = path.extname(file.originalname).toLowerCase();
      const format = extension === '.png' || extension === '.gif' ? extension.slice(1) : 'jpg';
      let settled = false;

      const stream = cloudinary.v2.uploader.upload_stream({
        asset_folder: folder,
        format,
        public_id: folder + '/' + randomUUID(),
        overwrite: false,
      }, (error, result) => {
        if (settled) {
          if (result?.public_id) {
            void cloudinary.v2.uploader.destroy(result.public_id, { invalidate: true })
              .catch(() => console.error('Could not remove an interrupted Cloudinary upload', result.public_id));
          }
          return;
        }
        settled = true;
        if (error || !result) return done(error ?? new Error('Cloudinary returned no image'));
        const complete = () => done(null, { path: result.secure_url, filename: result.public_id, size: result.bytes });
        if (field === 'upload') return complete();
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
        void Media.create({
          kind: field === 'thumbnail' ? 'thumbnail' : 'inline',
          publicId: result.public_id, url: result.secure_url,
          userId: request.user?._id, expiresAt, cleanupAt: expiresAt,
        }).then(complete, error => {
          void cloudinary.v2.uploader.destroy(result.public_id, { invalidate: true }).catch(() => {});
          done(error);
        });
      });

      pipeline(file.stream, stream, (error) => {
        if (!error || settled) return;
        settled = true;
        done(error);
      });
    },

    _removeFile(_request, file, done) {
      if (!file.filename || field !== 'upload') return done(null);
      void cloudinary.v2.uploader.destroy(file.filename, { invalidate: true }).then(
        (result) => {
          done(['ok', 'not found'].includes(result.result) ? null : new Error('Cloudinary image removal failed'));
        },
        (error) => done(error),
      );
    },
  };

  return multer({
    storage,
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
}

export function imageUploadResult(file: UploadedImage | undefined) {
  return file
    ? reply(200, { success: true, url: file.path })
    : reply(400, { success: false, message: 'No file uploaded' });
}
