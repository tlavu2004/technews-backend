import mongoose from "mongoose";

const profileSchema = new mongoose.Schema({
  name: { type: String, required: true },
  avatar: { type: String, required: true },
  bio: { type: String, required: true }
});

const passwordResetSchema = new mongoose.Schema({
  nonce: { type: String, required: true },
  digest: { type: String, required: true },
  issuedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  attempts: { type: Number, required: true },
}, { _id: false });

const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  tokenVersion: { type: Number, default: 0 },
  passwordReset: { type: passwordResetSchema, select: false },
  role: { type: String, enum: ['USER', 'MANAGER', 'ADMIN'], default: 'USER' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
  lastLogin: { type: Date },
  bookmarkedPosts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Post' }],
  upvotedPosts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Post' }],
  downvotedPosts: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Post' }],
  profile: profileSchema,
  avatarPublicId: { type: String, select: false, sparse: true, index: true },
  isBanned: { type: Boolean, default: false },
  followers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  following: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }]
});

userSchema.set('toJSON', {
  transform(_document, result) {
    delete result.passwordHash;
    delete result.tokenVersion;
    delete result.passwordReset;
    delete result.avatarPublicId;
    return result;
  },
});

const User = mongoose.model("User", userSchema);

export default User;