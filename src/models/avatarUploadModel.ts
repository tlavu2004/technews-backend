import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  publicId: { type: String, required: true, unique: true },
  userId: mongoose.Schema.Types.ObjectId,
  kind: { type: String, enum: ['avatar', 'thumbnail', 'inline'], default: 'avatar' },
  url: { type: String, index: true },
  postIds: { type: [mongoose.Schema.Types.ObjectId], index: true },
  deletedAt: Date,
  purgeAfter: Date,
  leaseId: String,
  purgedAt: Date,
  state: { type: String, enum: ['pending', 'attached', 'obsolete', 'deleted', 'purging', 'purged'], default: 'pending', required: true },
  expiresAt: { type: Date, required: true },
  cleanupAt: { type: Date, required: true },
});
schema.index({ state: 1, cleanupAt: 1 });

export default mongoose.model('AvatarUpload', schema);
