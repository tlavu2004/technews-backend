import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  publicId: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  state: { type: String, enum: ['pending', 'attached', 'obsolete'], default: 'pending', required: true },
  expiresAt: { type: Date, required: true },
  cleanupAt: { type: Date, required: true },
});
schema.index({ state: 1, cleanupAt: 1 });

export default mongoose.model('AvatarUpload', schema);
