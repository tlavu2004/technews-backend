import mongoose from "mongoose";

const moderationEntry = new mongoose.Schema({
  action: { type: String, required: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, required: true },
  actorUsername: { type: String, required: true },
  at: { type: Date, required: true },
  round: { type: Number, required: true },
  reason: String,
}, { _id: false });

const postSchema = new mongoose.Schema({
  title: { type: String, required: true },
  thumbnail: { type: String, required: true },
  thumbnailPublicId: { type: String, select: false, index: true, sparse: true },
  content: { type: String, required: true },
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true }, // Thêm categoryId
  tagsId: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag' }], // Thêm tagsId
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
  upvotesCount: { type: Number, default: 0 },
  downvotesCount: { type: Number, default: 0 },
  upvotedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  downvotedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  totalCommentsCount: { type: Number, default: 0 },
  bookmarkedByAccountId: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Account' }],
  status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING' },
  reviewRound: { type: Number, default: 1 },
  moderationHistory: { type: [moderationEntry], select: false },
  rejectionReason: { type: String },
  isDeleted: { type: Boolean, default: false },
  views: { type: Number, default: 0 }
});


postSchema.set('toJSON', {
  transform(_document, result) {
    delete result.thumbnailPublicId;
    return result;
  },
});

const Post = mongoose.model("Post", postSchema);

export default Post;