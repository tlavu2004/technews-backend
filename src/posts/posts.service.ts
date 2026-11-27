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
  async searchPosts(query: QueryParams, body: InputBody) {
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
            filter.status = body.status;
        }

        if (body.startDate && body.endDate) {  // Filter for createdAt within a time range
            filter.createdAt = { $gte: new Date(body.startDate), $lte: new Date(body.endDate) };
        } else if (body.startDate) {
            filter.createdAt = { $gte: new Date(body.startDate) };
        } else if (body.endDate) {
            filter.createdAt = { $lte: new Date(body.endDate) };
        }

        filter.isDeleted = false;

        // Check if the request includes a userId for bookmarked posts
        if (body.bookmarkedByUserId) {
            const user = await User.findById(body.bookmarkedByUserId).select('bookmarkedPosts');
            if (user) {
                filter._id = { $in: user.bookmarkedPosts };
            } else {
                return reply(404, { success: false, message: 'User not found' });
            }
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

  async getPostById(params: RouteParams) {
    const { id } = params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    try {
        const post = await Post.findById(id)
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


  async getPosts() {
    try {
        const posts = await Post.find({});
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


  async updatePost(params: RouteParams, body: InputBody, file?: UploadedImage) {
    const { id } = params;
    const post: InputBody = file ? { ...body, thumbnail: file.path } : { ...body };

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        // Check and add new tags if they are not available
        const tags = post.tags || [];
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
        post.tagsId = tagIds;

        const updatedPost = await Post.findByIdAndUpdate(id, post, { new: true }).session(session);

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
        const post = await Post.findById(id).session(session);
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


  async deleteMultiplePosts(body: InputBody) {
    const { postIds } = body;

    if (!Array.isArray(postIds) || postIds.some(id => !mongoose.Types.ObjectId.isValid(id))) {
        return reply(400, { success: false, message: 'Invalid Post IDs' });
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        for (const id of postIds) {
            const post = await Post.findById(id).session(session);
            if (!post) {
                await session.abortTransaction();
                return reply(404, { success: false, message: `Post not found: ${id}` });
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

  async getPostComments(params: RouteParams) {
    const { id } = params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    try {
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
        const post = await Post.findByIdAndUpdate(postId, { $inc: { views: 1 } }, { new: true });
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

        const post = await Post.findById(postId);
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

        const post = await Post.findById(postId);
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

//admin
  async getPendingPosts() {
    try {
        const pend_posts = await Post.find({status: "APPROVED"})
        return reply(200, {success: true, data: pend_posts})
    }
    catch {
        return reply(500, {success: false, message: "Server Error"})
    }
  }

  async approvePost(params: RouteParams) {
    const {id} = params

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    try {
        const updatedPost = await Post.findByIdAndUpdate(id, { status: 'APPROVED'});
        return reply(200, { success: true, data: updatedPost });
    } catch (error) {
        return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async rejectPost(params: RouteParams, body: InputBody) {
    const {id} = params
    const {reason} = body

    try {
        const updatePost = await Post.findByIdAndUpdate(id, {status: 'REJECTED'})
        return reply(200, {success: true, data: updatePost, reason})
    }
    catch {
        return reply(500, {success: false, message: "Server Error"})
    }
  }

  async getDashBoardMetrics() {
    try {
        const totalUsers = await User.countDocuments();
        const totalPosts = await Post.countDocuments();
        const totalPendingPosts = await Post.countDocuments({status: 'PENDING'})

        return reply(200, {
            success: false,
            totalUsers,
            totalPosts,
            totalPendingPosts
        })
    }
    catch {
        return reply(500, {success: false, message: 'Server Error'})
    }
  }

  async updatePostStatus(params: RouteParams, body: InputBody) {
    const { id } = params;
    const { status } = body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    if (!status) {
        return reply(400, { success: false, message: 'Status is required' });
    }

    try {
        const post = await Post.findById(id);
        if (!post) {
            return reply(404, { success: false, message: 'Post not found' });
        }

        post.status = status;
        await post.save();

        return reply(200, { success: true, message: `Post status updated to ${status}`, data: post });
    } catch (error) {
        console.error(error);
        return reply(500, { success: false, message: 'Server Error', error: error.message });
    }
  }
}
