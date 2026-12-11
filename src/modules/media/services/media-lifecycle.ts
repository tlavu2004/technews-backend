import type { ClientSession, Types } from 'mongoose';
import MediaSettings from '../models/media-settings.model.js';
import Media from '../models/avatar-upload.model.js';

export async function retentionDeadline(now: Date, session?: ClientSession) {
  const query = MediaSettings.findById('media').select('retentionDays');
  if (session) query.session(session);
  const settings = await query;
  return new Date(now.getTime() + (settings?.retentionDays ?? 30) * 86_400_000);
}

type PostImages = { content?: string; thumbnail?: string; revision?: PostImages };

export async function syncPostImages(postId: Types.ObjectId, post: PostImages | null, session: ClientSession) {
  const urls = new Set<string>();
  for (const copy of [post, post?.revision]) {
    if (copy?.thumbnail) urls.add(copy.thumbnail);
    for (const url of copy?.content?.match(/https:\/\/res\.cloudinary\.com\/[^\s"'<>]+/g) ?? []) {
      urls.add(url.replace(/&amp;/g, '&'));
    }
  }
  const assets = await Media.find({
    $or: [{ postIds: postId }, { url: { $in: [...urls] } }],
  }).session(session);
  for (const asset of assets) {
    const referenced = asset.url && urls.has(asset.url);
    if (referenced) {
      if (asset.state === 'purging' || asset.state === 'purged') {
        throw new Error('An image has expired. Upload it again before saving.');
      }
      if (!asset.postIds.some(id => id.equals(postId))) asset.postIds.push(postId);
      if (asset.kind !== 'avatar') {
        asset.state = 'attached';
        asset.deletedAt = undefined;
        asset.purgeAfter = undefined;
      }
    } else {
      asset.postIds = asset.postIds.filter(id => !id.equals(postId));
      if (!asset.postIds.length && asset.state === 'attached' && asset.kind !== 'avatar') {
        const now = new Date();
        asset.state = 'deleted';
        asset.deletedAt = now;
        asset.purgeAfter = await retentionDeadline(now, session);
        asset.cleanupAt = asset.purgeAfter;
      }
    }
    await asset.save({ session });
  }
}
