import { Injectable } from '@nestjs/common';
import { reply, QueryParams, InputBody, RouteParams, UploadedImage, AuthenticatedUser } from '../common/http.js';
import Post from "../models/postModel.js";
import User from '../models/userModel.js';
import Comment from "../models/commentModel.js";
import mongoose from 'mongoose';
import Tag from "../models/tagModel.js"; // Ensure Tag model is imported
import Category from '../models/categoryModel.js';

@Injectable()
export class PostsService {
  private readablePosts(user?: AuthenticatedUser): mongoose.FilterQuery<unknown> {
    const active = { isDeleted: { $ne: true } };
    if (user?.role === 'ADMIN' || user?.role === 'MANAGER') return active;
    if (!user) return { ...active, status: 'APPROVED' };
    return { ...active, $or: [{ status: 'APPROVED' }, { authorId: user._id }] };
  }

  async searchPosts(query: QueryParams, body: InputBody, user?: AuthenticatedUser) {
    try {
        const size = parseInt(query.size) || 10;  // Default size is 10
        const page = parseInt(query.page) || 1;  // Default page number is 1
        const sortField = query.sortField || 'createdAt';  // Default sorting is by createdAt
        const sortType = query.sortType === 'desc' ? -1 : 1;  // Default sorting type is ascending

        // Building the filter object from the request body
        const filter: mongoose.FilterQuery<unknown> = {};

        // Handling search for fields that might need regex
        if (body.search && body.search.trim()) {  // Filter for searchQuery
            const searchRegex = { $regex: body.search, $options: 'i' };  // Case-insensitive search
            filter.$or = [
                { title: searchRegex },
                { content: searchRegex }            ];
        }

        if (body.title && body.title.trim()) {  // Filter for title
            filter.title = { $regex: body.title, $options: 'i' };  // Case-insensitive search
        }

        if (body.content && body.content.trim()) {  // Filter for content
            filter.content = { $regex: body.content, $options: 'i' };  // Case-insensitive search
        }

        if (body.authorId) {  // Filter for authorId
            filter.authorId = body.authorId;
        }

        if (body.categoryIds && body.categoryIds.length > 0) {  // Filter for multiple categories
            filter.categoryId = { $in: body.categoryIds };
        }

        if (body.tagIds && body.tagIds.length > 0) {  // Filter for multiple tags
            filter.tagsId = { $in: body.tagIds };
        }

        if (body.status) {  // Filter for status
            filter.status = Array.isArray(body.status) ? { $in: body.status } : body.status;
        }

        if (body.startDate && body.endDate) {  // Filter for createdAt within a time range
            filter.createdAt = { $gte: new Date(body.startDate), $lte: new Date(body.endDate) };
        } else if (body.startDate) {
            filter.createdAt = { $gte: new Date(body.startDate) };
        } else if (body.endDate) {
            filter.createdAt = { $lte: new Date(body.endDate) };
        }

        filter.$and = [this.readablePosts(user)];

        // Check if the request includes a userId for bookmarked posts
        if (body.bookmarkedByUserId) {
            if (!user?._id.equals(body.bookmarkedByUserId)) {
                return reply(403, { success: false, message: 'Access denied. Bookmark owner required.' });
            }
            filter._id = { $in: user.bookmarkedPosts };
        }

        // Find posts with pagination and sorting
        const posts = await Post.find(filter)
                                .skip((page - 1) * size)
                                .limit(size)
                                .sort({ [sortField]: sortType })
                                .populate('authorId', 'username profile isBanned')
                                .populate('categoryId', 'name slug')
                                .populate('tagsId', 'name slug');
        // Count the total posts matching the filter for pagination purposes
        const totalPosts = await Post.countDocuments(filter);

        return reply(200, {
            success: true,
            size: size,
            page: page,
            totalPosts: totalPosts,
            totalItems: Math.ceil(totalPosts / size),
            data: posts
        });
    } catch (error) {
        console.error(error);
        return reply(500, {
            success: false,
            message: 'Server Error',
            error: error.message
        });
    }
  }

  async getPostById(params: RouteParams, user?: AuthenticatedUser) {
    const { id } = params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    try {
        const post = await Post.findOne({ _id: id, ...this.readablePosts(user) })
                               .populate('authorId', 'username profile isBanned')
                               .populate('categoryId', 'name slug')
                               .populate('tagsId', 'name slug');
        if (!post) {
            return reply(404, { success: false, message: 'Post not found' });
        }
        return reply(200, { success: true, data: post });
    } catch (error) {
        console.error(error);
        return reply(500, { success: false, message: 'Server Error', error: error.message });
    }
  }


  async getPosts(user?: AuthenticatedUser) {
    try {
        const posts = await Post.find(this.readablePosts(user));
        return reply(200, { success: true, data: posts });
    } catch (error) {
        console.error(error);
        return reply(500, { message: 'Server Error' });
    }
  }


  async createPost(body: InputBody, file: UploadedImage | undefined, user: AuthenticatedUser) {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { title, content, categoryId, tags } = body;
        const thumbnail = file ? file.path : null;

        if (!title || !thumbnail || !content || !categoryId) {
            await session.abortTransaction();
            return reply(400, { success: false, message: 'Please enter all fields' });
        }

        // Check if category exists
        const category = await Category.findById(categoryId).session(session);
        if (!category) {
            await session.abortTransaction();
            return reply(400, { success: false, message: 'Invalid category ID' });
        }

        const tagIds = [];
        // Ensure tags is an array of strings, remove extraneous characters, and filter out empty strings
        const tagArray = Array.isArray(tags) ? tags : tags.replace(/[\[\]"]/g, '').split(',').map(tag => tag.trim()).filter(tag => tag);

        for (const tagName of tagArray) {
            let tag = await Tag.findOne({ name: tagName }).session(session);
            if (!tag) {
                tag = new Tag({ name: tagName, slug: tagName.toLowerCase().replace(/ /g, '-') });
                await tag.save({ session });
            }
            tagIds.push(tag._id);
        }

        // Create post
        const newPost = new Post({
            title,
            content,
            thumbnail,
            categoryId,
            tagsId: tagIds,
            authorId: user._id,
            status: 'PENDING',
        });
        await newPost.save({ session });

        await session.commitTransaction();

        return reply(201, { success: true, data: newPost });
    } catch (error) {
        if (session.inTransaction()) await session.abortTransaction();

        console.error(error);
        return reply(500, { success: false, message: error.message });
    } finally {
        await session.endSession();
    }
  }


  async updatePost(params: RouteParams, body: InputBody, file: UploadedImage | undefined, user: AuthenticatedUser) {
    const { id } = params;
    const { title, content, categoryId, tags, thumbnail } = body;
    const post: InputBody = { title, content, categoryId, thumbnail: file?.path ?? thumbnail };

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        // Check and add new tags if they are not available
        const requestedTags = tags ?? [];
        const tagIds = [];
        // Ensure tags is an array of strings, remove extraneous characters, and filter out empty strings
        const tagArray = Array.isArray(requestedTags) ? requestedTags : requestedTags.replace(/[\[\]"]/g, '').split(',').map(tag => tag.trim()).filter(tag => tag);

        for (const tagName of tagArray) {
            let tag = await Tag.findOne({ name: tagName }).session(session);
            if (!tag) {
                tag = new Tag({ name: tagName, slug: tagName.toLowerCase().replace(/ /g, '-') });
                await tag.save({ session });
            }
            tagIds.push(tag._id);
        }
        if (tags !== undefined) post.tagsId = tagIds;

        const filter = { _id: id, isDeleted: { $ne: true }, ...(user.role === 'USER' ? { authorId: user._id } : {}) };
        if (user.role === 'USER') {
            const current = await Post.findOne(filter).session(session);
            if (!current) {
                await session.abortTransaction();
                return reply(404, { success: false, message: 'Post not found' });
            }
            if (current.status === 'APPROVED' && Object.values(post).some(value => value !== undefined)) {
                post.status = 'PENDING';
            }
        }

        const updatedPost = await Post.findOneAndUpdate(filter, post, { new: true, runValidators: true }).session(session);
        if (!updatedPost) {
            await session.abortTransaction();
            return reply(404, { success: false, message: 'Post not found' });
        }

        await session.commitTransaction();

        return reply(200, { success: true, data: updatedPost });
    } catch (error) {
        if (session.inTransaction()) await session.abortTransaction();

        console.error(error);
        return reply(500, { success: false, message: error.message });
    } finally {
        await session.endSession();
    }
  }

  async deletePost(params: RouteParams) {
    const { id } = params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const post = await Post.findOne({ _id: id, isDeleted: { $ne: true } }).session(session);
        if (!post) {
            await session.abortTransaction();
            return reply(404, { success: false, message: 'Post not found' });
        }

        // Xóa bookmark của người dùng đã bookmark bài viết này
        await User.updateMany(
            { bookmarkedPosts: id },
            { $pull: { bookmarkedPosts: id } },
            { session }
        );

        // Xóa upvote và downvote của người dùng đã upvote hoặc downvote bài viết này
        await User.updateMany(
            { upvotedPosts: id },
            { $pull: { upvotedPosts: id } },
            { session }
        );

        await User.updateMany(
            { downvotedPosts: id },
            { $pull: { downvotedPosts: id } },
            { session }
        );

        // Xóa tất cả các comment thuộc về bài viết này
        await Comment.deleteMany({ postId: id }).session(session);

        // Xóa bài viết
        await Post.findByIdAndDelete(id).session(session);

        await session.commitTransaction();

        return reply(200, { success: true, message: 'Post deleted' });
    } catch (error) {
        if (session.inTransaction()) await session.abortTransaction();

        console.error(error);
        return reply(500, { success: false, message: 'Server Error', error: error.message });
    } finally {
        await session.endSession();
    }
  }


  async deleteMultiplePosts(body: InputBody, user: AuthenticatedUser) {
    const { postIds } = body;

    if (!Array.isArray(postIds) || postIds.length === 0 || postIds.some(id => typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id))) {
        return reply(400, { success: false, message: 'Invalid Post IDs' });
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        for (const id of new Set(postIds.map((id: string) => id.toLowerCase()))) {
            const post = await Post.findById(id).session(session);
            if (!post) {
                await session.abortTransaction();
                return reply(404, { success: false, message: `Post not found: ${id}` });
            }

            if (user.role === 'USER' && !post.authorId.equals(user._id)) {
                await session.abortTransaction();
                return reply(403, { success: false, message: 'Access denied, only the author, admin, or manager can manage this post' });
            }

            // Xóa bookmark của người dùng đã bookmark bài viết này
            await User.updateMany(
                { bookmarkedPosts: id },
                { $pull: { bookmarkedPosts: id } },
                { session }
            );

            // Xóa upvote và downvote của người dùng đã upvote hoặc downvote bài viết này
            await User.updateMany(
                { upvotedPosts: id },
                { $pull: { upvotedPosts: id } },
                { session }
            );

            await User.updateMany(
                { downvotedPosts: id },
                { $pull: { downvotedPosts: id } },
                { session }
            );

            // Xóa tất cả các comment thuộc về bài viết này
            await Comment.deleteMany({ postId: id }).session(session);

            // Xóa bài viết
            await Post.findByIdAndDelete(id).session(session);
        }

        await session.commitTransaction();

        return reply(200, { success: true, message: 'Posts deleted' });
    } catch (error) {
        if (session.inTransaction()) await session.abortTransaction();

        console.error(error);
        return reply(500, { success: false, message: 'Server Error', error: error.message });
    } finally {
        await session.endSession();
    }
  }

  async getPostComments(params: RouteParams, user?: AuthenticatedUser) {
    const { id } = params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    try {
        if (!await Post.exists({ _id: id, ...this.readablePosts(user) })) {
            return reply(404, { success: false, message: 'Post not found' });
        }
        const comments = await Comment.find({ postId: id }).populate('authorId', 'username profile isBanned');
        if (!comments) {
            return reply(404, { success: false, message: 'Comments not found' });
        }
        return reply(200, { success: true, data: comments });
    } catch (error) {
        console.error(error);
        return reply(500, { success: false, message: 'Server Error', error: error.message });
    }
  }

// Increase view count
  async increaseViewCount(params: RouteParams) {
    try {
        const postId = params.id;
        const post = await Post.findOneAndUpdate({ _id: postId, ...this.readablePosts() }, { $inc: { views: 1 } }, { new: true });
        if (!post) {
            return reply(404, { success: false, message: "Post not found" });
        }
        return reply(200, { success: true, post });
    } catch (error) {
        return reply(500, { success: false, message: error.message });
    }
  }

// Toggle upvote count
  async toggleUpvoteCount(params: RouteParams, actor: AuthenticatedUser) {
    try {
        const postId = params.id;
        const userId = actor._id; // Assuming user ID is available in user

        const post = await Post.findOne({ _id: postId, ...this.readablePosts() });
        const user = await User.findById(userId);
        if (!post || !user) {
            return reply(404, { success: false, message: "Post or User not found" });
        }

        const hasUpvoted = post.upvotedBy.includes(userId);
        const updatePost = hasUpvoted
            ? { $inc: { upvotesCount: -1 }, $pull: { upvotedBy: userId } }
            : { $inc: { upvotesCount: 1 }, $push: { upvotedBy: userId } };

        const updateUser = hasUpvoted
            ? { $pull: { upvotedPosts: postId } }
            : { $push: { upvotedPosts: postId } };

        const updatedPost = await Post.findByIdAndUpdate(postId, updatePost, { new: true });
        await User.findByIdAndUpdate(userId, updateUser, { new: true });

        return reply(200, { success: true, post: updatedPost });
    } catch (error) {
        return reply(500, { success: false, message: error.message });
    }
  }

// Toggle downvote count
  async toggleDownvoteCount(params: RouteParams, actor: AuthenticatedUser) {
    try {
        const postId = params.id;
        const userId = actor._id; // Assuming user ID is available in user

        const post = await Post.findOne({ _id: postId, ...this.readablePosts() });
        const user = await User.findById(userId);
        if (!post || !user) {
            return reply(404, { success: false, message: "Post or User not found" });
        }

        const hasDownvoted = post.downvotedBy.includes(userId);
        const updatePost = hasDownvoted
            ? { $inc: { downvotesCount: -1 }, $pull: { downvotedBy: userId } }
            : { $inc: { downvotesCount: 1 }, $push: { downvotedBy: userId } };

        const updateUser = hasDownvoted
            ? { $pull: { downvotedPosts: postId } }
            : { $push: { downvotedPosts: postId } };

        const updatedPost = await Post.findByIdAndUpdate(postId, updatePost, { new: true });
        await User.findByIdAndUpdate(userId, updateUser, { new: true });

        return reply(200, { success: true, post: updatedPost });
    } catch (error) {
        return reply(500, { success: false, message: error.message });
    }
  }

  async toggleBookmark(params: RouteParams, actor: AuthenticatedUser) {
    try {
        const postId = params.id;
        const userId = actor._id; // Assuming user ID is available in user

        const user = await User.findById(userId);
        if (!user) {
            return reply(404, { success: false, message: "User not found" });
        }

        if (!await Post.exists({ _id: postId, ...this.readablePosts(actor) })) {
            return reply(404, { success: false, message: 'Post not found' });
        }
        const hasBookmarked = user.bookmarkedPosts.some((bookmark) => bookmark.equals(postId));
        const updateUser = hasBookmarked
            ? { $pull: { bookmarkedPosts: postId } }
            : { $push: { bookmarkedPosts: postId } };

        await User.findByIdAndUpdate(userId, updateUser, { new: true });

        return reply(200, { success: true, message: hasBookmarked ? 'Bookmark removed' : 'Bookmark added' });
    } catch (error) {
        return reply(500, { success: false, message: error.message });
    }
  }

  async getPendingPosts() {
    const data = await Post.find({ status: 'PENDING', isDeleted: { $ne: true } });
    return reply(200, { success: true, data });
  }

  async approvePost(params: RouteParams) {
    return this.updatePostStatus(params, { status: 'APPROVED' }, false);
  }

  async rejectPost(params: RouteParams, body: InputBody) {
    return this.updatePostStatus(params, { status: 'REJECTED', reason: body.reason }, false);
  }

  async getDashBoardMetrics() {
    const active = { isDeleted: { $ne: true } };
    const [totalUsers, totalPosts, totalPendingPosts] = await Promise.all([
      User.countDocuments(),
      Post.countDocuments(active),
      Post.countDocuments({ ...active, status: 'PENDING' }),
    ]);
    return reply(200, { success: true, totalUsers, totalPosts, totalPendingPosts });
  }

  async updatePostStatus(params: RouteParams, body: InputBody, includeMessage = true) {
    const { id } = params;
    const { status } = body;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return reply(404, { success: false, message: 'Invalid Post ID' });
    }
    if (!['APPROVED', 'PENDING', 'REJECTED'].includes(status)) {
      return reply(400, { success: false, message: 'A valid status is required' });
    }
    if (status === 'REJECTED' && !reason) {
      return reply(400, { success: false, message: 'Rejection reason is required' });
    }

    const update = status === 'REJECTED'
      ? { $set: { status, rejectionReason: reason } }
      : { $set: { status }, $unset: { rejectionReason: 1 } };
    const data = await Post.findOneAndUpdate(
      { _id: id, isDeleted: { $ne: true } },
      update,
      { new: true, runValidators: true },
    );
    if (!data) return reply(404, { success: false, message: 'Post not found' });

    return reply(200, {
      success: true,
      data,
      ...(includeMessage ? { message: `Post status updated to ${status}` } : {}),
      ...(status === 'REJECTED' ? { reason } : {}),
    });
  }
}
