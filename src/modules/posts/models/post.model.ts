import mongoose from "mongoose";

const moderationEntry = new mongoose.Schema({
  action: { type: String, required: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, required: true },
  actorUsername: { type: String, required: true },
  at: { type: Date, required: true },
  round: { type: Number, required: true },
  reason: String,
  revisionId: mongoose.Schema.Types.ObjectId,
}, { _id: false });

const revisionSchema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, required: true },
  title: { type: String, required: true },
  content: { type: String, required: true },
  thumbnail: { type: String, required: true },
  thumbnailPublicId: String,
  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
  tagsId: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag' }],
  editorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['PENDING', 'REJECTED'], required: true },
  rejectionReason: String,
});

const postSchema = new mongoose.Schema({
  title: { type: String, required: true },
  thumbnail: { type: String, required: true },
  thumbnailPublicId: { type: String, select: false, index: true, sparse: true },
  content: { type: String, required: true },
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true }, // Thêm categoryId
  tagsId: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag' }], // Thêm tagsId
  publishedAt: Date,
  submissionVersion: String,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
  upvotesCount: { type: Number, default: 0 },
  downvotesCount: { type: Number, default: 0 },
  upvotedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  downvotedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  totalCommentsCount: { type: Number, default: 0 },
  bookmarkedByAccountId: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Account' }],
  status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING' },
  revision: { type: revisionSchema, select: false },
  reviewRound: { type: Number, default: 1 },
  moderationHistory: { type: [moderationEntry], select: false },
  rejectionReason: { type: String },
  isHidden: { type: Boolean, default: false },
  isDeleted: { type: Boolean, default: false },
  views: { type: Number, default: 0 }
});


postSchema.set('toJSON', {
  transform(_document, result) {
    delete result.thumbnailPublicId;
    delete result.revision;
    return result;
  },
});

postSchema.index({ status: 1, createdAt: -1, _id: -1 });

const Post = mongoose.model("Post", postSchema);

export const publicPostFilter = {
  status: 'APPROVED',
  isDeleted: { $ne: true },
  isHidden: { $ne: true },
};

export default Post;
