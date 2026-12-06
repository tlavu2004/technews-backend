import { randomUUID } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import cloudinary from 'cloudinary';
import mongoose from 'mongoose';
import { AuthenticatedUser, InputBody, reply } from '../common/http.js';
import { avatarFolder } from '../common/media-paths.js';
import AvatarUpload from '../models/avatarUploadModel.js';
import User from '../models/userModel.js';

const maxBytes = 5 * 1024 * 1024;
const types = new Set(['image/jpeg', 'image/png', 'image/webp']);
const formats = ['jpg', 'png', 'webp'];
const grantDuration = 10 * 60 * 1000;
const cleanupDelay = 65 * 60 * 1000;

@Injectable()
export class AvatarService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AvatarService.name);
  private timer?: NodeJS.Timeout;
  private cleanup?: Promise<void>;

  onModuleInit() {
    if (!cloudinary.v2.config().api_secret) return;
    this.timer = setInterval(() => {
      if (this.cleanup) return;
      this.cleanup = this.cleanupExpired().catch(() => {
        this.logger.warn('Avatar cleanup will retry on the next run');
      }).finally(() => { this.cleanup = undefined; });
    }, 5 * 60 * 1000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.cleanup;
  }

  async sign(body: InputBody, user: AuthenticatedUser) {
    if (!types.has(body.contentType)) {
      return reply(400, { success: false, code: 'AVATAR_TYPE', message: 'Choose a JPEG, PNG or WebP image' });
    }
    if (!Number.isSafeInteger(body.sizeBytes) || body.sizeBytes < 1 || body.sizeBytes > maxBytes) {
      return reply(400, { success: false, code: 'AVATAR_SIZE', message: 'Choose an image up to 5 MiB' });
    }

    const { cloud_name, api_key, api_secret } = cloudinary.v2.config();
    if (!cloud_name || !api_key || !api_secret) {
      return reply(503, { success: false, code: 'AVATAR_UNAVAILABLE', message: 'Avatar upload is unavailable' });
    }
    const now = Date.now();
    const folder = avatarFolder(user._id);
    const publicId = folder + '/' + randomUUID();
    const expiresAt = new Date(now + grantDuration);
    const fields = {
      timestamp: Math.floor(now / 1000),
      public_id: publicId,
      asset_folder: folder,
      allowed_formats: formats.join(','),
      overwrite: 'false',
    };
    const signature = cloudinary.v2.utils.api_sign_request(fields, api_secret);
    await AvatarUpload.create({ publicId, userId: user._id, expiresAt, cleanupAt: new Date(now + cleanupDelay) });
    return reply(200, {
      success: true,
      data: {
        publicId, expiresAt,
        uploadUrl: 'https://api.cloudinary.com/v1_1/' + cloud_name + '/image/upload',
        fields: { ...fields, api_key, signature },
      },
    });
  }

  async saveProfile(user: AuthenticatedUser, body: InputBody) {
    const { publicId, version } = body.avatarUpload ?? {};
    if (typeof publicId !== 'string' || !Number.isSafeInteger(version) || version < 1) {
      return reply(400, { success: false, code: 'AVATAR_INPUT', message: 'Invalid avatar upload confirmation' });
    }
    const key = { publicId, userId: user._id, state: 'pending' };
    const pending = await AvatarUpload.findOne(key);
    if (!pending || pending.expiresAt <= new Date()) return this.expired();

    let asset: { public_id: string; version: number; bytes: number; format: string; resource_type: string; type: string };
    try {
      asset = await cloudinary.v2.api.resource(publicId, { resource_type: 'image', type: 'upload' });
    } catch (error) {
      const details = error as { http_code?: number; error?: { http_code?: number } };
      if ((details?.http_code ?? details?.error?.http_code) === 404) {
        return reply(409, { success: false, code: 'AVATAR_NOT_UPLOADED', message: 'The uploaded image could not be found' });
      }
      return reply(502, { success: false, code: 'AVATAR_VERIFY_FAILED', message: 'Could not verify the uploaded image' });
    }
    if (asset.public_id !== publicId || asset.version !== version ||
        asset.resource_type !== 'image' || asset.type !== 'upload' || !formats.includes(asset.format) ||
        !Number.isSafeInteger(asset.bytes) || asset.bytes < 1 || asset.bytes > maxBytes) {
      return reply(400, { success: false, code: 'AVATAR_ASSET_INVALID', message: 'The uploaded image does not match the allowed avatar requirements' });
    }

    const avatar = cloudinary.v2.url(publicId, { secure: true, version: asset.version, format: asset.format });
    return mongoose.connection.transaction(async session => {
      const consumed = await AvatarUpload.updateOne(
        { ...key, expiresAt: { $gt: new Date() } },
        { $set: { state: 'attached' } }, { session },
      );
      if (!consumed.modifiedCount) return this.expired();
      const current = await User.findById(user._id).select('+avatarPublicId').session(session);
      if (!current) throw new Error('Avatar profile no longer exists');
      const fields: Record<string, string | Date> = {
        'profile.avatar': avatar, avatarPublicId: publicId, updatedAt: new Date(),
      };
      if (typeof body.username === 'string') fields.username = body.username;
      if (typeof body.email === 'string') fields.email = body.email;
      if (typeof body.profile?.name === 'string') fields['profile.name'] = body.profile.name;
      if (typeof body.profile?.bio === 'string') fields['profile.bio'] = body.profile.bio;
      const updated = await User.findByIdAndUpdate(user._id, { $set: fields }, { new: true, session });
      if (!updated) throw new Error('Avatar profile no longer exists');
      if (current.avatarPublicId) {
        await AvatarUpload.updateOne(
          { publicId: current.avatarPublicId, userId: user._id, state: 'attached' },
          { $set: { state: 'obsolete' } }, { session },
        );
      }
      return reply(200, { success: true, data: updated });
    });
  }

  private expired() {
    return reply(409, { success: false, code: 'AVATAR_UPLOAD_EXPIRED', message: 'Request a new avatar upload and try again' });
  }

  private async cleanupExpired() {
    const candidates = await AvatarUpload.find({
      state: { $in: ['pending', 'obsolete'] }, cleanupAt: { $lte: new Date() },
    }).sort({ cleanupAt: 1 }).limit(25);
    for (const asset of candidates) {
      try {
        if (await User.exists({ avatarPublicId: asset.publicId })) continue;
        const result = await cloudinary.v2.uploader.destroy(asset.publicId, { invalidate: true });
        if (!['ok', 'not found'].includes(result.result)) throw new Error('Provider did not delete image');
        await AvatarUpload.deleteOne({ _id: asset._id, state: asset.state });
      } catch {
        await AvatarUpload.updateOne({ _id: asset._id, state: asset.state },
          { $set: { cleanupAt: new Date(Date.now() + 15 * 60 * 1000) } });
      }
    }
  }
}
