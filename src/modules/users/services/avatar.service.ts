import { randomUUID } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import cloudinary from 'cloudinary';
import mongoose from 'mongoose';
import { AuthenticatedUser, InputBody, reply } from '../../../common/http.js';
import { avatarFolder } from '../../media/config/media-paths.js';
import AvatarUpload from '../../media/models/avatar-upload.model.js';
import MediaSettings from '../../media/models/media-settings.model.js';
import { retentionDeadline } from '../../media/services/media-lifecycle.js';
import User from '../models/user.model.js';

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
        { $set: { state: 'attached', url: avatar } }, { session },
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
      return reply(200, { success: true, data: updated });
    });
  }

  async list(user: AuthenticatedUser) {
    const items = await AvatarUpload.find({
      userId: user._id, kind: { $nin: ['thumbnail', 'inline'] },
      state: { $in: ['attached', 'obsolete', 'deleted', 'purging'] }, url: { $exists: true },
    }).sort({ _id: -1 }).select('publicId url state purgeAfter');
    const profile = await User.findById(user._id).select('+avatarPublicId profile.avatar');
    return reply(200, {
      success: true,
      data: items.map(item => ({
        id: item._id, url: item.url,
        active: profile?.avatarPublicId === item.publicId || profile?.profile?.avatar === item.url,
        state: item.state === 'obsolete' ? 'available' : item.state === 'attached' ? 'available' : item.state,
        purgeAfter: item.purgeAfter,
      })),
    });
  }

  async change(user: AuthenticatedUser, body: InputBody) {
    const { action, id } = body;
    if (!['use', 'default', 'delete', 'restore', 'purge'].includes(action) ||
        (action !== 'default' && !mongoose.isObjectIdOrHexString(id))) {
      return reply(400, { success: false, message: 'Invalid avatar action' });
    }
    return mongoose.connection.transaction(async session => {
      const profile = await User.findById(user._id).select('+avatarPublicId').session(session);
      if (!profile) return reply(404, { success: false, message: 'Profile not found' });
      if (action === 'default') {
        const data = await User.findByIdAndUpdate(user._id, {
          $set: { 'profile.avatar': '', updatedAt: new Date() }, $unset: { avatarPublicId: 1 },
        }, { session, new: true });
        return reply(200, { success: true, data });
      }
      const asset = await AvatarUpload.findOne({
        _id: id, userId: user._id, kind: { $nin: ['thumbnail', 'inline'] }, url: { $exists: true },
      }).session(session);
      if (!asset) return reply(404, { success: false, message: 'Avatar not found' });
      const now = new Date();
      if (asset.state === 'purging' || asset.state === 'purged' ||
          (asset.state === 'deleted' && asset.purgeAfter && asset.purgeAfter <= now && action !== 'purge')) {
        return reply(409, { success: false, message: 'This avatar is no longer available' });
      }
      if (action === 'use' && ['attached', 'obsolete'].includes(asset.state)) {
        asset.state = 'attached';
        await asset.updateOne({ $set: { state: 'attached' }, $inc: { __v: 1 } }, { session });
        const data = await User.findByIdAndUpdate(user._id, {
          $set: { 'profile.avatar': asset.url, avatarPublicId: asset.publicId, updatedAt: now },
        }, { session, new: true });
        return reply(200, { success: true, data });
      }
      if (action === 'restore' && asset.state === 'deleted') {
        asset.state = 'attached';
        asset.deletedAt = undefined;
        asset.purgeAfter = undefined;
        await asset.save({ session });
        return reply(200, { success: true, data: profile });
      }
      if ((action === 'delete' && ['attached', 'obsolete'].includes(asset.state)) ||
          (action === 'purge' && ['attached', 'obsolete', 'deleted'].includes(asset.state))) {
        if (profile.avatarPublicId === asset.publicId || profile.profile?.avatar === asset.url) {
          return reply(409, { success: false, message: 'Choose another profile picture before deleting this one' });
        }
        if (action === 'purge' && asset.postIds.length) {
          return reply(409, { success: false, message: 'This picture is still used in a post' });
        }
        asset.deletedAt ??= now;
        asset.purgeAfter = action === 'purge' ? now : await retentionDeadline(now, session);
        asset.state = 'deleted';
        asset.cleanupAt = asset.purgeAfter;
        await asset.save({ session });
        return reply(200, { success: true, data: profile });
      }
      return reply(409, { success: false, message: 'This action is unavailable for the current avatar state' });
    });
  }

  async settings() {
    const settings = await MediaSettings.findById('media');
    return reply(200, { success: true, data: {
      retentionDays: settings?.retentionDays ?? 30, history: settings?.history ?? [],
    } });
  }

  async clearSettingsHistory() {
    await MediaSettings.updateOne({ _id: 'media', 'history.1': { $exists: true } }, [
      { $set: { history: { $slice: ['$history', -1] } } },
    ]);
    return this.settings();
  }

  async updateSettings(body: InputBody, user: AuthenticatedUser) {
    const days = body.retentionDays;
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      return reply(400, { success: false, message: 'Choose a whole number from 1 to 365 days' });
    }
    await MediaSettings.findOneAndUpdate({ _id: 'media' }, [{
      $set: {
        retentionDays: days,
        history: {
          $cond: [
            { $eq: [{ $ifNull: ['$retentionDays', 30] }, days] },
            { $ifNull: ['$history', []] },
            { $concatArrays: [{ $ifNull: ['$history', []] }, [{
              previousDays: { $ifNull: ['$retentionDays', 30] },
              retentionDays: days, actorId: user._id, at: '$$NOW',
            }]] },
          ],
        },
      },
    }], { upsert: true });
    return this.settings();
  }

  private expired() {
    return reply(409, { success: false, code: 'AVATAR_UPLOAD_EXPIRED', message: 'Request a new avatar upload and try again' });
  }

  private async cleanupExpired() {
    for (let index = 0; index < 25; index++) {
      const now = new Date();
      const leaseId = randomUUID();
      const asset = await AvatarUpload.findOneAndUpdate({
        state: { $in: ['pending', 'obsolete', 'deleted', 'purging'] },
        cleanupAt: { $lte: now }, 'postIds.0': { $exists: false },
      }, { $set: { state: 'purging', leaseId, cleanupAt: new Date(now.getTime() + 15 * 60 * 1000) } },
      { new: true, sort: { cleanupAt: 1 } });
      if (!asset) return;
      try {
        const current = await User.exists({ $or: [
          { avatarPublicId: asset.publicId }, ...(asset.url ? [{ 'profile.avatar': asset.url }] : []),
        ] });
        if (current) {
          await AvatarUpload.updateOne({ _id: asset._id, leaseId }, { $set: { state: 'attached' }, $unset: { leaseId: 1 } });
          continue;
        }
        const result = await cloudinary.v2.uploader.destroy(asset.publicId, { invalidate: true });
        if (!['ok', 'not found'].includes(result.result)) throw new Error('Provider did not delete image');
        await AvatarUpload.updateOne({ _id: asset._id, leaseId }, {
          $set: { state: 'purged', purgedAt: new Date() }, $unset: { leaseId: 1 },
        });
      } catch {
        this.logger.warn('Media cleanup will retry after the lease expires');
      }
    }
  }
}
