import mongoose from 'mongoose';
import { Injectable } from '@nestjs/common';
import { reply, InputBody, AuthenticatedUser, RouteParams } from '../../../common/http.js';
import Comment from "../models/comment.model.js";
import Post, { publicPostFilter } from "../../posts/models/post.model.js";
import { notifyRecipient } from '../../notifications/events/notification-events.js';
import Notification from "../../notifications/models/notification.model.js";

@Injectable()
export class CommentsService {
  async getComments() {
    try {
      const comments = await Comment.aggregate([
        { $lookup: {
          from: Post.collection.name,
          localField: 'postId',
          foreignField: '_id',
          pipeline: [
            { $match: publicPostFilter },
            { $project: { _id: 1 } },
          ],
          as: 'publishedPost',
        } },
        { $match: { 'publishedPost.0': { $exists: true } } },
        { $unset: 'publishedPost' },
      ]);
      return reply(200, { success: true, data: comments });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async createComment(body: InputBody, user: AuthenticatedUser) {
    const { content, postId } = body;
    if (typeof content !== 'string' || !content.trim() || !mongoose.isObjectIdOrHexString(postId)) {
      return reply(400, { success: false, message: 'Content and a valid post ID are required' });
    }

    try {
      const result = await mongoose.connection.transaction(async (session) => {
        const post = await Post.findOneAndUpdate(
          { _id: postId, ...publicPostFilter },
          { $inc: { totalCommentsCount: 1 } },
          { session },
        );
        if (!post) return reply(404, { success: false, message: 'Post not found' });

        const comment = new Comment({ content, authorId: user._id, postId: post._id });
        await comment.save({ session });

        if (!post.authorId.equals(user._id)) {
          await new Notification({
            userId: post.authorId,
            commentId: comment._id,
            message: `User ${user.username} commented on your post.`,
            type: 'COMMENT',
            url: `/post/${post._id}`,
          }).save({ session });
        }

        await comment.populate({ path: 'authorId', select: 'profile', options: { session } });
        return { ...reply(201, { success: true, data: comment }), recipient: post.authorId.equals(user._id) ? undefined : post.authorId };
      });
      if ('recipient' in result && result.recipient) notifyRecipient(result.recipient);
      return result;
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async updateComment(params: RouteParams, body: InputBody, user: AuthenticatedUser) {
    const { id } = params;
    const { content } = body;
    if (!mongoose.isObjectIdOrHexString(id)) return this.commentNotFound();
    if (typeof content !== 'string' || !content.trim()) {
      return reply(400, { success: false, message: 'Content is required' });
    }

    try {
      const data = await Comment.findOneAndUpdate(
        { _id: id, authorId: user._id },
        { content, updatedAt: new Date() },
        { new: true, runValidators: true },
      );
      return data ? reply(200, { success: true, data }) : this.commentNotFound();
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async deleteComment(params: RouteParams, user: AuthenticatedUser) {
    const { id } = params;
    if (!mongoose.isObjectIdOrHexString(id)) return this.commentNotFound();
    const filter = user.role === 'USER' ? { _id: id, authorId: user._id } : { _id: id };

    try {
      const result = await mongoose.connection.transaction(async (session) => {
        const comment = await Comment.findOneAndDelete(filter, { session });
        if (!comment) return this.commentNotFound();

        const totalCommentsCount = await Comment.countDocuments({ postId: comment.postId }).session(session);
        await Post.updateOne({ _id: comment.postId }, { totalCommentsCount }, { session });
        const recipients = await Notification.distinct("userId", { commentId: comment._id }).session(session);
        await Notification.deleteMany({ commentId: comment._id }, { session });

        return { ...reply(200, { success: true, message: 'Comment deleted' }), recipients };
      });
      if ('recipients' in result) result.recipients.forEach(notifyRecipient);
      return result;
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  private commentNotFound() {
    return reply(404, { success: false, message: 'Comment not found' });
  }
}
