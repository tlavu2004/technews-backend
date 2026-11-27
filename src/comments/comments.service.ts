import type { Types } from 'mongoose';
import { Injectable } from '@nestjs/common';
import { reply, InputBody, AuthenticatedUser, RouteParams } from '../common/http.js';
import Comment from "../models/commentModel.js";
import Post from "../models/postModel.js";
import Notification from "../models/notificationModel.js";

// Older documents can have this field even though it is absent from the current schema.
type LegacyPost = InstanceType<typeof Post> & { commentsID?: Types.Array<Types.ObjectId> };

@Injectable()
export class CommentsService {
  async getComments() {
    try {
      const comments = await Comment.find({});
      return reply(200, { success: true, data: comments });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async createComment(body: InputBody, user: AuthenticatedUser) {
    const { content, postId } = body;

    if (!content || !postId) {
      return reply(400, { success: false, message: 'Please enter all fields' });
    }

    try {
      const newComment = new Comment({ content, authorId: user._id, postId });
      await newComment.save();

      // Cập nhật bài viết với bình luận mới
      const post = await Post.findById(postId).populate('authorId') as LegacyPost;
      post.commentsID?.push(newComment._id);
      post.totalCommentsCount += 1;
      await post.save();

      // Create a notification for the post author
      if (post.authorId._id.toString() !== user._id.toString()) {
        const notification = new Notification({
          userId: post.authorId._id,
          message: `User ${user.username} commented on your post.`,
          type: 'COMMENT',
          url: `/post/${postId}`,
          createdAt: new Date()
        });
        await notification.save();
      }

      // Populate profileId
      const populatedComment = await newComment.populate({
        path: 'authorId',
        select: 'profile'
      });

      return reply(201, { success: true, data: populatedComment });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: error.message });
    }
  }

  async updateComment(params: RouteParams, body: InputBody) {
    const { id } = params;
    const { content } = body;

    try {
      const updatedComment = await Comment.findByIdAndUpdate(id, { content }, { new: true });
      return reply(200, { success: true, data: updatedComment });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async deleteComment(params: RouteParams) {
    const { id } = params;

    try {
      const comment = await Comment.findByIdAndDelete(id);

      if (!comment) {
        return reply(404, { success: false, message: 'Comment not found' });
      }

      // Tìm bài viết chứa bình luận này
      const post = await Post.findOne({ comments: id }) as LegacyPost;

      if (post) {
        post.commentsID.pull(comment._id);
        post.totalCommentsCount -= 1;
        await post.save();
      }

      return reply(200, { success: true, message: 'Comment deleted' });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }
}
